import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, DESCRIBED_ACTIONS, forPeople } from "./resultSentence";

/**
 * ⛔⛔ NO MENU ITEM SHOWS A PERSON RAW JSON.
 *
 * Measured 2026-09-23 by driving every enabled menu item on a fresh worked example:
 * 100 of 137 opened `ActionResult` on a raw `JSON.stringify` dump, and actions that
 * return `null` printed the word "null". `resultSentence.ts` describes each result
 * for a person; this file is what stops the table drifting from the menu.
 */

const here = dirname(fileURLToPath(import.meta.url));
const MENU = readFileSync(join(here, "MenuBar.tsx"), "utf8");
const SURFACE = JSON.parse(readFileSync(join(here, "..", "..", "surface.json"), "utf8")) as {
  actions: ({ name: string } | string)[];
};
const REGISTERED = new Set(SURFACE.actions.map((a) => (typeof a === "string" ? a : a.name)));
const MENU_ACTIONS = [...new Set([...MENU.matchAll(/action:\s*"([a-zA-Z.]+)"/g)].map((m) => m[1]))].filter((a) =>
  REGISTERED.has(a),
);

/**
 * Menu actions rendered by something OTHER than `describe`, and why. ⚠ Each entry
 * names its renderer so a reader can check the claim rather than trust the list.
 */
const HANDLED_ELSEWHERE: Record<string, string> = {
  "file.exportCsv": "Saveable — a file with a Save button (§12.11)",
  "file.exportIcs": "Saveable",
  "file.exportXlsx": "Saveable",
  "file.exportScheduleXml": "Saveable",
  "file.exportXer": "Saveable",
  "schedule.exportLookAheadXlsx": "Saveable",
  "schedule.scenario.exportComparison": "Saveable — the Compare scenarios table as XLSX or CSV",
  "file.importDelimited": "ImportResult — the §17.3 fidelity report",
  "file.importScheduleXml": "ImportResult",
  "file.importXlsx": "ImportResult",
  "file.importProjectXlsx": "ImportResult — multi-sheet workbook fidelity report",
  "file.importXer": "ImportResult",
  "schedule.setDataDate": "DataDateProposal — a guarded action whose consent copy promises an acceptable proposal",
  "sov.proposeFromProgress": "SovProgressProposal — Invariant 4 accept/reject diff of progress-derived claims",
  "sov.export": "Saveable / files — Schedule of Values export",
  "help.shortcuts": "ShortcutsTable",
  // ⚠ Old names (`conductor.alias`) — they run the actions above, so they return the same shapes.
  "file.exportMsProject": "Saveable — the old name of file.exportScheduleXml",
  "file.importMsProject": "ImportResult — the old name of file.importScheduleXml",
};

/**
 * Menu actions whose result is `null` — `describe` makes every `null` quiet, because
 * the effect is on screen. ⚠ A STATIC list of a RUNTIME fact: if one of these starts
 * returning an object, it falls to JSON and only the driven probe will see it.
 */
const RETURNS_NULL = new Set(["edit.undo", "edit.redo", "file.new", "row.indent", "row.outdent", "row.move", "row.moveUp", "row.moveDown"]);

test("⛔⛔ EVERY REGISTERED ACTION IS ACCOUNTED FOR — the palette lists them all", () => {
  /*
   * ⚠ Widened 2026-09-23 from menu actions to EVERY registered action. The command
   * palette routes through the same panel and lists them all; after the menu was
   * fixed, 76 actions reachable only from the palette still showed raw JSON.
   */
  assert.ok(MENU_ACTIONS.length > 60, `the control: the menu is being read (${MENU_ACTIONS.length} actions)`);
  assert.ok(REGISTERED.size > 150, `and the registry (${REGISTERED.size} actions)`);
  const described = new Set(DESCRIBED_ACTIONS);
  const generic = (a: string) => a.startsWith("view.") || a.startsWith("workspace.") || a.startsWith("panel.");
  const orphans = [...REGISTERED].filter(
    (a) => !described.has(a) && !generic(a) && !(a in HANDLED_ELSEWHERE) && !RETURNS_NULL.has(a),
  );
  assert.deepEqual(orphans, [], "⛔ these actions would show a person raw JSON — describe them in resultSentence.ts");

  // ⚠ And the lists must not rot the other way: an entry for an action that is no
  // longer registered is a claim about nothing.
  const stale = [...Object.keys(HANDLED_ELSEWHERE), ...RETURNS_NULL, ...DESCRIBED_ACTIONS].filter((a) => !REGISTERED.has(a));
  assert.deepEqual(stale, [], "these entries name actions that are no longer registered");
});

