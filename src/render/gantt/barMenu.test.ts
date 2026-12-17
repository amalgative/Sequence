/**
 * The Gantt bar's right-click menu, as data — `./barMenu.ts` (2026-10-03).
 *
 * ⚠ Greying is asserted by its REASON beside a control that is NOT greyed, so a condition flipped
 * or dropped fails in one direction or the other. And every entry is held to the menu bar's rule
 * (`ui/menuRequiredParams.test.ts`): the arguments it supplies plus the ones it gathers cover every
 * argument its action REQUIRES — read from the live manifest, not from a list typed here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { conductor } from "../../conductor/actions";
import { scheduleSheet } from "../../engine/bridge";
import { createRow, demoSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";
import { rowNameOf } from "../scheduleMove";
import {
  barMenuEntries,
  barStyleRows,
  constraintChoices,
  NO_DATES_TRACE_REFUSAL,
  NO_IDENTITY_NOTE,
  SUMMARY_CONSTRAINT_REFUSAL,
  SUMMARY_TRACE_REFUSAL,
  unlinkChoices,
  type BarMenuEntry,
  type BarStyleRow,
} from "./barMenu";

function demo(mutate?: (s: Sheet) => Sheet) {
  let sheet = demoSheet() as Sheet;
  if (mutate) sheet = mutate(sheet);
  const name = sheet.columns[0].id;
  const id = (n: string) => sheet.rows.find((r) => r.cells[name] === n)!.id as string;
  const result = scheduleSheet(sheet)!;
  const entries = (rowId: string, identity = "Dana") => barMenuEntries({ sheet, result, rowId, identity, nameOf: rowNameOf(sheet) });
  return { sheet, id, result, entries };
}
const byId = (list: BarMenuEntry[], id: BarMenuEntry["id"]) => list.find((e) => e.id === id)!;

/** A fresh task with no links at all — the demo's tasks are all chained. */
const withFence = (s: Sheet): Sheet => {
  const dur = findSystemColumn(s.columns, "duration")!.id;
  return { ...s, rows: [...s.rows, createRow({ [s.columns[0].id]: "Fence", [dur]: "3d" })] };
};

test("the menu offers the task verbs in order, then (in Gantt.tsx) the styling items", () => {
  const { id, entries } = demo();
  assert.deepEqual(
    entries(id("Excavate")).map((e) => e.label),
    ["Mark complete", "Mark not started", "Link to…", "Unlink…", "Set constraint…", "Trace drivers", "Trace successors", "Spotlight driving chain", "Add a note…", "Open details", "Copy formatting", "Duplicate"],
  );
});

test("Copy formatting from a bar takes the WHOLE row — the right-clicked one — with no column", () => {
  const { id, entries } = demo();
  const copy = byId(entries(id("Blinding")), "copyFormat");
  assert.equal(copy.action, "format.copy");
  assert.deepEqual(copy.params, { row: id("Blinding") }, "a column here would narrow the bar's copy to a cell");
  assert.equal(copy.separatorBefore, true);
});

/** The entries with a trace on — `view.trace` as the store holds it. */
const traced = (rowId: string, direction: "drivers" | "successors") => {
  const d = demo();
  return { ...d, list: (forRow: string) => barMenuEntries({ sheet: d.sheet, result: d.result, rowId: forRow, identity: "Dana", nameOf: rowNameOf(d.sheet), trace: { rowId: d.id(rowId), direction } }) };
};

test("Trace drivers / successors / both dispatch view.trace for the RIGHT-CLICKED row, each its own direction", () => {
  const { id, entries } = demo();
  const list = entries(id("Blinding"));
  assert.deepEqual(byId(list, "traceDrivers").params, { direction: "drivers", row: id("Blinding") });
  assert.deepEqual(byId(list, "traceSuccessors").params, { direction: "successors", row: id("Blinding") });
  assert.deepEqual(byId(list, "traceBoth").params, { direction: "both", row: id("Blinding") });
  assert.equal(byId(list, "traceDrivers").separatorBefore, true);
  assert.ok(!byId(list, "traceDrivers").disabled && !byId(list, "traceSuccessors").disabled && !byId(list, "traceBoth").disabled, "control: live on a task");
});

