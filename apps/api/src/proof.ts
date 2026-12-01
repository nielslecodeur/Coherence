// On diana, every transaction the CLI sends is appended to docs/PROOF.md (the jury checks on chain).
import { appendFileSync } from "node:fs";
import path from "node:path";
import type { Chain, TxRef } from "@coherence/chain";

const PROOF = process.env.COHERENCE_PROOF ?? path.resolve(import.meta.dirname, "../../../docs/PROOF.md");

export function appendProof(step: string, tx: TxRef) {
  const time = new Date().toISOString().slice(0, 16).replace("T", " ");
  appendFileSync(PROOF, `| ${time} | ${step.replace(/\|/g, "/")} | ${tx.height} | [${tx.hash.slice(0, 12)}…](${tx.explorerUrl}) |\n`);
}

const isTx = (v: unknown): v is TxRef => !!v && typeof v === "object" && "hash" in v && "explorerUrl" in v;

/** Chain methods that send a QoreChain transaction (the only ones recorded). */
const SENDS = new Set(["createRollup", "bond", "deposit", "post", "submitBatch", "withdraw", "challenge", "registerKem"]);

/** The same chain, recording every transaction it sends. */
export function recording(chain: Chain, label: (method: string, args: unknown[]) => string): Chain {
  return new Proxy(chain, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (typeof v !== "function") return v;
      if (!SENDS.has(String(prop))) return v.bind(target); // reads and internals run on the real object

      return async (...args: unknown[]) => {
        const out = await v.apply(target, args);
        const tx = isTx(out) ? out : isTx((out as { tx?: unknown })?.tx) ? (out as { tx: TxRef }).tx : undefined;
        if (tx) appendProof(label(String(prop), args), tx);
        return out;
      };
    },
  });
}