test("⛔⛔ A PROPOSAL IS NEVER QUIET — that would suppress its consent step", () => {
  /*
   * ⚠⚠ The one misclassification that is DANGEROUS rather than ugly. `App` drops a
   * quiet result without opening the panel, and a guarded action's proposal is where
   * the person accepts or declines. Quiet there means the consent UI never appears.
   */
  const proposals: [string, unknown][] = [
    ["schedule.setDataDate", { applied: false, rows: [], dataDate: "2026-02-01" }],
    ["column.convertType", { applied: false, column: "Owner", from: "text", to: "dropdown", preview: [] }],
    ["schedule.level", { applied: false, moves: [{ row: "r1" }], projectFinish: { before: "a", after: "b" } }],
    ["schedule.scenario.merge", { applied: false, changes: [] }],
    ["sov.proposeFromProgress", { kind: "sovProgressProposal", sheetId: "sht_1", sheetName: "SOV", applied: false, currency: "USD", changes: [], unchangedCount: 0, unlinkedCount: 0, totalBefore: 0, totalAfter: 0, totalDelta: 0 }],
  ];
  for (const [action, result] of proposals) {
    const d = describe(action, result);
    assert.notEqual(d?.kind, "quiet", `⛔ ${action}'s proposal was classed quiet — its consent step would vanish`);
  }
  // …and the two that have a proposal renderer are left to it entirely.
  assert.equal(describe("schedule.setDataDate", proposals[0][1]), null);
  assert.equal(describe("column.convertType", proposals[1][1]), null);
});

test("⚠ null is quiet — Undo, Redo and New used to print the word 'null'", () => {
  for (const a of RETURNS_NULL) assert.deepEqual(describe(a, null), { kind: "quiet" }, a);
});

test("⛔ an error is an error whatever else the result carries", () => {
  assert.deepEqual(describe("rules.enable", { error: "No rule: Probe" }), { kind: "error", text: "No rule: Probe" });
  assert.deepEqual(
    describe("collab.connect", { connected: false, error: "No server address is set (Settings ▸ Collaboration)." }),
    { kind: "error", text: "No server address is set (Settings ▸ Collaboration)." },
  );
  // ⚠ A scenario merge on the web returns its whole diff AND an error.
  assert.equal(describe("schedule.scenario.merge", { applied: false, changes: [], error: "desktop only" })?.kind, "error");
});

test("⛔ a panel that opened is quiet — its JSON used to land on top of it", () => {
  assert.deepEqual(describe("panel.rules", { opened: "rules", spec: "§3.5" }), { kind: "quiet" });
  assert.deepEqual(describe("view.board", { opened: "board" }), { kind: "quiet" });
  assert.deepEqual(describe("view.calendar", { closed: "calendar" }), { kind: "quiet" });
  // ⚠ The CONTROL: an `opened` that is NOT a panel is not swallowed. help.docs opens
  // a URL in the browser, which is off screen, so it gets a sentence.
  assert.equal(describe("help.docs", { opened: "https://amalgative.com/docs/sequence/" })?.kind, "message");
});

test("map.present is QUIET — a result panel would put editor chrome back under a presenting map", () => {
  assert.deepEqual(describe("map.present", { presenting: true }), { kind: "quiet" });
  assert.deepEqual(describe("map.present", { presenting: false }), { kind: "quiet" });
  // The control: a refusal still says so.
  assert.equal(describe("map.present", { error: "The workspace is not ready yet." })?.kind, "error");
});

test("⚠ data with a proper home goes to its panel, not into a sentence", () => {
  assert.deepEqual(describe("schedule.checkQuality", { score: { passed: 11 }, checks: [] }), { kind: "panel", panel: "quality" });
  assert.deepEqual(describe("schedule.lookAhead", { window: "a → b", counts: {} }), { kind: "panel", panel: "lookahead" });
  assert.deepEqual(describe("schedule.explain", { start: "x" }), { kind: "panel", panel: "detail" });
  assert.deepEqual(describe("settings.open", { groups: [] }), { kind: "panel", panel: "settings" });
});

