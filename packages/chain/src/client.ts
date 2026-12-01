// One chain interface, two backends (team-rules §4): QORE_MODE=mock | diana.
// - mock: an in-memory based qledger-v1 rollup. Same engine as the chain
//   (executeQledger, inbox accumulator, fraud check), messages built by the RDK
//   through RdkTxClient + MockTxClient. No node, no funds.
// - diana: the QoreChain testnet through @qorechain/rdk, as in Workshop 4.
import {
  createRdkClient, RestClient, RdkTxClient, MockTxClient, QledgerLedger, EMPTY_INBOX_ACC,
  signerFromEnv, pqcKeypairFromEnv, planQledgerBatch, fetchQledgerEntries, executeQledger,
  qledgerAccumulate, inboxRangeHash, encodeQledgerDeposit, checkQledgerFraud, qledgerWithdrawalProof,
  qledgerWithdrawalsRoot, buildSettlementReceipt, verifySettlementReceipt, decodeRdkTxError, bytesToHex, hexToBytes,
} from "@qorechain/rdk";
import type { QledgerEntry, QledgerWithdrawal, QledgerClaim } from "@qorechain/rdk";
import { sha3_256 } from "@noble/hashes/sha3.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";

export const CHAIN_ID = "qorechain-diana";
export const EXPLORER_TX = "https://dashboard.qorechain.io/explorer/tx/";

export interface TxRef {
  hash: string;
  height: number;
  explorerUrl: string;
}

export interface InboxEntry extends QledgerEntry {
  /** 1-based inbox sequence. */
  sequence: bigint;
  /** The transaction that posted it, when the backend knows it (mock always; diana through a local index). */
  txHash?: string;
}

export interface BatchInfo {
  batchIndex: number;
  status: string; // "submitted" | "finalized" | "challenged" | "rejected" (chain wording kept)
  stateRoot: string;
  withdrawalsRoot: string;
  submittedAt: number;
  /** Based rollups: the batch consumed inbox posts inboxStart+1 .. inboxEnd. */
  inboxStart?: number;
  inboxEnd?: number;
}

/** A signing account on QoreChain (L1). */
export interface Account {
  name: string;
  address: string;
}

export interface BatchSubmission {
  tx: TxRef;
  batchIndex: number;
  /** State after the batch: the parent of the next one (keep it). */
  ledger: QledgerLedger;
  withdrawals: QledgerWithdrawal[];
  /** What the batch published, and the inbox accumulator before it (for a fraud proof). */
  claim: QledgerClaim;
  accFrom: Uint8Array;
  entries: QledgerEntry[];
  tampered: boolean;
}

export interface Chain {
  readonly mode: "mock" | "diana";
  readonly chainId: string;
  rollupId: string;
  account(name: string): Promise<Account>;
  createRollup(op: Account): Promise<TxRef>;
  bond(op: Account, amount?: bigint): Promise<TxRef>;
  deposit(from: Account, l2Account: Uint8Array, amount: bigint): Promise<TxRef>;
  post(from: Account, data: Uint8Array): Promise<TxRef>;
  inbox(): Promise<InboxEntry[]>;
  /** Plan the next batch from `parent` and submit it. `tamper` flips one bit of the state root (demo fraud). */
  submitBatch(op: Account, parent: QledgerLedger, opts?: { tamper?: boolean }): Promise<BatchSubmission>;
  batches(): Promise<BatchInfo[]>;
  withdraw(from: Account, batchIndex: number, withdrawals: QledgerWithdrawal[], i: number): Promise<TxRef>;
  challenge(from: Account, batchIndex: number, proof: Uint8Array): Promise<TxRef>;
  receipt(batchIndex: number): Promise<{ receipt: unknown; valid: boolean; checks: Record<string, boolean> }>;
  /** Re-verify a receipt (possibly altered) against the chain. */
  verifyReceipt(receipt: unknown): Promise<{ valid: boolean; checks: Record<string, boolean> }>;
  balance(address: string): Promise<bigint>;
  /** Publish an ML-KEM-1024 encapsulation key in the chain's KEM registry (x/pqc). */
  registerKem(from: Account, publicKey: Uint8Array): Promise<TxRef>;
  /** The ML-KEM-1024 key an address published, hex, or undefined. */
  kemKey(address: string): Promise<string | undefined>;
}

