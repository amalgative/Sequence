import { test } from "node:test";
import assert from "node:assert/strict";
import { SearchIndex, fold, parseQuery, SEARCH_KINDS, type SearchSources } from "./search";
import { createColumn, createRow, createScheduleSheet } from "../model/factory";
import { CommentSchema } from "../model/comment";
import { ReportSchema } from "../model/report";
import { DashboardSchema } from "../model/dashboard";
import { PackSchema } from "../model/pack";
import { SnapshotSchema } from "../model/snapshot";
import { ViewSchema } from "../model/view";
import { FormatRuleSchema } from "../model/formatting";
import { MilestoneMapSchema } from "../model/milestoneMap";
import { newId } from "../model/ids";
import { findSystemColumn } from "../model/column";
import { forkScenario } from "../model/scenario";
import { scenarioThreadId } from "../model/scenarioShare";
import type { Sheet } from "../model";
import type { TaskResult } from "./schedule/types";

/**
 * §19's search over the open schedule — the owner's list, one kind at a time, with the derived
 * text a person SEES rather than what a cell stores.
 */

function fixture() {
  const base = createScheduleSheet("Tower");
  const name = base.columns[0];
  const finish = findSystemColumn(base.columns, "finish")!;
  const site = createColumn("Site note", "text");
  const due = createColumn("Due", "date");
  const excavate = createRow({ [name.id]: "Excavate east stair", [site.id]: "Rock at 2 m", [due.id]: "2026-11-02" });
  const pour = createRow({ [name.id]: "Pour slab" });
  const sheet: Sheet = {
    ...base,
    columns: [...base.columns, site, due],
    rows: [excavate, pour],
    reports: [ReportSchema.parse({ id: newId("report"), name: "Weekly progress", description: "What moved this week" })],
    dashboards: [
      DashboardSchema.parse({ id: newId("dashboard"), name: "Board meeting", widgets: [{ id: newId("widget"), kind: "text", title: "Commentary", text: "Crane hire ends in October" }] }),
    ],
    packs: [PackSchema.parse({ id: newId("pack"), name: "Monthly pack", parts: [{ id: newId("packPart"), kind: "narrative", text: "Façade delayed by weather" }] })],
    snapshots: [
      SnapshotSchema.parse({ id: newId("snapshot"), kind: "report", sourceId: "rpt_x", sourceName: "Weekly progress", number: 3, name: "Weekly progress #3, data date 2026-09-01", dataDate: "2026-09-01", takenAt: "2026-09-02T10:00:00Z", content: {} }),
    ],
    views: [ViewSchema.parse({ id: newId("view"), sheetId: base.id, name: "Look-ahead for the crane crew", type: "grid", description: "Lifting only" })],
    formatRules: [FormatRuleSchema.parse({ id: newId("rule"), name: "Stair works in amber", condition: { combinator: "and", conditions: [{ columnId: name.id, op: "contains", value: "stair" }] } })],
    milestoneMaps: [MilestoneMapSchema.parse({ id: newId("milestoneMap"), name: "Executive milestones", description: "Tower key dates", markers: {}, hidden: [], connectors: [], annotations: [], underlays: [] })],
    moodboard: {
      background: "dots",
      snapToGrid: true,
      cards: {},
      frames: [],
      swatches: [],
      connectors: [],
      strokes: [],
      shapes: [
        { id: "mbShape_fix1" as ReturnType<typeof newId<"mbShape">>, kind: "callout", x: 0, y: 0, w: 180, h: 80, text: "Lobby terrazzo sample", color: "#1f2937", fill: null, fontSize: 13 },
      ],
    },
    documentLinks: {
      [pour.id]: [
        { id: "doc_1", title: "D-201 Excavation permit", url: "https://docs.example.com/d201", issuedDate: null, revision: "Rev A" },
      ],
    },
  };
  // ⚠ A schedule result written out by hand: the finish is NEVER in a cell (A5), so finding it
  //   proves the index reads the derived text rather than `row.cells`.
  const task = (id: string, finishDate: string) =>
    ({ id, start: "2026-10-01", finish: finishDate, totalFloat: 0, freeFloat: 0, critical: true, percentCompleteDuration: 0 }) as unknown as TaskResult;
  const derived = { tasks: new Map([[String(excavate.id), task(String(excavate.id), "2026-10-14")], [String(pour.id), task(String(pour.id), "2026-10-20")]]) };
  const comments = [
    CommentSchema.parse({ id: newId("comment"), rowId: excavate.id, author: "Sam", at: 1, body: "Need a breaker for the granite" }),
    CommentSchema.parse({ id: newId("comment"), rowId: null, author: "Ana", at: 2, body: "Programme review on Friday" }),
    CommentSchema.parse({ id: newId("comment"), rowId: pour.id, author: "Sam", at: 3, body: "", deletedAt: 5 }),
  ];
  const history = [
    { id: "hist_1", at: 1000, author: "Maya", kind: "cell" as const, rowId: String(pour.id), columnId: String(due.id), before: "2026-10-05", after: "2026-11-18" },
    { id: "hist_2", at: 2000, author: null, kind: "structure" as const, summary: "Calendar updated to 6-day structural shift" },
  ];
  return { sheet, derived, comments, history, excavate, pour, name, finish, site, due };
}

