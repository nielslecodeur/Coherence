// On diana, every transaction the CLI sends is appended to docs/PROOF.md (the jury checks on chain).
import { appendFileSync } from "node:fs";
import path from "node:path";
import type { Chain, TxRef } from "@coherence/chain";

const PROOF = path.resolve(import.meta.dirname, "../../../docs/PROOF.md");

export function appendProof(step: string, tx: TxRef) {
  const time = new Date().toISOString().slice(0, 16).replace("T", " ");
  appendFileSync(PROOF, `| ${time} | ${step.replace(/\|/g, "/")} | ${tx.height} | [${tx.hash.slice(0, 12)}…](${tx.explorerUrl}) |\n`);
}

const isTx = (v: unknown): v is TxRef => !!v && typeof v === "object" && "hash" in v && "explorerUrl" in v;

/** The same chain, recording every transaction it sends. */
export function recording(chain: Chain, label: (method: string, args: unknown[]) => string): Chain {
  return new Proxy(chain, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (typeof v !== "function" || ["account", "inbox", "batches", "balance", "kemKey", "receipt"].includes(String(prop))) return v;
      return async (...args: unknown[]) => {
        const out = await v.apply(target, args);
        const tx = isTx(out) ? out : isTx((out as { tx?: unknown })?.tx) ? (out as { tx: TxRef }).tx : undefined;
        if (tx) appendProof(label(String(prop), args), tx);
        return out;
      };
    },
  });
}
