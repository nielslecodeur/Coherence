// A6. The read model served to the web (ApiRoutes), rebuilt from public chain data only:
// the rollup inbox (Coherence posts + qledger transactions) and the batches.
//
// Fails closed (audit #7): verdicts and reveals count only from the configured watchtower
// (address + ML-DSA-87 key, required); escrow money counts only when the qledger engine
// applied the transfer and it matches the job's terms:
//   funding     price, into the job's escrow, posted by the lab's address (its sender is the lab's account)
//   bond        bond, into the escrow, from the provider's registered qledger account
//   settlement  price + bond, out of the escrow, after the authorized verdict, to the provider (pay)
//               or to the lab's funding account (slash), once lab funding and bond are both in
import { decodeQledgerTx, qledgerAccountId, postedDataHash, bytesToHex, executeQledger, QledgerLedger } from "@qorechain/rdk";
import { readPosts, verifyDsa, verifyVerdict, settlementAmount, EXPLORER_TX, CHAIN_ID } from "@coherence/chain";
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
  /** Chain the qledger transactions are bound to (default qorechain-diana). */
  chainId?: string;
  entries: InboxEntry[];
  batches: BatchInfo[];
  challengeWindowSec?: number;
  /** Address of the watchtower whose verdicts count, and its ML-DSA-87 public key (hex). Required: no default trust. */
  watchtower: { address: string; dsaPublicKey: string };
  /** tx hash by `${poster}/${sha256(payload) hex}`, for backends whose entries do not carry it (diana). */
  txIndex?: Record<string, string>;
}

export const txKey = (poster: string, payload: Uint8Array) => `${poster}/${bytesToHex(postedDataHash(payload))}`;

export async function buildReadModel(input: ReadInput): Promise<ReadModel> {
  const { entries, batches } = input;
  const tower = input.watchtower;
  if (!tower || !/^qor1[02-9ac-hj-np-z]{38,}$/.test(tower.address ?? "") || !/^[0-9a-f]+$/i.test(tower.dsaPublicKey ?? "")) {
    throw new Error("read model: no valid watchtower configured (address + ML-DSA-87 public key); refusing to trust any verdict");
  }
  const ref = (e: InboxEntry): TxRef => {
    const hash = e.txHash ?? input.txIndex?.[txKey(e.poster, e.payload)] ?? "";
    return { hash, height: Number(e.height), explorerUrl: hash ? EXPLORER_TX + hash : "" };
  };
  const accepted = batches.filter((b) => !b.status.includes("reject"));
  const batchOf = (seq: bigint) => accepted.find((b) => b.inboxStart !== undefined && b.inboxEnd !== undefined && seq > BigInt(b.inboxStart) && seq <= BigInt(b.inboxEnd));

  // Coherence posts.
  const position = new Map(entries.map((e, i) => [e, i]));
  const posts = await readPosts(entries);
  const providers = new Map<string, ProviderRegisterPost>();
  interface Job { view: JobView; open: JobOpenPost; verdictPos?: number; labAccount?: string; funded: boolean; bonded: boolean }
  const jobs = new Map<string, Job>();
  for (const { post, poster, last } of posts) {
    if (post.type === "provider.register") {
      if (!providers.has(post.providerId) && post.address === poster) providers.set(post.providerId, post);
      continue;
    }
    if (post.type === "job.open") {
      if (jobs.has(post.jobId) || post.labAddress !== poster) continue;
      const { p: _p, type: _t, circuitsEnvelope: _c, ...o } = post;
      jobs.set(post.jobId, {
        open: post, funded: false, bonded: false,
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
    if (post.type === "job.verdict" && !v.verdict && v.resultRoot === post.resultRoot && poster === tower.address) {
      let ok = false;
      try { ok = verifyVerdict(post, tower.dsaPublicKey); } catch { ok = false; }
      if (!ok) continue;
      const { p: _p, type: _t, ...verdict } = post;
      v.verdict = verdict;
      v.txs.verdict = ref(last);
      j.verdictPos = position.get(last);
    }
    if (post.type === "job.reveal" && !v.reveal && v.verdict && poster === tower.address) {
      const { p: _p, type: _t, ...reveal } = post;
      v.reveal = reveal;
      v.txs.reveal = ref(last);
    }
  }

  // Escrow money: replay the inbox through the qledger engine, one entry at a time, and keep
  // only transfers it applied (the sender's nonce moved) that match the job's terms.
  const escrowOf = new Map<string, Job>();
  for (const j of jobs.values()) if (!escrowOf.has(j.open.escrowAccount)) escrowOf.set(j.open.escrowAccount, j); // first job.open claims an escrow
  const providerAccount = new Map([...providers.values()].map((p) => [p.providerId, p.qledgerAccount]));
  const env = { chainId: input.chainId ?? CHAIN_ID, rollupId: input.rollupId };
  const ledger = new QledgerLedger();
  for (const [pos, e] of entries.entries()) {
    const tx = decodeQledgerTx(e.payload);
    const fromId = tx ? qledgerAccountId(tx.publicKey, tx.scheme) : undefined;
    const before = fromId ? ledger.get(fromId).nonce : 0n;
    executeQledger(env, ledger, [e]);
    if (!tx || !tx.to || !fromId || ledger.get(fromId).nonce === before) continue; // not a transfer, or refused by the engine
    const from = bytesToHex(fromId);
    const to = bytesToHex(tx.to);
    const into = escrowOf.get(to);
    if (into && from !== to) {
      const { open } = into;
      if (!into.funded && e.poster === open.labAddress && tx.amount === BigInt(open.priceUqor)) {
        into.funded = true;
        into.labAccount = from;
      } else if (!into.bonded && from === providerAccount.get(open.providerId) && tx.amount === BigInt(open.bondUqor)) {
        into.bonded = true;
      }
    }
    const out = escrowOf.get(from);
    const v = out?.view;
    if (!out || !v || v.txs.settlement || !out.funded || !out.bonded || !v.verdict || out.verdictPos === undefined || pos <= out.verdictPos) continue;
    const recipient = v.verdict.settlement === "pay" ? providerAccount.get(out.open.providerId) : out.labAccount;
    if (to !== recipient || tx.amount !== settlementAmount(out.open.priceUqor, out.open.bondUqor)) continue;
    v.txs.settlement = ref(e);
    const b = batchOf(e.sequence);
    if (b) v.settlementBatch = { rollupId: input.rollupId, batchIndex: b.batchIndex, status: b.status };
  }

  // Status: the furthest step reached. Nothing moves past "open" until both the lab's
  // payment and the provider's bond are in escrow.
  for (const { view: v, funded, bonded } of jobs.values()) {
    if (!funded || !bonded) { v.status = "open"; continue; }
    let s: JobStatus = "running";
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
