// A1. Read model fixtures for the web (QORE_MODE=mock), built from the real
// Qiskit runs in packages/types/fixtures/runs/ with the tested verdict code.
//   node scripts/build-fixtures.mjs
// Writes packages/types/fixtures/{providers,jobs,rollup}.json. Deterministic:
// running it twice gives the same files. Transaction hashes are fake and start
// with "mock-"; signatures are real ML-DSA-87 signatures from PUBLIC demo seeds.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const fx = new URL("packages/types/fixtures/", root);
const req = createRequire(new URL("packages/chain/package.json", root));
const load = (spec) => import(pathToFileURL(req.resolve(spec)).href);

const { sha3_256 } = await load("@noble/hashes/sha3.js");
const { bytesToHex, utf8ToBytes } = await load("@noble/hashes/utils.js");
const { hexToBech32 } = await load("@qorechain/rdk");
const V = await import(new URL("packages/verdict/src/index.ts", root).href);
const K = await import(new URL("packages/chain/src/keys.ts", root).href);
const { DEFAULT_PARAMS, PROTOCOL } = await import(new URL("packages/types/src/index.ts", root).href);

const h = (label, n = 32) => bytesToHex(sha3_256(utf8ToBytes(`coherence/fixture/${label}`))).slice(0, n * 2);
const addr = (label) => hexToBech32(h(`addr/${label}`, 20), "qor");
const ROLLUP = "coherence-demo";
const EXPLORER = "https://dashboard.qorechain.io/explorer/tx/";
let height = 4_210_000;
const tx = (label) => {
  height += 7;
  const hash = `mock-${h(`tx/${label}`, 16)}`;
  return { hash, height, explorerUrl: EXPLORER + hash };
};

const PRICE = "5000000"; // 5 QOR
const BOND = "5000000"; // 5 QOR
const watchtower = K.dsaKeypairFromSeed(K.fixtureSeed("watchtower"));
const providers = {
  "honest-q": { name: "Honest Q", key: K.dsaKeypairFromSeed(K.fixtureSeed("honest-q")) },
  "lazy-q": { name: "Lazy Q", key: K.dsaKeypairFromSeed(K.fixtureSeed("lazy-q")) },
};
const lab = addr("lab");

function buildJob(label, runFile, status) {
  const run = JSON.parse(readFileSync(new URL(`runs/${runFile}`, fx), "utf8"));
  const p = providers[run.provider];
  const params = { ...DEFAULT_PARAMS, shots: run.shots };
  const jobId = h(`job/${label}`, 16);
  const resultRoot = V.resultRoot(run.counts);
  const resultSig = K.signDsa(V.resultMessage(jobId, resultRoot), p.key.secretKey, true);
  if (!K.verifyDsa(resultSig, V.resultMessage(jobId, resultRoot), p.key.publicKey)) throw new Error("result signature");
  const job = {
    jobId,
    providerId: run.provider,
    labAddress: lab,
    status,
    priceUqor: PRICE,
    bondUqor: BOND,
    params,
    trapCommitment: V.trapCommitment(run.traps),
    resultRoot,
    backend: run.backend,
    txs: { open: tx(`${label}/open`), traps: tx(`${label}/traps`), result: tx(`${label}/result`) },
  };
  if (status === "answered") return job;

  const trapCounts = run.traps.indices.map((i) => run.counts[i]);
  const score = V.scoreTraps(run.traps, trapCounts, params.shots, params.thresholdBps);
  const post = {
    p: PROTOCOL, type: "job.verdict", jobId, resultRoot, thresholdBps: params.thresholdBps,
    traps: score.traps, pass: score.pass, settlement: score.pass ? "pay" : "slash",
  };
  post.signature = K.signDsa(V.verdictMessage(post), watchtower.secretKey, true);
  const { p: _p, type: _t, ...verdict } = post;
  const reveal = {
    jobId,
    traps: run.traps,
    trapCounts,
    proofs: run.traps.indices.map((i) => V.merkleProof(run.counts, i)),
  };
  const check = V.recheck({ trapCommitment: job.trapCommitment, resultRoot, shots: params.shots, verdict, reveal });
  if (!check.ok) throw new Error(`recheck failed for ${label}: ${check.reasons}`);
  Object.assign(job, { verdict, reveal, settlementBatch: { rollupId: ROLLUP, batchIndex: 1, status: "finalized" } });
  Object.assign(job.txs, { verdict: tx(`${label}/verdict`), reveal: tx(`${label}/reveal`), settlement: tx(`${label}/settlement`) });
  return job;
}

const jobs = [
  buildJob("honest-final", "honest-q.json", "final"),
  buildJob("lazy-final", "lazy-q.json", "final"),
  buildJob("honest-answered", "honest-q.json", "answered"),
];
const providerViews = Object.entries(providers).map(([providerId, p]) => ({
  providerId,
  name: p.name,
  address: addr(providerId),
  priceUqor: PRICE,
  bondUqor: BOND,
  jobsPassed: jobs.filter((j) => j.providerId === providerId && j.verdict?.pass === true).length,
  jobsSlashed: jobs.filter((j) => j.providerId === providerId && j.verdict?.pass === false).length,
}));
const rollup = { rollupId: ROLLUP, latestBatch: 1, challengeWindowSec: 3600 };

const write = (name, v) => writeFileSync(new URL(name, fx), JSON.stringify(v, null, 2) + "\n");
write("providers.json", providerViews);
write("jobs.json", jobs);
write("rollup.json", rollup);
// Public keys so the web can verify the ML-DSA-87 signatures in the fixtures.
write("keys.json", {
  watchtower: bytesToHex(watchtower.publicKey),
  providers: Object.fromEntries(Object.entries(providers).map(([id, p]) => [id, bytesToHex(p.key.publicKey)])),
});
for (const j of jobs) {
  const t = j.verdict ? j.verdict.traps.map((x) => `${x.hits}/${x.shots}`).join(" ") : "-";
  console.log(`${j.providerId.padEnd(9)} ${j.status.padEnd(9)} ${j.verdict ? j.verdict.settlement : "-"}  traps ${t}`);
}