test("Clear trace appears only while a trace is on, and dispatches direction off", () => {
  const { id, entries } = demo();
  assert.ok(!entries(id("Blinding")).some((e) => e.id === "clearTrace"), "no trace, no Clear trace");
  const t = traced("Cure", "successors");
  const clear = byId(t.list(t.id("Blinding")), "clearTrace");
  assert.ok(clear, "a trace on ANOTHER row still offers Clear trace");
  assert.deepEqual(clear.params, { direction: "off" });
  assert.equal(clear.label, "Clear trace");
});

test("the trace that is ON is ticked, and its hover says choosing it again stops it — the other is not", () => {
  const t = traced("Blinding", "drivers");
  const list = t.list(t.id("Blinding"));
  assert.equal(byId(list, "traceDrivers").label, "✓ Trace drivers");
  assert.equal(byId(list, "traceDrivers").title, "Shown now — choose it again to stop tracing.");
  assert.equal(byId(list, "traceSuccessors").label, "Trace successors", "the other direction is not ticked");
  assert.equal(byId(list, "traceSuccessors").title, undefined);
  // Control: the same direction traced on a DIFFERENT row ticks nothing here.
  const other = t.list(t.id("Cure"));
  assert.equal(byId(other, "traceDrivers").label, "Trace drivers");
});

test("a summary's trace items are greyed with the reason; a task's are not", () => {
  const { id, entries } = demo();
  const sub = entries(id("Substructure"));
  for (const k of ["traceDrivers", "traceSuccessors"] as const) {
    assert.equal(byId(sub, k).disabled, true);
    assert.equal(byId(sub, k).title, SUMMARY_TRACE_REFUSAL);
  }
});

test("a row with no computed dates: trace greyed, in view.trace's own words", () => {
  const { sheet, id } = demo();
  const list = barMenuEntries({ sheet, result: null, rowId: id("Excavate"), identity: "Dana", nameOf: rowNameOf(sheet) });
  assert.equal(byId(list, "traceDrivers").disabled, true);
  assert.equal(byId(list, "traceDrivers").title, NO_DATES_TRACE_REFUSAL);
});

test("⛔ every entry names a REGISTERED action and supplies or gathers every argument it requires", () => {
  const { id, entries } = demo(withFence);
  const required = (action: string): string[] =>
    ((conductor.manifest().find((t) => t.name === action)?.inputSchema as { required?: string[] } | undefined)?.required ?? []).slice();
  const broken: string[] = [];
  for (const rowId of [id("Excavate"), id("Substructure"), id("Fence")]) {
    for (const e of entries(rowId)) {
      if (!conductor.has(e.action)) {
        broken.push(`${e.label}: ${e.action} is not registered`);
        continue;
      }
      const have = new Set([...Object.keys(e.params), ...e.gathers]);
      const missing = required(e.action).filter((k) => !have.has(k));
      if (missing.length) broken.push(`${e.label} (${e.action}) is missing ${missing.join(", ")}`);
    }
  }
  assert.deepEqual(broken, []);
  // Controls — the rule can see a requirement at all: these really are required.
  assert.ok(required("row.link").includes("to") && required("comment.add").includes("body"));
});

test("⛔ the second-level lists dispatch registered actions with everything they require", () => {
  const { sheet, id, result } = demo();
  const required = (action: string): string[] =>
    ((conductor.manifest().find((t) => t.name === action)?.inputSchema as { required?: string[] } | undefined)?.required ?? []).slice();
  const all = [...unlinkChoices(sheet, id("Blinding"), rowNameOf(sheet)), ...constraintChoices(sheet, id("Blinding"), result)];
  assert.ok(all.length >= 10, "control: both lists have entries");
  for (const c of all) {
    assert.ok(conductor.has(c.action), c.action);
    const have = new Set([...Object.keys(c.params), ...(c.date ? ["date"] : [])]);
    assert.deepEqual(required(c.action).filter((k) => !have.has(k)), [], String(c.label));
  }
});

test("Unlink is greyed with the reason on a task with NO links — and live on one that has them", () => {
  const { id, entries } = demo(withFence);
  const fence = byId(entries(id("Fence")), "unlink");
  assert.equal(fence.disabled, true);
  assert.equal(fence.title, "Fence has no links to remove.");
  const ex = byId(entries(id("Excavate")), "unlink");
  assert.ok(!ex.disabled, "Excavate has a successor, so Unlink is live");
  assert.equal(ex.title, undefined);
});