const src = (f: ReturnType<typeof fixture>, extra: Partial<SearchSources> = {}): SearchSources => ({
  sheet: f.sheet,
  derived: f.derived,
  comments: f.comments,
  history: f.history,
  workspaceRooms: [{ roomId: "room-exec-alpha", projectId: "tower-project", sheetIds: [String(f.sheet.id)] }],
  ...extra,
});

test("⛔⛔ every source the owner listed is found, each under its own kind", () => {
  const f = fixture();
  const idx = new SearchIndex().update(src(f));
  const found = (q: string) => idx.query(q).hits.map((h) => `${h.kind}:${h.title}`);
  assert.deepEqual(found("rock"), ["row:Excavate east stair"], "a row, by a column other than its name");
  assert.deepEqual(found("granite"), ["comment:Need a breaker for the granite"], "a row's comment");
  assert.deepEqual(found("2026-10-05"), ["history:Due: 2026-10-05 → 2026-11-18"], "a history entry, by previous cell value");
  assert.deepEqual(found("structural shift"), ["history:Calendar updated to 6-day structural shift"], "a structural history summary");
  assert.deepEqual(found("programme review"), ["comment:Programme review on Friday"], "the sheet's own conversation");
  assert.deepEqual(found("moved this week"), ["report:Weekly progress"], "a report, by its description");
  assert.deepEqual(found("crane hire"), ["dashboard:Board meeting"], "a dashboard, by a text widget");
  assert.deepEqual(found("facade"), ["pack:Monthly pack"], "a pack, by its narrative — and accents do not matter");
  assert.deepEqual(found("#3"), ["snapshot:Weekly progress #3, data date 2026-09-01"], "a snapshot, by name");
  assert.deepEqual(found("lifting"), ["view:Look-ahead for the crane crew"], "a view, by its description");
  assert.deepEqual(found("amber"), ["rule:Stair works in amber"], "a formatting rule, by name");
  assert.deepEqual(found("executive milestones"), ["map:Executive milestones"], "a milestone map, by name");
  assert.deepEqual(found("terrazzo"), ["board:Lobby terrazzo sample"], "a Design Board note, by text");
  assert.deepEqual(found("excavation permit"), ["document:D-201 Excavation permit"], "a linked document, by title");
  assert.deepEqual(found("room-exec-alpha"), ["room:room-exec-alpha"], "a workspace room, by roomId");
  assert.ok(found("autosave").includes("setting:Autosave every"), "a setting, by its label");
  assert.ok(found("zero turns it off").includes("setting:Autosave every"), "a setting, by what it does");
  // ⚠ The control: every kind the owner named has been found above.
  const kinds = new Set(["rock", "granite", "2026-10-05", "moved", "crane hire", "facade", "#3", "lifting", "amber", "executive milestones", "terrazzo", "excavation permit", "room-exec-alpha", "autosave"].flatMap((q) => idx.query(q).hits.map((h) => h.kind)));
  assert.deepEqual([...kinds].sort(), [...SEARCH_KINDS].sort());
});

