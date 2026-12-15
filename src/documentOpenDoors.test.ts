import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { conductor } from "./conductor/actions";
import { useSheetStore } from "./store/sheetStore";
import { createScheduleSheet, demoSheet } from "./model/factory";
import { DOMParser as XmlDomParser } from "@xmldom/xmldom";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * `documentOpen` — THE FLAG THAT DECIDES WHETHER THE WINDOW SHOWS A DOCUMENT OR THE START SCREEN.
 *
 * ## ⛔⛔ WHAT CHANGED, AND WHY A FLAG AT ALL
 *
 * Until 2026-09-14 the store opened with `demoSheet()`: every launch landed in a worked example
 * nobody asked for, and closing a document dropped you back into it — the behaviour Draft was told
 * to remove in as many words. Decided 2026-09-14: remove the default schedule, show New / Open / Recent.
 *
 * ⚠⚠ **`sheet` STAYS NON-NULLABLE, BY RULING.** `sheet: Sheet | null` is the truthful model and
 * what Draft did, but it is read in **278 places** here. That was weighed, and the flag was chosen.
 * ▶▶ **Which makes the flag the single source of truth, and therefore the thing that can be wrong.**
 * The failure mode is not a crash: it is a start screen that never goes away, or a workspace over
 * an empty sheet. Both look like the app is broken and neither throws.
 *
 * ## ⚠ What this file can and cannot reach
 *
 * `openFile` and `openRecent` go through the platform file layer — the store's own comment says a
 * unit test cannot reach them without mocking `files.openPath`. So those two are pinned in the
 * SOURCE instead: every place that installs a new sheet must raise the flag in the same `set`.
 * ⚠ That is weaker than driving it, and it is written down as weaker rather than presented as proof.
 */

test("⛔⛔ a fresh store has NO document open, and is NOT the worked example", () => {
  const s = useSheetStore.getState();
  assert.equal(s.documentOpen, false, "the window must start on the start screen");

  // ⛔ THE DISCRIMINATOR. `documentOpen: false` with the demo still loaded would satisfy the line
  // above and leave the worked example one keystroke away from being edited — which is exactly the
  // state this change removes. The initial sheet must be EMPTY.
  const demoRows = demoSheet().rows.length;
  assert.ok(demoRows > 0, "control: the worked example does have rows, so the comparison means something");
  assert.equal(s.sheet.rows.length, createScheduleSheet().rows.length, "the initial sheet must be a bare scheduled one");
  assert.notEqual(s.sheet.rows.length, demoRows, "the worked example must not be what the store opens with");
});

test("⛔ setSheet opens a document", () => {
  useSheetStore.setState({ documentOpen: false });
  useSheetStore.getState().setSheet(createScheduleSheet("Programme"));
  assert.equal(useSheetStore.getState().documentOpen, true, "opening a sheet must dismiss the start screen");
});

test("⛔ File ▸ New opens a document", () => {
  useSheetStore.setState({ documentOpen: false });
  useSheetStore.getState().newSheet();
  assert.equal(useSheetStore.getState().documentOpen, true);
});

test("⛔⛔ the worked example is a DOOR now, not a default", async () => {
  /**
   * `file.openDemo` exists so the demo stays reachable without being what you land on. ⚠ It goes
   * through `setSheet` rather than assigning the sheet, because `setSheet` is what raises the flag —
   * an action that installed the sheet directly would leave the start screen up over it.
   */
  useSheetStore.setState({ documentOpen: false });
  const r = await conductor.dispatch("file.openDemo", {});
  assert.equal(r.ok, true, `file.openDemo must be registered and succeed: ${JSON.stringify(r)}`);
  assert.equal(useSheetStore.getState().documentOpen, true, "it must open a document");
  assert.equal(useSheetStore.getState().sheet.rows.length, demoSheet().rows.length, "and it must be the worked example");
});