test("Unlink's list names each link Predecessor → Successor, both directions, with the right params", () => {
  const { sheet, id } = demo();
  const list = unlinkChoices(sheet, id("Blinding"), rowNameOf(sheet));
  assert.deepEqual(
    list.map((c) => [c.label, c.params]),
    [
      ["Excavate → Blinding", { from: id("Excavate"), to: id("Blinding") }],
      ["Blinding → Rebar and formwork", { from: id("Blinding"), to: id("Rebar and formwork") }],
    ],
  );
  assert.equal(list[1].separatorBefore, true, "successors are set apart from predecessors");
});

test("⛔ Unlink's list shows an ELAPSED lag as `+3ed`, beside a working-day control showing `+3d`", () => {
  const { sheet, id } = demo((s) => {
    const pred = findSystemColumn(s.columns, "predecessors")!.id;
    const name = s.columns[0].id;
    const idOf = (n: string) => String(s.rows.find((r) => r.cells[name] === n)!.id);
    const ex = idOf("Excavate");
    const bl = idOf("Blinding");
    return {
      ...s,
      rows: s.rows.map((r) =>
        r.cells[name] === "Blinding"
          ? { ...r, cells: { ...r.cells, [pred]: [`${ex}:FS:3ed`] } }
          : r.cells[name] === "Rebar and formwork"
            ? { ...r, cells: { ...r.cells, [pred]: [`${bl}:SS:3`] } }
            : r,
      ),
    };
  });
  assert.deepEqual(
    unlinkChoices(sheet, id("Blinding"), rowNameOf(sheet)).map((c) => c.label),
    ["Excavate → Blinding (FS +3ed)", "Blinding → Rebar and formwork (SS +3d)"],
  );
});

test("Mark complete greys on a finished row and Mark not started on an unstarted one — each saying why", () => {
  const { id, entries } = demo();
  const fresh = entries(id("Excavate"));
  assert.ok(!byId(fresh, "markComplete").disabled, "control: an unstarted row can be marked complete");
  assert.equal(byId(fresh, "markNotStarted").disabled, true);
  assert.equal(byId(fresh, "markNotStarted").title, "Excavate has not been started.");

  const done = demo((s) => {
    const as = findSystemColumn(s.columns, "actualStart")!.id;
    const af = findSystemColumn(s.columns, "actualFinish")!.id;
    const name = s.columns[0].id;
    return { ...s, rows: s.rows.map((r) => (r.cells[name] === "Excavate" ? { ...r, cells: { ...r.cells, [as]: "2026-01-05", [af]: "2026-01-09" } } : r)) };
  });
  const finished = done.entries(done.id("Excavate"));
  assert.equal(byId(finished, "markComplete").disabled, true);
  assert.equal(byId(finished, "markComplete").title, "Excavate is already finished.");
  assert.ok(!byId(finished, "markNotStarted").disabled, "control: a finished row can be reopened");
});

test("a summary bar: Link to… and Set constraint… greyed with the reason, the rest offered", () => {
  const { id, entries } = demo();
  const sub = entries(id("Substructure"));
  assert.equal(byId(sub, "linkTo").disabled, true);
  assert.match(byId(sub, "linkTo").title!, /^Summaries derive their dates/);
  assert.equal(byId(sub, "constraint").disabled, true);
  assert.equal(byId(sub, "constraint").title, SUMMARY_CONSTRAINT_REFUSAL);
  for (const live of ["note", "details", "markComplete"] as const) assert.ok(!byId(sub, live).disabled, `${live} is offered on a summary`);
  // Control: a task's Link to… and Set constraint… are live.
  const task = entries(id("Excavate"));
  assert.ok(!byId(task, "linkTo").disabled && !byId(task, "constraint").disabled);
});

test("Add a note… is greyed without an identity, saying where to set one", () => {
  const { id, entries } = demo();
  assert.ok(!byId(entries(id("Excavate"), "Dana"), "note").disabled);
  const anon = byId(entries(id("Excavate"), ""), "note");
  assert.equal(anon.disabled, true);
  assert.equal(anon.title, NO_IDENTITY_NOTE);
});

