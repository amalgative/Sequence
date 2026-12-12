/**
 * §2.2's `column.convertType`.
 *
 * ⚠⚠ **The only one of the menu audit's invariant 9 gaps that needed a GUARD.**
 * `Data ▸ Column type ▸ …` named seven `column.type.<t>` actions, none
 * registered, while the Views panel's own converter worked — so a person could
 * and an agent could not. Sorting and constraints are reversible ways of looking
 * at the same data; a conversion DESTROYS cells, which is what `plan.md`
 * invariant 4 is for.
 *
 * ⚠ The shape is `schedule.setDataDate`'s on purpose: this repo already decided
 * how a destructive bulk operation behaves, and a second answer would be a
 * second thing to learn.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { createScheduleSheet, createRow, createColumn } from "../model/factory";
import { CREATABLE_COLUMN_TYPES } from "../model/column";

/**
 * ⚠ A guarded action is REFUSED without consent — `plan.md` §3.1, and
 * `docs/hosting.md` §2.11 requires the server to enforce the same rather than
 * trust the client. The menu bar supplies this after asking; a test must too.
 */
const CONSENT = { consent: "proposal" } as const;

const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");
const res = (r: unknown) => (r as { result: Record<string, unknown> }).result;
const columnNamed = (n: string) =>
  useSheetStore.getState().sheet.columns.find((c) => c.name === n)!;

/** A user column holding one clean number and one value no number can hold. */
function sheet() {
  const base = createScheduleSheet("Programme");
  const ref = createColumn("Ref", "text");
  useSheetStore.getState().setSheet({
    ...base,
    columns: [...base.columns, ref],
    rows: [createRow({ [ref.id]: "42" }), createRow({ [ref.id]: "Phase 1" }), createRow({})],
  });
  return ref;
}

test("⚠⚠ called without `apply` it converts NOTHING and reports the loss", async () => {
  const ref = sheet();
  const r = await conductor.dispatch("column.convertType", { column: "Ref", to: "number" }, CONSENT);
  assert.equal(err(r), "");

  const out = res(r);
  assert.equal(out.applied, false);
  assert.equal(out.from, "text");
  assert.equal(out.to, "number");
  assert.equal(out.clean, 1, '"42" converts cleanly');
  assert.equal(out.emptied, 1, '"Phase 1" cannot be a number and WOULD be emptied');
  assert.equal(out.blank, 1, "an already-empty cell is not a loss");
  assert.equal(out.needsConfirmation, true);

  // The whole point: nothing moved.
  assert.equal(columnNamed("Ref").type, "text");
  assert.equal(useSheetStore.getState().sheet.rows[1].cells[ref.id], "Phase 1");
});

test("`apply: true` accepts the preview and carries it out", async () => {
  const ref = sheet();
  const r = await conductor.dispatch(
    "column.convertType",
    { column: "Ref", to: "number", apply: true },
    CONSENT,
  );
  assert.equal(res(r).applied, true);
  assert.equal(columnNamed("Ref").type, "number");
  assert.equal(useSheetStore.getState().sheet.rows[0].cells[ref.id], 42);
  // ⚠ The destructive half really is destructive — this is what the preview was
  // warning about, and asserting it keeps the warning honest.
  assert.equal(useSheetStore.getState().sheet.rows[1].cells[ref.id], null);
});

test("⚠ it defaults to the SELECTED column, so the menu needs no prompt", async () => {
  const ref = sheet();
  const s = useSheetStore.getState();
  s.select(s.sheet.rows[0].id as never, ref.id as never);

  const r = await conductor.dispatch("column.convertType", { to: "number", apply: true }, CONSENT);
  assert.equal(err(r), "");
  assert.equal(columnNamed("Ref").type, "number");
});

test("with nothing selected and no column named, it says so", async () => {
  sheet();
  const s = useSheetStore.getState();
  s.select(null as never, null as never);
  const r = await conductor.dispatch("column.convertType", { to: "number" }, CONSENT);
  assert.match(err(r), /Select a column first, or name one/);
});

test("⚠ a SYSTEM column is refused LOUDLY while the schedule is on (§2.3)", async () => {
  sheet();
  // The store returns the sheet untouched for this case, so a silent pass-through
  // would report success and change nothing — the failure this guards.
  const r = await conductor.dispatch(
    "column.convertType",
    { column: "Duration", to: "text", apply: true },
    CONSENT,
  );
  assert.match(err(r), /system column/);
  assert.equal(columnNamed("Duration").type, "duration");
});

test("converting to the type it already is is a no-op that says so", async () => {
  sheet();
  const r = await conductor.dispatch("column.convertType", { column: "Ref", to: "text" }, CONSENT);
  assert.equal(res(r).applied, false);
  assert.match(String(res(r).unchanged), /already text/);
});

test("an unknown column names what the sheet has", async () => {
  sheet();
  const r = await conductor.dispatch("column.convertType", { column: "Nope", to: "text" }, CONSENT);
  assert.match(err(r), /No column "Nope"/);
});

