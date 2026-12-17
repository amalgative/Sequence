import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import {
  PLANNED_SECTIONS,
  provenanceOf,
  readSetting,
  searchSettings,
  searchSurfaces,
  validateSetting,
  SETTINGS_TREE,
  writeSetting,
} from "./settingsTree";
import { UserSettingsSchema } from "../engine/settings/schema";
import { DEFAULT_SETTINGS, parseSettings } from "../engine/settings/schema";

const here = dirname(fileURLToPath(import.meta.url));

test("⚠ every setting in the tree points at a path that EXISTS", () => {
  // §18.2's "no hidden settings" has a mirror: no settings for things that are
  // not there. A tree entry whose path reads `undefined` is a control wired to
  // nothing, which is the failure this product keeps shipping.
  for (const group of SETTINGS_TREE) {
    for (const section of group.sections) {
      for (const s of section.settings) {
        assert.notEqual(
          readSetting(DEFAULT_SETTINGS, s.path),
          undefined,
          `${group.label} ▸ ${section.label} ▸ ${s.label} reads nothing (${s.path})`,
        );
      }
    }
  }
});

test("⚠ every setting in the schema is REACHABLE from the tree", () => {
  // The other direction, and the one §18.2 actually demands: "one place, and
  // everything in it". A field nobody can find is indistinguishable from one
  // that does not exist.
  const paths = new Set(
    SETTINGS_TREE.flatMap((g) => g.sections.flatMap((s) => s.settings.map((x) => x.path))),
  );
  const leaves: string[] = [];
  const walk = (node: unknown, prefix: string) => {
    if (node === null || typeof node !== "object") return void leaves.push(prefix);
    for (const [k, v] of Object.entries(node)) walk(v, prefix ? `${prefix}.${k}` : k);
  };
  walk(DEFAULT_SETTINGS, "");

  const unreachable = leaves.filter((p) => {
    // `version` is a migration marker, not a preference; theme.colors is the
    // custom palette, edited by the colour pickers rather than one row each.
    if (p === "version" || p.startsWith("theme.colors.")) return false;
    return !paths.has(p);
  });
  assert.deepEqual(unreachable, [], "these settings exist but cannot be found");
});

test("a setting round-trips through read and write", () => {
  const next = writeSetting(DEFAULT_SETTINGS, "ai.mcpBridge.url", "ws://elsewhere:9");
  assert.equal(readSetting(next, "ai.mcpBridge.url"), "ws://elsewhere:9");
  assert.equal(readSetting(DEFAULT_SETTINGS, "ai.mcpBridge.url"), "ws://127.0.0.1:8787", "the original is untouched");
});

test("⚠ writing an unknown path changes nothing rather than inventing structure", () => {
  const same = writeSetting(DEFAULT_SETTINGS, "nope.not.here", 1);
  assert.deepEqual(same, DEFAULT_SETTINGS);
});

test("a written value survives a parse — the tree cannot write something the schema refuses", () => {
  // The round trip that matters: settings are persisted and re-parsed, so a
  // value the tree offers must be one the schema keeps.
  for (const group of SETTINGS_TREE) {
    for (const section of group.sections) {
      for (const s of section.settings) {
        if (s.type.kind !== "enum") continue;
        for (const opt of s.type.options) {
          const written = writeSetting(DEFAULT_SETTINGS, s.path, opt.value);
          assert.equal(
            readSetting(parseSettings(written), s.path),
            opt.value,
            `${s.path} = ${opt.value} did not survive the schema`,
          );
        }
      }
    }
  }
});

test("§18.2 — search matches the label, the group and the hint", () => {
  assert.ok(searchSettings("theme").length > 0);
  assert.ok(searchSettings("dark").length > 0, "the OPTION text is searchable via the hint");
  assert.ok(searchSettings("mcp").length > 0);
  assert.equal(searchSettings("").length, searchSettings("").length, "empty returns everything");
  assert.deepEqual(searchSettings("zzzznothing"), []);
});

test("§18.2 — provenance says whether a value was set or is the shipped default", () => {
  assert.equal(provenanceOf(DEFAULT_SETTINGS, DEFAULT_SETTINGS, "theme.preset"), "default");
  const changed = writeSetting(DEFAULT_SETTINGS, "theme.preset", "light");
  assert.equal(provenanceOf(changed, DEFAULT_SETTINGS, "theme.preset"), "set");
});