test("⛔ the sentences, from results measured on the worked example", () => {
  const m = (a: string, r: unknown) => {
    const d = describe(a, r);
    assert.equal(d?.kind, "message", `${a} should be a sentence`);
    return (d as { text: string }).text;
  };
  assert.equal(m("file.save", { path: "Ground-floor-worked-example.amsq.json", dirty: false }), "Saved Ground-floor-worked-example.amsq.json.");
  assert.equal(m("schedule.recalculate", { wasOutOfDate: false, autoCalculate: true, projectFinish: "2026-02-03" }),
    "Recalculated — the project finishes 2026-02-03. Nothing had changed.");
  assert.equal(m("row.delete", { deleted: 1 }), "Deleted 1 row.");
  // ⚠ Zero is its own sentence — "Deleted 0 rows" reads as a failure to delete.
  assert.equal(m("row.delete", { deleted: 0 }), "No row was selected, so nothing was deleted.");
  assert.equal(m("schedule.takeBaseline", { id: "b", name: "Contract baseline", rows: 8 }), 'Took the baseline "Contract baseline" — 8 rows.');
  // ⚠ `startNoEarlierThan`, what the action RETURNS. This line said `snet`, a code nothing produces, and
  // passed while the real sentence read "Constraint set: startNoEarlierThan …" (`constraintWords.test.ts`).
  assert.equal(m("schedule.constraint", { row: "r", constraint: "startNoEarlierThan", date: "2026-03-01" }), "Constraint set: Start no earlier than 2026-03-01.");
  assert.equal(m("column.convertType", { applied: false, unchanged: "Task name is already text." }), "Task name is already text.");
});

test("⛔ files become Save buttons — PDF, one file per SVG page, PNG, the Build status", () => {
  const pdf = describe("output.exportPdf", { template: "Report — monthly pack", pages: 1, bytes: 9, base64: "JVBERi0=" });
  assert.equal(pdf?.kind, "files");
  assert.deepEqual(pdf && pdf.kind === "files" && pdf.files.map((f) => [f.filename, f.artifact]), [["Report_monthly_pack.pdf", "pdf"]]);

  const svg = describe("output.exportSvg", { template: "Plot", pageCount: 2, documents: ["<svg/>", "<svg/>"] });
  assert.deepEqual(svg && svg.kind === "files" && svg.files.map((f) => f.filename), ["Plot-page1.svg", "Plot-page2.svg"]);

  const png = describe("output.exportPng", { template: "Plot", page: 1, pageCount: 1, bytes: 3, dataUrl: "data:image/png;base64,iVBOR" });
  assert.deepEqual(png && png.kind === "files" && png.files[0].base64, "iVBOR", "the base64 is taken AFTER the data-URL prefix");
});

