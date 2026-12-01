// Move test QOR between the demo accounts (QoreChain diana only; the faucet gives 100 QOR a day).
//   node scripts/fund.mjs                      balances of every account
//   node scripts/fund.mjs <from> <to> <QOR>    bank send, hybrid-signed; logged in docs/PROOF.md
// <to> is an account name (state/accounts) or a qor1 address.
const root = new URL("../", import.meta.url);
const { DianaChain, loadAccount, EXPLORER_TX } = await import(new URL("packages/chain/src/index.ts", root).href);
const { appendProof } = await import(new URL("apps/api/src/proof.ts", root).href);

const NAMES = ["operator", "watchtower", "lab", "honest-q", "lazy-q"];
const chain = new DianaChain("none", loadAccount);
const qor = (u) => `${(Number(u) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 })} QOR`;
const [from, to, amount] = process.argv.slice(2);

if (from) {
  if (!to || !(Number(amount) > 0)) throw new Error("usage: node scripts/fund.mjs <from> <to> <QOR>");
  const a = await chain.account(from);
  const dest = to.startsWith("qor1") ? to : loadAccount(to).address;
  const uqor = String(Math.round(Number(amount) * 1e6));
  const msg = { typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: a.address, toAddress: dest, amount: [{ denom: "uqor", amount: uqor }] } };
  // RdkTxClient has no bank-send helper; its broadcast() signs any message (hybrid when the key is set).
  const res = await a.tx.broadcast([msg], { fee: "auto" });
  if (res.code !== 0) throw new Error(`send refused (code ${res.code}): ${res.rawLog ?? ""}`);
  const tx = { hash: res.transactionHash, height: res.height, explorerUrl: EXPLORER_TX + res.transactionHash };
  appendProof(`fund: ${from} -> ${to} ${amount} QOR`, tx);
  console.log(`sent ${amount} QOR ${from} -> ${to}  ${tx.explorerUrl}`);
}
for (const name of NAMES) {
  const { address } = loadAccount(name);
  console.log(`${name.padEnd(11)} ${address}  ${qor(await chain.balance(address))}`);
}