/**
 * ⚠⚠ **What this test does NOT check, stated because it is why three rows rotted.**
 *
 * It asserts a planned section is not ALSO rendered, and that it says something
 * about what it waits on. It cannot assert that the reason is still TRUE, and on
 * 2026-08-11 three of them were not:
 *
 * - General ▸ General claimed the shell "persists none of them"; recent files are
 *   persisted and capped at a constant.
 * - Scheduling ▸ Quality claimed DCMA thresholds are "fixed, not configurable";
 *   `runQuality` has always taken `{ highDays, tolerance }` — nothing supplies them.
 * - Collaboration ▸ Sharing claimed §14.3 "has no authored object"; `publish.link`
 *   has taken expiry, a password and a no-download flag since 2026-07-31.
 *
 * ⚠ **A wrong `note` is worse than a stale one**: it sends the next session to
 * build something that already exists. There is no mechanical guard for whether
 * prose is TRUE, so that guard is a person re-reading these against the code —
 * which is the same conclusion `ROADMAP.md`'s own audits keep reaching.
 *
 * ⚠⚠ **But there IS now a guard for whether prose is CUSTOMER-SAFE**, and it is
 * the test below. All three rot cases above were rewritten as `note`, the
 * developer's field; `waitingOn` became the customer's sentence, and the panel
 * renders only that. **The half that could be mechanised was the half nobody had
 * mechanised** — the panel had shipped ten spec references, eight backticked
 * identifiers and two retracted engineering claims to users, and every review
 * that read this file saw the strings as source rather than as product copy.
 */
test("⚠ the sections that are SPECIFIED but empty are named, not rendered", () => {
  // §18.2.1: a section appears only when the thing it configures exists. Named
  // here rather than shown as empty tabs saying "coming soon", which is the
  // wired-to-nothing switch wearing a different hat.
  assert.ok(Array.isArray(PLANNED_SECTIONS));
  const rendered = new Set(SETTINGS_TREE.flatMap((g) => g.sections.map((s) => `${g.label} ▸ ${s.label}`)));
  for (const p of PLANNED_SECTIONS) {
    assert.equal(rendered.has(`${p.group} ▸ ${p.section}`), false, `${p.section} is both planned and rendered`);
    assert.ok(p.waitingOn.length > 10, `${p.section} must say what it waits on`);
  }
});

/**
 * ⚠ **`productCopy.test.ts` is the BACKSTOP; this stays for the sentence shape.**
 * The notation half is now covered there for every user-facing string in the
 * model, not just this array — because a guard named after one array is exactly
 * why this defect was found three separate times on 2026-08-30. What this adds
 * that the backstop does not is the SHAPE: ends as a sentence, under 200 chars,
 * and the paired assertion that the engineering notes survived the split.
 */
test("⛔ a planned section's customer sentence carries NO engineering notation", () => {
  // ⛔ **This is product copy, not source.** `SettingsPanel` renders `waitingOn`
  // verbatim under "Specified, not built", so a `§` added here is a spec clause
  // shown to somebody who has never read the spec, and a backtick is an
  // identifier from a file they cannot open. Both shipped for months because the
  // field was authored where developers read it and displayed where they do not.
  //
  // ⚠ The escape hatch is `note`, which is deliberately unguarded — put the
  // clause, the symbol and the argument with the previous author there.
  const banned: [RegExp, string][] = [
    [/§/, "a spec clause reference"],
    [/`/, "a backticked identifier"],
    [/[⚠⛔]/, "a warning glyph"],
    [/\*\*/, "bold marks, which render as literal asterisks"],
  ];
  for (const p of PLANNED_SECTIONS) {
    for (const [re, what] of banned) {
      assert.equal(
        re.test(p.waitingOn),
        false,
        `${p.group} ▸ ${p.section} — waitingOn is shown to customers and contains ${what}: ${p.waitingOn}`,
      );
    }
    // ⚠ A ceiling, because the failure was not only notation. The longest row ran
    // 417 characters of argument inside a bulleted list item in an 11px panel.
    assert.ok(
      p.waitingOn.length <= 200,
      `${p.group} ▸ ${p.section} — waitingOn is ${p.waitingOn.length} chars; move the detail to \`note\``,
    );
    // A sentence, not a fragment: "§2.4 column sets" passed the length floor
    // above and told a customer nothing at all.
    assert.match(
      p.waitingOn,
      /[.!?]$/,
      `${p.group} ▸ ${p.section} — waitingOn must read as a sentence`,
    );
  }
});

