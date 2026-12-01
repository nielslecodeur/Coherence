// VerdictRegistry on the qorechain-diana EVM (chain id 9800). Testnet only.
//   node packages/registry/scripts/registry.ts account     create / show the deployer (keys in state/, git-ignored)
//   node packages/registry/scripts/registry.ts register    register its ML-DSA-87 key (once)
//   node packages/registry/scripts/registry.ts window      open an EVM window (hybrid-signed): EVM txs need one
//   node packages/registry/scripts/registry.ts deploy      deploy, bound to the watchtower's public key
//   node packages/registry/scripts/registry.ts record      record every verdict of rollup coherence-diana
//   node packages/registry/scripts/registry.ts attack      simulate (no tx) a forged "Lazy Q paid" verdict: refused
//   node packages/registry/scripts/registry.ts status      deployer, window, contract and recorded verdicts
import { readFileSync } from "node:fs";
import { StargateClient } from "@cosmjs/stargate";
import { createPublicClient, createWalletClient, defineChain, http, BaseError, ContractFunctionRevertedError } from "viem";
import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  EthNativeSigner, buildRegisterPqcKeyMsg, deriveUnifiedAccount, fetchPqcStatus, generateMnemonic, getNetwork,
  openEvmWindowMsg, signProofOfPossession,
} from "@qorechain/sdk";
import type { UnifiedAccount } from "@qorechain/sdk";
import { evmWindowCost, evmWindowStatus } from "@qorechain/evm";
import { DianaChain, loadAccount, saveAccount, loadState, saveState, readPosts, EXPLORER_TX } from "@coherence/chain";
import type { JobVerdictPost } from "@coherence/types";
import { VERDICT_REGISTRY_ABI as abi, VERDICT_REGISTRY_BYTECODE, toContractVerdict, watchtowerKeyHash } from "../src/index.ts";
import { appendProof } from "../../../apps/api/src/proof.ts";

const ROLLUP = process.env.QORE_ROLLUP_ID ?? "coherence-diana";
const net = getNetwork("testnet");
const REST = net.endpoints.rest;
const diana = defineChain({ id: 9800, name: "QoreChain Testnet", nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 }, rpcUrls: { default: { http: ["https://evm-testnet.qore.host"] } } });
const pub = createPublicClient({ chain: diana, transport: http() });
const EVM_TX = (h: string) => `https://dashboard.qorechain.io/explorer/tx/${h}`;
const tower = JSON.parse(readFileSync(new URL("../../../docs/diana/watchtower.json", import.meta.url), "utf8")) as { watchtowerAddress: string; watchtowerDsaPublicKey: string };
const towerPk = `0x${tower.watchtowerDsaPublicKey}` as Hex;
const stateKey = `registry-${ROLLUP}`;
const saved = () => loadState<{ address?: Hex; deployTx?: string; recorded?: Record<string, string> }>(stateKey, {});

async function deployer(): Promise<UnifiedAccount> {
  let file: { mnemonic: string };
  try { file = loadAccount("registry-deployer"); } catch {
    const mnemonic = generateMnemonic(256);
    const a = await deriveUnifiedAccount(mnemonic, 0);
    saveAccount("registry-deployer", { address: a.cosmos, mnemonic } as never);
    file = { mnemonic };
  }
  return deriveUnifiedAccount(file.mnemonic, 0);
}

