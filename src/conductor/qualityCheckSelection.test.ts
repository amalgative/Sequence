/**
 * §18.2.1's *"which DCMA checks run"* — the control, the resolution, the engine
 * and the panel, end to end.
 *
 * ⚠⚠ **THE HALF OF Scheduling ▸ Quality THAT WAS NEVER BUILT.** The thresholds
 * arrived first and `checkQuality` ran all seventeen checks regardless: there was
 * no way for anybody — a person or an agent — to say which of them they wanted
 * graded. Tracked as `scheduling-quality-check-selection` in
 * `tools/command-register.mjs`, whose predicate closes on a settings path
 * matching `/^quality\.(checks|run|enabled)/`.
 *
 * ⚠⚠ **A PREDICATE THAT CLOSES ON A PATH CANNOT SEE THE WIRING BEHIND IT**, and
 * the register file says so itself: `general-startup-settings` used to close the
 * moment the first of three clauses shipped and stopped watching the other two.
 * A single path existing would read as "built" here just as easily. **So this
 * file is what stands behind the predicate**: the setting, both callers reading
 * it, the engine honouring it and the panel drawing the result. Delete any one
 * of those and the register would still say shipped — and this file goes red.
 *
 * ⚠ The engine's own behaviour — which ref changes, that the row survives, that
 * `deselected` is not `notApplicable` — is in `engine/schedule/quality.test.ts`.
 * This file is about everything BETWEEN the setting and that engine.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useSettingsStore } from "../state/settingsStore";
import { demoSheet } from "../model/factory";
import { DEFAULT_SETTINGS, parseSettings } from "../engine/settings/schema";
import { QUALITY_CHECKS } from "../model/qualityChecks";
import {
  readSetting,
  SETTINGS_TREE,
  validateSetting,
  writeSetting,
  type SettingDef,
} from "../model/settingsTree";

/** The register's own predicate, run against the tree it reads. */
const CLOSES = /^quality\.(checks|run|enabled)/;

const SRC = join(fileURLToPath(new URL(".", import.meta.url)), "..");

interface Check {
  ref: string;
  name: string;
  status: string;
  value: number | null;
  rows: string[];
}

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSettingsStore.getState().applyWorkspace({});
}

async function checks(): Promise<Check[]> {
  const r = await conductor.dispatch("schedule.checkQuality", {});
  assert.equal(r.ok, true, "the quality check refused");
  const out = (r.ok === true ? r.result : null) as { checks: Check[] };
  return out.checks;
}

const statuses = (all: Check[]) => Object.fromEntries(all.map((c) => [c.ref, c.status]));
const off = (all: Check[]) => all.filter((c) => c.status === "deselected").map((c) => c.ref);

const allSettings = (): SettingDef[] =>
  SETTINGS_TREE.flatMap((g) => g.sections.flatMap((s) => s.settings));

/* ── the control a person is given ────────────────────────────────────────── */

test("⛔⛔ the setting EXISTS, at a path the register's predicate recognises", () => {
  const matching = allSettings().filter((s) => CLOSES.test(s.path));
  assert.deepEqual(
    matching.map((s) => s.path),
    ["quality.checksSkipped"],
    "the register closes `scheduling-quality-check-selection` on this path — if it moved, the item is closed by something that no longer exists",
  );
  // §18.2.1 scopes Scheduling ▸ Quality "Workspace, project override", and the
  // two thresholds beside it are workspace. A selection at `user` scope would
  // put half of one row on a different rung of §18.1's ladder.
  assert.equal(matching[0].scope, "workspace");
});

test("⛔⛔ the control offers ALL SEVENTEEN checks — as ruled, not the fourteen", () => {
  const s = allSettings().find((x) => x.path === "quality.checksSkipped")!;
  assert.equal(s.type.kind, "multi", "one row holding a list, not seventeen booleans");
  const options = s.type.kind === "multi" ? s.type.options : [];
  assert.deepEqual(
    options.map((o) => o.value),
    QUALITY_CHECKS.map((c) => c.ref),
    "the control and the vocabulary disagree about what a check is",
  );
  assert.equal(options.length, 17);
  // ⚠ M1–M3 by name, because "seventeen" is a number a fourteen-point control
  // could reach by offering three of something else.
  for (const ref of ["M1", "M2", "M3"]) {
    assert.ok(options.some((o) => o.value === ref), `${ref} cannot be switched off`);
  }
  // ⚠ Every option names its check, so the person ticking one knows what they
  // are turning off rather than reading a bare number.
  for (const o of options) {
    const known = QUALITY_CHECKS.find((c) => c.ref === o.value)!;
    assert.ok(o.label.includes(known.name), `option ${o.value} is labelled "${o.label}"`);
  }
});