test("the task-verb entries carry this ROW's id where their action takes one", () => {
  const { id, entries } = demo();
  const ex = id("Excavate");
  const list = entries(ex);
  assert.deepEqual(byId(list, "markComplete").params, { rowIds: [ex] });
  assert.deepEqual(byId(list, "linkTo").params, { from: ex });
  assert.deepEqual(byId(list, "note").params, { rowId: ex });
});

test("a sheet with the schedule off: no Mark items, and Link/Unlink/Set constraint greyed with a reason", () => {
  const { id, entries } = demo((s) => ({
    ...s,
    scheduleEnabled: false,
    columns: s.columns.filter((c) => !["predecessors", "constraint", "constraintDate"].includes(String((c as { system?: string }).system))),
  }));
  const list = entries(id("Excavate"));
  assert.ok(!list.some((e) => e.id === "markComplete"));
  assert.equal(byId(list, "linkTo").title, "This sheet has no schedule, so it has no links.");
  assert.equal(byId(list, "constraint").disabled, true);
});

test("Set constraint's list: the eight, the current one marked, a dated one starting from the bar's own date", () => {
  const { sheet, id, result } = demo();
  const list = constraintChoices(sheet, id("Blinding"), result);
  assert.equal(list.length, 8);
  assert.deepEqual(list.filter((c) => c.current).map((c) => c.params.type), ["asap"], "an unconstrained row is As soon as possible");
  const snet = list.find((c) => c.params.type === "startNoEarlierThan")!;
  assert.equal(snet.date?.initial, result.tasks.get(id("Blinding"))!.start, "a start constraint starts from the bar's start");
  const fnlt = list.find((c) => c.params.type === "finishNoLaterThan")!;
  assert.equal(fnlt.date?.initial, result.tasks.get(id("Blinding"))!.finish, "a finish constraint starts from the bar's finish");
  assert.equal(list.find((c) => c.params.type === "asap")!.date, undefined, "asap takes no date");
});

