// A6. HTTP API for the web (ApiRoutes in @coherence/types).
//   QORE_MODE=mock                    serve packages/types/fixtures/*.json (what the web was built against)
//   QORE_MODE=mock COHERENCE_LIVE=1   run a market on the in-memory chain (recorded Qiskit runs) and serve it
//   QORE_MODE=diana QORE_ROLLUP_ID=…  rebuild everything from the testnet (cached 15 s)
//   PORT (default 8787)
import http from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { bytesToHex } from "@noble/hashes/utils.js";
import { openChain, chainMode, MockChain, seeds, loadAccount, loadState, fixtureSeed, dsaKeypairFromSeed } from "@coherence/chain";
import type { Chain } from "@coherence/chain";
import { buildReadModel } from "./readmodel.ts";
import type { ReadModel } from "./readmodel.ts";
import { Coherence, loadActors } from "./coherence.ts";
import type { Quantum } from "./coherence.ts";

const FIXTURES = path.resolve(import.meta.dirname, "../../../packages/types/fixtures");
const fixture = (name: string) => JSON.parse(readFileSync(path.join(FIXTURES, name), "utf8"));
const PORT = Number(process.env.PORT ?? 8787);
const mode = chainMode();
const live = mode === "mock" && process.env.COHERENCE_LIVE === "1";

async function liveMarket(): Promise<{ chain: Chain; tower: { address: string; dsaPublicKey: string } }> {
  const runs: Record<string, { circuits: string[]; traps: never; counts: never; backend: string }> = { "honest-q": fixture("runs/honest-q.json"), "lazy-q": fixture("runs/lazy-q.json") };
  let next = "honest-q";
  const q: Quantum = { makeJob: async () => ({ circuits: runs[next].circuits, traps: runs[next].traps }), run: async (p) => ({ counts: runs[p].counts, backend: runs[p].backend }) };
  const chain = new MockChain({ rollupId: "coherence-live-mock" });
  const seedsOf = (n: string) => ({ dsa: bytesToHex(fixtureSeed(`${n}/dsa`)), kem: bytesToHex(fixtureSeed(`${n}/kem`, 64)), l2: bytesToHex(fixtureSeed(`${n}/l2`)) });
  const c = new Coherence(chain, await loadActors(chain, seedsOf), q);
  await c.setup();
  await c.runJob("honest-q");
  next = "lazy-q";
  await c.runJob("lazy-q");
  await c.submitBatch();
  next = "honest-q";
  await c.runJob("honest-q");
  return { chain, tower: { address: c.actors.watchtower.account.address, dsaPublicKey: bytesToHex(c.actors.watchtower.dsa.publicKey) } };
}

type Tower = { address: string; dsaPublicKey: string };
class Misconfigured extends Error {}

/** The watchtower whose verdicts count: WATCHTOWER_ADDRESS + WATCHTOWER_DSA_PUBKEY, or state/. Never guessed. */
function towerConfig(): Tower {
  const { WATCHTOWER_ADDRESS: a, WATCHTOWER_DSA_PUBKEY: k } = process.env;
  if (!!a !== !!k) throw new Misconfigured("set both WATCHTOWER_ADDRESS and WATCHTOWER_DSA_PUBKEY, or neither");
  const fromEnv = a && k ? { address: a, dsaPublicKey: k.toLowerCase() } : undefined;
  let fromState: Tower | undefined;
  try {
    fromState = { address: loadAccount("watchtower").address, dsaPublicKey: bytesToHex(dsaKeypairFromSeed(seeds("watchtower").dsa).publicKey) };
  } catch { fromState = undefined; }
  if (fromEnv && fromState && (fromEnv.address !== fromState.address || fromEnv.dsaPublicKey !== fromState.dsaPublicKey)) {
    throw new Misconfigured("WATCHTOWER_* and state/accounts/watchtower disagree");
  }
  const t = fromEnv ?? fromState;
  if (!t) throw new Misconfigured("no watchtower configured: set WATCHTOWER_ADDRESS and WATCHTOWER_DSA_PUBKEY (or run with state/)");
  return t;
}

let source: { chain: Chain; tower: Tower } | undefined;
async function sourceChain() {
  if (source) return source;
  source = live ? await liveMarket() : { chain: openChain(), tower: towerConfig() };
  return source;
}

/** docs/diana/txindex-<rollup>.json: the published post -> transaction index, for machines without state/. */
function publicTxIndex(rollupId: string): Record<string, string> {
  try {
    return JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../../../docs/diana/txindex-${rollupId}.json`), "utf8"));
  } catch {
    return {};
  }
}

let cache: { at: number; model: ReadModel } | undefined;
async function model(): Promise<ReadModel> {
  if (mode === "mock" && !live) return { providers: fixture("providers.json"), jobs: fixture("jobs.json"), rollup: fixture("rollup.json") };
  if (cache && Date.now() - cache.at < 15_000) return cache.model;
  const { chain, tower } = await sourceChain();
  const m = await buildReadModel({
    rollupId: chain.rollupId, chainId: chain.chainId, entries: await chain.inbox(), batches: await chain.batches(), watchtower: tower,
    txIndex: { ...publicTxIndex(chain.rollupId), ...loadState<Record<string, string>>(`txindex-${chain.rollupId}`, {}) },
  });
  cache = { at: Date.now(), model: m };
  return m;
}

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json");
  const send = (code: number, body: unknown) => { res.statusCode = code; res.end(json(body)); };
  if (req.method === "OPTIONS") return send(204, "");
  if (req.method !== "GET") return send(405, { error: "GET only" });
  const url = new URL(req.url ?? "/", "http://x");
  try {
    const m = await model();
    if (url.pathname === "/api/providers") return send(200, m.providers);
    if (url.pathname === "/api/jobs") return send(200, m.jobs);
    if (url.pathname === "/api/rollup") return send(200, m.rollup);
    const job = url.pathname.match(/^\/api\/jobs\/([0-9a-f]{32})$/);
    if (job) {
      const j = m.jobs.find((x) => x.jobId === job[1]);
      return j ? send(200, j) : send(404, { error: "no such job" });
    }
    const rc = url.pathname.match(/^\/api\/receipts\/(\d+)$/);
    if (rc) {
      if (mode === "mock" && !live) return send(200, { mock: true, rollupId: m.rollup.rollupId, batchIndex: Number(rc[1]) });
      const r = await (await sourceChain()).chain.receipt(Number(rc[1]));
      return send(200, r.receipt);
    }
    send(404, { error: "not found" });
  } catch (e) {
    if (e instanceof Misconfigured) return send(503, { error: `misconfigured: ${e.message}` });
    console.error(`api: ${req.url}: ${(e as Error).stack ?? e}`);
    send(500, { error: "internal error (details in the API log)" });
  }
});
server.listen(PORT, () => console.log(`coherence api on http://localhost:${PORT} (${mode}${live ? ", live mock" : ""})`));
