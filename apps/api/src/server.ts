// A6. HTTP API for the web (ApiRoutes in @coherence/types).
//   QORE_MODE=mock                    serve packages/types/fixtures/*.json (what the web was built against)
//   QORE_MODE=mock COHERENCE_LIVE=1   run a market on the in-memory chain (recorded Qiskit runs) and serve it
//   QORE_MODE=diana QORE_ROLLUP_ID=…  rebuild everything from the testnet (cached 15 s)
//   PORT (default 8787)
//   Lab live (local demo only): COHERENCE_LAB_LIVE=1 COHERENCE_LAB_TOKEN=<16+ chars> [COHERENCE_LAB_MAX_JOBS=6]
//     POST /api/lab/jobs {mode, execute?} with header x-lab-token, from this machine only -> a REAL job
//     GET /api/lab, GET /api/lab/runs/:runId -> progress (see lab.ts)
import http from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { bytesToHex } from "@noble/hashes/utils.js";
import { openChain, chainMode, MockChain, seeds, loadAccount, loadState, saveState, fixtureSeed, dsaKeypairFromSeed } from "@coherence/chain";
import type { Chain } from "@coherence/chain";
import { buildReadModel } from "./readmodel.ts";
import type { ReadModel } from "./readmodel.ts";
import { Coherence, loadActors } from "./coherence.ts";
import type { Quantum } from "./coherence.ts";
import { Lab, LabBadRequest, LabBusy, LabLimit, labRequestAllowed, parseLabRequest } from "./lab.ts";
import { pythonQuantum } from "./python.ts";
import { recording } from "./proof.ts";
import { txKey } from "./readmodel.ts";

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

// ---- Lab live: off unless explicitly enabled with a token; one job at a time; capped. ----
const LAB_TOKEN = process.env.COHERENCE_LAB_TOKEN ?? "";
const labEnabled = process.env.COHERENCE_LAB_LIVE === "1" && (mode === "diana" || live);
if (process.env.COHERENCE_LAB_LIVE === "1" && LAB_TOKEN.length < 16) throw new Error("COHERENCE_LAB_LIVE=1 needs COHERENCE_LAB_TOKEN (16+ characters)");
const fixtureRuns: Record<string, { circuits: string[]; traps: never; counts: never; backend: string }> = { "honest-q": fixture("runs/honest-q.json"), "lazy-q": fixture("runs/lazy-q.json") };
const mockQuantum: Quantum = { makeJob: async () => ({ circuits: fixtureRuns["honest-q"].circuits, traps: fixtureRuns["honest-q"].traps }), run: async (p) => ({ counts: fixtureRuns[p].counts, backend: `${fixtureRuns[p].backend} (recorded)` }) };
let lab: Lab | undefined;
async function labInstance(): Promise<Lab> {
  if (lab) return lab;
  const { chain: base } = await sourceChain();
  const chain = base.mode === "diana" ? recording(base, (m, a) => `lab live: ${m}${(a[0] as { name?: string })?.name ? ` by ${(a[0] as { name: string }).name}` : ""}`) : base;
  const seedsOf = base.mode === "diana" ? seeds : (n: string) => ({ dsa: bytesToHex(fixtureSeed(`${n}/dsa`)), kem: bytesToHex(fixtureSeed(`${n}/kem`, 64)), l2: bytesToHex(fixtureSeed(`${n}/l2`)) });
  const actors = await loadActors(chain, seedsOf);
  const index = loadState<Record<string, string>>(`txindex-${chain.rollupId}`, {});
  lab = new Lab({
    quantum: base.mode === "diana" ? pythonQuantum : mockQuantum,
    // A budget across restarts: state/lab-budget-<rollup>.json
    maxJobs: Number(process.env.COHERENCE_LAB_MAX_JOBS ?? 10),
    used: loadState<{ used: number }>(`lab-budget-${chain.rollupId}`, { used: 0 }).used,
    persist: (used) => saveState(`lab-budget-${chain.rollupId}`, { used }),
    batch: true,
    open: async (quantum) => {
      const c = new Coherence(chain, actors, quantum);
      c.log = (l) => console.log(`lab: ${l.trim()}`);
      if (base.mode === "diana") c.onPost = (poster, payload, tx) => { index[txKey(poster, payload)] = tx.hash; saveState(`txindex-${chain.rollupId}`, index); };
      return c;
    },
    onStep: () => { cache = undefined; },
  });
  return lab;
}

async function readBody(req: http.IncomingMessage, max = 1024): Promise<unknown> {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > max) throw new LabBadRequest("body too large");
  }
  try { return JSON.parse(body); } catch { throw new LabBadRequest("body must be JSON"); }
}

async function labRoute(req: http.IncomingMessage, url: URL, send: (code: number, body: unknown) => void): Promise<void> {
  if (!labEnabled) return send(404, { enabled: false, error: "the live lab is off (local demo only)" });
  if (url.pathname === "/api/lab" && req.method === "GET") return send(200, (await labInstance()).status());
  const run = url.pathname.match(/^\/api\/lab\/runs\/([0-9a-f]{16})$/);
  if (run && req.method === "GET") {
    const r = (await labInstance()).get(run[1]);
    return r ? send(200, r) : send(404, { error: "no such run" });
  }
  if (url.pathname === "/api/lab/jobs" && req.method === "POST") {
    const allowed = labRequestAllowed({ remoteAddress: req.socket.remoteAddress, origin: req.headers.origin, token: req.headers["x-lab-token"] }, LAB_TOKEN);
    if (!allowed.ok) return send(403, { error: "the live lab takes jobs from a page opened on this machine, with its token, only" });
    try {
      return send(202, (await labInstance()).start(parseLabRequest(await readBody(req))));
    } catch (e) {
      if (e instanceof LabBadRequest) return send(400, { error: e.message });
      if (e instanceof LabBusy) return send(409, { error: e.message });
      if (e instanceof LabLimit) return send(429, { error: e.message });
      throw e;
    }
  }
  send(405, { error: "method not allowed" });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const isLab = url.pathname === "/api/lab" || url.pathname.startsWith("/api/lab/");
  // The lab answers same-origin only (through the web's proxy): no CORS header, so no other site can drive it.
  if (!isLab) res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json");
  const send = (code: number, body: unknown) => { res.statusCode = code; res.end(json(body)); };
  if (req.method === "OPTIONS") return send(204, "");
  try {
    if (isLab) return await labRoute(req, url, send);
    if (req.method !== "GET") return send(405, { error: "GET only" });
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
// audit #8 F8: with the live lab on, listen on loopback only.
server.listen(PORT, labEnabled ? "127.0.0.1" : undefined, () => console.log(`coherence api on http://localhost:${PORT} (${mode}${live ? ", live mock" : ""}${labEnabled ? ", LAB LIVE: real jobs from this machine" : ""})`));