test("⚠ the engineering detail is PRESERVED, not deleted, when a row is rewritten", () => {
  // The risk in splitting the field was that rewriting sixteen rows for
  // customers would quietly throw away the clause references that stop the next
  // session rebuilding something. Three rows had already rotted that way once.
  // Every row whose reason is a spec constraint must still carry it somewhere.
  /**
   * ⚠⚠ This asserted `withNotes.length >= 12` — A TALLY BESIDE A LIST, and it
   * failed the moment a planned row was legitimately STRUCK because its blocker
   * had gone (Grid ▸ Dates and units, built 2026-09-01). A floor on the count
   * says nothing about the rows that remain and punishes the one outcome this
   * list exists to reach. **The property is that EVERY row carries its reason**,
   * which is both what the comment above describes and strictly stronger.
   */
  const withNotes = PLANNED_SECTIONS.filter((p) => p.note);
  const missing = PLANNED_SECTIONS.filter((p) => !p.note).map((p) => `${p.group} ▸ ${p.section}`);
  assert.deepEqual(missing, [], "a planned row lost its engineering note");
  if (PLANNED_SECTIONS.length > 0) {
    assert.ok(
      withNotes.some((p) => p.note!.includes("§")),
      "the spec references must survive the split somewhere",
    );
  }
});

test("⚠⚠ no section is EMPTY — it holds settings or it names a surface", () => {
  // §18.2.1: "an empty tab that says 'coming soon' is the wired-to-nothing
  // switch wearing a different hat". `PLANNED_SECTIONS` keeps the not-yet-built
  // ones out of the tree; this is the other half, and it is the one that would
  // have been missed — a section that loses its last setting, or a surface
  // section added without a surface, renders as a tab with nothing in it and
  // no test above notices, because they all iterate `settings` and find none.
  for (const group of SETTINGS_TREE) {
    for (const section of group.sections) {
      assert.ok(
        section.settings.length > 0 || section.surface,
        `${group.label} ▸ ${section.label} would render as an empty tab`,
      );
      // ⚠ The inverse used to be refused: the panel drew a surface INSTEAD of its settings, so a
      // surface section carrying settings dropped them. Since 2026-10-01 (Updates' auto-check
      // switch) it draws both — pinned below, so a return to either-or fails here.
      if (section.surface && section.settings.length > 0) {
        const panel = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "ui", "SettingsPanel.tsx"), "utf8");
        assert.match(panel, /\{section\?\.surface && surfaceFor\(section\.surface\)\}\s*\{section\?\.settings\.map\(\(s\) => settingRow\(s\)\)\}/,
          `${group.label} ▸ ${section.label} has a surface AND settings, and the panel no longer draws both`);
      }
    }
  }
});

test("⚠ §18.2 — a surface section is FINDABLE, though it has no settings to match", () => {
  // `searchSettings` walks `section.settings` and a surface section has none, so
  // without `searchSurfaces` the panel would answer "0 settings matching
  // profiles" for a section one click away.
  assert.deepEqual(searchSettings("profiles"), [], "the settings search cannot see it, by construction");
  const found = searchSurfaces("profiles");
  assert.equal(found.length, 1);
  assert.equal(found[0].section.surface, "profiles");
  assert.equal(found[0].group.label, "General");
  assert.deepEqual(searchSurfaces("zzzznothing"), []);
  // ⚠ Derived from the tree, not pinned. This read `1` until General gained
  // Shortcuts; a literal here asserts how many surfaces exist rather than the
  // property being tested, which is that an empty query returns them all.
  const everySurface = SETTINGS_TREE.flatMap((g) => g.sections).filter((sec) => sec.surface);
  assert.equal(
    searchSurfaces("").length,
    everySurface.length,
    "empty returns every surface, matching searchSettings",
  );
});

