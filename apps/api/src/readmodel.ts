// A6. The read model served to the web (ApiRoutes), rebuilt from public chain data only:
// the rollup inbox (Coherence posts + qledger transactions) and the batches.
import { decodeQledgerTx, qledgerAccountId, postedDataHash, bytesToHex } from "@qorechain/rdk";
import { readPosts, verifyDsa, verifyVerdict, EXPLORER_TX } from "@coherence/chain";
import type { BatchInfo, InboxEntry } from "@coherence/chain";
import { resultMessage } from "@coherence/verdict";
import type { JobOpenPost, JobStatus, JobView, ProviderRegisterPost, ProviderView, TxRef } from "@coherence/types";

export interface ReadModel {
  providers: ProviderView[];
  jobs: JobView[];
  rollup: { rollupId: string; latestBatch: number; challengeWindowSec: number };
}

export interface ReadInput {
  rollupId: string;
  entries: InboxEntry[];
  batches: BatchInfo[];
  challengeWindowSec?: number;
  /** Address of the watchtower whose verdicts count, and its ML-DSA-87 public key (hex). Unset: first verdict wins. */
  watchtower?: { address: string; dsaPublicKey: string };
  /** tx hash by `${poster}/${sha256(payload) hex}`, for backends whose entries do not carry it (diana). */
  txIndex?: Record<string, string>;
}

export const txKey = (poster: string, payload: Uint8Array) => `${poster}/${bytesToHex(postedDataHash(payload))}`;

export async function buildReadModel(input: ReadInput): Promise<ReadModel> {
  const { entries, batches } = input;
  const ref = (e: InboxEntry): TxRef => {
    const hash = e.txHash ?? input.txIndex?.[txKey(e.poster, e.payload)] ?? "";
    return { hash, height: Number(e.height), explorerUrl: hash ? EXPLORER_TX + hash : "" };
  };
  const accepted = batches.filter((b) => !b.status.includes("reject"));
  const batchOf = (seq: bigint) => accepted.find((b) => b.inboxStart !== undefined && b.inboxEnd !== undefined && seq > BigInt(b.inboxStart) && seq <= BigInt(b.inboxEnd));

  // Coherence posts.
  const posts = await readPosts(entries);
  const providers = new Map<string, ProviderRegisterPost>();
  const jobs = new Map<string, { view: JobView; open: JobOpenPost }>();
  for (const { post, poster, last } of posts) {
    if (post.type === "provider.register") {
      if (!providers.has(post.providerId) && post.address === poster) providers.set(post.providerId, post);
      continue;
    }
    if (post.type === "job.open") {
      if (jobs.has(post.jobId) || post.labAddress !== poster) continue;
      const { p: _p, type: _t, circuitsEnvelope: _c, ...o } = post;
      jobs.set(post.jobId, {
        open: post,
        view: { jobId: o.jobId, providerId: o.providerId, labAddress: o.labAddress, status: "open", priceUqor: o.priceUqor, bondUqor: o.bondUqor, params: o.params, trapCommitment: o.trapCommitment, txs: { open: ref(last) } },
      });
      continue;
    }
    const j = jobs.get(post.jobId);
    if (!j) continue;
    const v = j.view;
    const prov = providers.get(j.open.providerId);
    if (post.type === "job.traps" && !v.txs.traps && poster === j.open.labAddress) v.txs.traps = ref(last);
    if (post.type === "job.result" && !v.resultRoot && prov && poster === prov.address && verifyDsa(post.signature, resultMessage(post.jobId, post.resultRoot), prov.dsaPublicKey)) {
      v.resultRoot = post.resultRoot;
      v.txs.result = ref(last);
    }
    if (post.type === "job.verdict" && !v.verdict && v.resultRoot === post.resultRoot) {
      const w = input.watchtower;
      if (w && (poster !== w.address || !verifyVerdict(post, w.dsaPublicKey))) continue;
      const { p: _p, type: _t, ...verdict } = post;
      v.verdict = verdict;
      v.txs.verdict = ref(last);
    }
    if (post.type === "job.reveal" && !v.reveal && v.verdict && (!input.watchtower || poster === input.watchtower.address)) {
      const { p: _p, type: _t, ...reveal } = post;
      v.reveal = reveal;
      v.txs.reveal = ref(last);
    }
  }

  // Escrow money, from the qledger transactions.
  const escrowOf = new Map<string, JobView>();
  for (const { view, open } of jobs.values()) escrowOf.set(open.escrowAccount, view);
  const providerByAccount = new Map([...providers.values()].map((p) => [p.qledgerAccount, p.providerId]));
  for (const e of entries) {
    const tx = decodeQledgerTx(e.payload);
    if (!tx || !tx.to) continue;
    const from = bytesToHex(qledgerAccountId(tx.publicKey, tx.scheme));
    const to = bytesToHex(tx.to);
    const into = escrowOf.get(to);
    if (into && providerByAccount.get(from) === into.providerId && into.status === "open") into.status = "running";
    const out = escrowOf.get(from);
    if (out && !out.txs.settlement) {
      out.txs.settlement = ref(e);
      const b = batchOf(e.sequence);
      if (b) out.settlementBatch = { rollupId: input.rollupId, batchIndex: b.batchIndex, status: b.status };
    }
  }

  // Status: the furthest step reached.
  for (const { view: v } of jobs.values()) {
    let s: JobStatus = v.status;
    if (v.resultRoot) s = "answered";
    if (v.verdict) s = "verified";
    if (v.settlementBatch) s = v.settlementBatch.status.includes("final") ? "final" : "settled";
    v.status = s; // `backend` stays unset: it is inside the sealed results, not public
  }

  const jobList = [...jobs.values()].map((x) => x.view);
  const providerViews: ProviderView[] = [...providers.values()].map((p) => ({
    providerId: p.providerId, name: p.name, address: p.address, priceUqor: p.priceUqor, bondUqor: p.bondUqor,
    jobsPassed: jobList.filter((j) => j.providerId === p.providerId && j.verdict?.settlement === "pay").length,
    jobsSlashed: jobList.filter((j) => j.providerId === p.providerId && j.verdict?.settlement === "slash").length,
  }));
  return {
    providers: providerViews,
    jobs: jobList,
    rollup: { rollupId: input.rollupId, latestBatch: batches.reduce((m, b) => Math.max(m, b.batchIndex), -1), challengeWindowSec: input.challengeWindowSec ?? 3600 },
  };
}
