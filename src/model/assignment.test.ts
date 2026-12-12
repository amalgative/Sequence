/**
 * §7.3's assignments.
 *
 * ⚠ The load-bearing assertions are the two about an UNKNOWN resource. The pool
 * is workspace-level and a sheet travels between workspaces, so opening a
 * programme somebody sent you means every assignment in it names a resource you
 * do not have. Treating that as "unresourced" or as "drop it" are both confident
 * wrong answers about somebody else's work.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AssignmentSchema,
  assignmentLabel,
  assignmentFromCellText,
  assignmentsFor,
  isResourced,
  resolveAssignments,
  type Assignment,
  type AssignmentsByRow,
} from "./assignment";
import { ResourceSchema, type Resource } from "./resource";
import { newId } from "./ids";

const mason: Resource = ResourceSchema.parse({
  id: newId("resource"),
  kind: "person",
  name: "A. Mason",
});

const assign = (resourceId: string, over: Partial<Assignment> = {}): Assignment =>
  AssignmentSchema.parse({ id: newId("assignment"), resourceId, ...over });

test("an assignment defaults to 100% on the standard rate, driving", () => {
  const a = assign(mason.id);
  assert.equal(a.units, 100);
  assert.equal(a.unitKind, "percent");
  assert.equal(a.rateName, "standard");
  assert.equal(a.driving, true);
  assert.equal(a.from, null);
  assert.equal(a.to, null);
});

test("⚠ resourceId is not prefix-validated — it may come from another workspace", () => {
  // Validating it as a `res_…` id would refuse an entire sheet over a resource
  // somebody else owns. The pool is workspace-level; the sheet is not.
  assert.equal(AssignmentSchema.safeParse({ id: newId("assignment"), resourceId: "res_x" }).success, true);
  assert.equal(AssignmentSchema.safeParse({ id: newId("assignment"), resourceId: "whatever" }).success, true);
  // ⚠ The control: it still may not be EMPTY, or a row would carry an
  // assignment to nobody at all.
  assert.equal(AssignmentSchema.safeParse({ id: newId("assignment"), resourceId: "" }).success, false);
});

test("§7.3's multiple resources per row, each with its own units", () => {
  const all: AssignmentsByRow = {
    r1: [
      assign(mason.id, { units: 100 }),
      assign("res_crane", { units: 50, unitKind: "percent", driving: false }),
    ],
  };
  assert.equal(assignmentsFor(all, "r1").length, 2);
  assert.deepEqual(assignmentsFor(all, "r2"), []);
});

// ── isResourced: what DCMA 10 asks ───────────────────────────────────────────

test("a row with any assignment is resourced; one with none is not", () => {
  const all: AssignmentsByRow = { r1: [assign(mason.id)], r2: [] };
  assert.equal(isResourced(all, "r1"), true);
  assert.equal(isResourced(all, "r2"), false);
  assert.equal(isResourced(all, "never-mentioned"), false);
});

test("⚠⚠ an assignment to an UNKNOWN resource still counts as resourced", () => {
  // The row HAS been resourced; this workspace merely cannot name who. Counting
  // it as unresourced would fail a subcontractor's fully-loaded programme the
  // moment it was opened without their pool.
  const all: AssignmentsByRow = { r1: [assign("res_from_another_workspace")] };
  assert.equal(isResourced(all, "r1"), true);
  // ⚠ The control: it genuinely does not resolve, so this is not passing because
  // the fixture accidentally contains that resource.
  assert.equal(resolveAssignments(all, "r1", [mason])[0].resource, null);
});

test("⚠ a NON-DRIVING assignment still counts — §7.3 says it carries workload", () => {
  // A row with only an inspector on it is oddly resourced, not unresourced, and
  // DCMA 10 asks the first question.
  const all: AssignmentsByRow = { r1: [assign(mason.id, { driving: false })] };
  assert.equal(isResourced(all, "r1"), true);
});

// ── rendering ────────────────────────────────────────────────────────────────

test("resolveAssignments surfaces unresolved resources rather than dropping them", () => {
  const all: AssignmentsByRow = { r1: [assign(mason.id), assign("res_gone")] };
  const resolved = resolveAssignments(all, "r1", [mason]);
  assert.equal(resolved.length, 2, "an unresolvable assignment was dropped");
  assert.equal(resolved[0].resource!.name, "A. Mason");
  assert.equal(resolved[1].resource, null);
});

test("⚠ the cell label says 'Unknown resource', never blank", () => {
  // A cell that empties itself when you open the file elsewhere looks like data
  // loss — §16.2's out-of-date quantity makes the same choice.
  const all: AssignmentsByRow = { r1: [assign(mason.id), assign("res_gone")] };
  assert.equal(assignmentLabel(all, "r1", [mason]), "A. Mason 100%, Unknown resource 100%");
  assert.equal(assignmentLabel(all, "empty", [mason]), "");
});

test("the label reflects the unit kind, because the three are different quantities", () => {
  const all: AssignmentsByRow = {
    r1: [
      assign(mason.id, { units: 50 }),
      assign(mason.id, { units: 3, unitKind: "headcount" }),
      assign(mason.id, { units: 16, unitKind: "hours" }),
    ],
  };
  assert.equal(assignmentLabel(all, "r1", [mason]), "A. Mason 50%, A. Mason ×3, A. Mason 16h");
});

/**
 * §7.3's grid-cell surface — "assignment via the grid cell, the detail panel, or
 * drag from a resource list onto Gantt bars".
 *
 * ⚠⚠ These test `assignmentFromCellText` rather than the grid, because the grid
 * cannot be unit-tested here and the harness cannot drive cell editing — a
 * synthetic `dblclick` opens no editor. Extracting the decision is what makes
 * the surface checkable at all; `Grid.tsx` keeps only a switch on the answer.
 */
