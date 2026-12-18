import { test } from "node:test";
import assert from "node:assert/strict";
import { applyArchitecturalTitleBlock } from "./titleBlock";
import type { PlottedPage } from "./draw";

test("applyArchitecturalTitleBlock stamps perimeter frame and bottom-right title block ops", () => {
  const page: PlottedPage = {
    index: 1,
    total: 2,
    widthPx: 1200,
    heightPx: 800,
    widthMm: 431.8,
    heightMm: 279.4,
    bleedPx: 0,
    ops: [],
  };
  const stamped = applyArchitecturalTitleBlock([page], {
    clientName: "Canal Library Studio",
    title: "Master Schedule",
    sheetLabel: "ANSI-B",
    date: "2026-12-18",
  });
  assert.equal(stamped.length, 1);
  const ops = stamped[0]!.ops;
  assert.equal(ops.filter((o) => o.from === "titleblock").length, 5);
  assert.ok(ops.some((o) => o.op === "text" && o.text.includes("CANAL LIBRARY STUDIO")));
  assert.ok(ops.some((o) => o.op === "text" && o.text.includes("PAGE 1 OF 2  ·  ANSI-B  ·  2026-12-18")));
});