test("⚠ the door refuses a ref that names no check", () => {
  const s = allSettings().find((x) => x.path === "quality.checksSkipped")!;
  assert.equal(validateSetting(s.type, ["3", "M2"]), null, "two real refs were refused");
  assert.equal(validateSetting(s.type, []), null, "an empty selection is a real answer — grade everything");
  assert.match(String(validateSetting(s.type, ["15"])), /expected any of/);
  assert.match(String(validateSetting(s.type, "3")), /expected a list/, "a bare string is not a selection");
});

/**
 * ⚠⚠ **A SELECTION THAT DOES NOT SURVIVE A RESTART IS NOT A SETTING.** Settings
 * are written to disk and re-parsed on launch, and the tree's own round-trip
 * guard walks `enum` rows only — a list-shaped value has never been through it.
 * A schema that quietly refused the array would hand every person back an empty
 * selection the next morning, with the control still drawn and still ticked
 * until they reopened it.
 */
test("⛔ a selection survives being saved and read back", () => {
  const written = writeSetting(DEFAULT_SETTINGS, "quality.checksSkipped", ["3", "M2"]);
  assert.deepEqual(
    readSetting(parseSettings(JSON.parse(JSON.stringify(written))), "quality.checksSkipped"),
    ["3", "M2"],
    "the schema dropped the selection on the way back in",
  );
  // ⚠ And junk degrades to "grade everything" rather than taking the file down,
  // which is `schema.ts`'s stated rule — per field, never per file.
  assert.deepEqual(readSetting(parseSettings({ quality: { checksSkipped: 7 } }), "quality.checksSkipped"), []);
});

/* ── the value reaching the engine ────────────────────────────────────────── */

test("⛔⛔ THE SHIPPED DEFAULT GRADES ALL SEVENTEEN — the control for everything below", () => {
  reset();
  // ⚠ Without this, "the setting switched a check off" could pass with the
  // default path broken: everything would read as switched off.
  return checks().then((all) => {
    assert.equal(all.length, 17);
    assert.deepEqual(off(all), [], "something is switched off before anyone has switched anything off");
  });
});

test("⛔⛔ A PERSON'S SELECTION REACHES THE ENGINE, and only the check they named", () => {
  reset();
  return checks().then((before) => {
    useSettingsStore.getState().update((u) => ({
      ...u,
      quality: { ...u.quality, checksSkipped: ["6", "M1"] },
    }));
    return checks().then((after) => {
      assert.deepEqual(off(after), ["6", "M1"], "the selection never left the settings store");
      assert.equal(after.length, 17, "the report lost a row — invariant 8's truncation");
      // ⚠⚠ WHICH refs changed, named. A test asserting "the statuses differ"
      // would pass with the wrong checks switched off, which is precisely the
      // defect a person would report and this suite would not.
      const changed = Object.keys(statuses(after)).filter(
        (ref) => statuses(after)[ref] !== statuses(before)[ref],
      );
      assert.deepEqual(changed.sort(), ["6", "M1"].sort());
    });
  });
});

test("⛔⛔ A WORKSPACE STANDARD OUTRANKS THE PERSON — §18.1's rung, on the selection", () => {
  reset();
  useSettingsStore.getState().update((u) => ({
    ...u,
    quality: { ...u.quality, checksSkipped: ["6"] },
  }));
  /**
   * ⚠⚠ `locked`, because §18.1's policy is the case that must beat a value the
   * person has actually SET. A firm that grades every programme against M3
   * cannot have that switched off one workstation at a time.
   */
  useSettingsStore.getState().applyWorkspace({
    "quality.checksSkipped": { value: ["M3"], locked: true },
  });
  return checks().then((all) => {
    assert.deepEqual(off(all), ["M3"], "the workspace policy did not reach the engine");
  });
});

/* ── the completeness guard ───────────────────────────────────────────────── */

/** ⚠ Comments stripped: a guard a COMMENT can satisfy guards nothing. */
const codeOnly = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

