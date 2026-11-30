// Spike S1 (read-only, no key, no funds): replay a qledger-v1 rollup of the
// diana testnet from chain data alone and compare every root with the chain.
//   node replay.mjs <rollupId> [maxBatches]
import {
  createRdkClient, RestClient, QledgerLedger, EMPTY_INBOX_ACC, fetchQledgerEntries,
  executeQledger, qledgerAccumulate, bytesToHex,
} from "@qorechain/rdk";

const CHAIN = "qorechain-diana";
const id = process.argv[2];
const max = Number(process.argv[3] ?? 1000);
const rdk = createRdkClient({ network: "testnet" });
const rest = new RestClient(rdk.network.endpoints.rest);
const t0 = Date.now();

const tip = await rest.getLatestHeight();
const ledger = new QledgerLedger();
let acc = EMPTY_INBOX_ACC;
let ok = 0, bad = 0;
for (let i = 0; i < max; i++) {
  let b;
  try { b = await rest.getBatch(id, i); } catch { break; }
  const st = String(b.status).toLowerCase();
  if (st.includes("reject")) { console.log(`batch ${i}: ${b.status} (skipped)`); continue; }
  const from = BigInt(b.inboxStart), to = BigInt(b.inboxEnd);
  const entries = await fetchQledgerEntries(rest, { chainId: CHAIN, rollupId: id, from, to, accFrom: acc });
  const res = executeQledger({ chainId: CHAIN, rollupId: id }, ledger, entries);
  const mine = bytesToHex(res.stateRoot), chain = String(b.stateRoot).replace(/^0x/, "");
  const wMine = bytesToHex(res.withdrawalsRoot), wChain = String(b.withdrawalsRoot ?? "").replace(/^0x/, "");
  const same = mine === chain && (wChain === "" || wMine === wChain);
  same ? ok++ : bad++;
  console.log(`batch ${i} [${from}..${to}) ${entries.length} entries, ${res.withdrawals.length} withdrawals, ${b.status}: root ${same ? "MATCH" : `MISMATCH mine=${mine.slice(0, 12)} chain=${chain.slice(0, 12)}`}`);
  acc = qledgerAccumulate({ chainId: CHAIN, rollupId: id, from, accFrom: acc, entries });
}
console.log(`\n${id}: ${ok} batches match, ${bad} differ; ${ledger.accounts().length} accounts; tip ${tip}; ${((Date.now() - t0) / 1000).toFixed(1)} s`);
for (const a of ledger.accounts().slice(0, 5)) console.log(`  ${bytesToHex(a.id).slice(0, 16)}… balance ${a.balance} nonce ${a.nonce}`);
