// Testnet accounts and application seeds, kept OUT of git (state/ is ignored).
//   state/accounts/<name>.json   { "address": "qor1...", "mnemonic": "..." }
//   state/seeds/<name>.json      { "dsa": hex32, "kem": hex64, "l2": hex32 }
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import type { AccountFile } from "./client.ts";

export const STATE_DIR = process.env.COHERENCE_STATE ?? path.resolve(import.meta.dirname, "../../../state");

export interface Seeds {
  dsa: string; // ML-DSA-87, 32 bytes
  kem: string; // ML-KEM-1024, 64 bytes
  l2: string; // qledger ML-DSA-44, 32 bytes
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

function writeSecret(file: string, value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 });
}

export function loadAccount(name: string): AccountFile {
  const file = path.join(STATE_DIR, "accounts", `${name}.json`);
  if (!existsSync(file)) throw new Error(`no account file ${file}: run  node scripts/init-accounts.mjs`);
  return readJson<AccountFile>(file);
}

export function saveAccount(name: string, acct: AccountFile) {
  const file = path.join(STATE_DIR, "accounts", `${name}.json`);
  if (existsSync(file)) throw new Error(`${file} exists: refusing to overwrite a key`);
  writeSecret(file, acct);
}

/** Application seeds of an actor, created on first use. */
export function seeds(name: string): Seeds {
  const file = path.join(STATE_DIR, "seeds", `${name}.json`);
  if (!existsSync(file)) {
    writeSecret(file, { dsa: randomBytes(32).toString("hex"), kem: randomBytes(64).toString("hex"), l2: randomBytes(32).toString("hex") });
  }
  return readJson<Seeds>(file);
}

/** Small JSON state the scripts keep between runs (rollup id, ledger after each batch). Not secret, still not in git. */
export function loadState<T>(name: string, fallback: T): T {
  const file = path.join(STATE_DIR, `${name}.json`);
  return existsSync(file) ? readJson<T>(file) : fallback;
}

export function saveState(name: string, value: unknown) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(path.join(STATE_DIR, `${name}.json`), JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}
