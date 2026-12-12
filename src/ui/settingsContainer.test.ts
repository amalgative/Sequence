/**
 * Settings' CONTAINER, and the two things about it that can regress silently.
 *
 * ⚠⚠ **Settings moved from the resizable rail to a modal on 2026-08-30**, the
 * shape §18.2.1 shares with Redline and the one Draft has used from the start.
 * The move is cheap to make and cheap to undo by accident, and neither half is
 * visible to any other test in this suite: the tree tests all assert against
 * `settingsTree.ts` and never against where the panel is mounted.
 *
 * ⚠ These read `App.tsx` as text, on `menuActions.test.ts`' precedent. A source
 * grep is a weak instrument and it is the right one here — the alternative is
 * mounting the whole shell to discover which side of a `&&` a component is on.
 * **It cannot see whether the modal LOOKS right; that is what driving is for.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PANELS } from "../panels/panels";

const here = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(join(here, "App.tsx"), "utf8");

test("⛔ `settings` stays a shipped PANEL — the public surface must not move for a layout change", () => {
  /**
   * ⛔⛔ **This is the expensive one.** `tools/surface.mjs` builds the panel
   * census from `PANELS.filter(stage === "shipped")`, and `tools/release.mjs`
   * REFUSES a patch release whose public surface changed — a REMOVAL being what
   * justifies a major bump. Dropping the id while moving the container would
   * have cost a version bump for a layout decision, and nothing else in this
   * suite would have said so.
   *
   * ⚠ The id is the contract; the container is not. `openPanel("settings")`,
   * the ⚙ in the rail, the `settings.open` action and a saved profile's rail
   * order all still name this, and all of them still work.
   */
  const settings = PANELS.find((p) => p.id === "settings");
  assert.ok(settings, "`settings` left PANELS — surface.json and the release gate both read this list");
  assert.equal(settings!.stage, "shipped", "a stage change moves the surface census just as a removal does");
});

test("⚠⚠ the rail does NOT also open a column for it", () => {
  /**
   * The regression this exists to catch, and it is invisible on a green suite:
   * drop the exclusion and the rail opens its resizable drawer — empty, because
   * nothing renders into it — alongside the modal. The ⚙ sets the panel id
   * either way, so the symptom is a stray column, not an error.
   */
  assert.match(
    app,
    /panel !== "schedule" && panel !== "detail" && panel !== "settings"/,
    "App.tsx's rail column must exclude `settings` — see SettingsPanel's docblock",
  );
  assert.equal(
    /\{panel === "settings" && <SettingsPanel \/>\}/.test(app),
    false,
    "SettingsPanel is back inside the rail column, without an onClose",
  );
});

test("⚠ it is mounted at shell level, with a way out", () => {
  // A modal rendered inside the rail column would be clipped by it, and one
  // with no `onClose` is a trap — which is why the prop stopped being optional.
  assert.match(
    app,
    /\{panel === "settings" && <SettingsPanel onClose=\{\(\) => closePanel\(\)\} \/>\}/,
    "SettingsPanel must render at shell level with an onClose that closes the panel",
  );
});

test("⚠⚠ closing the modal clears the rail state a PROFILE snapshots, not just `panel`", () => {
  /**
   * ⚠⚠ **Found by driving, and invisible both on screen and to every other
   * test.** Escape dismissed the modal while `workspace.rail.open` still read
   * `"settings"`. D11 snapshots that field into a saved workspace profile, so a
   * profile saved after closing Settings recorded it as the open drawer — and
   * applying that profile would have reopened the modal.
   *
   * ⚠ The ⚙'s `aria-pressed` reads `panel` rather than the store, so the button
   * looked correct throughout. **Two sources of truth agreeing everywhere the
   * eye can reach is exactly how this survives a drive-through.**
   *
   * The rail's own toggle has always written both. The rule is that every exit
   * writes both, so this asserts the helper exists and does so — a second exit
   * added later that calls `setPanel(null)` directly is the regression.
   */
  assert.match(
    app,
    /const closePanel = useCallback\(\(\) => \{\s*setPanel\(null\);\s*useWorkspaceStore\.getState\(\)\.setRailOpen\(null\);/,
    "closePanel must clear BOTH `panel` and the profile-visible `rail.open`",
  );
});

test("⚠ the boolean control is INLINE, or it eats the row", () => {
  /**
   * ⚠⚠ **The defect this pins, measured in the running app before the fix.**
   * `.ui-toggle` is `width: 100%`, so in a setting row's flex container the
   * toggle took **589 of 599px** and the name-and-hint block — `flex: 1 1 0%`,
   * `min-width: 0` — was squeezed to **ZERO**. A zero-width block still renders
   * its text: "Enable AI features" wrapped to three lines and its hint to
   * fourteen, one word per line.
   *
   * ⚠ It showed only in the groups with a BOOLEAN — Agent and Collaboration —
   * so it read as a section problem when it was a control problem. Interface has
   * a Select and a number input and looked perfectly fine.
   *
   * ⛔ **A WEAK GUARD, and worth saying so.** It asserts a prop is passed at one
   * call site. It cannot see whether the control actually fits, and it would not
   * catch the NEXT control that expands to fill the row — which is the failure
   * shape this repo learned about the hard way today. **Only driving sees the
   * layout**; this just stops the specific fix being deleted.
   */
  const panel = readFileSync(join(here, "SettingsPanel.tsx"), "utf8");
  const toggle = panel.slice(panel.indexOf("<Toggle"), panel.indexOf("/>", panel.indexOf("<Toggle")));
  assert.ok(toggle.length > 0, "no <Toggle> in SettingsPanel — this test has gone blind");
  assert.match(
    toggle,
    /^\s*inline\s*$/m,
    "the boolean control must pass `inline`, or `.ui-toggle`'s width:100% squeezes the row's text to zero",
  );
});

test("⚠⚠ the settings type scale has ONE definition, not one per surface", () => {
  /**
   * ⚠ There were three. `SettingsPanel`, `ProfilesSettings` and
   * `ShortcutsSettings` each declared `label` at 12px and `hint` at 11px —
   * private constants that agreed by luck, and `ShortcutsSettings` had already
   * drifted to 10px in two places. Driving found it: the modal's own rows read
   * at the new scale while General, the group that opens FIRST, was still
   * entirely flat, because the fix had only reached one of the three files.
   *
   * ⛔ `licensing/ui/LicensePanel` is deliberately absent from this list. It is
   * VENDORED from `amalgative-support` and its header says DO NOT EDIT HERE;
   * restyling it locally would go red on the next `sync.mjs --check`.
   */
  for (const file of ["SettingsPanel.tsx", "ProfilesSettings.tsx", "ShortcutsSettings.tsx"]) {
    const src = readFileSync(join(here, file), "utf8");
    assert.match(src, /from "\.\/settingsType"/, `${file} must take its type scale from settingsType.ts`);
    // ⚠ Matched on the DECLARATION, not on any mention of a size: a one-off
    // `fontSize` on a single element is fine, a second private `label`/`hint`
    // pair is the fork returning.
    assert.equal(
      /^const (label|hint|meta|heading): React\.CSSProperties = \{/m.test(src),
      false,
      `${file} re-declares part of the scale instead of importing it`,
    );
  }
});