async function broadcast(acc: UnifiedAccount, mode: "hybrid" | "classical", messages: Parameters<EthNativeSigner["sign"]>[0]["messages"]): Promise<{ hash: string; height: number }> {
  const res = await fetch(`${REST}/cosmos/auth/v1beta1/accounts/${acc.cosmos}`);
  if (!res.ok) throw new Error(`${acc.cosmos} does not exist on chain yet: fund it first (node scripts/fund.mjs operator ${acc.cosmos} 20)`);
  const body = (await res.json()) as { account?: Record<string, unknown> };
  const a = (body.account?.base_account ?? body.account ?? {}) as Record<string, string>;
  const signer = new EthNativeSigner(acc, { signMode: mode, rest: REST });
  const transport = await StargateClient.connect(net.endpoints.rpc);
  try {
    const r = await signer.signAndBroadcast(transport, {
      chainId: net.chainId, accountNumber: BigInt(a.account_number ?? "0"), sequence: BigInt(a.sequence ?? "0"),
      fee: { amount: [{ denom: "uqor", amount: "100000" }], gas: "800000" }, messages,
    });
    if ((r as { code?: number }).code) throw new Error(`refused: ${JSON.stringify(r).slice(0, 300)}`);
    return { hash: r.transactionHash, height: Number((r as { height?: number }).height ?? 0) };
  } finally {
    transport.disconnect();
  }
}

function why(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) return `${r.data?.errorName ?? r.reason}${r.data?.args?.length ? `(${r.data.args.join(",")})` : ""}`;
    return e.shortMessage;
  }
  return String(e);
}

async function verdicts(): Promise<JobVerdictPost[]> {
  const chain = new DianaChain(ROLLUP, loadAccount);
  const out: JobVerdictPost[] = [];
  for (const { post, poster } of await readPosts(await chain.inbox())) {
    if (post.type === "job.verdict" && poster === tower.watchtowerAddress) out.push(post);
  }
  return out;
}