const POOL = [
  { id: "res_1", name: "A. Mason", kind: "person", rates: [] },
  { id: "res_2", name: "Crane", kind: "equipment", rates: [] },
] as never as Resource[];

test("§7.3 — typing a pool name ADDS an assignment", () => {
  const out = assignmentFromCellText("Crane", { resourcingEnabled: true, pool: POOL });
  assert.deepEqual(out, { kind: "assign", resourceId: "res_2" });
});

test("⚠ the match is case-insensitive and trimmed — read off the screen, typed back", () => {
  // A person copying "A. Mason" from the cell must not be defeated by a capital
  // or a trailing space picked up from a double-click selection.
  for (const typed of ["a. mason", "  A. MASON  ", "A. Mason"]) {
    assert.deepEqual(
      assignmentFromCellText(typed, { resourcingEnabled: true, pool: POOL }),
      { kind: "assign", resourceId: "res_1" },
      `"${typed}" did not resolve`,
    );
  }
});

test("⚠⚠ an EMPTY commit does NOTHING — it does not clear the row", () => {
  // The cell's text summarises several objects, so "delete the text" has no
  // single meaning. Clearing on empty would be the silent rewrite this design
  // refuses, wearing a different hat.
  assert.deepEqual(
    assignmentFromCellText("   ", { resourcingEnabled: true, pool: POOL }),
    { kind: "none" },
  );
});

test("⚠ resourcing off is refused OUT LOUD, not swallowed", () => {
  // §7.2's toggle ships off. A name typed into a cell that silently did nothing
  // reads as a broken app — the same reason the Gantt drop states its refusal
  // through the cursor.
  const out = assignmentFromCellText("Crane", { resourcingEnabled: false, pool: POOL });
  assert.equal(out.kind, "error");
  assert.match(out.kind === "error" ? out.message : "", /resourcing on/i);
});

test("⚠⚠ a name not in the pool is refused, and the message NAMES the pool", () => {
  // The same refusal `resource.assign` makes and the Gantt drop was taught to
  // make. ⚠ "No such resource" without the list is a puzzle; §7.1's pool is
  // short by nature, so it is printed.
  const out = assignmentFromCellText("A. Manson", { resourcingEnabled: true, pool: POOL });
  assert.equal(out.kind, "error");
  const msg = out.kind === "error" ? out.message : "";
  assert.match(msg, /A\. Manson/, "the message does not repeat what was typed");
  assert.match(msg, /A\. Mason/, "the message does not name the pool");
});

test("⚠ an EMPTY pool says how to fill it rather than listing nothing", () => {
  const out = assignmentFromCellText("Anyone", { resourcingEnabled: true, pool: [] });
  assert.equal(out.kind, "error");
  assert.match(out.kind === "error" ? out.message : "", /No resources in the pool yet/);
});
