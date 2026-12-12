/**
 * What survives being read back out of a `.ammg` file.
 *
 * ## ⛔⛔ SIX SURVIVING MUTANTS IN THE FILE FORMAT ITSELF
 *
 * The first honest sweep of `io/amsq.ts` — 2026-09-17 — returned **6 survivors
 * of 21**, and five of the six are the same line: the guard deciding whether a
 * persisted history entry is well-formed.
 *
 * ```
 * :167  typeof e.id === "string"      → !==
 * :167  typeof e.at === "number"      → !==
 * :167  typeof e.rowId === "string"   → !==
 * :167  … && …                        → ||   (twice, at both positions)
 * :250  typeof r === "object" && r !== null → ||
 * ```
 *
 * ⚠⚠ **Every one of those leaves the file opening normally**, which is why
 * nothing caught them. Inverted, the guard admits malformed entries into the
 * sheet; loosened to `||`, it admits anything with one plausible field. Either
 * way the schedule loads and the damage is in what the history panel then holds.
 *
 * ▶ The comment above that guard states the judgement being defended: *"nothing
 * that should be able to make a programme unopenable — the file's value is the
 * schedule, and refusing the whole document because one log line is malformed
 * trades something irreplaceable for something that is merely useful."* That is
 * a deliberate trade, and until now nothing tested either half of it: neither
 * that a bad entry is dropped, nor that the document still opens.
 */

/*
 * ## ✅ AND THE WHOLE PATH HAS BEEN DRIVEN — 2026-09-17
 *
 * Everything below is unit-level, and this file is about DATA LOSS, so the round
 * trip was also driven through the running app: edit a schedule, **File ▸ Save
 * as…**, **File ▸ Open…**, and compare row by row **by id** — parent, sort key,
 * name, duration and links. Eight rows, nothing changed, the accented rename
 * (`Excavate — RENAMED ✎ Béton`) intact, and the reopened sheet **still
 * schedules**: 8 tasks, finish 2026-02-05.
 *
 * ⚠⚠ **THE FIRST VERSION OF THAT DRIVE PASSED FOR FREE AND I ALMOST KEPT IT.**
 * The store already holds the right data, so an `Open` that silently did nothing
 * — cancelled, threw unseen, resolved null — would compare the live sheet with
 * itself and report a perfect round trip. ▶ The sheet is now DAMAGED between the
 * save and the open, and the damage must be gone afterwards. Without that, every
 * assertion after the open is worthless.
 */

/*
 * ## ✅ UNDO ACROSS A REOPEN — DRIVEN 2026-09-17
 *
 * ⛔⛔ **THE UNDO STACK MUST NOT SURVIVE OPENING A FILE**, and now something has
 * checked. Undoing after an open would apply a reversal computed against the
 * PREVIOUS document to this one — not "undo", but corruption wearing a feature's
 * clothes. Driven: edit, Undo, Redo (through the Edit menu, not the store), save,
 * reopen — `canUndo` and `canRedo` are both **false** afterwards, and the edit
 * itself is present in the reopened document.
 * ⚠ The control matters as much: `canUndo` is asserted TRUE immediately before
 * the open, or "the stack is empty" is satisfied by a build that never had one.
 * ⚠ §13.4's history LOG is the durable record; the undo stack is deliberately not.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { historyOf, deserialize, serialize } from "./amsq";
import { createScheduleSheet } from "../model/factory";

/** A well-formed persisted entry, as `historyOf` requires it. */
const entry = (over: Record<string, unknown> = {}) => ({
  id: "h1",
  at: 1_700_000_000_000,
  rowId: "row_1",
  ...over,
});

const doc = (history: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ schemaVersion: 1, history, ...extra });

test("⛔⛔ EVERY FIELD OF A HISTORY ENTRY IS CHECKED, AND EACH ONE ALONE IS ENOUGH TO DROP IT", () => {
  /*
   * Five of the six survivors lived here. Inverting any single field's test — or
   * turning either `&&` into `||` — still opens the file, so the only observable
   * is WHICH entries come back.
   *
   * ⛔ Each field is broken ON ITS OWN, with the other two left valid. Breaking
   * them together passes against a guard that only checks one of the three.
   */
  const good = entry();
  for (const [field, bad] of [
    ["id", 7],
    ["at", "yesterday"],
    ["rowId", null],
  ] as const) {
    const { entries } = historyOf(doc([good, entry({ [field]: bad })]));
    assert.deepEqual(
      entries.map((e) => e.id),
      ["h1"],
      `an entry whose ${field} has the wrong type must be dropped, and the good one kept`,
    );
  }

  /*
   * ⚠ THE `||` MUTATIONS, which the field tests above cannot reach: with `||` an
   * entry needs only ONE plausible field to be admitted. So an object that is
   * wrong in TWO places but right in a third must still be refused.
   */
  const { entries } = historyOf(doc([entry({ id: 7, at: "no" }), entry({ at: "no", rowId: 7 })]));
  assert.deepEqual(entries, [], "⛔ one valid field out of three is not a valid entry");
});