test("⚠⚠ dispatched WITHOUT consent it is refused outright, not downgraded", async () => {
  const ref = sheet();
  const r = await conductor.dispatch("column.convertType", { column: "Ref", to: "number" });
  // ⚠ `ok: false` here, not a refusal inside `result` — the guard rejects before
  // the handler runs at all, which is the distinction §3.1 draws.
  assert.equal((r as { ok: boolean }).ok, false);
  assert.equal(columnNamed("Ref").type, "text");
  assert.equal(useSheetStore.getState().sheet.rows[1].cells[ref.id], "Phase 1");
});

test("⚠⚠ a column cannot be CONVERTED to a type nobody may create", async () => {
  /**
   * The same refusal `column.insert` makes, at the other door. `insert` takes
   * `z.enum(CREATABLE_COLUMN_TYPES)`; this took `z.enum(COLUMN_TYPES)` — the full
   * list — so a type nobody may create could be arrived at by converting into it.
   *
   * ⚠⚠ Found by asking whether a `quantity` column can exist in a real sheet. It
   * could, by exactly this route, and the result was a value on screen that was
   * absent from the deliverable: the grid reads a bound quantity out of
   * `sheet.quantityBindings` and showed `42.50 m3`, while `rowDetailFields` and
   * the plot know nothing about quantities, so the same cell exported BLANK.
   *
   * ⚠ Reachable by an AGENT and never by a person — the menu names seven authored
   * types explicitly. Invariant 9's asymmetry running the wrong way.
   */
  sheet();
  const before = columnNamed("Ref").type;
  for (const to of ["quantity", "formula", "commentCount", "predecessors", "resourceAssignment"]) {
    const r = await conductor.dispatch("column.convertType", { column: "Ref", to, apply: true }, CONSENT);
    /**
     * ⚠⚠ **This accepted EITHER door until 2026-08-23** — `r.ok === false` OR a
     * handler `error` string — which is exactly why the schema could go on
     * advertising twelve types it would refuse without any test noticing. An
     * assertion that passes in both states distinguishes nothing.
     *
     * The refusal must come from the SCHEMA now: `dispatch` validates before any
     * handler runs, so a type outside `CREATABLE_COLUMN_TYPES` never reaches the
     * handler at all. If this ever reads `ok: true` with an `error`, the enum has
     * been widened back and the guard has moved into the handler again.
     */
    assert.equal(r.ok, false, `converting to "${to}" was not refused by the schema`);
    assert.match(String(r.ok === false ? r.error : ""), /Invalid params for column\.convertType/);
  }
  assert.equal(columnNamed("Ref").type, before, "a refused conversion still changed the column");
});

test("⚠⚠ the PUBLISHED schema advertises only creatable types — the surface an agent reads", () => {
  /**
   * ⚠⚠ **The defect this closes was invisible to every behavioural test.** The
   * handler refused correctly from 2026-08-21; `manifest()` went on offering all
   * 22 types for two more days. An agent picks what to ask for by reading the
   * JSON Schema, so an action whose enum lists twelve types it will reject is
   * inviting twelve failures — invariant 9's asymmetry, running the wrong way.
   *
   * ⚠ Asserted against `manifest()` rather than the zod object, because the
   * manifest is what actually crosses the MCP boundary. Reading the source enum
   * would pass while `zodToJsonSchema` dropped it.
   *
   * ⚠ Both doors, in one assertion: `column.insert` and `column.convertType` must
   * advertise the SAME list, or a type can be arrived at that cannot be authored.
   */
  const enumOf = (action: string, param: string) => {
    const tool = conductor.manifest().find((a) => a.name === action);
    assert.ok(tool, `${action} is not registered`);
    const schema = tool.inputSchema as { properties: Record<string, { enum?: string[] }> };
    return schema.properties[param]?.enum;
  };

  assert.deepEqual(enumOf("column.convertType", "to"), [...CREATABLE_COLUMN_TYPES]);
  assert.deepEqual(
    enumOf("column.convertType", "to"),
    enumOf("column.insert", "type"),
    "the two doors advertise different types — one of them can be arrived at and not authored",
  );

  // ⚠ The other direction: a guard that refused everything would pass the above.
  for (const authored of ["text", "number", "date"]) {
    assert.ok(enumOf("column.convertType", "to")?.includes(authored), `${authored} is not offered`);
  }
  for (const derived of ["quantity", "formula", "predecessors"]) {
    assert.ok(!enumOf("column.convertType", "to")?.includes(derived), `${derived} is still offered`);
  }
});

test("⚠ and the authored types still convert, so the guard did not close the door", async () => {
  // The other direction of the same guard: a refusal that refused everything
  // would pass the test above and break the feature.
  sheet();
  const r = await conductor.dispatch("column.convertType", { column: "Ref", to: "number", apply: true }, CONSENT);
  assert.equal(r.ok, true);
  assert.equal(columnNamed("Ref").type, "number");
});