test("⛔⛔ a DERIVED value is found as the grid shows it — the finish date lives in no cell", () => {
  const f = fixture();
  assert.equal(f.excavate.cells[f.finish.id], undefined, "control: the finish is not stored on the row");
  const idx = new SearchIndex().update(src(f));
  const r = idx.query("2026-10-14");
  assert.deepEqual(r.hits.map((h) => h.id), [String(f.excavate.id)]);
  assert.equal(r.hits[0].field, "Finish");
  assert.equal(r.hits[0].columnId, String(f.finish.id), "the jump lands on the Finish cell");
  // With no schedule result there is nothing to find — the text came from the result, not a cell.
  assert.equal(new SearchIndex().update(src(f, { derived: null })).query("2026-10-14").total, 0);
});

test("⚠ a date column is found by what it SHOWS and by its stored ISO date", () => {
  const f = fixture();
  const idx = new SearchIndex().update(src(f, { displayFormat: { dateFormat: "dmy", firstDayOfWeek: "monday", durationDisplay: "short", numberGrouping: true } }));
  const shown = idx.query("02/11/2026").hits;
  assert.deepEqual(shown.map((h) => h.id), [String(f.excavate.id)], "the displayed form");
  assert.deepEqual(idx.query("2026-11-02").hits.map((h) => h.id), [String(f.excavate.id)], "and the ISO one");
});

test("⛔⛔ an edit is reflected — and only the edited row is rebuilt", () => {
  const f = fixture();
  const idx = new SearchIndex().update(src(f));
  assert.equal(idx.lastRowBuilds, 2, "the first update builds every row");
  assert.equal(idx.query("basalt").total, 0);

  // An edit replaces ONE row object, as the store's commit does.
  const edited = { ...f.excavate, cells: { ...f.excavate.cells, [f.site.id]: "Basalt at 2 m" } };
  const sheet = { ...f.sheet, rows: [edited, f.pour] };
  idx.update({ ...src(f), sheet });
  assert.equal(idx.lastRowBuilds, 1, "one row changed, one row rebuilt");
  assert.deepEqual(idx.query("basalt").hits.map((h) => h.id), [String(f.excavate.id)]);
  assert.equal(idx.query("rock").total, 0, "the old text is gone");

  // Nothing changed: nothing rebuilt.
  idx.update({ ...src(f), sheet });
  assert.equal(idx.lastRowBuilds, 0);

  // ⚠ A new schedule result for the SAME row object still rebuilds it — a date moved.
  const moved = { tasks: new Map(f.derived.tasks) };
  moved.tasks.set(String(f.pour.id), { ...f.derived.tasks.get(String(f.pour.id))!, finish: "2026-12-01" } as TaskResult);
  idx.update({ ...src(f), sheet, derived: moved });
  assert.equal(idx.lastRowBuilds, 1);
  assert.deepEqual(idx.query("2026-12-01").hits.map((h) => h.id), [String(f.pour.id)]);
});

test("⛔ facets count EVERY kind, while the results hold only the kinds asked for", () => {
  const f = fixture();
  const idx = new SearchIndex().update(src(f));
  const all = idx.query("stair");
  assert.equal(all.facets.row, 1);
  assert.equal(all.facets.rule, 1);
  assert.equal(all.total, 2);
  const rules = idx.query("stair", { kinds: ["rule"] });
  assert.deepEqual(rules.hits.map((h) => h.kind), ["rule"], "narrowed to rules");
  assert.equal(rules.facets.row, 1, "…and still says a row matched too");
  assert.equal(rules.total, 2);
});