export function chainMode(env: Record<string, string | undefined> = process.env): "mock" | "diana" {
  const m = (env.QORE_MODE ?? "mock").toLowerCase();
  if (m !== "mock" && m !== "diana") throw new Error(`QORE_MODE must be mock or diana, got ${m}`);
  return m;
}

const sameBatchStatus = (s: string) => s.toLowerCase().replace("batch_status_", "");

// ---------------------------------------------------------------------------
// mock
// ---------------------------------------------------------------------------

interface MockBatch extends BatchInfo {
  claim: QledgerClaim;
  withdrawals: QledgerWithdrawal[];
  submitter: string;
  submittedTime: number;
}

export class MockChain implements Chain {
  readonly mode = "mock" as const;
  readonly chainId = CHAIN_ID;
  rollupId: string;
  /** Every message the RDK built, per signer (RdkTxClient over MockTxClient). */
  readonly txBackend = new MockTxClient();
  private height = 1_000;
  private entries: InboxEntry[] = [];
  private accs: Uint8Array[] = [EMPTY_INBOX_ACC]; // accs[n] = accumulator after post n
  private consumed = 0n;
  private batchList: MockBatch[] = [];
  private paid = new Set<string>();
  private l1 = new Map<string, bigint>();
  private bonds = new Map<string, bigint>();
  private created = false;
  /** Seconds; 0 finalizes a batch at once. */
  challengeWindowSec: number;
  now = () => Math.floor(Date.now() / 1000);

  constructor(opts: { rollupId?: string; challengeWindowSec?: number } = {}) {
    this.rollupId = opts.rollupId ?? "coherence-mock";
    this.challengeWindowSec = opts.challengeWindowSec ?? 0;
  }

  private tx(label: string): TxRef {
    this.height += 1;
    const hash = "mock-" + bytesToHex(sha3_256(utf8ToBytes(`${this.rollupId}/${this.height}/${label}`))).slice(0, 32);
    return { hash, height: this.height, explorerUrl: EXPLORER_TX + hash };
  }

  private client(a: Account) {
    return RdkTxClient.fromClient(this.txBackend, a.address);
  }

  async account(name: string): Promise<Account> {
    const address = (await import("@qorechain/rdk")).hexToBech32(bytesToHex(sha3_256(utf8ToBytes(`mock/${name}`))).slice(0, 40), "qor");
    if (!this.l1.has(address)) this.l1.set(address, 100_000_000_000n);
    return { name, address };
  }

  async createRollup(op: Account): Promise<TxRef> {
    await this.client(op).createRollup({ rollupId: this.rollupId, profile: "nft", vmType: "native", stakeAmount: "10000000000", executionVm: "qledger-v1", sequencing: "based" } as never);
    this.created = true;
    return this.tx("createRollup");
  }

  async bond(op: Account, amount = 1_000_000_000n): Promise<TxRef> {
    this.need();
    await this.client(op).bondRollupSubmitter({ rollupId: this.rollupId, amount });
    this.bonds.set(op.address, (this.bonds.get(op.address) ?? 0n) + amount);
    this.debit(op.address, amount);
    return this.tx("bond");
  }

  private need() {
    if (!this.created) throw new Error(`rollup ${this.rollupId} does not exist (createRollup first)`);
  }

  private debit(address: string, amount: bigint) {
    const b = this.l1.get(address) ?? 0n;
    if (b < amount) throw new Error(`insufficient funds on ${address}`);
    this.l1.set(address, b - amount);
  }

  private append(poster: string, payload: Uint8Array): TxRef {
    const t = this.tx(`post/${this.entries.length}`);
    const sequence = BigInt(this.entries.length + 1);
    const e: InboxEntry = { sequence, height: t.height, poster, payload, txHash: t.hash };
    const acc = qledgerAccumulate({ chainId: this.chainId, rollupId: this.rollupId, from: sequence - 1n, accFrom: this.accs[this.accs.length - 1], entries: [e] });
    this.entries.push(e);
    this.accs.push(acc);
    return t;
  }