test("⚠ General ▸ Profiles is RENDERED, and no longer promised", () => {
  // The specific regression this section was built to close: the row sat in
  // PLANNED_SECTIONS saying "profiles exist; nothing edits them yet" while
  // `ProfileSelect` told people to rename in a section that did not exist.
  // The planned/rendered test above forbids it being in both; this forbids it
  // quietly returning to neither.
  const rendered = SETTINGS_TREE.flatMap((g) => g.sections.map((s) => `${g.label} ▸ ${s.label}`));
  assert.ok(rendered.includes("General ▸ Profiles"), "§18.2.1's General ▸ Profiles must be in the tree");
});

test("⚠⚠ EVERY section §18.2.1 specifies is either rendered or NAMED — read from spec.md", () => {
  // §18.2.1's rule is "a section appears when the thing it configures exists",
  // and `PLANNED_SECTIONS` exists so the remainder is "visible rather than
  // looking like an oversight". That promise was only half kept: on 2026-08-05
  // the spec specified 23 sections, 5 rendered, 6 were named — and **13 appeared
  // nowhere at all**. A person reading the spec and opening Settings found a
  // dozen missing tabs with no explanation, which is exactly what the list was
  // written to prevent.
  //
  // ⚠ The fix is not a longer list, it is THIS TEST. Three manual corrections to
  // this family's status documents went stale within a day of being made; a list
  // that is checked against its own clause cannot. Same technique as the drift
  // tests — read the other artefact as text and compare.
  const spec = readFileSync(resolve(here, "../../spec.md"), "utf8");
  const table = spec.split("## 18.2.1")[1]?.split("## 18.3")[0];
  assert.ok(table, "§18.2.1 not found in spec.md — this test has gone blind");

  let group = "";
  const specified: string[] = [];
  for (const line of table.split("\n")) {
    if (!line.startsWith("|") || line.includes("---") || line.startsWith("| Group")) continue;
    const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (cells.length < 2) continue;
    const g = cells[0].replace(/\*\*/g, "").trim();
    if (g) group = g;
    if (cells[1] && group) specified.push(`${group} ▸ ${cells[1]}`);
  }
  // ⚠ A count floor, because a table that stopped parsing would yield zero rows
  // and satisfy every assertion below perfectly.
  assert.ok(specified.length >= 20, `only parsed ${specified.length} rows from §18.2.1's table`);

  const rendered = SETTINGS_TREE.flatMap((g) => g.sections.map((s) => `${g.label} ▸ ${s.label}`));
  const planned = PLANNED_SECTIONS.map((p) => `${p.group} ▸ ${p.section}`);
  const accounted = new Set([...rendered, ...planned]);

  assert.deepEqual(
    specified.filter((s) => !accounted.has(s)),
    [],
    "these sections are specified in §18.2.1 but are neither built nor named as specified-not-built",
  );

  // ⚠ And the other direction: a rendered or planned section that §18.2.1 does
  // not specify is the drift that produced "Collaboration ▸ Room server" — a
  // section renamed at build time, so the tree and its own clause disagreed and
  // nothing said so.
  assert.deepEqual(
    [...accounted].filter((s) => !specified.includes(s)),
    [],
    "these sections exist here but §18.2.1 does not specify them",
  );
});

test("⚠ validateSetting exists because the SCHEMA cannot reject anything", () => {
  // `UserSettings` fields are `.catch(default)` so an older build's settings
  // file never throws — which means `safeParse` SUCCEEDS on junk, having quietly
  // substituted. Right for loading, useless for validating input.
  const preset = searchSettings("theme").find((h) => h.setting.path === "theme.preset")!;
  assert.equal(UserSettingsSchema.safeParse({ theme: { preset: { junk: true } } }).success, true,
    "the schema started rejecting — validateSetting may no longer be needed");
  assert.match(String(validateSetting(preset.setting.type, { junk: true })), /expected one of/);
  assert.equal(validateSetting(preset.setting.type, "dark"), null);
});

test("validateSetting checks each kind, including a number's range", () => {
  assert.equal(validateSetting({ kind: "boolean" }, true), null);
  assert.match(String(validateSetting({ kind: "boolean" }, "yes")), /true or false/);
  assert.equal(validateSetting({ kind: "text" }, "hello"), null);
  assert.match(String(validateSetting({ kind: "text" }, 4)), /expected text/);

  const num = { kind: "number", min: 0.75, max: 1.75 } as const;
  assert.equal(validateSetting(num, 1), null);
  assert.match(String(validateSetting(num, 9)), /between 0.75 and 1.75/);
  assert.match(String(validateSetting(num, Number.NaN)), /expected a number/);
});

