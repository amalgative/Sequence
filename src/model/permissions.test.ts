import { test } from "node:test";
import assert from "node:assert/strict";
import {
  can,
  CAPABILITIES,
  CAPABILITY_LABELS,
  DynamicViewSchema,
  effectiveRole,
  explainVerdict,
  leastPrivileged,
  ROLES,
  serverRole,
  viewExposure,
  viewIsShareable,
  type Assignment,
  type Role,
} from "./permissions";

const assign = (
  id: string,
  principal: { kind: "user" | "group"; id: string },
  role: Role,
  scope: Assignment["scope"],
  objectId = "",
): Assignment => ({
  // ⚠ Branded at the fixture boundary: `PermissionId` is `string & {__kind}`, and a
  // literal is the one place a cast is the honest way to make one.
  id: `perm_${id}` as Assignment["id"],
  principal,
  role,
  scope,
  objectId,
});

const dana = { id: "dana@example.com", groups: ["site-team"] };

// ---------------------------------------------------------------------------
// §14.1's table
// ---------------------------------------------------------------------------

test("§14.1 — the role table is transcribed, not approximated", () => {
  assert.ok(can("owner", "delete") && can("owner", "transfer"));
  // ⚠ Admin is "everything EXCEPT delete/transfer" — the row most likely to be
  // mis-read as "everything".
  assert.equal(can("admin", "delete"), false);
  assert.equal(can("admin", "transfer"), false);
  assert.ok(can("admin", "managePermissions") && can("admin", "editStructure"));
  // Editor edits content, never structure.
  assert.ok(can("editor", "editCells"));
  assert.equal(can("editor", "editStructure"), false);
  assert.equal(can("editor", "managePermissions"), false);
  // Commenter and viewer cannot write cells at all.
  assert.equal(can("commenter", "editCells"), false);
  assert.equal(can("viewer", "comment"), false);
  assert.ok(can("viewer", "read") && can("viewer", "export"));
});

test("⚠ 'Editor (no share)' differs from Editor in EXACTLY one capability", () => {
  // The role exists because editing and handing the programme to someone else
  // are different powers. If it ever differs in more than `invite`, either the
  // matrix or the spec has moved.
  const differ = CAPABILITIES.filter((c) => can("editor", c) !== can("editorNoShare", c));
  assert.deepEqual(differ, ["invite"]);
});

test("every role can read — a role that cannot read is not a role", () => {
  for (const r of ROLES) assert.ok(can(r, "read"), `${r} cannot read`);
});

test("privilege order runs owner → viewer, and the tie-break follows it", () => {
  assert.equal(leastPrivileged("owner", "viewer"), "viewer");
  assert.equal(leastPrivileged("editor", "admin"), "editor");
  assert.equal(leastPrivileged("editor", "editor"), "editor");
});

// ---------------------------------------------------------------------------
// The server mapping — D12's "the two must not drift"
// ---------------------------------------------------------------------------

test("⚠ every Sequence role maps DOWN onto one of the server's four", () => {
  // D12 accepted that Sequence's panel duplicates the servers repo's admin GUI and
  // required that the two not drift into disagreeing about the model. The
  // mapping is the seam, so it is asserted rather than remembered.
  const server = ["owner", "editor", "commenter", "viewer"];
  for (const r of ROLES) assert.ok(server.includes(serverRole(r)), `${r} maps off the wire`);
  // ⚠ Admin and Editor (no share) collapse to `editor`: the sync room has no
  // admin, and "cannot invite" is enforced by whatever issues invitations. A
  // room that pretended otherwise would hold a permission invariant 6 says it
  // must not hold.
  assert.equal(serverRole("admin"), "editor");
  assert.equal(serverRole("editorNoShare"), "editor");
  assert.equal(serverRole("owner"), "owner");
});

// ---------------------------------------------------------------------------
// §14.1's precedence
// ---------------------------------------------------------------------------

test("§14.1 — the more specific scope wins", () => {
  const list = [
    assign("1", { kind: "user", id: dana.id }, "viewer", "workspace"),
    assign("2", { kind: "user", id: dana.id }, "editor", "sheet", "sheet_1"),
  ];
  const at = effectiveRole(list, { workspace: "w1", sheet: "sheet_1" }, dana);
  assert.equal(at.role, "editor");
  assert.equal(at.via?.id, "perm_2");
  // And on a DIFFERENT sheet the workspace role still applies.
  assert.equal(effectiveRole(list, { workspace: "w1", sheet: "sheet_9" }, dana).role, "viewer");
});