test("⚠ no sentence is JSON wearing a disguise", () => {
  // ⚠ The whole point. A message that begins with a brace is the defect again.
  for (const a of DESCRIBED_ACTIONS) {
    const d = describe(a, { name: "x", deleted: 1, path: "a.amsq.json", rule: "x", position: 1, saved: "x", applied: "x", recent: [] });
    if (d?.kind === "message") assert.doesNotMatch(d.text, /^\s*[{[]/, `${a}'s sentence starts like JSON`);
  }
});

test("⛔ a palette REFUSAL is an error — and a no-op with a note is not", () => {
  /*
   * ⚠⚠ The palette's actions refuse as `{ flag: false, reason }`. Both halves are
   * pinned: `{ restored: false, note }` means "already how this row stands", which is
   * an answer, not a failure — shown in red it would read as something going wrong.
   */
  assert.deepEqual(describe("resource.assign", { assigned: false, reason: "Resourcing is off for this project (§7.2)." }), {
    kind: "error",
    // ⚠ The "(§7.2)" the action returns is stripped for a person — see `forPeople`.
    text: "Resourcing is off for this project.",
  });
  assert.equal(describe("comment.add", { posted: false, reason: "No identity is set." })?.kind, "error");
  const noop = describe("history.restoreRow", { restored: false, note: "That is already how this row stands." });
  assert.deepEqual(noop, { kind: "message", text: "That is already how this row stands." }, "⛔ a no-op was shown as an error");
});

test("⛔⛔ an assigned role says it is NOT ENFORCED until pushed — that is a security claim", () => {
  /*
   * ⚠⚠ Invariant 6: permissions are enforced by the SERVER. `permission.assign` records
   * a role locally and reports `enforced: false`. A sentence saying only "Gave Sam the
   * Viewer role" would tell a person something is protected that is not.
   */
  const d = describe("permission.assign", { assigned: "a1", who: "Sam", role: "Viewer", scope: "sheet", enforced: false });
  assert.equal(d?.kind, "message");
  assert.match((d as { text: string }).text, /Not enforced until it is pushed/, "⛔ the unenforced role read as protection");
  // ⚠ The control: when the result does NOT say unenforced, the warning is not invented.
  assert.doesNotMatch((describe("permission.assign", { who: "Sam", role: "Viewer" }) as { text: string }).text, /Not enforced/);
});

test("⚠ the things a person must be able to copy are in the sentence", () => {
  const link = describe("publish.link", { url: "https://seq.example/p/abc", id: "abc", note: "Copy this URL now." });
  assert.match((link as { text: string }).text, /https:\/\/seq\.example\/p\/abc/, "the published URL IS the result");
  const bind = describe("keys.bind", { bound: { key: "Ctrl+K", command: "view.sort" }, appliesOn: "restart", total: 1 });
  assert.match((bind as { text: string }).text, /after a restart/, "a rebind that needs a restart says so");
  const room = describe("collab.createRoom", { room: "prj_1", note: "Give this id to whoever should join." });
  assert.match((room as { text: string }).text, /prj_1/, "the room id is shown — it is what gets shared");
});

test("⛔ no text a person reads cites the repository — measured on the REAL action strings", () => {
  /*
   * ⚠ Action strings cite the spec for AGENTS ("Costing is not enabled on this project
   * (spec.md §8.1)"). A person has no spec.md; `productCopy.test.ts` bans these from copy
   * the UI renders. They were always on screen, inside the JSON dump — and became
   * prominent only once the dump was readable. So every person-visible string in
   * actions.ts is put through `forPeople` here, not a hand-picked sample.
   */
  const actionsDir = join(here, "..", "conductor", "actions");
  const implDir = join(here, "..", "conductor", "impl");
  const actionsSrc = [actionsDir, implDir]
    .flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => readFileSync(join(dir, f), "utf8")))
    .join("\n");
  const visible = [...actionsSrc.matchAll(/(?:error|reason|note|unchanged):\s*[`"]([^`"]{1,300})[`"]/g)].map((m) => m[1]);
  /*
   * ⚠ Since 2026-10-02 (ruled: all internal refs out of the next release) the action
   * strings carry NO citation at source — `productCopy.test.ts` fails the gate if one
   * comes back. So the control is no longer "the scan finds citing strings": there are
   * none to find. It is that the scan still READS the person-visible strings at all, and
   * `forPeople` is the second line of defence, pinned on the examples below.
   */
  assert.ok(visible.length > 150, `the control: the scan reads the person-visible strings (${visible.length})`);
  const leaked = visible.map(forPeople).filter((t) => /§|spec\.md|plan\.md/.test(t));
  assert.deepEqual(leaked, [], "⛔ a repository reference survived into person-facing text");
  // ⚠ And the sentence around the reference survives — stripping must not eat meaning.
  assert.equal(forPeople("Costing is not enabled on this project (spec.md §8.1)."), "Costing is not enabled on this project.");
  assert.equal(forPeople("The pool refused the change — see spec.md §7.1's rules for this kind."), "The pool refused the change — see the rules for this kind.");
  // ⚠ The control: text with no reference is untouched, dates and all.
  assert.equal(forPeople("Recalculated — the project finishes 2026-02-03."), "Recalculated — the project finishes 2026-02-03.");
});

test("⚠ describe cleans what it returns — an error from an action arrives without its citation", () => {
  assert.deepEqual(describe("cost.byCode", { error: "Costing is not enabled on this project (spec.md §8.1)." }), {
    kind: "error",
    text: "Costing is not enabled on this project.",
  });
  assert.deepEqual(describe("resource.assign", { assigned: false, reason: "Resourcing is off for this project (§7.2). Turn it on before assigning." }), {
    kind: "error",
    text: "Resourcing is off for this project. Turn it on before assigning.",
  });
});

test("⚠ “Pictures…” totals small pictures in KB — it said “0.0 MB in the file”", () => {
  const list = { media: [{ id: "med_a", name: "Dig photo", row: "Excavate", bytes: 133_000 }], totalBytes: 133_000 };
  assert.deepEqual(describe("media.list", list), { kind: "message", text: "1 picture, 130 KB in the file.", lines: ["Dig photo — on Excavate"] });
  assert.match((describe("media.list", { ...list, totalBytes: 3 * 1024 * 1024 }) as { text: string }).text, /, 3\.0 MB in the file\.$/);
});