  async deposit(from: Account, l2Account: Uint8Array, amount: bigint): Promise<TxRef> {
    this.need();
    if (amount < 1_000_000n) throw new Error("a deposit is at least 1 QOR");
    await this.client(from).depositToRollup({ rollupId: this.rollupId, account: l2Account, amount });
    this.debit(from.address, amount);
    return this.append(`deposit:${from.address}`, encodeQledgerDeposit(l2Account, amount));
  }

  async post(from: Account, data: Uint8Array): Promise<TxRef> {
    this.need();
    if (data.length > 6 * 1024) throw new Error(`post of ${data.length} bytes, a qledger-v1 inbox entry is at most 6144`);
    await this.client(from).postRollupData({ rollupId: this.rollupId, data });
    return this.append(from.address, data);
  }

  async inbox(): Promise<InboxEntry[]> {
    return this.entries.slice();
  }

  async submitBatch(op: Account, parent: QledgerLedger, opts: { tamper?: boolean } = {}): Promise<BatchSubmission> {
    this.need();
    if ((this.bonds.get(op.address) ?? 0n) <= 0n) throw new Error("submitter has no bond");
    const from = this.consumed;
    const to = BigInt(Math.min(this.entries.length, Number(from) + 64));
    if (to === from) throw new Error("nothing to consume");
    const entries = this.entries.slice(Number(from), Number(to));
    const ledger = parent.clone();
    const prevStateRoot = parent.root();
    const result = executeQledger({ chainId: this.chainId, rollupId: this.rollupId }, ledger, entries);
    const stateRoot = result.stateRoot.slice();
    if (opts.tamper) stateRoot[31] ^= 1;
    const accFrom = this.accs[Number(from)];
    const dataHash = inboxRangeHash({ chainId: this.chainId, rollupId: this.rollupId, from, to, accFrom, accTo: this.accs[Number(to)] });
    const claim: QledgerClaim = { inboxStart: from, inboxEnd: to, dataHash, prevStateRoot, stateRoot, withdrawalsRoot: result.withdrawalsRoot };
    const batchIndex = this.batchList.length;
    await this.client(op).submitBatch({ rollupId: this.rollupId, batchIndex, prevStateRoot, stateRoot, txCount: BigInt(entries.length), dataHash, withdrawalsRoot: result.withdrawalsRoot, inboxEnd: to } as never);
    const t = this.tx(`batch/${batchIndex}`);
    this.batchList.push({
      batchIndex, status: "submitted", stateRoot: bytesToHex(stateRoot), withdrawalsRoot: bytesToHex(result.withdrawalsRoot),
      submittedAt: t.height, inboxStart: Number(from), inboxEnd: Number(to), claim, withdrawals: result.withdrawals, submitter: op.address, submittedTime: this.now(),
    });
    this.consumed = to;
    return { tx: t, batchIndex, ledger, withdrawals: result.withdrawals, claim, accFrom, entries, tampered: !!opts.tamper };
  }

  private status(b: MockBatch): string {
    if (b.status === "rejected") return b.status;
    return this.now() >= b.submittedTime + this.challengeWindowSec ? "finalized" : "submitted";
  }

  async batches(): Promise<BatchInfo[]> {
    return this.batchList.map(({ claim: _c, withdrawals: _w, submitter: _s, submittedTime: _t, ...b }) => ({ ...b, status: this.status(this.batchList[b.batchIndex]) }));
  }

