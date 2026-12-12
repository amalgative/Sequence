/**
 * §18.1's scope ladder.
 *
 * ⚠ The assertions worth having are about the two things a naive "last one wins"
 * gets wrong: a LOCK held by a broader scope, and the difference between losing
 * to a narrower scope (fine, and silent) and being suppressed by a lock (the lie
 * §18.1 names — "a person changing a value that will be ignored is being lied to").
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { LADDER, effectiveValue, explainScope, isLadderScope, resolveScope } from "./settingScope";

// ── the ladder itself ─────────────────────────────────────────────────────────

test("⚠⚠ `user` is NOT on the ladder — §21's boundary stays open", () => {
  // §18.1 splits `user` by CONTEXT (screen versus deliverable), not by
  // specificity, and §21 records where that line falls as [OPEN]. Adding it here
  // to make something typecheck would answer an open question by accident.
  assert.deepEqual([...LADDER], ["workspace", "project", "sheet", "view"]);
  assert.equal(isLadderScope("user"), false);
  assert.equal(isLadderScope("workspace"), true);
});

test("nothing set anywhere resolves to nothing, and says so", () => {
  const r = resolveScope({});
  assert.equal(r.value, undefined);
  assert.equal(r.scope, null);
  assert.equal(explainScope(r), "not set at any scope");
});

test("the MORE SPECIFIC scope wins — §18.1's one rule", () => {
  const r = resolveScope({
    workspace: { value: "firm" },
    project: { value: "job" },
    sheet: { value: "this sheet" },
  });
  assert.equal(r.value, "this sheet");
  assert.equal(r.scope, "sheet");
});

test("a gap in the ladder is skipped, not treated as a value", () => {
  const r = resolveScope({ workspace: { value: "firm" }, view: { value: "this view" } });
  assert.equal(r.scope, "view");
});

test("⚠ a scope may set NULL, which is an opinion and not an absence", () => {
  // Collapsing the two would make "unset" unexpressible — the rule
  // `commentsStore` records for `rowId` and `sync/diff` for an absent cell.
  const r = resolveScope({ workspace: { value: "firm" }, sheet: { value: null } });
  assert.equal(r.value, null);
  assert.equal(r.scope, "sheet");
});

// ── the lock: §18.1's policy versus default ───────────────────────────────────

test("⚠⚠ a LOCKED workspace value beats every narrower scope", () => {
  const r = resolveScope({
    workspace: { value: "house style", locked: true },
    project: { value: "job" },
    view: { value: "mine" },
  });
  assert.equal(r.value, "house style");
  assert.equal(r.scope, "workspace");
  assert.equal(r.lockedBy, "workspace");
});

test("⚠⚠ and it reports that the narrower values are IGNORED — the clause's own point", () => {
  const r = resolveScope({
    workspace: { value: "house style", locked: true },
    view: { value: "mine" },
  });
  assert.equal(r.ignored, true, "a person changing a value that will be ignored is being lied to");
  assert.match(explainScope(r), /locked by the workspace/);
  assert.match(explainScope(r), /not being applied/);
});

test("⚠ losing to a NARROWER scope is not 'ignored' — that is the ladder working", () => {
  const r = resolveScope({ workspace: { value: "firm" }, sheet: { value: "this sheet" } });
  assert.equal(r.ignored, false, "an ordinary override must not be reported as a lie");
  assert.equal(r.lockedBy, null);
  assert.deepEqual(r.overridden, [{ scope: "workspace", value: "firm" }]);
});

test("⚠ a lock with nothing narrower set is not 'ignored' either — nobody is being lied to", () => {
  const r = resolveScope({ workspace: { value: "house style", locked: true } });
  assert.equal(r.ignored, false);
  assert.equal(explainScope(r), "set by the workspace, and locked");
});

test("⚠⚠ a PROJECT cannot unlock what the workspace locked", () => {
  // Otherwise a policy is advisory, which is the one thing §18.1 says it is not.
  const r = resolveScope({
    workspace: { value: "house style", locked: true },
    project: { value: "job", locked: true },
  });
  assert.equal(r.value, "house style");
  assert.equal(r.lockedBy, "workspace");
  assert.equal(r.ignored, true);
});

test("a lock at a MIDDLE scope stops everything narrower and honours everything broader", () => {
  const r = resolveScope({
    workspace: { value: "firm" },
    project: { value: "job", locked: true },
    sheet: { value: "this sheet" },
  });
  assert.equal(r.value, "job");
  assert.equal(r.scope, "project");
  assert.equal(r.ignored, true);
});

// ── what a surface can say ────────────────────────────────────────────────────

test("⚠ the overridden list is NARROWEST FIRST, so a surface leads with the closest loser", () => {
  const r = resolveScope({
    workspace: { value: "firm" },
    project: { value: "job" },
    sheet: { value: "this sheet" },
  });
  assert.deepEqual(
    r.overridden.map((o) => o.scope),
    ["project", "workspace"],
  );
});

test("the explanation names what won and what it beat", () => {
  const r = resolveScope({ workspace: { value: "firm" }, project: { value: "job" } });
  assert.match(explainScope(r), /project value applies/);
  assert.match(explainScope(r), /overriding the workspace/);
});

test("a single scope explains itself without inventing a conflict", () => {
  assert.equal(explainScope(resolveScope({ sheet: { value: 1 } })), "set by the sheet");
});

// ── what actually applies, user included ──────────────────────────────────────

test("⚠⚠ a LOCKED workspace value is a POLICY — it beats a deliberate user choice", () => {
  const r = effectiveValue("mine", true, { value: "house", locked: true });
  assert.deepEqual(r, { value: "house", from: "policy" });
});

test("⚠⚠ an UNLOCKED one is a DEFAULT — it loses to a deliberate user choice", () => {
  const r = effectiveValue("mine", true, { value: "house" });
  assert.deepEqual(r, { value: "mine", from: "user" });
});

test("⚠ but an unlocked workspace value DOES beat the shipped default", () => {
  // This is the whole point of a workspace default: a firm sets it once and
  // everybody who has not chosen otherwise gets it.
  const r = effectiveValue("shipped", false, { value: "house" });
  assert.deepEqual(r, { value: "house", from: "workspace" });
});

test("with no workspace opinion the user's value applies, set or not", () => {
  assert.deepEqual(effectiveValue("mine", true, undefined), { value: "mine", from: "user" });
  assert.deepEqual(effectiveValue("shipped", false, undefined), {
    value: "shipped",
    from: "default",
  });
});

test("⚠ a workspace value of NULL still applies — an opinion, not an absence", () => {
  assert.deepEqual(effectiveValue("shipped", false, { value: null }), {
    value: null,
    from: "workspace",
  });
});

test("⚠⚠ this never asks whether `user` is narrower than `workspace` — §21 stays open", () => {
  // The only inputs are the user's value, whether they changed it, and the
  // workspace's lock. Nothing here encodes a position on screen-versus-deliverable.
  const locked = effectiveValue("a", true, { value: "b", locked: true }).from;
  const unlocked = effectiveValue("a", true, { value: "b" }).from;
  assert.equal(locked, "policy");
  assert.equal(unlocked, "user");
});
