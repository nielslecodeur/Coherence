// Records the Diana read model for the public static site (GitHub Pages).
//   node scripts/snapshot-diana.mjs [rollupId]   (default coherence-diana)
// Starts the API in diana mode with the public watchtower config (docs/diana/watchtower.json),
// reads every route once and writes apps/web/public/snapshot.json. Read-only: no key, no transaction.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const rollupId = process.argv[2] ?? "coherence-diana";
const tower = JSON.parse(readFileSync(new URL("docs/diana/watchtower.json", root), "utf8"));
const port = 18_700 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;

const api = spawn(process.execPath, [new URL("apps/api/src/server.ts", root).pathname], {
  env: { ...process.env, QORE_MODE: "diana", QORE_ROLLUP_ID: rollupId, PORT: String(port),
    WATCHTOWER_ADDRESS: tower.watchtowerAddress, WATCHTOWER_DSA_PUBKEY: tower.watchtowerDsaPublicKey },
  stdio: ["ignore", "pipe", "inherit"],
});

try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("API did not start")), 30_000);
    api.stdout.on("data", (chunk) => { if (String(chunk).includes("coherence api on")) { clearTimeout(timer); resolve(); } });
    api.on("exit", (code) => reject(new Error(`API exited with ${code}`)));
  });
  const get = async (path) => {
    const response = await fetch(base + path);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response.json();
  };
  const [providers, jobs, rollup] = [await get("/api/providers"), await get("/api/jobs"), await get("/api/rollup")];
  const receipts = {};
  const batches = new Set(jobs.map((job) => job.settlementBatch?.batchIndex).filter((index) => index !== undefined));
  for (let index = 0; index <= rollup.latestBatch + 2; index++) batches.add(index);
  for (const index of [...batches].sort((a, b) => a - b)) {
    try { receipts[index] = await get(`/api/receipts/${index}`); } catch { /* rejected or not anchored: no receipt */ }
  }
  if (!jobs.length || !jobs.some((job) => job.verdict)) throw new Error("snapshot has no judged job: refusing to write it");
  const snapshot = { takenAt: new Date().toISOString(), source: `qorechain-diana · rollup ${rollupId}`, providers, jobs, rollup, receipts };
  writeFileSync(new URL("apps/web/public/snapshot.json", root), JSON.stringify(snapshot, null, 2) + "\n");
  console.log(`snapshot: ${providers.length} providers, ${jobs.length} jobs, receipts for batches ${Object.keys(receipts).join(", ") || "none"}`);
} finally {
  api.kill();
}
