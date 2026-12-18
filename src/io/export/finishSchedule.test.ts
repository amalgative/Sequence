import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SheetSchema } from "../../model/sheet";
import { collectFinishSchedule, finishScheduleToCsv, finishScheduleToXlsx } from "./finishSchedule";

describe("Finish / FF&E schedule export", () => {
  it("collects cards, swatches, and pins sorted by specKey with section frame names", () => {
    const sheet = SheetSchema.parse({
      id: "sht_ffe",
      name: "Canal Finishes",
      columns: [
        { id: "col_name", name: "Item", type: "text", width: 220 },
        { id: "col_note", name: "Notes", type: "text", width: 240 },
      ],
      rows: [
        { id: "row_01", parentId: null, order: "a0", cells: { col_name: "Perf Metal Screen", col_note: "South facade" } },
        { id: "row_02", parentId: null, order: "a1", cells: { col_name: "White Oak Slat", col_note: "Ceiling baffle" } },
        { id: "row_03", parentId: null, order: "a2", cells: { col_name: "Hidden Option", col_note: "Skip me" } },
      ],
      moodboard: {
        frames: [{ id: "mbf_ext", title: "Exterior Envelope", x: 0, y: 0, w: 600, h: 500, color: "#3b82f6" }],
        cards: {
          row_01: { x: 40, y: 40, w: 200, h: 160, z: 1, frame: "card", specKey: "M-02", caption: "Anodized bronze, 35% open", approval: "approved", bgColor: "#faf7f2" },
          row_02: { x: 700, y: 40, w: 200, h: 160, z: 2, frame: "card", approval: "revise" },
          row_03: { x: 60, y: 60, w: 180, h: 140, z: 3, frame: "card", hidden: true },
        },
        swatches: [
          { id: "mbs_01", label: "Desert Terracotta", hex: "#b86b4b", spec: "Integral pigment", specKey: "M-01", x: 80, y: 260 },
        ],
        pins: [
          { id: "pin_01", x: 120, y: 120, targetX: 160, targetY: 160, code: "D-01", label: "Channel reveal", color: "#2e7d32" },
        ],
      },
    });

    const entries = collectFinishSchedule(sheet);
    assert.equal(entries.length, 4);
    assert.equal(entries[0]?.specKey, "D-01");
    assert.equal(entries[0]?.itemType, "Pin");
    assert.equal(entries[0]?.section, "Exterior Envelope");
    assert.equal(entries[1]?.specKey, "M-01");
    assert.equal(entries[1]?.itemType, "Swatch");
    assert.equal(entries[1]?.colorHex, "#B86B4B");
    assert.equal(entries[2]?.specKey, "M-02");
    assert.equal(entries[2]?.itemType, "Card");
    assert.equal(entries[2]?.approval, "Approved");
    assert.equal(entries[2]?.notes, "South facade");
    assert.equal(entries[3]?.specKey, "");
    assert.equal(entries[3]?.title, "White Oak Slat");
    assert.equal(entries[3]?.section, "");
    assert.equal(entries[3]?.approval, "Revise");

    const csv = finishScheduleToCsv(entries, sheet.name);
    assert.ok(csv.includes("\r\n"));
    assert.ok(csv.includes('"Anodized bronze, 35% open"'));
    assert.ok(csv.includes("M-01,Swatch,Desert Terracotta,Exterior Envelope,Integral pigment,#B86B4B"));
    assert.ok(!csv.includes("Hidden Option"));

    const xlsx = finishScheduleToXlsx(entries, sheet.name, 1700000000000);
    assert.ok(xlsx.length > 500);
    assert.equal(xlsx[0], 0x50); // P
    assert.equal(xlsx[1], 0x4b); // K
  });
});