test("every word must match, a quoted phrase matches whole, case and accents are ignored", () => {
  const f = fixture();
  const idx = new SearchIndex().update(src(f));
  assert.equal(idx.query("stair").total, 2, "control: the row and the rule both say stair");
  assert.equal(idx.query("excavate stair").total, 1, "…but only the row says excavate as well");
  assert.deepEqual(idx.query('"east stair"').hits.map((h) => h.id), [String(f.excavate.id)]);
  assert.equal(idx.query('"stair east"').total, 0);
  assert.equal(idx.query("POUR").hits[0]?.title, "Pour slab");
  assert.deepEqual(parseQuery(' Façade  "East Stair" '), ["facade", "east stair"]);
  assert.equal(fold("Ünïcödé"), "unicode");
  assert.equal(fold("Ünïcödé").length, "Ünïcödé".length, "one code unit per code unit, so highlights line up");
});

test("⚠ a tombstoned comment is not found — it has nothing left to find", () => {
  const f = fixture();
  const idx = new SearchIndex().update(src(f));
  assert.equal(idx.size().comment, 2, "the deleted comment is not indexed");
});

test("the snippet marks where each word is", () => {
  const f = fixture();
  const hit = new SearchIndex().update(src(f)).query("breaker").hits[0];
  const [a, b] = hit.marks[0];
  assert.equal(hit.snippet.slice(a, b).toLowerCase(), "breaker");
});

test("a name match ranks above a match somewhere in the text", () => {
  const f = fixture();
  const idx = new SearchIndex().update(src(f));
  // "crane" is the view's NAME and only a widget's TEXT on the dashboard.
  assert.deepEqual(idx.query("crane").hits.map((h) => h.kind), ["view", "dashboard"]);
});

test("an empty query finds nothing rather than everything", () => {
  const f = fixture();
  const r = new SearchIndex().update(src(f)).query("   ");
  assert.equal(r.total, 0);
  assert.equal(r.hits.length, 0);
});

test("⚠ a few thousand rows: one build, then a query that formats nothing", () => {
  const base = fixture();
  const name = base.name;
  const rows = Array.from({ length: 3000 }, (_, i) => createRow({ [name.id]: `Task ${i} level ${i % 40}` }));
  const sheet = { ...base.sheet, rows };
  const idx = new SearchIndex().update({ sheet });
  assert.equal(idx.lastRowBuilds, 3000);
  idx.update({ sheet });
  assert.equal(idx.lastRowBuilds, 0, "an unchanged sheet rebuilds nothing");
  const r = idx.query('"level 7"', { limit: 20 });
  assert.equal(r.facets.row, 75, "one row in forty is on level 7");
  assert.equal(r.hits.length, 20, "the limit holds…");
  assert.equal(r.more, 55, "…and says how many it left out");
});

/* ── The 0.6.x sweep: each test below sits ON the boundary a surviving mutant moved ────────────── */

const view = (name: string, description = "") => ViewSchema.parse({ id: newId("view"), sheetId: "sht_x", name, type: "grid", description });
const comment = (body: string, rowId: string | null = null) => CommentSchema.parse({ id: newId("comment"), rowId, author: "Sam", at: 1, body });
const onlyObjects = (sheet: Partial<Sheet>): SearchSources => {
  const base = createScheduleSheet("Scores");
  return { sheet: { ...base, rows: [], ...sheet }, settings: false };
};

test("⚠ the score says WHERE a word matched: the whole title, a title word's start, mid-word, a field", () => {
  const score = (name: string, q: string) => new SearchIndex().update(onlyObjects({ views: [view(name)] })).query(q).hits[0]?.score;
  assert.equal(score("Crane", "crane"), 6, "the title IS the word");
  assert.equal(score("Crane hire", "crane"), 5, "at the start of the title — index 0 is a word start");
  assert.equal(score("Tower crane", "crane"), 5, "at the start of a later word");
  assert.equal(score("Excavate", "cava"), 3, "inside a word, not at its start");
  // ⚠ The second occurrence of "--" starts one character after the first, and only IT follows a
  //   non-letter: the search for the next occurrence must step by one.
  assert.equal(score("Plan b---c", "--"), 5, "an overlapping later occurrence at a word start");
});

