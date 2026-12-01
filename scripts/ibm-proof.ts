// Ties the published IBM run (docs/diana/ibm-kingston-run.json) to what is signed on qorechain-diana.
// Read-only, no key: anyone can run it.
//   node scripts/ibm-proof.ts [run.json] [jobId]
// It checks that the job on chain used exactly these circuits' traps and these counts:
//   1. the lab's trap commitment (posted BEFORE the job) = SHA3 of the published traps;
//   2. the provider's signed result root = the Merkle root of the published counts,
//      and the signature verifies against the provider's registered ML-DSA-87 key;
//   3. the watchtower's verdict (ML-DSA-87, the published watchtower key) scores exactly the
//      published trap counts, and its reveal carries the same counts.
// What it cannot prove: that IBM produced the counts (IBM does not sign results). For that, see
// the IBM metadata in the file and the job page on IBM Quantum Platform (screenshot in docs/).
import { readFileSync } from "node:fs";
import { DianaChain, loadAccount, readPosts, verifyDsa, verifyVerdict } from "../packages/chain/src/index.ts";
import { countsLeaf, resultMessage, resultRoot, trapCommitment } from "../packages/verdict/src/index.ts";
import type { Counts, JobOpenPost, JobResultPost, JobRevealPost, JobVerdictPost, ProviderRegisterPost, TrapSecret } from "../packages/types/src/index.ts";

const root = new URL("../", import.meta.url);
const file = process.argv[2] ?? new URL("docs/diana/ibm-kingston-run.json", root).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const jobId = process.argv[3] ?? "80cb67fa9a56caf87de995258bfc7f67";
const run = JSON.parse(readFileSync(file, "utf8")) as { backend: string; ibmJobId: string; traps: TrapSecret; counts: Counts[]; ibm?: { jobId: string; backend: string; processor: string; timestamps: Record<string, string>; qpuChargeSeconds: number } };
const tower = JSON.parse(readFileSync(new URL("docs/diana/watchtower.json", root), "utf8")) as { watchtowerAddress: string; watchtowerDsaPublicKey: string };

let failed = 0;
const ok = (cond: boolean, what: string) => { console.log(`${cond ? "PASS" : "FAIL"}  ${what}`); if (!cond) failed++; };

console.log(`IBM job ${run.ibmJobId} on ${run.backend.replace(/^ibm:/, "")}${run.ibm ? ` (${run.ibm.processor}, ran ${run.ibm.timestamps?.running} -> ${run.ibm.timestamps?.finished}, ${run.ibm.qpuChargeSeconds} s of QPU)` : ""}`);
console.log(`diana job ${jobId} on rollup coherence-diana\n`);
ok(!run.ibm || (run.ibm.jobId === run.ibmJobId && `ibm:${run.ibm.backend}` === run.backend), "IBM's own metadata names the same job and backend as the run");

const chain = new DianaChain("coherence-diana", loadAccount);
const posts = await readPosts(await chain.inbox());
const mine = posts.filter((x) => "jobId" in x.post && x.post.jobId === jobId);
const one = <T>(type: string, poster?: string) => mine.find((x) => x.post.type === type && (!poster || x.poster === poster))?.post as T | undefined;
const open = mine.find((x) => x.post.type === "job.open" && x.poster === (x.post as JobOpenPost).labAddress)?.post as JobOpenPost | undefined;
const provider = posts.find((x) => x.post.type === "provider.register" && (x.post as ProviderRegisterPost).providerId === "honest-q" && x.poster === (x.post as ProviderRegisterPost).address)?.post as ProviderRegisterPost | undefined;
if (!open || !provider) throw new Error(`job ${jobId} or the honest-q registration not found on coherence-diana`);
const result = one<JobResultPost>("job.result", provider.address);
const verdict = one<JobVerdictPost>("job.verdict", tower.watchtowerAddress);
const reveal = one<JobRevealPost>("job.reveal", tower.watchtowerAddress);

ok(open.trapCommitment === trapCommitment(run.traps), "1. the trap commitment posted before the job = SHA3 of the published traps");
const rootOfFile = resultRoot(run.counts);
ok(!!result && result.resultRoot === rootOfFile, `2. the provider's signed result root = Merkle root of the published counts (${rootOfFile.slice(0, 16)}…)`);
ok(!!result && verifyDsa(result.signature, resultMessage(jobId, result.resultRoot), provider.dsaPublicKey), "   and its ML-DSA-87 signature verifies against Honest Q's registered key");
const fileHits = run.traps.indices.map((i, k) => run.counts[i][run.traps.secrets[k]] ?? 0);
ok(!!verdict && verifyVerdict(verdict, tower.watchtowerDsaPublicKey), "3. the watchtower's verdict is signed by the published watchtower key (ML-DSA-87)");
ok(!!verdict && JSON.stringify(verdict.traps.map((t) => t.hits)) === JSON.stringify(fileHits), `   it scores exactly the published trap counts: ${fileHits.join(" / ")} of 1,000 -> ${verdict?.settlement}`);
ok(!!reveal && reveal.traps.indices.every((i, k) => countsLeaf(reveal.trapCounts[k]) === countsLeaf(run.counts[i])), "   and its public reveal carries the same trap counts");

console.log(failed ? `\n${failed} check(s) failed` : "\nThe job on chain used exactly the published IBM run. That IBM produced it rests on IBM's job record (metadata above, screenshot in docs/).");
process.exitCode = failed ? 1 : 0;
