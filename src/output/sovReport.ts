import type { SovSheetEvaluation } from "../engine/scheduleOfValues";
import { currencySymbol } from "../model/costSettings";
import type { PackPageSize } from "../model/pack";
import type { SovApplication, SovApplicationLine, SovApplicationTotals, SovExportLayout } from "../model/sov";
import type { MeasureText, PlottedPage } from "./draw";
import { tablePages, type PackTable } from "./packPages";

const LAYOUT_LABELS: Record<SovExportLayout, string> = {
  "us-continuation": "US Continuation (G702/G703-style)",
  "uk-valuation": "UK Interim Valuation & Notice",
  neutral: "Neutral SOV Schedule",
};

function fmtMoney(currency: string, amount: number): string {
  const sym = currencySymbol(currency);
  const abs = Math.abs(amount).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-${sym}${abs}` : `${sym}${abs}`;
}

/** Build a `PackTable` representing an SOV or certified payment application. */
export function sovApplicationTable(
  ev: SovSheetEvaluation,
  opts: { layout: SovExportLayout; app?: SovApplication },
): PackTable {
  const lines: readonly SovApplicationLine[] = opts.app ? opts.app.lines : ev.lines;
  const totals: SovApplicationTotals = opts.app ? opts.app.totals : ev.totals;
  const dirLabel = ev.direction === "incoming" ? "Subcontract Claim In" : "Owner Claim Out";
  const appTag = opts.app ? ` · App #${opts.app.number} (${opts.app.periodLabel} · ${opts.app.status})` : "";
  const m = (v: number) => fmtMoney(ev.currency, v);

  return {
    title: `${ev.sheetName} — ${dirLabel}${appTag}`,
    notes: [
      `${LAYOUT_LABELS[opts.layout]} · Currency: ${ev.currency}${ev.counterparty ? ` · Party: ${ev.counterparty}` : ""}${ev.contractRef ? ` · Ref: ${ev.contractRef}` : ""}`,
      `Revised sum: ${m(totals.revisedContractSum)} · Completed & stored: ${m(totals.totalCompletedAndStored)} · Net retention held: ${m(totals.netRetentionHeld)} · Retention released: ${m(totals.retentionReleased)} · Current due: ${m(totals.currentPaymentDue)}`,
    ],
    columns: [
      { name: "Item", width: 0.65, align: "left" },
      { name: "Description", width: 2.35, align: "left" },
      { name: "Revised", width: 0.95, align: "right" },
      { name: "Prev Apps", width: 0.95, align: "right" },
      { name: "This Period", width: 0.95, align: "right" },
      { name: "Stored", width: 0.85, align: "right" },
      { name: "Total Comp", width: 1.0, align: "right" },
      { name: "Net Ret", width: 0.85, align: "right" },
      { name: "Balance", width: 0.95, align: "right" },
    ],
    rows: [
      ...lines.map((line) => ({
        cells: [
          line.itemNo || "—",
          line.description || "(Untitled line)",
          m(line.revisedValue),
          m(line.previousCompleted),
          m(line.thisPeriodWork),
          m(line.materialsStored),
          m(line.totalCompletedAndStored),
          m(line.netRetention),
          m(line.balanceToFinish),
        ],
      })),
      {
        cells: [
          "",
          "TOTAL",
          m(totals.revisedContractSum),
          m(totals.previousCompleted),
          m(totals.thisPeriodWork),
          m(totals.materialsStored),
          m(totals.totalCompletedAndStored),
          m(totals.netRetentionHeld),
          m(totals.revisedContractSum - totals.totalCompletedAndStored),
        ],
        bold: true,
      },
    ],
    empty: "No Schedule of Values lines recorded.",
  };
}

/** Render an SOV / payment application into paginated vector PDF pages. */
export function sovToPdfPages(
  ev: SovSheetEvaluation,
  opts: {
    layout: SovExportLayout;
    app?: SovApplication;
    family: string;
    measure?: MeasureText;
    size?: PackPageSize;
    accent?: string;
  },
): { pages: PlottedPage[] } {
  const table = sovApplicationTable(ev, { layout: opts.layout, app: opts.app });
  const pages = tablePages({
    table,
    style: {
      size: opts.size ?? "A4 landscape",
      family: opts.family,
      measure: opts.measure,
      accent: opts.accent,
    },
  });
  return { pages };
}