  async withdraw(from: Account, batchIndex: number, withdrawals: QledgerWithdrawal[], i: number): Promise<TxRef> {
    const b = this.batchList[batchIndex];
    if (!b) throw new Error(`no batch ${batchIndex}`);
    if (this.status(b) !== "finalized") throw new Error(`batch ${batchIndex} is ${this.status(b)}: withdrawals are paid only after the challenge window`);
    const w = withdrawals[i];
    const proof = qledgerWithdrawalProof(this.chainId, this.rollupId, withdrawals, i);
    if (bytesToHex(qledgerWithdrawalsRoot(this.chainId, this.rollupId, withdrawals)) !== b.withdrawalsRoot) throw new Error("withdrawal proof does not match the batch's withdrawals root");
    const key = `${batchIndex}/${w.index}`;
    if (this.paid.has(key)) throw new Error(`withdrawal ${w.index} already executed`);
    await this.client(from).executeWithdrawal({ rollupId: this.rollupId, batchIndex, withdrawalIndex: w.index, recipient: w.recipient, denom: "uqor", amount: w.amount, proof } as never);
    this.paid.add(key);
    this.l1.set(w.recipient, (this.l1.get(w.recipient) ?? 0n) + w.amount);
    return this.tx(`withdraw/${key}`);
  }

  async challenge(from: Account, batchIndex: number, proof: Uint8Array): Promise<TxRef> {
    const b = this.batchList[batchIndex];
    if (!b) throw new Error(`no batch ${batchIndex}`);
    if (this.status(b) !== "submitted") throw new Error(`batch ${batchIndex} is ${this.status(b)}: nothing to challenge`);
    const fraud = checkQledgerFraud({ chainId: this.chainId, rollupId: this.rollupId }, b.claim, proof); // throws on a malformed proof
    if (!fraud) throw new Error("challenge refused: the batch re-executes to the roots it published");
    await this.client(from).challengeBatch({ rollupId: this.rollupId, batchIndex, proof } as never);
    b.status = "rejected";
    const bond = this.bonds.get(b.submitter) ?? 0n;
    this.bonds.set(b.submitter, 0n);
    this.l1.set(from.address, (this.l1.get(from.address) ?? 0n) + bond / 2n); // half burned, half to the challenger
    // A rejected batch gives its inbox range back.
    this.consumed = BigInt(b.claim.inboxStart);
    return this.tx(`challenge/${batchIndex}`);
  }

  async receipt(batchIndex: number) {
    const b = this.batchList[batchIndex];
    if (!b) throw new Error(`no batch ${batchIndex}`);
    return { receipt: { mock: true, rollupId: this.rollupId, batchIndex, stateRoot: b.stateRoot }, valid: true, checks: { mock: true } };
  }

  async verifyReceipt(receipt: unknown) {
    const r = receipt as { rollupId?: string; batchIndex?: number; stateRoot?: string };
    const b = r.rollupId === this.rollupId && typeof r.batchIndex === "number" ? this.batchList[r.batchIndex] : undefined;
    const valid = !!b && b.stateRoot === r.stateRoot;
    return { valid, checks: { mock: true, stateRoot: valid } };
  }

  async balance(address: string): Promise<bigint> {
    return this.l1.get(address) ?? 0n;
  }

  private kems = new Map<string, string>();

  async registerKem(from: Account, publicKey: Uint8Array): Promise<TxRef> {
    if (publicKey.length !== 1568) throw new Error("an ML-KEM-1024 encapsulation key is 1568 bytes");
    await this.client(from).registerKemKey({ publicKey });
    this.kems.set(from.address, bytesToHex(publicKey));
    return this.tx(`kem/${from.address}`);
  }

  async kemKey(address: string): Promise<string | undefined> {
    return this.kems.get(address);
  }

  async bondOf(address: string): Promise<bigint> {
    return this.bonds.get(address) ?? 0n;
  }
}

// ---------------------------------------------------------------------------
// diana (QoreChain testnet)
// ---------------------------------------------------------------------------

export interface AccountFile {
  address: string;
  mnemonic: string;
}

type DianaAccount = Account & { tx: RdkTxClient };

export class DianaChain implements Chain {
  readonly mode = "diana" as const;
  readonly chainId = CHAIN_ID;
  readonly rdk = createRdkClient({ network: "testnet" });
  readonly rest: RestClient;
  private clients = new Map<string, DianaAccount>();

