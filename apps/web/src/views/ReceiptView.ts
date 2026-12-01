import type { JobView } from "@coherence/types";
import type { DataSource } from "../data";
import { codeValue, h, link } from "../lib/dom";
import { shortHash } from "../lib/format";
import { routeHref } from "../router";
import { pageHeader } from "../components/PageHeader";
import { statusBadge } from "../components/StatusBadge";
import { alterStateRoot, verifyReceipt, type ReceiptVerdict } from "../lib/receiptVerification";

const CHECK_LABELS: Record<string, string> = {
  rollupLayerBinding: "The rollup is bound to the layer named in the receipt",
  batchStateRoot: "The chain's batch carries the receipt's state root",
  anchorOnChain: "A QoreChain anchor commits that state root",
  creatorAuthority: "The anchor was signed by the rollup's creator",
  pqcSignature: "The ML-DSA-87 signature verifies",
  chainBinding: "The signature is bound to this chain id",
};

function field(receipt: Record<string, unknown>, key: string): string {
  const value = receipt[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "—";
}

function verdictView(verdict: ReceiptVerdict, tampered: boolean): HTMLElement {
  const title = verdict.state === "valid" ? "VALID" : verdict.state === "invalid" ? "NOT VALID" :
    verdict.state === "error" ? "Could not verify" : "Not verified";
  const badge = verdict.state === "valid" ? statusBadge("pass", "VALID") : verdict.state === "invalid" ? statusBadge("slash", "NOT VALID") :
    statusBadge("pending", verdict.state === "error" ? "Error" : "Unverified");
  const checks = "checks" in verdict ? Object.entries(verdict.checks) : [];
  return h("div", { className: `recheck-result${verdict.state === "valid" ? "" : " recheck-result--invalid"}`, attrs: { "data-receipt-result": verdict.state } },
    h("div", { className: "recheck-result-heading" },
      h("div", {},
        h("p", { className: "section-kicker", text: tampered ? "Tamper test · state root altered" : "Verified against QoreChain" }),
        h("h3", { text: title }),
      ),
      badge,
    ),
    checks.length ? h("ul", { className: "evidence-checks" },
      ...checks.map(([key, ok]) => h("li", { text: `${ok ? "✓" : "×"} ${CHECK_LABELS[key] ?? key}` })),
    ) : null,
    "reason" in verdict ? h("p", { className: "independent-verdict", text: verdict.reason }) : null,
  );
}

function verificationPanel(receipt: unknown, expected: { rollupId?: string; batchIndex: number }, isMock: boolean): HTMLElement {
  const live = h("div", { className: "recheck-live", attrs: { "aria-live": "polite", "aria-atomic": "true" } });
  const run = async (value: unknown, tampered: boolean) => {
    live.replaceChildren(h("p", { className: "pending-label", text: "Reading the rollup, batch and anchor from qorechain-diana…" }));
    live.replaceChildren(verdictView(await verifyReceipt(value, expected), tampered));
  };
  const canVerify = !isMock && receipt !== null && typeof receipt === "object";
  const verifyButton = h("button", { className: "button button--primary", text: "Verify against QoreChain", attrs: { type: "button", "data-action": "verify-receipt", disabled: !canVerify } });
  const tamperButton = h("button", { className: "button button--secondary", text: "Test with an altered state root", attrs: { type: "button", "data-action": "tamper-receipt", disabled: !canVerify } });
  verifyButton.addEventListener("click", () => void run(receipt, false));
  tamperButton.addEventListener("click", () => void run(alterStateRoot(receipt as Record<string, unknown>), true));

  if (canVerify) void run(receipt, false);
  else live.replaceChildren(verdictView({ state: "unverified", reason: isMock ? "Mock receipt: nothing was anchored on QoreChain, so there is nothing to verify." : "No receipt payload to verify." }, false));

  return h("section", { className: "panel recheck-panel", attrs: { "aria-labelledby": "receipt-verify-title" } },
    h("div", { className: "recheck-intro" },
      h("div", {},
        h("p", { className: "section-kicker", text: "Don’t take the receipt’s word for it" }),
        h("h2", { text: "Verify the settlement on chain", id: "receipt-verify-title" }),
      ),
      h("span", { className: "local-badge", text: "In this browser · no wallet" }),
    ),
    h("p", { className: "panel-description", text: "A receipt is only a claim. Your browser runs the QoreChain RDK’s verifySettlementReceipt in chain mode: it re-reads the rollup, the batch’s state root, the anchor and the creator’s ML-DSA-87 key from the public testnet API. Only a full match is VALID." }),
    h("div", { className: "recheck-actions" }, verifyButton, tamperButton),
    live,
  );
}

function settledJobs(jobs: JobView[], batchIndex: number): HTMLElement | null {
  const inBatch = jobs.filter((job) => job.settlementBatch?.batchIndex === batchIndex);
  if (!inBatch.length) return null;
  return h("section", { className: "panel", attrs: { "aria-labelledby": "receipt-jobs-title" } },
    h("p", { className: "section-kicker", text: "Settled in this batch" }),
    h("h2", { text: `${inBatch.length} job${inBatch.length > 1 ? "s" : ""}`, id: "receipt-jobs-title" }),
    h("ul", { className: "evidence-checks" },
      ...inBatch.map((job) => h("li", {},
        link(`${job.providerId} · ${job.verdict ? (job.verdict.pass ? "paid" : "slashed") : job.status} · ${shortHash(job.jobId)}`, routeHref({ name: "job", jobId: job.jobId })),
      )),
    ),
  );
}

export async function ReceiptView(data: DataSource, batchIndex: number): Promise<HTMLElement> {
  const [value, rollup, jobs] = await Promise.all([
    data.getReceipt(batchIndex).catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) })),
    data.getRollup().catch(() => undefined),
    data.getJobs().catch(() => [] as JobView[]),
  ]);
  const receipt = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const isMock = receipt.mock === true || data.mode === "mock";
  const failed = typeof receipt.error === "string";
  const expected = { rollupId: rollup?.rollupId, batchIndex };

  return h("div", { className: "view receipt-view" },
    h("nav", { className: "breadcrumbs", attrs: { "aria-label": "Breadcrumb" } },
      link("Jobs", "#/jobs"),
      h("span", { text: "/", attrs: { "aria-hidden": "true" } }),
      h("span", { text: `Receipt #${batchIndex}`, attrs: { "aria-current": "page" } }),
    ),
    pageHeader(
      `qledger-v1 · batch #${batchIndex}`,
      "Settlement receipt",
      isMock
        ? "Mock mode: this shows where the receipt goes. Nothing was anchored on QoreChain, so no VALID / NOT VALID verdict is possible."
        : failed
          ? "The API could not build a receipt for this batch. A rejected or not-yet-anchored batch has no settlement receipt."
          : "The receipt built by the RDK’s buildSettlementReceipt for this batch, verified below against qorechain-diana.",
      statusBadge(isMock ? "mock" : "pending", isMock ? "Not chain-verified" : failed ? "No receipt" : "Verification below"),
    ),
    h("div", { className: "receipt-layout" },
      h("section", { className: "receipt-document", attrs: { "aria-labelledby": "receipt-summary-title" } },
        h("div", { className: "receipt-paper-top" },
          h("span", { className: "receipt-brand", text: "COHERENCE / SETTLEMENT" }),
          h("span", { className: "receipt-mock-stamp", text: isMock ? "MOCK" : "DIANA" }),
        ),
        h("h2", { text: failed ? "No receipt for this batch" : `Batch #${batchIndex} of ${field(receipt, "rollupId")}`, id: "receipt-summary-title" }),
        h("dl", { className: "receipt-facts" },
          h("div", {}, h("dt", { text: "Chain" }), h("dd", { text: field(receipt, "chainId") })),
          h("div", {}, h("dt", { text: "Rollup" }), h("dd", { text: field(receipt, "rollupId") })),
          h("div", {}, h("dt", { text: "Batch" }), h("dd", { text: `#${batchIndex}${isMock ? ` · ${field(receipt, "batchStatus")}` : ""}` })),
          h("div", {}, h("dt", { text: "Creator" }), h("dd", { text: field(receipt, "creator") })),
          h("div", {}, h("dt", { text: "Signature" }), h("dd", { text: field(receipt, "algorithm") })),
          h("div", {}, h("dt", { text: "State root" }), h("dd", {}, typeof receipt.stateRoot === "string" ? codeValue(shortHash(receipt.stateRoot), receipt.stateRoot) : "—")),
          h("div", {}, h("dt", { text: "Anchored at height" }), h("dd", { text: field(receipt, "mainChainHeight") })),
        ),
        h("div", { className: "receipt-warning", attrs: { role: "note" } },
          h("strong", { text: "No false green check." }),
          h("p", { text: failed ? String(receipt.error) : typeof receipt.note === "string" ? receipt.note : "VALID appears only when QoreChain itself reproduces every field of this receipt." }),
        ),
      ),
      h("div", { className: "receipt-side" },
        verificationPanel(failed ? null : value, expected, isMock),
        settledJobs(jobs, batchIndex),
        h("details", { className: "panel raw-receipt" },
          h("summary", { text: "Inspect raw receipt payload" }),
          h("pre", {}, h("code", { text: JSON.stringify(value, null, 2) })),
        ),
      ),
    ),
  );
}