test("Gantt.tsx builds the menu from barMenuEntries and runs each entry through the conductor", () => {
  const src = readFileSync(fileURLToPath(new URL("./Gantt.tsx", import.meta.url)), "utf8");
  assert.match(src, /const tasks = barMenuEntries\(/);
  assert.match(src, /onClick: \(\) => runBarEntry\(entry, rowId, at\)/);
  const run = src.slice(src.indexOf("async function announce("), src.indexOf("export function Gantt("));
  assert.match(run, /await conductor\.dispatch\(action, params\)/, "the menu's verbs dispatch registered actions, never store setters");
  assert.match(src, /nameOf: rowNameOf\(store\.sheet\),\s*trace: store\.view\.trace,/, "the menu is told which trace is on");
  const traceCase = src.slice(src.indexOf('case "traceDrivers":'), src.indexOf('case "clearTrace":') + 400);
  assert.match(traceCase, /void announce\(entry\.action, entry\.params,/, "the trace items dispatch view.trace with the entry's own params");
});

// ── the styling rows (2026-10-06) ─────────────────────────────────────

const styleRow = (rows: BarStyleRow[], id: BarStyleRow["id"]) => rows.find((r) => r.id === id);

test("⚠ no rule and no override: 'No rule styles this bar' is a CAPTION, and Revert to rule is not offered at all", () => {
  const rows = barStyleRows({ ruleName: null, overridden: false });
  assert.deepEqual(rows.map((r) => r.label), ["Style rows like this…", "No rule styles this bar", "Edit bar style & formatting…"]);
  assert.equal(styleRow(rows, "styledBy")!.caption, true, "the statement is still a menu item");
  assert.equal(styleRow(rows, "revert"), undefined, "Revert to rule offered with nothing to revert");
  // Control: the rows that DO something are not captions.
  assert.ok(!styleRow(rows, "styleLike")!.caption && !styleRow(rows, "override")!.caption, "an action row became a caption");
});

test("⚠ an override: Revert to rule is SHOWN, and is an item (not a caption) — the override's own words beside it", () => {
  const rows = barStyleRows({ ruleName: null, overridden: true });
  const revert = styleRow(rows, "revert");
  assert.ok(revert, "Revert to rule hidden while there IS an override to revert");
  assert.equal(revert!.caption, undefined, "Revert to rule became a caption");
  assert.equal(rows.at(-1), revert, "Revert to rule sits last, after the override it reverts");
  assert.equal(styleRow(rows, "override")!.label, "Edit bar style & formatting (override)…");
  // With no rule behind it, what styles the bar is a statement too.
  assert.deepEqual(styleRow(rows, "styledBy"), { id: "styledBy", label: "Styled by: a manual override", caption: true });
});

test("a rule styles the bar: 'Styled by' is a live ITEM (it opens the rules), named or not", () => {
  assert.deepEqual(styleRow(barStyleRows({ ruleName: "Hot", overridden: false }), "styledBy"), { id: "styledBy", label: "Styled by: Hot" });
  assert.equal(styleRow(barStyleRows({ ruleName: "", overridden: false }), "styledBy")!.label, "Styled by: an unnamed rule");
  assert.ok(styleRow(barStyleRows({ ruleName: "Hot", overridden: true }), "revert"), "control: rule AND override still offers Revert");
});

test("Gantt.tsx draws the styling rows from barStyleRows and hands each caption to the menu as one", () => {
  const src = readFileSync(fileURLToPath(new URL("./Gantt.tsx", import.meta.url)), "utf8");
  assert.match(src, /\.\.\.barStyleRows\(\{ ruleName: rule \? rule\.name : null, overridden \}\)\.map\(/);
  assert.match(src, /caption: r\.caption,/, "a caption row reaches the menu as an item");
  assert.match(src, /revert: \(\) => store\.setBarOverride\(rowId as never, null\),/, "Revert to rule no longer drops the override");
  // No second copy of the rows' words in the component, where the rule could be re-decided.
  for (const words of ["No rule styles this bar", "Revert to rule", "Styled by:"]) {
    assert.ok(!src.includes(words), `Gantt.tsx carries its own "${words}"`);
  }
});

// ── Mutation sweep 2026-10-06 ───────────────────────────────────────────────────────────────────

test("⚠ Link to… is set apart from the Mark items only when there ARE Mark items above it", () => {
  const { id, entries } = demo();
  assert.equal(byId(entries(id("Excavate")), "linkTo").separatorBefore, true, "control: below Mark complete / not started");
  const off = demo((s) => ({ ...s, scheduleEnabled: false }));
  const list = off.entries(off.id("Excavate"));
  assert.equal(list[0]!.id, "linkTo", "control: nothing above it");
  assert.equal(list[0]!.separatorBefore, false, "no line over the first item");
});

test("⚠ Set constraint… needs BOTH constraint columns — a type without a date column is greyed", () => {
  const { id, entries } = demo((s) => ({ ...s, columns: s.columns.filter((c) => (c as { system?: string }).system !== "constraintDate") }));
  assert.equal(byId(entries(id("Excavate")), "constraint").disabled, true);
});

test("⚠ Unlink's list: a row with successors and NO predecessors draws no separator over its first", () => {
  const { sheet, id } = demo();
  const list = unlinkChoices(sheet, id("Excavate"), rowNameOf(sheet));
  assert.deepEqual(list.map((c) => c.label), ["Excavate → Blinding"]);
  assert.equal(list[0]!.separatorBefore, undefined);
});

test("⚠ Set constraint's list for a CONSTRAINED row: that type is current and starts from its own date; another dated type does not", () => {
  const { sheet, id, result } = demo((s) => {
    const type = findSystemColumn(s.columns, "constraint")!.id;
    const date = findSystemColumn(s.columns, "constraintDate")!.id;
    const name = s.columns[0].id;
    return { ...s, rows: s.rows.map((r) => (r.cells[name] === "Blinding" ? { ...r, cells: { ...r.cells, [type]: "startNoEarlierThan", [date]: "2026-01-20" } } : r)) };
  });
  const list = constraintChoices(sheet, id("Blinding"), result);
  assert.deepEqual(list.filter((c) => c.current).map((c) => c.params.type), ["startNoEarlierThan"]);
  assert.equal(list.find((c) => c.params.type === "startNoEarlierThan")!.date?.initial, "2026-01-20", "its own date, not the bar's start");
  assert.equal(list.find((c) => c.params.type === "finishNoLaterThan")!.date?.initial, result.tasks.get(id("Blinding"))!.finish, "another type starts from the bar");
  assert.deepEqual(list.map((c) => !!c.separatorBefore), [false, false, true, false, false, false, false, false], "one line, after the two dateless ones");
});
