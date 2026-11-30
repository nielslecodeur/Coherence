import type { DataSource } from "../data";
import { h, link } from "../lib/dom";
import { formatUqor } from "../lib/format";
import { pageHeader } from "../components/PageHeader";
import { statusBadge } from "../components/StatusBadge";

function textField(receipt: Record<string, unknown>, key: string): string {
  return typeof receipt[key] === "string" ? receipt[key] : "—";
}

export async function ReceiptView(data: DataSource, batchIndex: number): Promise<HTMLElement> {
  const value = await data.getReceipt(batchIndex);
  const receipt = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const isMock = receipt.mock === true;
  const jobId = textField(receipt, "jobId");
  const amountUqor = textField(receipt, "amountUqor");
  const settlement = textField(receipt, "settlement");

  return h("div", { className: "view receipt-view" },
    h("nav", { className: "breadcrumbs", attrs: { "aria-label": "Breadcrumb" } },
      link("Jobs", "#/jobs"),
      h("span", { text: "/", attrs: { "aria-hidden": "true" } }),
      h("span", { text: `Receipt #${batchIndex}`, attrs: { "aria-current": "page" } }),
    ),
    pageHeader(
      `qledger-v1 · batch #${batchIndex}`,
      "Settlement receipt",
      isMock ? "This is the shape of the settlement read model. It is explicitly mock: no Diana ancestry, finality or ML-DSA signature is claimed by this web-only build." : "Receipt returned by Dev A’s Diana API. This build displays the payload; it does not claim browser verification without the RDK verifier.",
      statusBadge(isMock ? "mock" : "pending", isMock ? "Not chain-verified" : "Verification adapter pending"),
    ),
    h("div", { className: "receipt-layout" },
      h("section", { className: "receipt-document", attrs: { "aria-labelledby": "receipt-summary-title" } },
        h("div", { className: "receipt-paper-top" },
          h("span", { className: "receipt-brand", text: "COHERENCE / SETTLEMENT" }),
          h("span", { className: "receipt-mock-stamp", text: isMock ? "MOCK" : "DIANA" }),
        ),
        h("h2", { text: settlement === "slash" ? "Provider bond slashed" : settlement === "pay" ? "Provider payment released" : "RDK settlement receipt", id: "receipt-summary-title" }),
        h("p", { className: "receipt-amount", text: amountUqor === "—" ? "Amount supplied by RDK" : formatUqor(amountUqor) }),
        h("dl", { className: "receipt-facts" },
          h("div", {}, h("dt", { text: "Rollup" }), h("dd", { text: textField(receipt, "rollupId") })),
          h("div", {}, h("dt", { text: "Batch" }), h("dd", { text: `#${batchIndex} · ${textField(receipt, "batchStatus")}` })),
          h("div", {}, h("dt", { text: "Job" }), h("dd", { text: jobId })),
          h("div", {}, h("dt", { text: "Provider" }), h("dd", { text: textField(receipt, "providerId") })),
          h("div", {}, h("dt", { text: "Recipient" }), h("dd", { text: textField(receipt, "recipient") })),
          h("div", {}, h("dt", { text: "Settlement" }), h("dd", { text: settlement })),
        ),
        h("div", { className: "receipt-warning", attrs: { role: "note" } },
          h("strong", { text: "No false green check." }),
          h("p", { text: textField(receipt, "note") === "—" ? "Browser verification will use the RDK receipt verifier supplied by Dev A. Until then, this page makes no VALID / NOT VALID claim." : textField(receipt, "note") }),
        ),
        jobId === "—" ? null : link("Back to the verified job evidence", `#/jobs/${encodeURIComponent(jobId)}`, "button button--primary"),
      ),
      h("details", { className: "panel raw-receipt" },
        h("summary", { text: "Inspect raw receipt payload" }),
        h("pre", {}, h("code", { text: JSON.stringify(value, null, 2) })),
      ),
    ),
  );
}
