/**
 * §16.2's `schedule.exportStatus` — the two entry counts and the empty-document
 * note. Sweep twenty-three left all three alive.
 *
 * ⚠⚠ **THE DEFAULT SHEET CANNOT SEE TWO OF THE THREE, AND IT IS THE SHEET EVERY
 * OTHER CONDUCTOR TEST USES.** `demoSheet()` has no quantity bindings, so the
 * document comes back with `entries: []` — and on an empty list
 * `filter(e => e.kind === "phase").length` and `filter(e => e.kind !== "phase").length`
 * **are both 0.** A test that dispatches this action against the default store
 * asserts `phases === 0, links === 0` and passes under both mutants.
 * ▶▶ **Only a document holding entries of BOTH kinds discriminates**, which means
 * this file has to build a bound programme rather than reuse the demo sheet.
 *
 * ⛔⛔ **AND THE TWO COUNTS MUST NOT BE EQUAL.** `phases` inverted counts the LINK
 * entries and `links` inverted counts the PHASE entries — so on a fixture with
 * one phase and one link, both mutants return the number the original returns and
 * the whole file proves nothing. The fixture below puts **three rows in ONE
 * phase, each bound to a DIFFERENT link**, giving 1 phase entry and 3 link
 * entries: the readings are 1, 3, 3, 1 and every one of them is distinct.
 * ⚠ That asymmetry is not contrived — it is the normal shape. `buildScheduleStatusDocument`
 * emits one entry per distinct phase NAME and one per distinct LINK id, and a
 * phase is a grouping of links by construction.
 *
 * ⚠ The `note` row (`entries.length === 0`) is the one the default sheet CAN see,
 * and it is asserted in both directions: an empty document must carry the
 * sentence, and a populated one must carry `null`. Inverted, each becomes the
 * other — a populated export would tell the reader nothing is bound, which is the
 * quiet direction: the document is right and the sentence beside it is a lie.
 *
 * ⚠ Every date here comes from the real engine through a real sheet, on
 * `model/scheduleStatus.test.ts`'s rule: a hand-built result would model a
 * schedule the engine may never produce.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { createRow, createScheduleSheet, demoSheet } from "../model/factory";
import { findSystemColumn } from "../model/column";
import type { Sheet } from "../model/sheet";
import type { CellValue } from "../model/index";
import type { ExportedLink } from "../model/quantityLink";

type Status = { text: string; dataDate: string | null; phases: number; links: number; note: string | null };

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};

const link = (id: string, phase: string): ExportedLink => ({
  id,
  name: `Element ${id}`,
  measure: "volume",
  value: 12.4,
  unit: "m³",
  basisText: "net volume",
  elementCount: 3,
  phase,
});

/**
 * Three rows in ONE phase, each bound to a DIFFERENT link.
 *
 * ⚠ **1 phase entry and 3 link entries — the counts must differ**, or the two
 * `filter` mutants return exactly what the original returns. See the header.
 */
const PHASE = "Substructure";
const bound = (): Sheet => {
  const base = createScheduleSheet();
  const nameCol = base.columns[0]!.id;
  const durationCol = findSystemColumn(base.columns, "duration" as never)!.id;
  const rows = ["Piling", "Pile caps", "Ground slab"].map((name) => {
    const cells: Record<string, CellValue> = { [nameCol]: name, [durationCol]: "5" };
    return createRow(cells);
  });
  return {
    ...base,
    rows,
    schedule: { ...base.schedule, dataDate: "2026-01-12" },
    quantityBindings: rows.map((row, i) => ({
      rowId: row.id,
      columnId: nameCol,
      linkId: `lnk_${i + 1}`,
      accepted: link(`lnk_${i + 1}`, PHASE),
    })),
  };
};

const statusOf = async () => ok<Status>(await conductor.dispatch("schedule.exportStatus", {}));

// ── the fixture itself ───────────────────────────────────────────────────────

test("⚠⚠ the fixture yields UNEQUAL counts — 1 phase, 3 links — or nothing below discriminates", async () => {
  useSheetStore.getState().setSheet(bound());
  const s = await statusOf();
  assert.equal(s.phases, 1, "the three rows must share ONE phase");
  assert.equal(s.links, 3, "each row must carry a DIFFERENT link");
  assert.notEqual(s.phases, s.links, "equal counts make both filter mutants invisible");
});

// ── the two counts ───────────────────────────────────────────────────────────

test("⚠⚠ `phases` counts the PHASE entries — inverted it counts the links", async () => {
  useSheetStore.getState().setSheet(bound());
  const s = await statusOf();
  const doc = JSON.parse(s.text) as { entries: { kind: string }[] };
  const actual = doc.entries.filter((e) => e.kind === "phase").length;
  assert.equal(s.phases, actual, "the reported phase count does not match the document it describes");
  assert.equal(s.phases, 1);
});

test("⚠⚠ `links` counts the LINK entries — inverted it counts the phases", async () => {
  useSheetStore.getState().setSheet(bound());
  const s = await statusOf();
  const doc = JSON.parse(s.text) as { entries: { kind: string }[] };
  const actual = doc.entries.filter((e) => e.kind === "link").length;
  assert.equal(s.links, actual, "the reported link count does not match the document it describes");
  assert.equal(s.links, 3);
});

test("⚠ the two counts together account for every entry in the document", async () => {
  useSheetStore.getState().setSheet(bound());
  const s = await statusOf();
  const doc = JSON.parse(s.text) as { entries: unknown[] };
  assert.equal(s.phases + s.links, doc.entries.length, "an entry is neither a phase nor a link");
});

// ── the empty-document note, in both directions ──────────────────────────────

test("⚠⚠ a POPULATED document carries no note — the sentence would be a lie", async () => {
  useSheetStore.getState().setSheet(bound());
  const s = await statusOf();
  assert.equal(s.note, null, "a document that colours three links claims nothing is bound");
});

test("⚠⚠ an EMPTY document carries the sentence — zero is the answer needing explaining", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  const s = await statusOf();
  const doc = JSON.parse(s.text) as { entries: unknown[] };
  assert.equal(doc.entries.length, 0, "demoSheet must have no quantity bindings for this direction");
  assert.equal(s.phases, 0);
  assert.equal(s.links, 0);
  assert.match(
    s.note ?? "",
    /No row is bound to a Build quantity/,
    "an empty export said nothing, which reads as a broken export",
  );
});

test("schedule.exportStatus supports Draft BIM and Redline 3D 4D presets with additive metadata", async () => {
  useSheetStore.getState().setSheet(bound());
  const draft = ok<Status & { preset: string; targetApp: string; filename: string; phaseNames: string[] }>(
    await conductor.dispatch("schedule.exportStatus", { preset: "draft-bim" }),
  );
  assert.equal(draft.preset, "draft-bim");
  assert.equal(draft.targetApp, "Draft BIM");
  assert.ok(draft.filename.endsWith("-draft-4d.amsts"));
  assert.deepEqual(draft.phaseNames, [PHASE]);

  const redline = ok<Status & { preset: string; targetApp: string; filename: string; phaseNames: string[] }>(
    await conductor.dispatch("schedule.exportStatus", { preset: "redline-4d" }),
  );
  assert.equal(redline.preset, "redline-4d");
  assert.equal(redline.targetApp, "Redline 3D");
  assert.ok(redline.filename.endsWith("-redline-4d.amsts"));
});
