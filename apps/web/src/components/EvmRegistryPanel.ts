import type { JobView } from "@coherence/types";
import type { DataMode } from "../data";
import { codeValue, h } from "../lib/dom";
import { formatBps, shortHash } from "../lib/format";
import { evmBadge, readRecorded, VERDICT_REGISTRY, type EvmBadge } from "../lib/evmRegistry";
import { statusBadge } from "./StatusBadge";

function result(badge: EvmBadge): HTMLElement {
  const heading = badge.state === "verified" ? statusBadge("pass", "Verified on the EVM") :
    badge.state === "mismatch" ? statusBadge("slash", "Mismatch") :
    statusBadge("pending", badge.state === "absent" ? "Not recorded" : "Could not read");
  const detail = badge.state === "verified"
    ? `Recorded at EVM block ${badge.recorded.blockNumber.toLocaleString("en-US")} as ${badge.recorded.pay ? "pay" : "slash"}, lowest trap ${formatBps(badge.recorded.minRateBps)}. The contract recounted the traps and checked the watchtower’s ML-DSA-87 signature with the pqcVerify precompile before accepting it.`
    : badge.state === "absent" ? "This verdict has not been submitted to the VerdictRegistry. The browser Re-check above remains the reference."
    : badge.state === "mismatch" ? `The contract disagrees with this page: ${badge.reason}. Do not trust this verdict.`
    : `The EVM could not be read (${badge.reason}). No claim is made either way.`;
  return h("div", { attrs: { "data-evm-result": badge.state } }, heading, h("p", { text: detail }));
}

/** Diana only: mock jobs were never submitted to the contract. */
export function evmRegistryPanel(job: JobView, mode: DataMode): HTMLElement | null {
  if (mode !== "diana" || !job.verdict) return null;
  const live = h("div", { className: "recheck-live", attrs: { "aria-live": "polite", "aria-atomic": "true" } },
    h("p", { className: "pending-label", text: "Reading the VerdictRegistry on the diana EVM…" }));
  void readRecorded(job.jobId)
    .then((recorded) => live.replaceChildren(result(evmBadge(job, recorded))))
    .catch((error: unknown) => live.replaceChildren(result({ state: "error", reason: error instanceof Error ? error.message : String(error) })));
  return h("section", { className: "panel", attrs: { "aria-labelledby": "evm-registry-title" } },
    h("p", { className: "section-kicker", text: "Second opinion · on chain" }),
    h("h2", { text: "Verdict checked by a contract", id: "evm-registry-title" }),
    h("dl", { className: "fact-list" },
      h("div", {}, h("dt", { text: "Contract" }), h("dd", {}, codeValue(shortHash(VERDICT_REGISTRY.address), VERDICT_REGISTRY.address))),
      h("div", {}, h("dt", { text: "Chain" }), h("dd", { text: `diana EVM · chain id ${VERDICT_REGISTRY.chainId}` })),
    ),
    live,
  );
}
