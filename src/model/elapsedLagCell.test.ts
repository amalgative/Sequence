/**
 * ⛔ An ELAPSED lag can be typed, stored, read back and shown — `12FS+3ed`.
 *
 * The engine has honoured `lagElapsed` (calendar days, §4.4) since the backward-pass fix, but the
 * Predecessors cell could not express it: `12FS+3ed` was refused, the stored `<rowId>:<type>:<lag>`
 * had nowhere to put it, and every display said `+3d`. So an elapsed lag existed only in a hand-built
 * engine input. Every case below sits beside a CONTROL — the same link with a working-day lag —
 * which must read exactly as it always did.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeLink,
  encodeLink,
  formatLag,
  formatPredecessorCell,
  parsePredecessorCell,
  readLinks,
} from "./predecessorCell";
import { lagLabel } from "./linkStyle";
import { linksOf } from "./linkEdit";
import { createRow, createScheduleSheet } from "./factory";
import { orderBetween } from "./order";

const ROWS = ["r1", "r2", "r3", "r4", "r5"];

test("⛔ `5FS+3ed` parses as an ELAPSED lag of 3", () => {
  const { links, errors } = parsePredecessorCell("5FS+3ed", ROWS, "r1");
  assert.deepEqual(errors, []);
  assert.deepEqual(links, [{ from: "r5", type: "FS", lagDays: 3, lagElapsed: true }]);
});

test("control: `5FS+3d` and `5FS+3` stay working-day lags — no elapsed flag at all", () => {
  for (const text of ["5FS+3d", "5FS+3"]) {
    const { links, errors } = parsePredecessorCell(text, ROWS, "r1");
    assert.deepEqual(errors, [], text);
    assert.deepEqual(links, [{ from: "r5", type: "FS", lagDays: 3 }], text);
  }
});

test("⛔ every type, a lead, an implied FS, any case and spacing", () => {
  const { links, errors } = parsePredecessorCell("2SS-1ed, 3 ff + 2 ED, 4+1ed, 5SF+4Ed", ROWS, "r1");
  assert.deepEqual(errors, []);
  assert.deepEqual(links, [
    { from: "r2", type: "SS", lagDays: -1, lagElapsed: true },
    { from: "r3", type: "FF", lagDays: 2, lagElapsed: true },
    { from: "r4", type: "FS", lagDays: 1, lagElapsed: true },
    { from: "r5", type: "SF", lagDays: 4, lagElapsed: true },
  ]);
});

test("⚠ a ZERO elapsed lag is no lag — no flag is stored for it", () => {
  // `+0ed` schedules exactly as `+0d` (the engine snaps both to the successor's next working
  // moment), so storing the flag would only be a difference nobody can see.
  const { links } = parsePredecessorCell("2FS+0ed, 3ed", ROWS, "r1");
  assert.deepEqual(links, [
    { from: "r2", type: "FS", lagDays: 0 },
    { from: "r3", type: "FS", lagDays: 0 },
  ]);
});

test("⛔ what is not a lag is still refused, and the hint names the elapsed form", () => {
  for (const bad of ["2FS+3e", "2FS+3edd", "2FS+3eed", "2FS+3xd", "2FS+ed"]) {
    const { links, errors } = parsePredecessorCell(bad, ROWS, "r1");
    assert.deepEqual(links, [], bad);
    assert.equal(errors.length, 1, bad);
  }
  assert.match(parsePredecessorCell("nonsense", ROWS, "r1").errors[0], /12FS\+3ed/);
});

test("⛔ the stored form carries it — `r5:FS:3ed` — and reads back", () => {
  const link = { from: "r5", type: "FS" as const, lagDays: 3, lagElapsed: true };
  assert.equal(encodeLink(link), "r5:FS:3ed");
  assert.deepEqual(decodeLink("r5:FS:3ed"), link);
  assert.deepEqual(decodeLink("r5:SS:-1ed"), { from: "r5", type: "SS", lagDays: -1, lagElapsed: true });
  assert.deepEqual(readLinks(["r5:FS:3ed", "r2:FF:2"]), [link, { from: "r2", type: "FF", lagDays: 2 }]);
});

test("control: a working-day link is stored and read EXACTLY as before — old files are untouched", () => {
  assert.equal(encodeLink({ from: "r5", type: "FS", lagDays: 3 }), "r5:FS:3");
  assert.equal(encodeLink({ from: "r5", type: "FS", lagDays: 3, lagElapsed: false }), "r5:FS:3");
  assert.deepEqual(decodeLink("r5:FS:3"), { from: "r5", type: "FS", lagDays: 3 });
  assert.deepEqual(decodeLink("r5:FS:-2"), { from: "r5", type: "FS", lagDays: -2 });
  assert.equal(encodeLink({ from: "r5", type: "FS", lagDays: 0, lagElapsed: true }), "r5:FS:0", "zero is never marked");
  assert.equal(decodeLink("r5:FS:3d"), null, "a suffix that is not `ed` is not a lag");
  assert.equal(decodeLink("r5:FS:xed"), null);
});

test("⛔ the cell shows it back as typed — `5+3ed`, `2SS-1ed` — and that text parses to the same links", () => {
  const typed = "5+3ed, 2SS-1ed, 3FF+2d, 4";
  const { links } = parsePredecessorCell(typed, ROWS, "r1");
  const shown = formatPredecessorCell(links, ROWS);
  assert.equal(shown, "5+3ed, 2SS-1ed, 3FF+2d, 4");
  assert.deepEqual(parsePredecessorCell(shown, ROWS, "r1").links, links, "display round-trips");
  // And through the stored form, which is what a reload reads.
  assert.equal(formatPredecessorCell(readLinks(links.map(encodeLink)), ROWS), shown);
});

test("⛔ one lag wording everywhere: the Gantt label, and the lag text", () => {
  assert.equal(formatLag(3, true), "+3ed");
  assert.equal(formatLag(-1, true), "-1ed");
  assert.equal(formatLag(3), "+3d", "control");
  assert.equal(formatLag(0, true), "", "no lag is nothing, elapsed or not");
  assert.equal(lagLabel(3, true), "+3ed");
  assert.equal(lagLabel(3), "+3d", "control");
  assert.equal(lagLabel(0, true), null);
});

test("⛔ the bar menu's link list knows a link is elapsed", () => {
  const sheet = createScheduleSheet("Links");
  const pred = sheet.columns.find((c) => c.system === "predecessors")!.id;
  const a = createRow({}, null, orderBetween(null, null));
  const b = createRow({ [pred]: [`${a.id}:FS:3ed`] }, null, orderBetween(String(a.order), null));
  const c = createRow({ [pred]: [`${a.id}:FS:3`] }, null, orderBetween(String(b.order), null));
  const s = { ...sheet, rows: [a, b, c] };
  const out = linksOf(s, String(a.id)).successors;
  assert.deepEqual(
    out.map((e) => [e.rowId, e.lagDays, e.lagElapsed ?? false]),
    [
      [String(b.id), 3, true],
      [String(c.id), 3, false],
    ],
  );
});
