export * from "./keys.ts";
export * from "./escrow.ts";
export * from "./seal.ts";
export * from "./posts.ts";
export * from "./protocol.ts";
export * from "./client.ts";
export * from "./accounts.ts";

import { chainMode, DianaChain, MockChain } from "./client.ts";
import type { Chain } from "./client.ts";
import { loadAccount } from "./accounts.ts";

/** The chain for QORE_MODE (default mock). diana needs QORE_ROLLUP_ID and state/accounts/*.json. */
export function openChain(env: Record<string, string | undefined> = process.env): Chain {
  if (chainMode(env) === "mock") return new MockChain({ rollupId: env.QORE_ROLLUP_ID ?? "coherence-mock" });
  const id = env.QORE_ROLLUP_ID;
  if (!id) throw new Error("QORE_MODE=diana needs QORE_ROLLUP_ID");
  return new DianaChain(id, loadAccount);
}