test("⚠ a field match at a word start scores above one mid-word — whichever field comes first", () => {
  const f = fixture();
  const notes = createColumn("Notes", "text");
  const row = createRow({ [f.name.id]: "Pour slab", [f.site.id]: "Bedrock", [notes.id]: "rock bolts" });
  const sheet = { ...f.sheet, columns: [...f.sheet.columns, notes], rows: [row] };
  const hit = new SearchIndex().update({ sheet, settings: false }).query("rock").hits[0];
  assert.equal(hit.score, 2, "the later field's word start is found, not just the first mid-word match");
  assert.equal(hit.field, "Site note", "two fields matching as many terms: the FIRST is shown");
  assert.equal(hit.where, "Row 1", "rows count from one, as the grid does");
});

test("⛔ a comment on a shared scenario is found as the SCENARIO's — never as one on a deleted row (0.6.6)", () => {
  const base = createScheduleSheet("Scores");
  const scn = forkScenario({ ...base, rows: [] }, { id: "scn_recovery000000000000001", name: "Recovery", createdAt: "2026-10-21" });
  const sources: SearchSources = { sheet: { ...base, rows: [], scenarios: [scn] }, settings: false };
  const known = new SearchIndex().update({ ...sources, comments: [comment("Crane arrives", scenarioThreadId(scn.id))] }).query("crane").hits[0];
  assert.equal(known.where, "Comment on scenario “Recovery”");
  const other = new SearchIndex().update({ ...sources, comments: [comment("Crane arrives", scenarioThreadId("scn_colleagues00000000000001", "row_x"))] }).query("crane").hits[0];
  assert.equal(other.where, "Comment on a shared scenario");
  const row = new SearchIndex().update({ ...sources, comments: [comment("Crane arrives", "row_gone0000000000000001")] }).query("crane").hits[0];
  assert.equal(row.where, "Comment on a deleted row", "the control: an ordinary row id is still a row");
});

test("⚠ the snippet: no ellipsis on a short field, and a mark at index 0", () => {
  const hit = new SearchIndex().update(onlyObjects({})).update({ ...onlyObjects({}), comments: [comment("Crane arrives")] }).query("crane").hits[0];
  assert.equal(hit.field, "Comment");
  assert.equal(hit.snippet, "Crane arrives");
  assert.deepEqual(hit.marks, [[0, 5]]);
});

test("⚠ the snippet of a long field starts at the FIRST term, and says there is more after it", () => {
  const body = `Alpha ${"x".repeat(140)} omega ${"y".repeat(47)}`;
  assert.equal(body.length, 200, "control: the fixture's arithmetic");
  const hit = new SearchIndex().update({ ...onlyObjects({}), comments: [comment(body)] }).query("alpha omega").hits[0];
  assert.equal(hit.snippet, `${body.slice(0, 90)}…`);
  assert.deepEqual(hit.marks, [[0, 5]], "only alpha falls inside the first ninety characters");
});

test("⚠ the snippet of a long field with its term near the END: the last ninety characters, led by an ellipsis", () => {
  const body = `${"x".repeat(150)} omega ${"y".repeat(43)}`;
  assert.equal(body.length, 200, "control: the fixture's arithmetic");
  const hit = new SearchIndex().update({ ...onlyObjects({}), comments: [comment(body)] }).query("omega").hits[0];
  assert.equal(hit.field, "Comment", "the body is shown even though the title (its first 80 characters) lacks the word");
  assert.equal(hit.snippet, `…${body.slice(110)}`);
  const [a, b] = hit.marks[0];
  assert.equal(hit.snippet.slice(a, b), "omega");
});

test("⚠ the snippet of a long field with its term in the MIDDLE: thirty characters of lead-in, ellipses both ends", () => {
  const body = `${"x".repeat(100)} omega ${"y".repeat(193)}`;
  const hit = new SearchIndex().update({ ...onlyObjects({}), comments: [comment(body)] }).query("omega").hits[0];
  assert.equal(hit.snippet, `…${body.slice(71, 161)}…`);
});

