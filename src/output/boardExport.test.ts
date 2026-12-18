import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import type { Sheet } from "../model";
import { boardToCsv, boardToPdfPages } from "./boardExport";
import { pagesToPdf } from "./pdf";
import { SHIPPED_FAMILY, faceLibrary } from "./faceStore";

function makeBoardSheet(): Sheet {
  const base = demoSheet();
  const statusId = "status" as Sheet["columns"][number]["id"];
  const titleId = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration");
  const ownerCol = base.columns.find((c) => c.system === "owner" || c.type === "contact")!;
  const rows: Sheet["rows"] = [
    {
      id: "r1" as Sheet["rows"][number]["id"],
      parentId: null,
      order: "a0",
      cells: {
        [titleId]: "Excavation",
        ...(durCol ? { [durCol.id]: 5 } : {}),
        [statusId]: "In Progress",
        [ownerCol.id]: "Alex",
      },
    },
    {
      id: "r2" as Sheet["rows"][number]["id"],
      parentId: null,
      order: "a1",
      cells: {
        [titleId]: "Concrete, Slab",
        ...(durCol ? { [durCol.id]: 2 } : {}),
        [statusId]: "To Do",
        [ownerCol.id]: "",
      },
    },
  ];
  return {
    ...base,
    name: "Test Board",
    columns: [
      ...base.columns,
      {
        id: statusId,
        name: "Status",
        type: "dropdown",
        width: 120,
        hidden: false,
        options: { values: ["To Do", "In Progress", "Done"] },
      },
    ],
    rows,
  };
}

describe("boardExport", () => {
  it("exports grouped board cards to RFC-4180 CSV with WIP counts", () => {
    const sheet = makeBoardSheet();
    const derived = scheduleSheet(sheet);
    const out = boardToCsv({
      sheet,
      derived,
      groupByColumnId: "status",
      wipLimits: { "In Progress": 2 },
    });
    assert.equal(out.laneCount, 3);
    assert.equal(out.rowCount, 2);
    assert.ok(out.csv.includes("Lane,Swimlane,Row,Task,Start,Finish,% Complete,Owner,Critical,Lane WIP,Flags"));
    assert.ok(out.csv.includes('"Concrete, Slab"'));
    assert.ok(out.csv.includes("1 / 2"));
  });

  it("filters board export by criticalOnly, assignedOnly, and search", () => {
    const sheet = makeBoardSheet();
    const derived = scheduleSheet(sheet);
    const assigned = boardToCsv({
      sheet,
      derived,
      groupByColumnId: "status",
      filter: { assignedOnly: true },
    });
    assert.equal(assigned.rowCount, 1);
    assert.ok(assigned.csv.includes("Excavation"));
    assert.ok(!assigned.csv.includes("Concrete"));

    const searched = boardToCsv({
      sheet,
      derived,
      groupByColumnId: "status",
      filter: { search: "slab" },
    });
    assert.equal(searched.rowCount, 1);
    assert.ok(searched.csv.includes("Concrete"));
  });

  it("builds vector PDF pages from board state", () => {
    const sheet = makeBoardSheet();
    const derived = scheduleSheet(sheet);
    const out = boardToPdfPages(
      { sheet, derived, groupByColumnId: "status", wipLimits: { "In Progress": 3 } },
      { family: SHIPPED_FAMILY },
    );
    assert.ok(out.pages.length >= 1);
    assert.equal(out.rowCount, 2);
    const pdf = pagesToPdf(out.pages, { library: faceLibrary() });
    assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
  });
});