/**
 * ⚠⚠ **The shape `qualityThresholds.test.ts` uses, for the same reason.** It
 * names no call site: it says EVERY caller of `checkQuality` passes the
 * selection, so a third one fails here until somebody decides otherwise. A guard
 * listing the two known callers is blind to the third by construction — this
 * repo's chrome-zoom defect, in as many words.
 *
 * ⚠ Its control is the count. A scan that stopped finding callers — a rename, a
 * moved file, a comment stripper that ate too much — fails rather than passing
 * over an empty set.
 */
test("⛔⛔ EVERY caller of checkQuality passes the selection, not just the thresholds", () => {
  const callers = walk(SRC)
    .map((path) => ({ path, code: codeOnly(readFileSync(path, "utf8")) }))
    // ⚠ The engine module DEFINES it; calling itself is not a caller.
    .filter((f) => !f.path.endsWith(join("engine", "schedule", "quality.ts")))
    .filter((f) => f.code.includes("checkQuality("));

  /*
   * ⚠ ONE since 2026-09-23: the action and the panel each passed the same six options, and §12.2's
   * quality widget would have been a third — so all three now call `engine/schedule/qualityFor.ts`,
   * the one caller left. The next test holds the three to it.
   */
  assert.equal(
    callers.length,
    1,
    `expected the one caller of checkQuality (engine/schedule/qualityFor.ts), found ${callers.length}: ${callers.map((c) => c.path).join(", ")}`,
  );

  for (const caller of callers) {
    assert.ok(
      caller.code.includes("skipChecks:"),
      `${caller.path} calls checkQuality without the authored selection — it will grade checks the person switched off, while the other caller does not`,
    );
    assert.ok(
      caller.code.includes("checksSkipped"),
      `${caller.path} passes a selection that does not come from the setting`,
    );
  }
});

/* ── what the person actually looks at ────────────────────────────────────── */

/**
 * ⚠⚠ **The panel is where omitting the row would be tidiest and worst.** A
 * seventeen-point report that draws fourteen rows has truncated itself in the
 * only place anybody would notice, and "the switched-off ones are just hidden"
 * is exactly the reasonable-sounding change this asserts against.
 *
 * ⚠ Source text rather than a render: there is no DOM in this suite, which is
 * the same reason `ui/rasterScale.test.ts` and `ui/uiScale.test.ts` read their
 * components as text. Comments are stripped first — this file's own docblocks
 * would otherwise satisfy the guard they describe.
 */
test("⛔⛔ the panel DRAWS every check it is given, switched off or not", () => {
  const panel = codeOnly(readFileSync(join(SRC, "ui/panels/QualityPanel.tsx"), "utf8"));
  assert.ok(panel.includes("checks.map("), "the panel no longer maps the check list");
  assert.equal(
    /checks\s*\.?\s*\.filter\(|checks\.filter\(/.test(panel),
    false,
    "the panel is filtering the check list — a report that hides a point of itself is the truncation the engine refuses to do",
  );
});

test("⛔⛔ the panel says SWITCHED OFF where it says n/a for a check that could not run", () => {
  const panel = codeOnly(readFileSync(join(SRC, "ui/panels/QualityPanel.tsx"), "utf8"));
  // ⚠ Through the engine's vocabulary, so the two words cannot drift apart from
  // the two statuses. A literal "n/a" here would be a second list to keep in
  // step, and the one the panel would keep using after the engine renamed it.
  assert.ok(panel.includes("CHECK_STATUS_TEXT[c.status]"), "the panel is not reading the shared status words");
  assert.equal(
    /"n\/a"/.test(panel),
    false,
    "the panel has its own copy of a status word — it will keep printing it after the engine changes",
  );
  assert.ok(panel.includes("deselected"), "the panel has no colour for a switched-off check");
});

test("⛔ the action, the panel and the dashboard all grade through the ONE helper", () => {
  // Without this the single remaining caller proves nothing: a surface that went back to calling
  // `checkQuality` itself would fail the count above, but one that skipped grading entirely would not.
  for (const rel of ["conductor/actions/editScheduleActions.ts", "ui/panels/QualityPanel.tsx", "conductor/dashboardInputs.ts"]) {
    const code = codeOnly(readFileSync(join(SRC, rel), "utf8"));
    assert.ok(code.includes("qualityChecksFor("), `${rel} does not grade through qualityChecksFor`);
  }
});