test("an assignment with no objectId applies to every object at that scope", () => {
  const list = [assign("1", { kind: "user", id: dana.id }, "commenter", "sheet")];
  assert.equal(effectiveRole(list, { sheet: "any" }, dana).role, "commenter");
});

test("no assignment anywhere means NO role — never a default one", () => {
  // ⚠ The safe answer, and the one a permission system must give: absence is not
  // "viewer", it is "nothing". A default role here would grant read access to
  // every reader nobody had thought about.
  const at = effectiveRole([], { workspace: "w1" }, dana);
  assert.equal(at.role, null);
  assert.equal(at.via, null);
});

test("a scope the reader is not standing in is ignored", () => {
  const list = [assign("1", { kind: "user", id: dana.id }, "owner", "dashboard", "d1")];
  assert.equal(effectiveRole(list, { workspace: "w1" }, dana).role, null);
});

test("⚠ a DIRECT assignment beats a group one at the same scope", () => {
  // §14.1 states the rule for scopes and is silent here; a user is more specific
  // than a group they happen to be in. Registered in spec.md §21.
  const list = [
    assign("g", { kind: "group", id: "site-team" }, "viewer", "sheet", "s1"),
    assign("u", { kind: "user", id: dana.id }, "editor", "sheet", "s1"),
  ];
  assert.equal(effectiveRole(list, { sheet: "s1" }, dana).role, "editor");
});

test("⚠ between two GROUPS at the same scope, the LEAST privileged wins", () => {
  // The safe direction: nobody notices over-permission until it has leaked.
  // Also registered in spec.md §21 — the spec does not choose this.
  const who = { id: "x@example.com", groups: ["site-team", "subbies"] };
  const list = [
    assign("a", { kind: "group", id: "site-team" }, "editor", "sheet", "s1"),
    assign("b", { kind: "group", id: "subbies" }, "commenter", "sheet", "s1"),
  ];
  assert.equal(effectiveRole(list, { sheet: "s1" }, who).role, "commenter");
  // ⚠ And the order of the list must not change the answer.
  assert.equal(effectiveRole([...list].reverse(), { sheet: "s1" }, who).role, "commenter");
});

test("a group assignment reaches someone only through their membership", () => {
  const list = [assign("g", { kind: "group", id: "subbies" }, "editor", "sheet", "s1")];
  assert.equal(effectiveRole(list, { sheet: "s1" }, dana).role, null, "not a member — no role");
  assert.equal(
    effectiveRole(list, { sheet: "s1" }, { id: dana.id, groups: ["subbies"] }).role,
    "editor",
  );
});

// ---------------------------------------------------------------------------
// §14.2 / §14.4 — dynamic views
// ---------------------------------------------------------------------------

const sheet = {
  rows: [{ id: "r1" }, { id: "r2" }, { id: "r3" }, { id: "r4" }],
  columns: [{ id: "c1" }, { id: "c2" }, { id: "c3" }, { id: "c4" }, { id: "c5" }, { id: "c6" }],
};

test("⚠ a view with NO columns exposes nothing, not everything", () => {
  // The classic permission bug: a half-finished view that quietly grants the
  // whole sheet. A view nobody has finished writing must expose the least.
  const view = DynamicViewSchema.parse({ id: "dyn_1" });
  const e = viewExposure(sheet, view, () => true);
  assert.equal(e.columns, 0);
  assert.equal(e.totalColumns, 6);
});

test("§14.4 — exposure is exactly the rows and columns the view names", () => {
  const view = DynamicViewSchema.parse({
    id: "dyn_1",
    columnIds: ["c1", "c2", "c3"],
    editableColumnIds: ["c3"],
  });
  const e = viewExposure(sheet, view, (id) => id === "r1" || id === "r2");
  assert.deepEqual(
    { rows: e.rows, totalRows: e.totalRows, columns: e.columns, editable: e.editableColumns },
    { rows: 2, totalRows: 4, columns: 3, editable: 1 },
  );
});

