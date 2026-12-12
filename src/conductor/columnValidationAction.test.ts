/**
 * §2.2's `column.setValidation`.
 *
 * ⚠⚠ **This action exists because the rules were unauthorable, not unwritten.**
 * `coerce.ts`'s `validate()` implements required, unique, min, max, pattern and
 * restrict-to-list, and `Grid.tsx` has always called it on every cell commit —
 * but a grep for `validation:` across `src/` returned exactly one line, its own
 * schema declaration. With no writer, `col.validation` was always `undefined`
 * and `validate()` returned `null` on its first line for every cell shipped.
 *
 * ⚠ The grid's header menu covers only the three BOOLEAN rules, because a
 * `ContextMenu` cannot take a typed value and this product has no dialog
 * primitive. `min`, `max` and `pattern` are reachable through this action and
 * nowhere else, which is why these tests carry them.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { createScheduleSheet } from "../model/factory";
import { validate } from "../model/coerce";

/**
 * ⚠ A refusal comes back as `{ ok: true, result: { error } }`, not `ok: false` —
 * `dispatch` reserves `ok: false` for an unknown action, bad params or a throw.
 * `settingsActions.test.ts` carries the same helper for the same reason.
 */
const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");

function sheetWithOneColumn(): string {
  useSheetStore.getState().setSheet(createScheduleSheet());
  useSheetStore.getState().addRow();
  return useSheetStore.getState().sheet.columns[0].id;
}

const columnOf = (id: string) =>
  useSheetStore.getState().sheet.columns.find((c) => c.id === id)!;

test("column.setValidation authors a rule and it reaches validate()", async () => {
  const columnId = sheetWithOneColumn();
  assert.equal(columnOf(columnId).validation, undefined);

  await conductor.dispatch("column.setValidation", { columnId, required: true });
  assert.deepEqual(columnOf(columnId).validation, { required: true });
  assert.match(validate("", columnOf(columnId)) ?? "", /is required/);
});

test("⚠ a partial call MERGES rather than replacing — one rule must not drop another", async () => {
  // Every param is optional so a caller can change one rule. If that replaced
  // the object, every partial call would be silently destructive: an agent
  // setting `required` would drop a `pattern` somebody had authored.
  const columnId = sheetWithOneColumn();
  await conductor.dispatch("column.setValidation", { columnId, pattern: "^[A-Z]" });
  await conductor.dispatch("column.setValidation", { columnId, required: true });

  assert.deepEqual(columnOf(columnId).validation, { pattern: "^[A-Z]", required: true });
  assert.match(validate("excavate", columnOf(columnId)) ?? "", /required format/);
});

test("⚠ a rule can be turned back OFF, which merging must not prevent", async () => {
  // The mirror of the merge: `false` is a value, not an absence. A merge that
  // skipped falsey values would make a ticked rule impossible to untick, and
  // the header menu toggles by sending exactly this.
  const columnId = sheetWithOneColumn();
  await conductor.dispatch("column.setValidation", { columnId, required: true });
  await conductor.dispatch("column.setValidation", { columnId, required: false });

  assert.deepEqual(columnOf(columnId).validation, { required: false });
  assert.equal(validate("", columnOf(columnId)), null, "an unticked rule still refused a value");
});

test("⚠ a broken regular expression is REFUSED at authoring time, not swallowed later", async () => {
  // `validate()` catches a bad regex and returns null — "a config bug, not the
  // user's problem" — which is right when CHECKING and wrong when AUTHORING: it
  // would accept the rule and then never enforce it, which looks exactly like a
  // validation rule that does not work.
  const columnId = sheetWithOneColumn();
  const res = await conductor.dispatch("column.setValidation", {
    columnId,
    pattern: "([unclosed",
  });

  assert.match(err(res), /not a valid regular expression/i);
  assert.equal(columnOf(columnId).validation, undefined, "the bad pattern was stored anyway");
});

test("clear removes every rule", async () => {
  const columnId = sheetWithOneColumn();
  await conductor.dispatch("column.setValidation", { columnId, required: true, min: 3 });
  assert.deepEqual(columnOf(columnId).validation, { required: true, min: 3 });

  await conductor.dispatch("column.setValidation", { columnId, clear: true });
  assert.equal(columnOf(columnId).validation, undefined);
});

test("an unknown column is refused by message rather than silently doing nothing", async () => {
  sheetWithOneColumn();
  const res = await conductor.dispatch("column.setValidation", {
    columnId: "col_does_not_exist",
    required: true,
  });
  assert.match(err(res), /No such column/);
});