const cmds: Record<string, () => Promise<void>> = {
  async account() {
    const a = await deployer();
    console.log(`deployer  ${a.evm}  (${a.cosmos})`);
    console.log(`balance   ${Number(await pub.getBalance({ address: a.evm as Hex })) / 1e18} QOR`);
  },
  async register() {
    const a = await deployer();
    if ((await fetchPqcStatus({ rest: REST, address: a.cosmos })).registered) return console.log("ML-DSA-87 key already registered");
    const proofOfPossession = signProofOfPossession({ chainId: net.chainId, account: a.cosmos, keypair: a.pqc });
    const tx = await broadcast(a, "classical", [buildRegisterPqcKeyMsg(a.cosmos, { pqcKeypair: a.pqc, proofOfPossession })]);
    appendProof("registry: deployer registers its ML-DSA-87 key", { ...tx, explorerUrl: EXPLORER_TX + tx.hash });
    console.log(`registered  ${EXPLORER_TX + tx.hash}`);
  },
  async window() {
    const a = await deployer();
    const maxTxs = 6n;
    const maxValue = evmWindowCost({ gas: 3_000_000n, maxFeePerGas: 250_000_000_000n }) * maxTxs;
    const tx = await broadcast(a, "hybrid", [openEvmWindowMsg({ sender: a.cosmos, blocks: 900n, maxTxs, maxValue })]);
    appendProof("registry: EVM window opened (hybrid secp256k1 + ML-DSA-87)", { ...tx, explorerUrl: EXPLORER_TX + tx.hash });
    console.log(`window opened (900 blocks, ${maxTxs} txs)  ${EXPLORER_TX + tx.hash}`);
  },
  async deploy() {
    const s = saved();
    if (s.address) return console.log(`already deployed at ${s.address}`);
    const a = await deployer();
    const wallet = createWalletClient({ account: privateKeyToAccount(a.privateKey as Hex), chain: diana, transport: http() });
    const hash = await wallet.deployContract({ abi, bytecode: VERDICT_REGISTRY_BYTECODE, args: [watchtowerKeyHash(towerPk)] });
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success" || !r.contractAddress) throw new Error(`deploy failed: ${hash}`);
    saveState(stateKey, { ...s, address: r.contractAddress, deployTx: hash });
    appendProof(`registry: VerdictRegistry deployed at ${r.contractAddress}`, { hash, height: Number(r.blockNumber), explorerUrl: EVM_TX(hash) });
    console.log(`VerdictRegistry  ${r.contractAddress}  (gas ${r.gasUsed})  ${EVM_TX(hash)}`);
  },
  async record() {
    const s = saved();
    if (!s.address) throw new Error("deploy first");
    const a = await deployer();
    const wallet = createWalletClient({ account: privateKeyToAccount(a.privateKey as Hex), chain: diana, transport: http() });
    s.recorded ??= {};
    for (const v of await verdicts()) {
      const got = (await pub.readContract({ address: s.address, abi, functionName: "recorded", args: [v.jobId] })) as { exists: boolean };
      if (got.exists) { console.log(`job ${v.jobId.slice(0, 8)}: already recorded`); continue; }
      const args = [toContractVerdict(v), towerPk, `0x${v.signature}`] as const;
      try {
        await pub.simulateContract({ address: s.address, abi, functionName: "record", args, account: wallet.account });
      } catch (e) {
        throw new Error(`job ${v.jobId.slice(0, 8)} would be refused: ${why(e)}`);
      }
      const hash = await wallet.writeContract({ address: s.address, abi, functionName: "record", args });
      const r = await pub.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(`record reverted: ${hash}`);
      s.recorded[v.jobId] = hash;
      saveState(stateKey, s);
      const label = `${v.settlement} (traps ${v.traps.map((t) => t.hits).join("/")})`;
      appendProof(`registry: verdict ${v.jobId.slice(0, 8)} recorded on the EVM, ${label}, ML-DSA-87 checked by pqcVerify`, { hash, height: Number(r.blockNumber), explorerUrl: EVM_TX(hash) });
      console.log(`job ${v.jobId.slice(0, 8)} ${label}: recorded (gas ${r.gasUsed})  ${EVM_TX(hash)}`);
    }
  },
  async attack() {
    const s = saved();
    if (!s.address) throw new Error("deploy first");
    const lazy = (await verdicts()).find((v) => v.settlement === "slash");
    if (!lazy) throw new Error("no slash verdict on the rollup");
    const tries: [string, ReturnType<typeof toContractVerdict>][] = [
      ["Lazy Q's verdict turned into a pay (numbers kept)", { ...toContractVerdict(lazy), pass: true, pay: true }],
      ["Lazy Q's traps inflated to 900 hits", { ...toContractVerdict(lazy), traps: lazy.traps.map((t) => ({ index: t.index, hits: 900, shots: t.shots })), pass: true, pay: true }],
    ];
    for (const [label, v] of tries) {
      try {
        await pub.simulateContract({ address: s.address, abi, functionName: "record", args: [{ ...v, jobId: "00".repeat(16) }, towerPk, `0x${lazy.signature}`] });
        console.log(`${label}: ACCEPTED (must never happen)`);
      } catch (e) {
        console.log(`${label}: refused by the contract -> ${why(e)}`);
      }
    }
  },
  async status() {
    const a = await deployer();
    const w = await evmWindowStatus({ rest: REST, address: a.cosmos });
    console.log(`deployer  ${a.evm}  ${Number(await pub.getBalance({ address: a.evm as Hex })) / 1e18} QOR`);
    console.log(`window    ${w.found ? `${w.live ? "live" : "not usable"}, ${w.remainingBlocks} blocks, ${w.remainingTxs} txs left` : "none"}`);
    const s = saved();
    if (!s.address) return console.log("contract  not deployed");
    console.log(`contract  ${s.address}`);
    for (const v of await verdicts()) {
      const r = (await pub.readContract({ address: s.address, abi, functionName: "recorded", args: [v.jobId] })) as { exists: boolean; pay: boolean; minRateBps: number };
      console.log(`  job ${v.jobId.slice(0, 8)} ${v.settlement.padEnd(5)} on the EVM: ${r.exists ? `recorded, ${r.pay ? "pay" : "slash"}, lowest trap ${r.minRateBps / 100} %` : "not recorded"}`);
    }
  },
};

const cmd = process.argv[2] ?? "status";
if (!cmds[cmd]) throw new Error(`usage: ${Object.keys(cmds).join("|")}`);
await cmds[cmd]();