  rollupId: string;
  private loadAccount: (name: string) => AccountFile;

  constructor(rollupId: string, loadAccount: (name: string) => AccountFile) {
    this.rollupId = rollupId;
    this.loadAccount = loadAccount;
    this.rest = new RestClient(this.rdk.network.endpoints.rest);
  }

  async account(name: string): Promise<DianaAccount> {
    const hit = this.clients.get(name);
    if (hit) return hit;
    const file = this.loadAccount(name);
    const env = { QORE_MNEMONIC: file.mnemonic };
    const signer = await signerFromEnv(env);
    if (!signer) throw new Error(`account ${name}: no mnemonic`);
    const [a] = await signer.getAccounts();
    const pqc = await pqcKeypairFromEnv(this.rdk, a.address, env);
    const tx = await this.rdk.connectTx(signer, { gasPrice: "0.15uqor", pqcKeypair: pqc?.keypair, includePqcPublicKey: pqc?.includePqcPublicKey });
    const acct = { name, address: a.address, tx };
    this.clients.set(name, acct);
    return acct;
  }

  private ref(res: { code: number; codespace?: string; rawLog?: string; height: number; transactionHash: string }, what: string): TxRef {
    if (res.code !== 0) {
      const d = decodeRdkTxError({ code: res.code, codespace: res.codespace ?? "", rawLog: res.rawLog });
      throw new Error(`${what} refused: ${d.message} | ${res.rawLog ?? ""}`);
    }
    return { hash: res.transactionHash, height: res.height, explorerUrl: EXPLORER_TX + res.transactionHash };
  }

  private async as(a: Account): Promise<RdkTxClient> {
    return (a as DianaAccount).tx ?? (await this.account(a.name)).tx;
  }

  async createRollup(op: Account): Promise<TxRef> {
    const params = await this.rest.getParams();
    const res = await (await this.as(op)).createRollup({ rollupId: this.rollupId, profile: "nft", vmType: "native", stakeAmount: params.minStakeForRollup, executionVm: "qledger-v1", sequencing: "based" } as never, { fee: "auto" });
    return this.ref(res, "createRollup");
  }

  async bond(op: Account, amount?: bigint): Promise<TxRef> {
    const params = await this.rest.getParams();
    const res = await (await this.as(op)).bondRollupSubmitter({ rollupId: this.rollupId, amount: amount ?? params.minSubmitterBond ?? "1000000000" }, { fee: "auto" });
    return this.ref(res, "bondRollupSubmitter");
  }

  async deposit(from: Account, l2Account: Uint8Array, amount: bigint): Promise<TxRef> {
    return this.ref(await (await this.as(from)).depositToRollup({ rollupId: this.rollupId, account: l2Account, amount }, { fee: "auto" }), "depositToRollup");
  }

  async post(from: Account, data: Uint8Array): Promise<TxRef> {
    return this.ref(await (await this.as(from)).postRollupData({ rollupId: this.rollupId, data }, { fee: "auto" }), "postRollupData");
  }

