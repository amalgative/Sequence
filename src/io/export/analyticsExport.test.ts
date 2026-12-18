import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  costSummaryToCsv,
  costSummaryToXlsx,
  resourceLoadToCsv,
  resourceLoadToXlsx,
} from "./analyticsExport";

describe("analyticsExport", () => {
  it("exports resource load CSV and valid XLSX workbook", () => {
    const rows = [
      {
        resourceId: "res_1",
        resource: "Alice, Lead",
        kind: "person",
        capacity: "100%",
        unit: "day",
        assignments: 3,
        totalPersonDays: 12.5,
        peakLoad: 150,
        peakDate: "2026-03-04",
        overAllocatedDays: 2,
        indeterminateDays: 0,
      },
    ];
    const csv = resourceLoadToCsv(rows, "Tower A");
    assert.ok(csv.includes('"Alice, Lead"'));
    assert.ok(csv.includes("Over-Allocated Days"));
    const xlsx = resourceLoadToXlsx(rows, "Tower A", 0);
    assert.equal(xlsx[0], 0x50); // 'P'
    assert.equal(xlsx[1], 0x4b); // 'K'
    assert.ok(xlsx.byteLength > 200);
  });

  it("exports cost summary EV, cost codes, and cash flow to CSV and XLSX", () => {
    const summary = {
      sheetName: "Tower A",
      baseCurrency: "USD",
      dataDate: "2026-03-01",
      formulaName: "BAC / CPI",
      ev: {
        bac: 100000,
        pv: 50000,
        ev: 48000,
        ac: 52000,
        cv: -4000,
        sv: -2000,
        cpi: 0.92,
        spi: 0.96,
        eac: 108695.65,
        etc: 56695.65,
        vac: -8695.65,
        tcpi: 1.08,
      },
      costCodes: [{ code: "01.100", name: "Foundations", own: 40000, rolled: 40000 }],
      uncoded: 10000,
      unknownCode: 0,
      cashflow: [
        {
          label: "2026-03",
          start: "2026-03-01",
          end: "2026-03-31",
          planned: 25000,
          plannedCumulative: 25000,
          baseline: 24000,
          baselineCumulative: 24000,
        },
      ],
    };
    const csv = costSummaryToCsv(summary);
    assert.ok(csv.includes("Earned Value,CPI,USD,0.92"));
    assert.ok(csv.includes("Cost Code,01.100,Foundations,40000,40000"));
    assert.ok(csv.includes("Cash Flow,2026-03"));
    const xlsx = costSummaryToXlsx(summary, 0);
    assert.equal(xlsx[0], 0x50);
    assert.equal(xlsx[1], 0x4b);
    assert.ok(xlsx.byteLength > 200);
  });
});