test("⚠ a column marked editable but never exposed is REPORTED", () => {
  // Otherwise it reads as "they can edit it" while the field is not on their
  // screen — an authoring mistake with no symptom until someone asks why an
  // update never arrives.
  const view = DynamicViewSchema.parse({
    id: "dyn_1",
    columnIds: ["c1"],
    editableColumnIds: ["c1", "c5"],
  });
  const e = viewExposure(sheet, view, () => true);
  assert.deepEqual(e.editableButHidden, ["c5"]);
  assert.equal(e.editableColumns, 1, "and it is not counted as editable");
});

test("a stored view is strict — an unknown field is refused, not carried", () => {
  assert.equal(DynamicViewSchema.safeParse({ id: "dyn_1", nope: true }).success, false);
});

// ---------------------------------------------------------------------------
// §14.1's grant reporting — name the winner, show the loser as having lost
// ---------------------------------------------------------------------------

test("the verdict list can BOTH win and lose, or nothing below distinguishes them", () => {
  // The control. Every assertion here is "this one lost and that one did not",
  // which is worth nothing from a function that marks everything the same way.
  const list = [
    assign("w", { kind: "user", id: dana.id }, "viewer", "workspace", "w1"),
    assign("s", { kind: "user", id: dana.id }, "editor", "sheet", "s1"),
  ];
  const at = effectiveRole(list, { workspace: "w1", sheet: "s1" }, dana);
  const reasons = at.considered.map((c) => c.lostBecause);
  assert.deepEqual(reasons, [null, "less-specific-scope"]);
  assert.equal(at.considered[0]!.assignment.id, "perm_s", "the winner comes first");
});

test("§14.1 — a grant that lost to a MORE SPECIFIC scope says so", () => {
  const list = [
    assign("w", { kind: "user", id: dana.id }, "owner", "workspace", "w1"),
    assign("s", { kind: "user", id: dana.id }, "commenter", "sheet", "s1"),
  ];
  const at = effectiveRole(list, { workspace: "w1", sheet: "s1" }, dana);
  assert.equal(at.role, "commenter");
  assert.deepEqual(at.considered[1], {
    assignment: list[0],
    lostBecause: "less-specific-scope",
  });
});

test("§14.1 — a group grant beaten by a DIRECT one says which", () => {
  const who = { id: "sub@example.com", groups: ["subbies"] };
  const list = [
    assign("g", { kind: "group", id: "subbies" }, "viewer", "sheet", "s1"),
    assign("u", { kind: "user", id: who.id }, "editor", "sheet", "s1"),
  ];
  const at = effectiveRole(list, { sheet: "s1" }, who);
  assert.equal(at.role, "editor");
  assert.equal(at.considered[1]!.lostBecause, "group-beaten-by-direct");
});

test("⚠ §14.1 — the MORE PRIVILEGED group is shown as having lost, which is the point", () => {
  // Least-privileged-wins between two groups is the surprising direction: most
  // systems union group grants, so an administrator may not expect that adding
  // somebody to a second group can REDUCE their access. A model that resolved it
  // silently is one nobody can audit, which is why the clause exists.
  const who = { id: "x@example.com", groups: ["site-team", "subbies"] };
  const list = [
    assign("a", { kind: "group", id: "site-team" }, "editor", "sheet", "s1"),
    assign("b", { kind: "group", id: "subbies" }, "commenter", "sheet", "s1"),
  ];
  const at = effectiveRole(list, { sheet: "s1" }, who);
  assert.equal(at.role, "commenter");
  const loser = at.considered.find((c) => c.assignment.id === "perm_a");
  assert.equal(loser?.lostBecause, "more-privileged");
  assert.match(explainVerdict(loser!), /reduce their access/, "the surprise must be spelled out");
});

test("⚠ two DIRECT assignments at one scope no longer resolve by LIST ORDER", () => {
  // This used to fall through both tie-break branches and keep whichever was seen
  // first, so the same data granted different access depending on how it happened
  // to be stored. A permission that depends on insertion order is one nobody can
  // audit — and the safe direction is the one §14.1 already argues for.
  const list = [
    assign("a", { kind: "user", id: dana.id }, "owner", "sheet", "s1"),
    assign("b", { kind: "user", id: dana.id }, "viewer", "sheet", "s1"),
  ];
  assert.equal(effectiveRole(list, { sheet: "s1" }, dana).role, "viewer");
  assert.equal(effectiveRole([...list].reverse(), { sheet: "s1" }, dana).role, "viewer");
  const at = effectiveRole(list, { sheet: "s1" }, dana);
  assert.equal(at.considered.find((c) => c.assignment.id === "perm_a")?.lostBecause, "more-privileged");
});