test("⚠ with no pictures, “Pictures…” points to the row detail panel — any row, not only a map marker", () => {
  const empty = describe("media.list", { media: [], totalBytes: 0 }) as { text: string };
  assert.match(empty.text, /Attach picture… in its detail panel/);
  assert.doesNotMatch(empty.text, /Select a milestone/, "it still sends people to the map as the only way in");
});


// ── Mutation sweep 2026-10-06: the sentences added since 845b81f, each on the value that separates it ──

test("⚠ progress: the as-of clause only when something changed AND there is a state; a reopen has none", () => {
  const done = describe("row.markComplete", { changed: 2, asOf: "2026-01-12", asOfSource: "dataDate" });
  assert.equal(done?.kind === "message" && done.text, "Marked 2 tasks complete. Progress is stated as of the data date, 2026-01-12.");
  const nothing = describe("row.markComplete", { changed: 0, unchanged: 1, asOf: "2026-01-12", asOfSource: "dataDate" });
  assert.equal(nothing?.kind === "message" && nothing.text, "Nothing to change. 1 task was already finished.");
  const reopened = describe("row.markNotStarted", { changed: 1, asOf: "2026-01-12", asOfSource: "dataDate" });
  assert.equal(reopened?.kind === "message" && reopened.text, "Reopened 1 task.", "no state, so no as-of");
});

test("⚠ a view action that changed nothing says its note; one that changed something is quiet", () => {
  assert.deepEqual(describe("view.clearFilter", { changed: false, note: "No filter is set." }), { kind: "message", text: "No filter is set." });
  assert.deepEqual(describe("view.clearFilter", { changed: true, note: "Cleared." }), { kind: "quiet" });
});

test("⚠ link and unlink are said only when they happened; a link's lag carries its sign", () => {
  assert.deepEqual(describe("row.link", { linked: true, type: "SS", lagDays: 0 }), { kind: "message", text: "Added the link (SS). Undo takes it back." });
  assert.deepEqual(describe("row.link", { linked: true, type: "FS", lagDays: 2 }), { kind: "message", text: "Added the link (FS +2d). Undo takes it back." });
  assert.deepEqual(describe("row.link", { linked: true, type: "FS", lagDays: -1 }), { kind: "message", text: "Added the link (FS -1d). Undo takes it back." });
  assert.notDeepEqual(describe("row.link", { linked: false }), { kind: "message", text: "Added the link (FS). Undo takes it back." });
  assert.deepEqual(describe("row.unlink", { unlinked: true }), { kind: "message", text: "Removed the link. Undo puts it back." });
  assert.notDeepEqual(describe("row.unlink", { unlinked: false }), { kind: "message", text: "Removed the link. Undo puts it back." });
});

test("⚠ templates: yours are marked, a save says saved or replaced, and its row count only when known", () => {
  const list = describe("template.list", { templates: [{ name: "Fit-out", kind: "saved" }, { name: "Blank", kind: "starter" }] });
  assert.deepEqual(list?.kind === "message" && list.lines, ["Fit-out (yours)", "Blank"]);
  const tail = ". Progress, baselines, comments and history were left out.";
  assert.equal((describe("template.save", { saved: "Fit-out", rows: 3 }) as { text: string }).text, `Saved the template "Fit-out" with 3 rows${tail}`);
  assert.equal((describe("template.save", { saved: "Fit-out", replaced: true }) as { text: string }).text, `Replaced the template "Fit-out"${tail}`);
});

test("⚠ resource.load: only resources over on SOME day are counted over; the sentence agrees in number", () => {
  const two = describe("resource.load", { resources: [{ name: "A", peak: 150, overAllocatedDays: 1 }, { name: "B", peak: 80, overAllocatedDays: 0 }] });
  assert.equal(two?.kind === "message" && two.text, "1 of 2 resources are over capacity on this schedule.");
  assert.deepEqual(two?.kind === "message" && two.lines, ["A: busiest day 150%, over capacity on 1 day", "B: busiest day 80%"]);
  const one = describe("resource.load", { resources: [{ name: "A", peak: 150, overAllocatedDays: 2 }] });
  assert.equal(one?.kind === "message" && one.text, "1 of 1 resource is over capacity on this schedule.");
  const none = describe("resource.load", { resources: [{ name: "B", peak: 80, overAllocatedDays: 0 }] });
  assert.equal(none?.kind === "message" && none.text, "No resource is over capacity on this schedule (1 checked).");
});

