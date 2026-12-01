// Create the testnet accounts of the demo (QoreChain diana only). Keys go to
// state/accounts/<name>.json (git-ignored, readable only by you) and are never printed.
//   node scripts/init-accounts.mjs
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const req = createRequire(new URL("packages/chain/package.json", root));
const load = (spec) => import(pathToFileURL(req.resolve(spec)).href);
const { Bip39, Random } = await load("@cosmjs/crypto");
const { signerFromEnv } = await load("@qorechain/rdk");
const { saveAccount, loadAccount, seeds, STATE_DIR } = await import(new URL("packages/chain/src/accounts.ts", root).href);

const NAMES = ["operator", "watchtower", "lab", "honest-q", "lazy-q"];
for (const name of NAMES) {
  let acct;
  try {
    acct = loadAccount(name);
  } catch {
    const mnemonic = Bip39.encode(Random.getBytes(32)).toString();
    const [a] = await (await signerFromEnv({ QORE_MNEMONIC: mnemonic })).getAccounts();
    acct = { address: a.address, mnemonic, network: "qorechain-diana" };
    saveAccount(name, acct);
  }
  seeds(name); // application seeds (ML-DSA-87, ML-KEM-1024, qledger)
  console.log(`${name.padEnd(11)} ${acct.address}`);
}
console.log(`\nkeys in ${STATE_DIR} (git-ignored). The operator needs ~12,010 test QOR; the others a few QOR each (faucet).`);