test("⛔⛔ EVERY place that installs a new sheet raises the flag in the SAME set()", () => {
  /**
   * The two doors a unit test cannot reach — `openFile` and `openRecent` — plus any door added
   * later. A `set({ sheet: … })` that forgot the flag leaves the start screen up over a file the
   * user just opened, with no error anywhere.
   *
   * ⚠ Read as SOURCE because the alternative is mocking the platform layer, which would test the
   * mock. ⚠ Anchored on `sheet: opened.sheet`, the shape both file paths use.
   */
  const src = [
    readFileSync(join(REPO, "src/store/sheetStore.ts"), "utf8"),
    readFileSync(join(REPO, "src/store/slices/ioSlice.ts"), "utf8"),
  ].join("\n");
  const lines = src.split("\n");
  const installs = lines.map((l, i) => [l, i] as const).filter(([l]) => l.trim() === "sheet: opened.sheet,");
  assert.ok(installs.length >= 2, `expected the open paths to be found, got ${installs.length}`);
  for (const [, i] of installs) {
    assert.equal(
      lines[i + 1].trim(),
      "documentOpen: true,",
      `the sheet installed at line ${i + 1} does not raise documentOpen on the next line — ` +
        `a file would open behind the start screen`,
    );
  }
});

test("⛔ EVERY place that installs an opened sheet leaves look-ahead mode first (replacingDocument)", () => {
  /**
   * Reported 2026-10-03: opening another schedule with the look-ahead showing left its banner up over
   * the new one. `replacingDocument` is the store's one exit for that, and `openFile` / `openRecent`
   * cannot be driven here (see above), so they are pinned in the SOURCE: between the door's own
   * start and its `sheet: opened.sheet,` install, the call must appear. ⚠ Weaker than driving it, as
   * the pin above says of itself; the other doors are driven in `conductor/lookAheadView.test.ts`.
   */
  const src = [
    readFileSync(join(REPO, "src/store/sheetStore.ts"), "utf8"),
    readFileSync(join(REPO, "src/store/slices/ioSlice.ts"), "utf8"),
  ].join("\n");
  const lines = src.split("\n");
  const installs = lines.map((l, i) => [l, i] as const).filter(([l]) => l.trim() === "sheet: opened.sheet,");
  assert.ok(installs.length >= 3, `expected openRecent, openAsNew and openFile, got ${installs.length}`);
  for (const [, i] of installs) {
    // Back to the door's own start — a store method at four spaces, `name: (…) =>` or `name: async`.
    let start = i;
    while (start > 0 && !/^ {4}[a-zA-Z]+: (async )?\(/.test(lines[start])) start--;
    const door = lines[start].trim().split(":")[0];
    const body = lines.slice(start, i).join("\n");
    // ⚠ With THE SHEET IT INSTALLS: the selection is moved onto that sheet there (`store/openedSelection.test.ts`).
    assert.match(body, /\breplacingDocument\(opened\.sheet\);/, `${door} installs a sheet without leaving look-ahead mode first`);
  }
});

test("⚠⚠ the start screen's buttons are DOORS onto registered actions, not new code", () => {
  /**
   * Draft's rule, and the reason its start screen has never drifted from the commands it fronts:
   * **a start screen that opened a file itself would be a second implementation of Open, reached
   * only from the one state where nothing else can correct it** — and invisible to `surface.mjs`,
   * which censuses the register rather than the UI.
   */
  const screen = readFileSync(join(REPO, "src/ui/StartScreen.tsx"), "utf8");
  const dispatched = [...screen.matchAll(/run\("([A-Za-z.]+)"/g)].map((m) => m[1]);
  assert.ok(dispatched.length >= 3, `expected several dispatches, got ${JSON.stringify(dispatched)}`);
  const registered = new Set(conductor.list().map((a) => a.name));
  for (const name of dispatched) {
    assert.ok(registered.has(name), `the start screen dispatches ${name}, which is not registered`);
  }
  /*
   * ⚠ New schedule… is the fourth door, ONE STEP LATER (§18.4, 2026-10-03): it opens the chooser
   * File ▸ New… opens, and the chooser dispatches `file.newFromTemplate`. Pinned at both ends, so the
   * button cannot quietly become a second implementation of New.
   */
  assert.match(screen, /useTemplateDialogStore\.getState\(\)\.show\("new"\)/, "New schedule… opens the template chooser");
  const chooser = readFileSync(join(REPO, "src/ui/TemplateDialogs.tsx"), "utf8");
  assert.match(chooser, /\.dispatch\("file\.newFromTemplate", \{/, "the chooser creates through file.newFromTemplate");
  assert.ok(registered.has("file.newFromTemplate"), "file.newFromTemplate is registered");
  // ⛔ CONTROL — it must not reach past the register into the SHEET store. ⚠ The RECENT store is a
  // different matter: Redline reads it directly and its note says why — the list must be subscribed
  // to, not passed as a prop, or a panel closes over the array from the render before it loaded.
  assert.ok(!/useSheetStore/.test(screen), "the start screen must not touch the sheet store — every action is a door");
  assert.match(screen, /useRecentFilesStore\(\(s\) => s\.recent\)/, "but it MUST subscribe to the recent list, not take it as a prop");

  // ⚠ The regex was `[a-z.]+` first and silently matched only `file.open` inside `file.openDemo`
  // and `file.openRecent` — two doors invisible to their own coverage check. Camel case is the
  // convention for every action in this register, so a scan that cannot see it checks nothing.
  assert.ok(dispatched.includes("file.openDemo") && dispatched.includes("file.openRecent"), `camel-cased doors must be seen: ${JSON.stringify(dispatched)}`);
});

test("⛔⛔ EVERY IMPORT opens a document — from the start screen, the rows must not land behind it", async () => {
  /**
   * Found 2026-09-28 making the amalgative.com Sequence hero: File ▸ Import ▸ Schedule XML… from the
   * start screen installed the programme BEHIND the start screen, which stayed up over it. All four
   * importers install through `replaceSheet`, which did not raise the flag — and the source pin
   * above anchors on `sheet: opened.sheet`, so it never saw that door. This drives each importer.
   */
  const xml =
    '<?xml version="1.0"?><Project xmlns="http://schemas.microsoft.com/project"><Name>P</Name>' +
    "<StartDate>2026-01-05T08:00:00</StartDate><Tasks><Task><UID>1</UID><ID>1</ID><Name>Dig</Name>" +
    "<OutlineLevel>1</OutlineLevel><Duration>PT40H0M0S</Duration></Task></Tasks></Project>";
  const xer = [
    "ERMHDR\t19.12",
    "%T\tPROJECT",
    "%F\tproj_id\tproj_short_name",
    "%R\t1\tP",
    "%T\tTASK",
    "%F\ttask_id\tproj_id\ttask_code\ttask_name\ttarget_drtn_hr_cnt",
    "%R\t10\t1\tA100\tDig\t40",
    "%E",
  ].join("\r\n");
  const doors: [string, Record<string, unknown>][] = [
    ["file.importScheduleXml", { xml }],
    ["file.importDelimited", { text: "Name,Duration\nDig,5d\n" }],
    ["file.importXer", { base64: btoa(xer) }],
  ];
  // ⚠ The Schedule XML importer parses with the page's `DOMParser`, which Node lacks; the importer's
  // own tests use xmldom the same way. Restored afterwards so no other file inherits it.
  const g = globalThis as { DOMParser?: unknown };
  const hadParser = "DOMParser" in g;
  const previousParser = g.DOMParser;
  if (!hadParser) g.DOMParser = XmlDomParser;
  try {
    for (const [name, params] of doors) {
      useSheetStore.setState({ documentOpen: false });
      const r = await conductor.dispatch(name, params);
      assert.equal(r.ok, true, `${name} must succeed for this to mean anything: ${JSON.stringify(r)}`);
      assert.ok(
        useSheetStore.getState().sheet.rows.some((row) => Object.values(row.cells).includes("Dig")),
        `${name}: control — the imported row is in the store`,
      );
      assert.equal(useSheetStore.getState().documentOpen, true, `${name} left the start screen up over the rows it imported`);
    }
  } finally {
    if (!hadParser) delete g.DOMParser;
    else g.DOMParser = previousParser;
  }
  // ⚠ The fourth importer, `file.importXlsx`, needs a real workbook; it shares `replaceSheet`, which
  // is pinned directly so a fifth caller cannot bypass it.
  useSheetStore.setState({ documentOpen: false });
  useSheetStore.getState().replaceSheet(createScheduleSheet("Imported"));
  assert.equal(useSheetStore.getState().documentOpen, true, "replaceSheet must raise the flag itself");
});