/**
 * ⚠ Pinned by the 0.6.5 mutation sweep: the sentences of 0.6.5's actions, each at ONE and at several,
 * so the singular and the plural are both held, and every count a number the answer really gives.
 */
test("0.6.5's sentences: one and many, said in words", () => {
  const text = (action: string, r: Record<string, unknown>) => {
    const d = describe(action, r);
    return d && "text" in d ? d.text : JSON.stringify(d);
  };
  const moved = { before: "2026-03-06", after: "2026-03-10" };
  assert.equal(text("resource.addLeave", { name: "A. Mason", added: 1, projectFinish: moved }), "Added 1 day to A. Mason's calendar. The project now finishes 2026-03-10 (was 2026-03-06).");
  assert.equal(text("resource.addLeave", { added: 3, projectFinish: { before: "2026-03-06", after: "2026-03-06" } }), "Added 3 days to Their calendar. The project finish did not move.");
  assert.equal(text("resource.removeLeave", { name: "A. Mason", removed: 0 }), "Nothing was recorded on those dates.");
  assert.equal(text("resource.removeLeave", { name: "A. Mason", removed: 1 }), "Removed 1 day from A. Mason's calendar.");
  assert.equal(text("resource.removeLeave", { name: "A. Mason", removed: 2 }), "Removed 2 days from A. Mason's calendar.");
  assert.equal(text("recurrence.preview", { description: "Weekly on Monday", dates: ["2026-11-02"] }), "Weekly on Monday — 1 occurrence.");
  assert.equal(text("recurrence.preview", { description: "Weekly on Monday", dates: ["2026-11-02", "2026-11-09"] }), "Weekly on Monday — 2 occurrences.");
  assert.equal(text("recurrence.create", { name: "Meeting", created: 1, description: "Weekly on Monday" }), 'Inserted "Meeting" with 1 occurrence: Weekly on Monday.');
  assert.equal(text("recurrence.create", { name: "Meeting", created: 4, description: "Weekly on Monday" }), 'Inserted "Meeting" with 4 occurrences: Weekly on Monday.');
  assert.equal(
    text("recurrence.edit", { name: "Meeting", description: "Weekly on Tuesday", moved: 2, kept: 1 }),
    '"Meeting" now repeats: Weekly on Tuesday. 2 moved. 1 already started or finished was kept as it was.',
  );
  assert.equal(
    text("recurrence.edit", { name: "Meeting", description: "Weekly on Tuesday", kept: 2 }),
    '"Meeting" now repeats: Weekly on Tuesday. No occurrence moved. 2 already started or finished were kept as they were.',
  );
  assert.equal(text("recurrence.stop", { name: "Meeting", kept: 1 }), '"Meeting" no longer repeats; its 1 occurrence stay as ordinary tasks.');
  assert.equal(text("recurrence.stop", { name: "Meeting", kept: 3 }), '"Meeting" no longer repeats; its 3 occurrences stay as ordinary tasks.');
  const adopted = { applied: true, scenario: "Recovery", changed: 2, added: 1, removed: 0 };
  assert.equal(text("schedule.scenario.adopt", { ...adopted, addsColumns: [] }), 'Adopted "Recovery" — 2 tasks changed, 1 added, 0 removed. Undo puts the schedule back.');
  assert.equal(text("schedule.scenario.adopt", { ...adopted, addsColumns: ["Pump"] }), 'Adopted "Recovery" — 2 tasks changed, 1 added, 0 removed, 1 column added. Undo puts the schedule back.');
  for (const action of ["row.split", "row.unsplit", "row.setSplit"]) {
    assert.equal(text(action, { said: "Pour: split — a 1-day pause after 2 days of work." }), "Pour: split — a 1-day pause after 2 days of work. Undo takes it back.", action);
    assert.equal(describe(action, {}), null, `${action} with nothing said says nothing`);
  }
  assert.deepEqual(describe("taskTemplate.save", { said: "Saved." }), { kind: "quiet" });
  assert.equal(describe("taskTemplate.save", {}), null);
  assert.equal(describe("taskTemplate.export", { text: "{}" }), null, "a file with no name is no file");
  assert.equal(describe("taskTemplate.export", { text: "{}", filename: "Pour.amtask" })?.kind, "files");
});