  async inbox(): Promise<InboxEntry[]> {
    const head = BigInt((await this.rest.getInbox(this.rollupId)).headSequence);
    if (head === 0n) return [];
    // A post included a moment ago may not be in the node's tx index yet: the RDK then fails the
    // accumulator check. Retry a few blocks before giving up.
    for (let attempt = 1; ; attempt++) {
      try {
        const entries = await fetchQledgerEntries(this.rest, { chainId: this.chainId, rollupId: this.rollupId, from: 0n, to: head, accFrom: EMPTY_INBOX_ACC });
        if (BigInt(entries.length) !== head) throw new Error(`read ${entries.length} of ${head} inbox entries`);
        return entries.map((e, i) => ({ ...e, sequence: BigInt(i + 1) }));
      } catch (e) {
        if (attempt >= 6) throw e;
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
  }

  async submitBatch(op: Account, parent: QledgerLedger, opts: { tamper?: boolean } = {}): Promise<BatchSubmission> {
    const tx = await this.as(op);
    const inbox = await this.rest.getInbox(this.rollupId);
    const accFrom = hexToBytes(inbox.consumedAcc.replace(/^0x/, ""));
    const plan = await planQledgerBatch(this.rest, { chainId: this.chainId, rollupId: this.rollupId, submitter: tx.address, ledger: parent.clone() });
    const stateRoot = plan.input.stateRoot.slice();
    if (opts.tamper) stateRoot[31] ^= 1;
    const res = await tx.submitBatch({ ...plan.input, stateRoot } as never, { fee: "auto", ...(opts.tamper ? { anchor: "off" } : {}) } as never);
    const claim: QledgerClaim = {
      inboxStart: BigInt(inbox.consumedSequence), inboxEnd: plan.input.inboxEnd, dataHash: plan.input.dataHash,
      prevStateRoot: plan.input.prevStateRoot, stateRoot, withdrawalsRoot: plan.input.withdrawalsRoot,
    };
    return {
      tx: this.ref(res, `submitBatch ${plan.input.batchIndex}`), batchIndex: Number(plan.input.batchIndex), ledger: plan.ledger,
      withdrawals: plan.result.withdrawals, claim, accFrom, entries: plan.entries, tampered: !!opts.tamper,
    };
  }

  async batches(): Promise<BatchInfo[]> {
    const list = await this.rest.listBatches(this.rollupId);
    return list.map((b) => ({
      batchIndex: b.batchIndex, status: sameBatchStatus(b.status), stateRoot: b.stateRoot, withdrawalsRoot: b.withdrawalsRoot,
      submittedAt: b.submittedAt,
      inboxStart: (b as { inboxStart?: number }).inboxStart, inboxEnd: (b as { inboxEnd?: number }).inboxEnd,
    }));
  }

  async withdraw(from: Account, batchIndex: number, withdrawals: QledgerWithdrawal[], i: number): Promise<TxRef> {
    const w = withdrawals[i];
    const proof = qledgerWithdrawalProof(this.chainId, this.rollupId, withdrawals, i);
    const res = await (await this.as(from)).executeWithdrawal({ rollupId: this.rollupId, batchIndex, withdrawalIndex: w.index, recipient: w.recipient, denom: "uqor", amount: w.amount, proof }, { fee: "auto" });
    return this.ref(res, `withdrawal ${w.index}`);
  }

  async challenge(from: Account, batchIndex: number, proof: Uint8Array): Promise<TxRef> {
    return this.ref(await (await this.as(from)).challengeBatch({ rollupId: this.rollupId, batchIndex: BigInt(batchIndex), proof }, { fee: "auto" }), `challengeBatch ${batchIndex}`);
  }

  async receipt(batchIndex: number) {
    const receipt = await buildSettlementReceipt(this.rdk, this.rollupId, batchIndex);
    const v = await verifySettlementReceipt(receipt, { client: this.rdk });
    return { receipt, valid: v.valid, checks: v.checks as unknown as Record<string, boolean> };
  }

  async verifyReceipt(receipt: unknown) {
    const v = await verifySettlementReceipt(receipt as Parameters<typeof verifySettlementReceipt>[0], { client: this.rdk });
    return { valid: v.valid, checks: v.checks as unknown as Record<string, boolean> };
  }

  async balance(address: string): Promise<bigint> {
    return BigInt(await this.rest.getBalance(address));
  }

  async registerKem(from: Account, publicKey: Uint8Array): Promise<TxRef> {
    return this.ref(await (await this.as(from)).registerKemKey({ publicKey }, { fee: "auto" }), "registerKemKey");
  }

  async kemKey(address: string): Promise<string | undefined> {
    return (await this.rest.getKemKey(address))?.publicKey;
  }
}

/** Replay every batch-consumed entry from an empty ledger: the state a submitter or a reader rebuilds. */
export function replay(chain: Pick<Chain, "chainId" | "rollupId">, entries: QledgerEntry[]): QledgerLedger {
  const ledger = new QledgerLedger();
  executeQledger({ chainId: chain.chainId, rollupId: chain.rollupId }, ledger, entries);
  return ledger;
}