test("⚠ a comment's title is its body up to 80 characters, and cut with an ellipsis only past that", () => {
  const eighty = "e".repeat(80);
  const r = new SearchIndex().update({ ...onlyObjects({}), comments: [comment(eighty), comment(`${eighty}f`)] }).query("eeee");
  assert.deepEqual(r.hits.map((h) => h.title).sort(), [eighty, `${"e".repeat(79)}…`].sort());
});

test("⚠ a comment hit carries its row for the jump; a row hit carries none", () => {
  const f = fixture();
  const idx = new SearchIndex().update(src(f, { settings: false }));
  const c = idx.query("granite").hits[0];
  assert.equal(c.kind, "comment");
  assert.equal(c.rowId, String(f.excavate.id));
  const r = idx.query("pour").hits[0];
  assert.equal(r.kind, "row");
  assert.equal("rowId" in r, false);
  assert.equal(r.columnId, String(f.name.id), "a match in the FIRST column still names that column");
});

test("⚠ an unnamed formatting rule is found by its condition's value, under the name the panel gives it", () => {
  const f = fixture();
  const rule = FormatRuleSchema.parse({ id: newId("rule"), name: "", condition: { combinator: "and", conditions: [{ columnId: f.site.id, op: "contains", value: "basalt" }] } });
  const r = new SearchIndex().update({ sheet: { ...f.sheet, formatRules: [rule] }, settings: false }).query("basalt");
  assert.deepEqual(r.hits.map((h) => `${h.kind}:${h.title}`), ["rule:Rule 1"]);
});

test("⚠ settings switched off and then on again are indexed again", () => {
  const f = fixture();
  const idx = new SearchIndex().update(src(f, { settings: false }));
  assert.equal(idx.size().setting, 0);
  idx.update(src(f));
  assert.ok(idx.size().setting > 0);
});

test("⚠ a date column: an EMPTY one adds nothing, and one shown as ISO is not doubled", () => {
  const f = fixture();
  const idx = new SearchIndex().update(src(f, { settings: false }));
  assert.equal(idx.query("undefined").total, 0, "Pour has no Due date, and must not be found by one");
  const hit = idx.query("2026-11-02").hits[0];
  assert.equal(hit.field, "Due");
  assert.equal(hit.snippet, "2026-11-02");
});

test("⚠ a number is found as it is SHOWN, not by its stored form", () => {
  const f = fixture();
  const qty = createColumn("Qty", "number");
  const row = createRow({ [f.name.id]: "Rebar", [qty.id]: 1500 });
  const sheet = { ...f.sheet, columns: [...f.sheet.columns, qty], rows: [row] };
  const idx = new SearchIndex().update({ sheet, settings: false, displayFormat: { dateFormat: "iso", firstDayOfWeek: "monday", durationDisplay: "short", numberGrouping: true } });
  assert.equal(idx.query("1,500").total, 1, "control: the grid's form is found");
  assert.equal(idx.query("1500").total, 0);
});

test("⚠ fold keeps a case change whose compatibility form is longer — Ⅻ is ⅻ, one code unit", () => {
  assert.equal(fold("Ⅻ"), "ⅻ");
});

test("⚠ formulas: a plain cell beside them is still text, and a new RESULT for the same row object rebuilds it", () => {
  const f = fixture();
  const calc = createColumn("Calc", "text");
  const row = createRow({ [f.name.id]: "Crane base", [f.site.id]: "Rock at 2 m", [calc.id]: "=1+1" });
  const sheet = { ...f.sheet, columns: [...f.sheet.columns, calc], rows: [row] };
  const result = (v: string) => ({ values: new Map([[`${row.id}\u0000${calc.id}`, v]]), errors: new Map(), cycles: [] });
  const idx = new SearchIndex().update({ sheet, settings: false, formulas: result("alpha") });
  assert.equal(idx.query("rock").total, 1, "a VALUE cell is searched as itself even when formulas were passed");
  assert.equal(idx.query("alpha").total, 1, "control: a formula cell is searched by its result");
  idx.update({ sheet, settings: false, formulas: result("omega") });
  assert.equal(idx.lastRowBuilds, 1, "the row object is the same; its formula's value is not");
  assert.equal(idx.query("omega").total, 1);
  assert.equal(idx.query("alpha").total, 0);
});