test("⚠ only APPLICABLE grants are reported — a grant elsewhere did not lose", () => {
  // Listing every assignment in the workspace would pad the audit with noise and
  // hide the ties, which are the only part §14.1 says must be explained.
  const list = [
    assign("here", { kind: "user", id: dana.id }, "editor", "sheet", "s1"),
    assign("elsewhere", { kind: "user", id: dana.id }, "owner", "sheet", "s9"),
    assign("notmine", { kind: "user", id: "someone@example.com" }, "owner", "sheet", "s1"),
    assign("notmygroup", { kind: "group", id: "electricians" }, "owner", "sheet", "s1"),
  ];
  const at = effectiveRole(list, { sheet: "s1" }, dana);
  assert.deepEqual(at.considered.map((c) => c.assignment.id), ["perm_here"]);
});

test("no applicable grant reports nothing, not an empty winner", () => {
  const at = effectiveRole([], { workspace: "w1" }, dana);
  assert.deepEqual(at.considered, []);
  assert.equal(at.via, null);
});

test("⚠ a loser is explained against the WINNER, not against whatever knocked it out", () => {
  // A grant eliminated early by an assignment that then lost itself would
  // otherwise be explained by a grant that is not in force — an audit trail that
  // names a rule nobody is subject to.
  const who = { id: "x@example.com", groups: ["site-team"] };
  const list = [
    // The eventual winner: least privileged at the most specific scope.
    assign("win", { kind: "user", id: who.id }, "viewer", "sheet", "s1"),
    // Beaten by "win" at the same scope, but it would have beaten the group one.
    assign("mid", { kind: "user", id: who.id }, "owner", "sheet", "s1"),
    // A group at the same scope.
    assign("grp", { kind: "group", id: "site-team" }, "editor", "sheet", "s1"),
  ];
  const at = effectiveRole(list, { sheet: "s1" }, who);
  assert.equal(at.role, "viewer");
  const byId = new Map(at.considered.map((c) => [c.assignment.id, c.lostBecause]));
  assert.equal(byId.get("perm_mid" as Assignment["id"]), "more-privileged", "lost to the winner, not to the group");
  assert.equal(byId.get("perm_grp" as Assignment["id"]), "group-beaten-by-direct");
});

test("every verdict has a sentence, and the winner's says it is in force", () => {
  // One line per verdict, beside the model rather than in the panel: the palette,
  // the agent surface and the panel must say the same thing.
  const list = [
    assign("w", { kind: "user", id: dana.id }, "owner", "workspace", "w1"),
    assign("s", { kind: "group", id: "site-team" }, "commenter", "sheet", "s1"),
  ];
  const at = effectiveRole(list, { workspace: "w1", sheet: "s1" }, dana);
  const lines = at.considered.map(explainVerdict);
  assert.match(lines[0]!, /^In force: commenter to the group/);
  assert.match(lines[1]!, /^Overridden: owner to dana@example\.com at workspace/);
  assert.match(lines[1]!, /more specific scope/);
});

test("an objectId-less grant is described as applying to any object at that scope", () => {
  const list = [assign("any", { kind: "user", id: dana.id }, "editor", "sheet")];
  const at = effectiveRole(list, { sheet: "whatever" }, dana);
  assert.match(explainVerdict(at.considered[0]!), /at any sheet/);
});