test("⛔⛔ A MALFORMED ENTRY DROPS THE ENTRY, NEVER THE DOCUMENT", () => {
  /*
   * The trade the guard exists to make, stated in its own comment: the file's
   * value is the schedule, and refusing a whole programme because one log line is
   * malformed trades something irreplaceable for something merely useful.
   *
   * ⚠ Asserted from BOTH sides — that the bad entry goes AND that everything else
   * survives — because a guard that threw would also satisfy "the bad entry is
   * not in the result".
   */
  const json = doc([entry({ id: "h1" }), null, "not an object", 42, entry({ id: "h2" })]);
  const { entries } = historyOf(json);
  assert.deepEqual(entries.map((e) => e.id), ["h1", "h2"], "the good entries are untouched");
});

test("⛔⛔ AN UNREADABLE FILE IS EMPTY HISTORY, NOT A THROW", () => {
  // ⚠ `historyOf` is called on a document already being opened. Throwing here
  // turns a readable schedule into an unopenable one over its log.
  for (const bad of ["", "{", "null", "[]", '{"history":"not an array"}']) {
    assert.doesNotThrow(() => historyOf(bad), `historyOf(${JSON.stringify(bad)}) must not throw`);
  }
  assert.deepEqual(historyOf("{").entries, []);
});

test("⚠ `historyTotal` IS TRUSTED ONLY WHEN IT IS A NUMBER", () => {
  /*
   * The count is what the panel shows as "N earlier entries, dropped". A string
   * or a missing key must fall back to what was actually read, or the panel
   * claims a number of entries nobody can account for.
   */
  assert.equal(historyOf(doc([entry()], { historyTotal: 900 })).total, 900, "a real count is kept");
  assert.equal(historyOf(doc([entry()], { historyTotal: "lots" })).total, 1, "a bad one falls back");
  assert.equal(historyOf(doc([entry(), entry({ id: "h2" })])).total, 2, "and absence falls back");
});

test("⛔⛔ A NULL ROW IN A LEGACY FILE IS NAMED, not spread into an object", () => {
  /*
   * The sixth survivor, at :250: `typeof r === "object" && r !== null` → `||`.
   * `typeof null` IS `"object"`, so `&&` refuses null and `||` admits it — and
   * `{ ...null }` is legal JavaScript, quietly producing `{}`.
   *
   * ⚠⚠ **Both versions refuse the file, so the outcome is not the difference —
   * the DIAGNOSIS is.** Measured on a legacy-shaped document (rows stripped of
   * their sort keys, one null punched in):
   *
   *   `&&`  "This file's contents could not be read: Expected object, received null"
   *   `||`  "This file's contents could not be read: Required"
   *
   * The first names the defect. The second is a symptom: the null became
   * `{order: "…"}`, which then failed for a MISSING ID — a complaint about a
   * field the file never had a problem with, sending the reader to the wrong
   * place in a file they cannot open.
   *
   * ⚠ `migrateRowOrder` runs BEFORE `SheetSchema.safeParse`, which is why a null
   * reaches it at all; and this path only runs for a file written before rows
   * carried sort keys, which is exactly the file nobody has to hand. That is how
   * it survived.
   */
  const sheet = createScheduleSheet("S");
  const json = JSON.parse(serialize(sheet)) as { sheet: { rows: unknown[] } };
  // A schema-1 file: no row carries a sort key.
  json.sheet.rows = (json.sheet.rows as Record<string, unknown>[]).map(({ order: _drop, ...rest }) => rest);
  json.sheet.rows.unshift(null);

  assert.throws(
    () => deserialize(JSON.stringify(json)),
    (e: unknown) => {
      const said = String((e as Error).message);
      assert.match(said, /received null/, `the refusal must name the null row — it said: ${said}`);
      return true;
    },
  );

  /*
   * ⚠ THE CONTROL: the same legacy file WITHOUT the null must open, and every row
   * must come back with a sort key. Without this, the assertion above is
   * satisfied by a migration that refuses every schema-1 file ever written.
   */
  const clean = JSON.parse(serialize(sheet)) as { sheet: { rows: Record<string, unknown>[] } };
  clean.sheet.rows = clean.sheet.rows.map(({ order: _drop, ...rest }) => rest);
  // ⚠ `deserialize` returns the SHEET, not a document wrapper.
  const opened = deserialize(JSON.stringify(clean));
  assert.equal(opened.rows.length, sheet.rows.length, "a legacy file still opens");
  assert.ok(
    opened.rows.every((r) => typeof r.order === "string" && r.order.length > 0),
    "and every row leaves with a sort key",
  );
});