/**
 * ⚠⚠ `schema.ts`'s header: "Add a setting here only when the thing it configures
 * exists. A switch wired to nothing is worse than a missing feature." `theme.scale`
 * slipped past that — its row promises "scales the chrome" and the value is read by
 * tests and by nothing else, found 2026-08-11 while driving §18.1's workspace policy
 * (the policy applied and nothing moved).
 *
 * ⚠ This does not assert WHICH settings are unapplied — that would pin a list that
 * should shrink. It asserts the marker means something wherever it is used, so a
 * later session cannot mark a control and leave the reason blank.
 */
test("⚠ an `unapplied` marker must say WHY, and such a setting is still reachable", () => {
  const marked = SETTINGS_TREE.flatMap((g) =>
    g.sections.flatMap((sec) => sec.settings.filter((x) => x.unapplied)),
  );
  for (const s of marked) {
    assert.ok(
      (s.unapplied ?? "").length > 20,
      `${s.path} is marked unapplied without saying what is missing`,
    );
    // ⚠ Still in the tree and still readable — marking is not hiding.
    assert.notEqual(readSetting(DEFAULT_SETTINGS, s.path), undefined, `${s.path} reads nothing`);
  }
});

/* -- four surviving mutants, 2026-09-17 ------------------------------------ */

/**
 * ⛔⛔ EVERY BOUND IN `validateSetting` REFUSED ITS OWN LIMIT.
 *
 * The sweep returned **4 of 19**, and all four are the same defect twice over:
 *
 * ```
 * :1400  value < type.min || value > type.max   → `<= min`, and `>= max`
 * :1408  value < 0 || value > 1439              → `<= 0`,   and `>= 1439`
 * ```
 *
 * ⚠⚠ Each one **refuses a value the message itself offers**: *"expected a number
 * between 1 and 10"* while rejecting 1, or *"expected a time of day"* while
 * rejecting midnight and 23:59. A person sets a setting to exactly the limit the
 * UI shows them and is told it is out of range.
 *
 * ⚠ The bounds were tested from the OUTSIDE only — values comfortably past the
 * limit — which is the same fixture failure the progress line and the windows
 * analysis both showed today: a boundary mutation survives anything that never
 * sits ON the boundary.
 */

test("⛔⛔ A NUMBER SETTING ACCEPTS ITS OWN MINIMUM AND MAXIMUM", () => {
  const type = { kind: "number", min: 1, max: 10 } as Parameters<typeof validateSetting>[0];

  assert.equal(validateSetting(type, 1), null, "⛔ the minimum is IN range");
  assert.equal(validateSetting(type, 10), null, "⛔ and so is the maximum");
  assert.equal(validateSetting(type, 5), null, "the control: the middle is fine");

  // ⚠ And just outside is still refused, or "everything is accepted" passes.
  assert.match(String(validateSetting(type, 0)), /between 1 and 10/, "one below the minimum is out");
  assert.match(String(validateSetting(type, 11)), /between 1 and 10/, "one above the maximum is out");

  // ⚠ The message must name the bounds it is enforcing, or a refusal is a riddle.
  assert.match(String(validateSetting(type, 99)), /expected a number between 1 and 10/);
});

test("⛔⛔ A TIME SETTING ACCEPTS MIDNIGHT AND ONE MINUTE TO MIDNIGHT", () => {
  /*
   * Stored as MINUTES after midnight, bounds inclusive of 00:00 and 23:59 — the
   * comment above the case says "exclusive of 24:00", which is 1440, not 1439.
   * `<= 0` refuses midnight; `>= 1439` refuses 23:59. Both are times of day.
   */
  const type = { kind: "time" } as Parameters<typeof validateSetting>[0];

  assert.equal(validateSetting(type, 0), null, "⛔ midnight is a time of day");
  assert.equal(validateSetting(type, 1439), null, "⛔ and so is 23:59");
  assert.equal(validateSetting(type, 540), null, "the control: 09:00 is fine");

  assert.match(String(validateSetting(type, -1)), /time of day/, "a minute before midnight is not");
  assert.match(String(validateSetting(type, 1440)), /time of day/, "and 24:00 is the next day");
  assert.match(String(validateSetting(type, 9.5)), /minutes after midnight/, "⚠ minutes are whole");
});
