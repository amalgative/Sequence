/**
 * §2.1's cell pickers at the agent's door — `column.choices`, and `column.insert`'s
 * `symbolSet`.
 *
 * ⚠⚠ Invariant 9's other direction: the picker shows a person the symbol palette
 * and the people a contact column knows. Without `column.choices` an agent writing
 * a status or an owner guesses the spelling.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { usePermissionsStore } from "../state/permissionsStore";
import { demoSheet } from "../model/factory";
import { ResourceSchema } from "../model/resource";
import { AssignmentSchema } from "../model/permissions";
import { newId } from "../model/ids";
import { describe } from "../ui/resultSentence";

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
  useResourcePoolStore.setState({
    pool: [
      ResourceSchema.parse({ id: newId("resource"), kind: "person", name: "Sam Reid" }),
      ResourceSchema.parse({ id: newId("resource"), kind: "equipment", name: "Tower crane" }),
    ],
  });
  usePermissionsStore.setState({
    assignments: [
      AssignmentSchema.parse({ id: newId("permission"), principal: { kind: "user", id: "ana@firm.example" }, role: "editor", scope: "workspace" }),
    ],
    dynamicViews: [],
    mentionGrants: [],
  });
}

const result = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.error)}`);
  return r.result as T;
};
const col = (name: string) => useSheetStore.getState().sheet.columns.find((c) => c.name === name)!;

type Choices = {
  error?: string;
  type?: string;
  symbolSet?: string;
  free?: boolean;
  many?: boolean;
  choices?: { value: string; mark?: string; from?: string }[];
};

test("column.insert stores the SYMBOL SET it was asked for, and the traffic light when it was not", async () => {
  reset();
  const r = result<{ symbolSet?: string }>(await conductor.dispatch("column.insert", { name: "Priority", type: "symbol", symbolSet: "priority" }));
  assert.equal(r.symbolSet, "priority");
  assert.equal(col("Priority").options.symbolSet, "priority");
  await conductor.dispatch("column.insert", { name: "RAG", type: "symbol" });
  assert.equal(col("RAG").options.symbolSet, "ryg", "a new symbol column must SAY which set it is");
});

test("⚠ a symbol set named for a non-symbol column is REFUSED, not dropped", async () => {
  reset();
  const before = useSheetStore.getState().sheet.columns.length;
  const r = result<{ error?: string }>(await conductor.dispatch("column.insert", { name: "Notes", type: "text", symbolSet: "stars" }));
  assert.match(r.error ?? "", /symbol column/);
  assert.equal(useSheetStore.getState().sheet.columns.length, before, "the column was added anyway");
});

test("⚠⚠ column.choices lists a SYMBOL column's set, with its marks, and says nothing else is accepted", async () => {
  reset();
  await conductor.dispatch("column.insert", { name: "Priority", type: "symbol", symbolSet: "priority" });
  const r = result<Choices>(await conductor.dispatch("column.choices", { column: "Priority" }));
  assert.equal(r.symbolSet, "priority");
  assert.equal(r.free, false);
  assert.deepEqual(r.choices, [
    { value: "High", mark: "↑" },
    { value: "Medium", mark: "→" },
    { value: "Low", mark: "↓" },
  ]);
});

test("⚠⚠ column.choices on the OWNER offers members, the pool's PEOPLE and names already used — free, one person", async () => {
  reset();
  const owner = useSheetStore.getState().sheet.columns.find((c) => c.system === "owner")!;
  const rowId = useSheetStore.getState().sheet.rows[0].id;
  useSheetStore.getState().setCell(rowId, owner.id, "Dana Whitfield");
  const r = result<Choices>(await conductor.dispatch("column.choices", { column: owner.id }));
  const names = (r.choices ?? []).map((c) => c.value);
  assert.ok(names.includes("ana@firm.example"), "a member is missing");
  assert.ok(names.includes("Sam Reid"), "the pool's person is missing");
  assert.ok(names.includes("Dana Whitfield"), "a name already on the sheet is missing");
  assert.ok(!names.includes("Tower crane"), "a MACHINE was offered as a contact");
  assert.equal(r.free, true, "a contact must accept a new person");
  assert.equal(r.many, false, "the Owner is one person");
  assert.equal(r.choices?.find((c) => c.value === "Sam Reid")?.from, "resource");
});

test("`query` filters as typing in the editor does — contains, any case", async () => {
  reset();
  const r = result<Choices>(await conductor.dispatch("column.choices", { column: "Owner", query: "REID" }));
  assert.deepEqual((r.choices ?? []).map((c) => c.value), ["Sam Reid"]);
});

test("⚠ a column type with NO picker is an error — not an empty list, which means 'nothing yet'", async () => {
  reset();
  await conductor.dispatch("column.insert", { name: "Notes", type: "text" });
  const r = result<Choices>(await conductor.dispatch("column.choices", { column: "Notes" }));
  assert.match(r.error ?? "", /no list to choose from/);
  await conductor.dispatch("column.insert", { name: "Trade", type: "dropdown" });
  const empty = result<Choices>(await conductor.dispatch("column.choices", { column: "Trade" }));
  assert.equal(empty.error, undefined);
  assert.deepEqual(empty.choices, []);
});

test("an unknown column is named back with the ones that exist", async () => {
  reset();
  const r = result<Choices>(await conductor.dispatch("column.choices", { column: "Nope" }));
  assert.match(r.error ?? "", /^No column "Nope"\. This sheet has: /);
});

test("⚠ a person running it from the palette reads the list, not JSON — marks first, sources after", async () => {
  reset();
  await conductor.dispatch("column.insert", { name: "Priority", type: "symbol", symbolSet: "priority" });
  const sym = describe("column.choices", result(await conductor.dispatch("column.choices", { column: "Priority" })));
  assert.deepEqual(sym, { kind: "message", text: "Priority offers 3 choices.", lines: ["↑ High", "→ Medium", "↓ Low"] });
  const who = describe("column.choices", result(await conductor.dispatch("column.choices", { column: "Owner", query: "reid" })));
  assert.deepEqual(who, {
    kind: "message",
    text: "Owner offers 1 choice. Other values can be typed too.",
    lines: ["Sam Reid (resource)"],
  });
  await conductor.dispatch("column.insert", { name: "Trade", type: "dropdown" });
  const none = describe("column.choices", result(await conductor.dispatch("column.choices", { column: "Trade" })));
  assert.deepEqual(none, { kind: "message", text: "Trade has nothing to choose from yet. Other values can be typed too." });
});
