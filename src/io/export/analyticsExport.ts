import { cellRef, numberCell, textCell, writeWorkbook } from "./xlsx";

export interface ResourceLoadExportRow {
  resourceId: string;
  resource: string;
  kind: string;
  capacity: string;
  unit: string;
  assignments: number;
  totalPersonDays: number;
  peakLoad: number;
  peakDate: string;
  overAllocatedDays: number;
  indeterminateDays: number;
}

export interface CostSummaryExportInput {
  sheetName: string;
  baseCurrency: string;
  dataDate: string;
  formulaName: string;
  ev: {
    bac: number | null;
    pv: number | null;
    ev: number | null;
    ac: number | null;
    cv: number | null;
    sv: number | null;
    cpi: number | null;
    spi: number | null;
    eac: number | null;
    etc: number | null;
    vac: number | null;
    tcpi: number | null;
  };
  costCodes: {
    code: string;
    name: string;
    own: number;
    rolled: number;
  }[];
  uncoded: number;
  unknownCode: number;
  cashflow: {
    label: string;
    start: string;
    end: string;
    planned: number | null;
    plannedCumulative: number | null;
    baseline: number | null;
    baselineCumulative: number | null;
  }[];
}

function csvCell(v: string): string {
  const s = String(v ?? "");
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[,"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Export resource pool & schedule load analytics as RFC-4180 CSV. */
export function resourceLoadToCsv(rows: readonly ResourceLoadExportRow[], sheetName = "Schedule"): string {
  const lines: string[] = [
    ["Resource Load Summary", sheetName || "Schedule", `${rows.length} resource${rows.length === 1 ? "" : "s"}`]
      .map(csvCell)
      .join(","),
    [
      "Resource",
      "Kind",
      "Capacity",
      "Unit",
      "Assignments",
      "Total Work/Qty (Person-Days)",
      "Peak Load (%)",
      "Peak Date",
      "Over-Allocated Days",
      "Indeterminate Days",
    ]
      .map(csvCell)
      .join(","),
  ];
  for (const r of rows) {
    lines.push(
      [
        r.resource,
        r.kind,
        r.capacity,
        r.unit,
        String(r.assignments),
        String(r2(r.totalPersonDays)),
        String(r2(r.peakLoad)),
        r.peakDate,
        String(r.overAllocatedDays),
        String(r.indeterminateDays),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\r\n");
}

/** Export resource pool & schedule load analytics as a styled `.xlsx` workbook. */
export function resourceLoadToXlsx(
  rows: readonly ResourceLoadExportRow[],
  sheetName = "Schedule",
  now = 0,
): Uint8Array {
  const headers = [
    "Resource",
    "Kind",
    "Capacity",
    "Unit",
    "Assignments",
    "Total Person-Days",
    "Peak Load (%)",
    "Peak Date",
    "Over-Allocated Days",
    "Indeterminate Days",
  ];
  const title = `Resource Load — ${sheetName || "Schedule"} · ${rows.length} resource${rows.length === 1 ? "" : "s"}`;
  const rowsXml: string[] = [
    `<row r="1">${textCell(0, 1, title, 1)}</row>`,
    `<row r="2">${headers.map((h, ci) => textCell(ci, 2, h, 1)).join("")}</row>`,
  ];
  let rNum = 3;
  for (const r of rows) {
    const cells = [
      textCell(0, rNum, r.resource),
      textCell(1, rNum, r.kind),
      textCell(2, rNum, r.capacity),
      textCell(3, rNum, r.unit),
      numberCell(4, rNum, r.assignments),
      numberCell(5, rNum, r2(r.totalPersonDays)),
      numberCell(6, rNum, r2(r.peakLoad)),
      textCell(7, rNum, r.peakDate),
      numberCell(8, rNum, r.overAllocatedDays),
      numberCell(9, rNum, r.indeterminateDays),
    ];
    rowsXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
    rNum++;
  }
  return writeWorkbook(
    {
      tabName: "Resource Load",
      fallbackName: "Resource Load",
      rowsXml,
      lastRef: cellRef(headers.length - 1, Math.max(2, rNum - 1)),
      frozenRows: 2,
      widths: [24, 14, 14, 10, 13, 18, 15, 14, 19, 18],
    },
    now,
  );
}

/** Export Earned Value, Cost Code breakdown, and Cash Flow periods as RFC-4180 CSV. */
export function costSummaryToCsv(summary: CostSummaryExportInput): string {
  const fmt = (v: number | null) => (v === null ? "" : String(r2(v)));
  const lines: string[] = [
    ["Cost & Earned Value Summary", summary.sheetName || "Schedule", summary.baseCurrency, summary.dataDate || "No data date"]
      .map(csvCell)
      .join(","),
    ["EAC Formula", summary.formulaName].map(csvCell).join(","),
    "",
    ["Section", "Metric / Code / Period", "Label / Name", "Value / Own / Planned", "Cumul. Planned / Rolled", "Baseline", "Cumul. Baseline"]
      .map(csvCell)
      .join(","),
  ];
  const evRows: [string, number | null][] = [
    ["BAC", summary.ev.bac],
    ["PV (BCWS)", summary.ev.pv],
    ["EV (BCWP)", summary.ev.ev],
    ["AC (ACWP)", summary.ev.ac],
    ["CV", summary.ev.cv],
    ["SV", summary.ev.sv],
    ["CPI", summary.ev.cpi],
    ["SPI", summary.ev.spi],
    ["EAC", summary.ev.eac],
    ["ETC", summary.ev.etc],
    ["VAC", summary.ev.vac],
    ["TCPI", summary.ev.tcpi],
  ];
  for (const [k, val] of evRows) {
    lines.push(["Earned Value", k, summary.baseCurrency, fmt(val), "", "", ""].map(csvCell).join(","));
  }
  for (const cc of summary.costCodes) {
    lines.push(
      ["Cost Code", cc.code, cc.name, String(r2(cc.own)), String(r2(cc.rolled)), "", ""].map(csvCell).join(","),
    );
  }
  if (summary.uncoded !== 0 || summary.unknownCode !== 0) {
    lines.push(["Cost Code", "UNCODED", "Uncoded row cost", String(r2(summary.uncoded)), String(r2(summary.unknownCode)), "", ""].map(csvCell).join(","));
  }
  for (const p of summary.cashflow) {
    lines.push(
      [
        "Cash Flow",
        p.label,
        `${p.start}..${p.end}`,
        fmt(p.planned),
        fmt(p.plannedCumulative),
        fmt(p.baseline),
        fmt(p.baselineCumulative),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\r\n");
}

/** Export Earned Value, Cost Code breakdown, and Cash Flow periods as a styled `.xlsx` workbook. */
export function costSummaryToXlsx(summary: CostSummaryExportInput, now = 0): Uint8Array {
  const headers = [
    "Section",
    "Code / Metric / Period",
    "Name / Window",
    "Value / Own / Planned",
    "Rolled / Cumul. Planned",
    "Baseline",
    "Cumul. Baseline",
  ];
  const title = `Cost & Earned Value — ${summary.sheetName || "Schedule"} (${summary.baseCurrency}, EAC: ${summary.formulaName})`;
  const rowsXml: string[] = [
    `<row r="1">${textCell(0, 1, title, 1)}</row>`,
    `<row r="2">${headers.map((h, ci) => textCell(ci, 2, h, 1)).join("")}</row>`,
  ];
  let rNum = 3;
  const evPairs: [string, number | null][] = [
    ["BAC", summary.ev.bac],
    ["PV (BCWS)", summary.ev.pv],
    ["EV (BCWP)", summary.ev.ev],
    ["AC (ACWP)", summary.ev.ac],
    ["CV", summary.ev.cv],
    ["SV", summary.ev.sv],
    ["CPI", summary.ev.cpi],
    ["SPI", summary.ev.spi],
    ["EAC", summary.ev.eac],
    ["ETC", summary.ev.etc],
    ["VAC", summary.ev.vac],
    ["TCPI", summary.ev.tcpi],
  ];
  for (const [k, val] of evPairs) {
    const cells = [
      textCell(0, rNum, "Earned Value"),
      textCell(1, rNum, k),
      textCell(2, rNum, summary.dataDate || summary.baseCurrency),
      val !== null ? numberCell(3, rNum, r2(val)) : textCell(3, rNum, ""),
    ];
    rowsXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
    rNum++;
  }
  for (const cc of summary.costCodes) {
    const cells = [
      textCell(0, rNum, "Cost Code"),
      textCell(1, rNum, cc.code),
      textCell(2, rNum, cc.name),
      numberCell(3, rNum, r2(cc.own)),
      numberCell(4, rNum, r2(cc.rolled)),
    ];
    rowsXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
    rNum++;
  }
  if (summary.uncoded !== 0 || summary.unknownCode !== 0) {
    const cells = [
      textCell(0, rNum, "Cost Code"),
      textCell(1, rNum, "UNCODED"),
      textCell(2, rNum, "Uncoded / Unknown Code"),
      numberCell(3, rNum, r2(summary.uncoded)),
      numberCell(4, rNum, r2(summary.unknownCode)),
    ];
    rowsXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
    rNum++;
  }
  for (const p of summary.cashflow) {
    const cells = [
      textCell(0, rNum, "Cash Flow"),
      textCell(1, rNum, p.label),
      textCell(2, rNum, `${p.start}..${p.end}`),
      p.planned !== null ? numberCell(3, rNum, r2(p.planned)) : textCell(3, rNum, ""),
      p.plannedCumulative !== null ? numberCell(4, rNum, r2(p.plannedCumulative)) : textCell(4, rNum, ""),
      p.baseline !== null ? numberCell(5, rNum, r2(p.baseline)) : textCell(5, rNum, ""),
      p.baselineCumulative !== null ? numberCell(6, rNum, r2(p.baselineCumulative)) : textCell(6, rNum, ""),
    ];
    rowsXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
    rNum++;
  }
  return writeWorkbook(
    {
      tabName: "Cost Summary",
      fallbackName: "Cost Summary",
      rowsXml,
      lastRef: cellRef(headers.length - 1, Math.max(2, rNum - 1)),
      frozenRows: 2,
      widths: [16, 22, 26, 20, 22, 16, 18],
    },
    now,
  );
}