test("search indexes milestone maps, linked documents, and workspace rooms", () => {
  const f = fixture();
  const sheet = {
    ...f.sheet,
    milestoneMaps: [
      {
        id: newId("milestoneMap"),
        name: "Board Briefing Map",
        description: "Key structural milestones",
        size: "A3 landscape" as const,
        phases: "top" as const,
        logic: "all" as const,
        timescale: null,
        showMedia: true,
        markers: {},
        hidden: [],
        connectors: [{ id: newId("mapConnector"), from: f.excavate.id, to: f.pour.id, label: "Critical crane transfer" }],
        annotations: [],
        underlays: [],
      },
    ],
    documentLinks: {
      [f.excavate.id]: [
        {
          id: "doc_submittal_1",
          title: "S-101 Foundation Pile Drawing",
          url: "https://docs.example.com/s101",
          recordDocumentId: "rec_s101",
          requiredByDate: "2026-10-10",
          issuedDate: null,
          revision: "Rev C",
        },
      ],
    },
  };
  const idx = new SearchIndex().update({
    sheet,
    settings: false,
    workspaceRooms: [
      { roomId: "room-structural-north", projectId: "proj-tower", sheetIds: [String(f.sheet.id)], updatedAt: 1700000000000 },
    ],
  });

  const mapRes = idx.query("crane transfer");
  assert.equal(mapRes.facets.map, 1);
  assert.equal(mapRes.hits[0]!.kind, "map");
  assert.equal(mapRes.hits[0]!.title, "Board Briefing Map");

  const docRes = idx.query("S-101");
  assert.equal(docRes.facets.document, 1);
  assert.equal(docRes.hits[0]!.kind, "document");
  assert.equal(docRes.hits[0]!.rowId, String(f.excavate.id));

  const roomRes = idx.query("structural-north");
  assert.equal(roomRes.facets.room, 1);
  assert.equal(roomRes.hits[0]!.kind, "room");
  assert.equal(roomRes.hits[0]!.id, "room-structural-north");
});

test("indexes Design Board cards, shapes, sections, and connectors under the board facet", () => {
  const f = fixture();
  const sheet: Sheet = {
    ...f.sheet,
    moodboard: {
      ...(f.sheet.moodboard ?? { background: "dots", snapToGrid: true, cards: {}, frames: [], swatches: [], connectors: [], strokes: [], shapes: [] }),
      cards: {
        [f.excavate.id]: { x: 0, y: 0, w: 220, h: 180, z: 1, frame: "card", caption: "Perforated bronze screen sample", specKey: "MAT-09" },
      },
      shapes: [
        { id: "mbShape_note1" as ReturnType<typeof newId<"mbShape">>, kind: "callout", x: 10, y: 10, w: 180, h: 80, text: "Check west sun angle", color: "#1f2937", fill: null, fontSize: 13 },
      ],
      frames: [
        { id: "mbFrame_sec1" as ReturnType<typeof newId<"mbFrame">>, title: "Canal Facade Review", x: 0, y: 0, w: 400, h: 300, color: "#2563eb" },
      ],
      connectors: [
        { id: "mbConn_c1" as ReturnType<typeof newId<"mbConn">>, fromRowId: f.excavate.id, toRowId: f.excavate.id, label: "Mockup depends on louver", color: "#64748b", style: "solid", arrow: "end" },
      ],
    },
  };
  const idx = new SearchIndex().update({ sheet, settings: false });
  assert.equal(idx.query("bronze screen").facets.board, 1);
  assert.equal(idx.query("MAT-09").hits[0]?.kind, "board");
  assert.equal(idx.query("west sun angle").hits[0]?.id, "shape:mbShape_note1");
  assert.equal(idx.query("Canal Facade Review").hits[0]?.id, "section:mbFrame_sec1");
  assert.equal(idx.query("depends on louver").hits[0]?.id, "conn:mbConn_c1");
});
