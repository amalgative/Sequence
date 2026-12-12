/**
 * §18.2.1's **what opens on launch** — the decision, tested where it can be.
 *
 * ⚠⚠ **THE ORDER OF THE GUARDS IS THE FEATURE, not the individual answers.**
 * `launchAction` is reached AFTER first paint, because the choice cannot be read
 * until `settingsStore` has hydrated — so every case here is really asking "what
 * happens when the answer arrives late". The one that matters most is the one
 * where it arrives too late.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { launchAction, LAUNCH_CHOICES, type LaunchContext } from "./startup";

const ctx = (over: Partial<LaunchContext> = {}): LaunchContext => ({
  choice: "demo",
  mostRecent: "/programmes/riverside.ammg",
  touched: false,
  canOpenPath: true,
  ...over,
});

test("⚠⚠ a document the person has ALREADY EDITED is never replaced", () => {
  /**
   * ⛔⛔ The race this whole module exists to lose safely. Hydration lands after
   * first paint, so somebody can be typing into the demo sheet when the answer
   * arrives. **Replacing a document under a cursor is worse than ignoring the
   * setting**, so `touched` outranks every other input — including a choice that
   * would otherwise open a file.
   */
  for (const choice of LAUNCH_CHOICES) {
    const a = launchAction(ctx({ choice, touched: true }));
    assert.equal(a.kind, "keep", `${choice} replaced a document that was being edited`);
  }
});

test("⚠ the control — the SAME choices act when the document is untouched", () => {
  /**
   * Without this the test above passes against a `launchAction` that never does
   * anything at all, which is the shape of instrument failure this repository
   * keeps recording.
   */
  assert.equal(launchAction(ctx({ choice: "blank" })).kind, "blank");
  assert.equal(launchAction(ctx({ choice: "lastFile" })).kind, "open");
});

test("⚠⚠ `demo` keeps what the store already built — it does not rebuild it", () => {
  /**
   * ⚠ `demo` is the DEFAULT and `sheetStore` has already minted a demo sheet in
   * its initialiser. Answering "blank then re-seed" would throw away a sheet and
   * mint an identical one, and `demoSheet()` mints a FRESH `sheet.id` every call
   * — `NEXT_SESSION_LOCAL.md` records a defect from exactly that, where keying
   * anything persistent to the id accumulated orphans on every reload.
   */
  const a = launchAction(ctx({ choice: "demo" }));
  assert.equal(a.kind, "keep");
});

test("⚠⚠ `lastFile` opens the MOST RECENT path, not merely some path", () => {
  const a = launchAction(ctx({ choice: "lastFile", mostRecent: "/programmes/newest.ammg" }));
  assert.deepEqual(a, { kind: "open", path: "/programmes/newest.ammg" });
});

test("⚠⚠ `lastFile` on a build that cannot open a path KEEPS, and says why", () => {
  /**
   * ⚠ The browser build. `platform/file.ts`'s web branch opens through an
   * `<input type="file">` and has no path to reopen, so honouring the choice is
   * impossible rather than merely unimplemented. **Refusing silently would look
   * exactly like the setting being ignored** — invariant 8's whole point — so
   * the refusal carries its reason.
   */
  const a = launchAction(ctx({ choice: "lastFile", canOpenPath: false }));
  assert.equal(a.kind, "keep");
  assert.match(a.kind === "keep" ? a.why : "", /cannot open a file by path/);
});

test("⚠⚠ `lastFile` with NO recent file KEEPS, and says something different", () => {
  /**
   * ▶▶ **A DIFFERENT REFUSAL FROM THE ONE ABOVE, AND THE TEST INSISTS ON THAT.**
   * "This build cannot open files by path" and "you have no last file" are the
   * first launch and the web build, and a bug report that cannot tell them apart
   * sends somebody to the wrong half of the product. Collapsing both to a bare
   * `keep` would pass a test that only checked `kind`.
   */
  const a = launchAction(ctx({ choice: "lastFile", mostRecent: null }));
  assert.equal(a.kind, "keep");
  assert.match(a.kind === "keep" ? a.why : "", /no recent file/);

  const other = launchAction(ctx({ choice: "lastFile", canOpenPath: false }));
  assert.notEqual(
    a.kind === "keep" ? a.why : "",
    other.kind === "keep" ? other.why : "",
    "the two refusals give the same reason — a report cannot tell them apart",
  );
});

test("⚠ every choice the schema allows is handled — no silent fall-through", () => {
  /**
   * ⚠ Driven from `LAUNCH_CHOICES` rather than a list written here, so adding a
   * fourth choice to the type fails this test instead of falling through to
   * `keep` unnoticed.
   */
  for (const choice of LAUNCH_CHOICES) {
    const a = launchAction(ctx({ choice }));
    assert.ok(["keep", "blank", "open"].includes(a.kind), `${choice} produced ${a.kind}`);
  }
  assert.equal(LAUNCH_CHOICES.length, 3, "a choice was added or removed without revisiting this file");
});