test("⚠ the least-privilege sentence does not mention GROUPS when no group lost", () => {
  // A real bug, found by reading what the panel rendered rather than what it was
  // meant to: two DIRECT assignments produced "adding someone to a second group
  // can reduce their access" with no group anywhere in the data. Same rule, and a
  // different surprise — a group tie surprises an administrator who expects grants
  // to union, a duplicate direct grant surprises one who expects the newer to win.
  const direct = [
    assign("a", { kind: "user", id: dana.id }, "owner", "sheet", "s1"),
    assign("b", { kind: "user", id: dana.id }, "viewer", "sheet", "s1"),
  ];
  const lostDirect = effectiveRole(direct, { sheet: "s1" }, dana).considered.find(
    (c) => c.lostBecause === "more-privileged",
  )!;
  assert.doesNotMatch(explainVerdict(lostDirect), /group/i);
  assert.match(explainVerdict(lostDirect), /which was authored first does not decide it/);

  // …and the control: a group tie still gets the group sentence.
  const who = { id: "x@example.com", groups: ["a-team", "b-team"] };
  const groups = [
    assign("g1", { kind: "group", id: "a-team" }, "owner", "sheet", "s1"),
    assign("g2", { kind: "group", id: "b-team" }, "viewer", "sheet", "s1"),
  ];
  const lostGroup = effectiveRole(groups, { sheet: "s1" }, who).considered.find(
    (c) => c.lostBecause === "more-privileged",
  )!;
  assert.match(explainVerdict(lostGroup), /second group can reduce their access/);
});

test("⚠ a view you SHARE may only filter the way the server can also read", () => {
  // ⚠ The half of the check only Sequence can make — the server has no column types.
  // A filter it would read differently from this grid hands a recipient rows the
  // author never saw in the exposure count (§14.4).
  const sheet = {
    columns: [
      { id: "col_name", name: "Task name", type: "text" as const },
      { id: "col_sub", name: "Contractor", type: "dropdown" as const },
      { id: "col_finish", name: "Finish", type: "date" as const },
    ],
  };
  const view = (conditions: { columnId: string; op: string; value?: unknown }[]) =>
    DynamicViewSchema.parse({ id: "dyn_1", rows: { combinator: "and", conditions } });

  assert.equal(viewIsShareable(sheet, view([{ columnId: "col_sub", op: "equals", value: "Sam Ltd" }])).ok, true);
  assert.equal(viewIsShareable(sheet, view([])).ok, true, "an empty filter is shareable — it means every row");

  const contains = viewIsShareable(sheet, view([{ columnId: "col_name", op: "contains", value: "phase" }]));
  assert.equal(contains.ok, false);
  assert.match(contains.reasons[0]!, /contains/);

  // ⚠ A DATE column: `formatCell` is not the identity, so the two sides would
  // disagree — which is the whole reason the restriction exists.
  const date = viewIsShareable(sheet, view([{ columnId: "col_finish", op: "equals", value: "2026-01-05" }]));
  assert.equal(date.ok, false);
  assert.match(date.reasons[0]!, /Finish is a date column/);
});

/**
 * §14.1's capability table reaches an administrator — wired 2026-08-13.
 *
 * ⚠⚠ Until then `can` had NO production caller: the table was transcribed,
 * tested and shown to nobody, the same state `effectiveRole` was in before
 * `PermissionsPanel` existed. It now backs the "May … / May not …" lines beside
 * the effective role, for §14.1's own reason — "a permission model that
 * resolves silently is one an administrator cannot audit".
 *
 * ⚠ These assert what that surface will SAY, not merely that the matrix parses.
 * Both ends are pinned deliberately, on §6.2's divider lesson: the interesting
 * end of a range is the one nobody documents.
 */
test("⚠ every capability has a distinct, non-empty label — a raw camelCase id would look deliberate", () => {
  const labels = CAPABILITIES.map((c) => CAPABILITY_LABELS[c]);
  assert.equal(labels.length, CAPABILITIES.length);
  for (const l of labels) assert.ok(l && l.trim().length > 0, "an unlabelled capability");
  assert.equal(new Set(labels).size, labels.length, "two capabilities share a label");
});

test("⚠ owner permits everything, so the panel shows no 'May not' line at all", () => {
  // The guard in the panel is `CAPABILITIES.some(c => !can(role, c))`. If owner
  // ever loses a capability this test fails and that line starts rendering,
  // which is the correct behaviour and should be a deliberate change.
  assert.deepEqual(
    CAPABILITIES.filter((c) => !can("owner", c)),
    [],
  );
});

// ⚠ `editorNoShare` vs `editor` is NOT re-asserted here: the test above,
// "'Editor (no share)' differs from Editor in EXACTLY one capability", already
// pins it. Checked before adding — a second copy would drift.
test("⚠ viewer is the other end — read and export, and nothing else", () => {
  assert.deepEqual(
    CAPABILITIES.filter((c) => can("viewer", c)),
    ["read", "export"],
  );
});

