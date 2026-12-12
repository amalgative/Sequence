import { test } from "node:test";
import assert from "node:assert/strict";
import { commasToTabs, importDelimited, inferMapping, inferType } from "./csv";
import { parseTsv } from "../../store/tsv";
import { needsAttention, summarize } from "../fidelity";
import { readLinks } from "../../model/predecessorCell";
import { ordersWellFormed } from "../../model/rowOrder";

const cell = (sheet: ReturnType<typeof importDelimited>["sheet"], row: number, system: string) => {
  const col = sheet.columns.find((c) => c.system === system)!;
  return sheet.rows[row].cells[col.id];
};
const name = (sheet: ReturnType<typeof importDelimited>["sheet"], row: number) =>
  sheet.rows[row].cells[sheet.columns[0].id];

test("headers are recognised however people actually write them", () => {
  const m = inferMapping(
    ["Task Name", "Dur", "Start Date", "Finish", "Predecessors", "% Complete", "Total Slack"],
    [],
  );
  assert.deepEqual(m.map((t) => (t.kind === "system" ? t.system : t.kind)), [
    "name",
    "duration",
    "start",
    "finish",
    "predecessors",
    "percentCompleteDuration",
    "totalFloat",
  ]);
});

test("a bare number is a number, not a duration", () => {
  // "5" is a valid duration AND a valid number, and it is far more often a
  // number. Duration only wins when a unit is actually present.
  assert.equal(inferType(["5", "12", "300"]), "number");
  assert.equal(inferType(["5d", "2w", "7ed"]), "duration");
});

test("type inference reads dates, percents and repeated values", () => {
  assert.equal(inferType(["2026-03-02", "14/03/2026"]), "date");
  assert.equal(inferType(["60%", "10%"]), "percent");
  assert.equal(inferType(["Yes", "No", "Yes"]), "checkbox");
  // A small repeated set is a dropdown, which is what makes filtering and
  // conditional formatting work on it later.
  assert.equal(inferType(["Civils", "Civils", "Fitout", "Civils", "Fitout"]), "dropdown");
  assert.equal(
    inferType(["Excavate to formation", "Blind and level", "Fix rebar cages"]),
    "text",
  );
});

test("an unknown column is created rather than dropped", () => {
  const { sheet, report } = importDelimited("Task Name\tDur\tTrade\nExcavate\t5d\tCivils");
  const trade = sheet.columns.find((c) => c.name === "Trade");
  assert.ok(trade, "the column was created");
  assert.equal(sheet.rows[0].cells[trade!.id], "Civils");
  assert.ok(report.entries.some((e) => e.what.includes("Trade") && e.level === "carried"));
});

test("hierarchy comes from a WBS column when there is one", () => {
  const { sheet } = importDelimited(
    ["WBS\tTask Name\tDur", "1\tSubstructure\t0", "1.1\tExcavate\t5d", "1.2\tBlinding\t2d"].join("\n"),
  );
  assert.equal(name(sheet, 0), "Substructure");
  assert.equal(sheet.rows[0].parentId, null);
  assert.equal(sheet.rows[1].parentId, sheet.rows[0].id);
  assert.equal(sheet.rows[2].parentId, sheet.rows[0].id);
});

test("hierarchy falls back to leading indentation", () => {
  const { sheet } = importDelimited(
    ["Task Name\tDur", "Substructure\t0", "  Excavate\t5d", "  Blinding\t2d"].join("\n"),
  );
  assert.equal(name(sheet, 1), "Excavate", "the indent is stripped from the name");
  assert.equal(sheet.rows[1].parentId, sheet.rows[0].id);
});

test("an outline-level column is honoured", () => {
  const { sheet } = importDelimited(
    ["Outline Level\tTask Name", "1\tPhase", "2\tTask", "3\tSubtask"].join("\n"),
  );
  assert.equal(sheet.rows[1].parentId, sheet.rows[0].id);
  assert.equal(sheet.rows[2].parentId, sheet.rows[1].id);
});

test("durations and dates coerce, and the report says when it interpreted", () => {
  // ⚠ Uses **Actual Start**, an AUTHORED date (§4.7's progress input), not
  // Start. This test used to import `Start` and assert it landed — encoding the
  // invariant 2 violation that computed columns were written to the authored
  // record. The date-coercion machinery it actually exercises is unchanged; it
  // just needs a column a person is allowed to author.
  const { sheet, report } = importDelimited(
    ["Task Name\tDur\tActual Start", "Excavate\t2w\t3/4/2026"].join("\n"),
  );
  assert.equal(cell(sheet, 0, "duration"), "10d", "2 working weeks");
  assert.equal(cell(sheet, 0, "actualStart"), "2026-04-03", "day-first");
  const notes = report.entries.filter((e) => e.level === "approximated").map((e) => e.detail);
  assert.ok(notes.some((n) => /10 working days/.test(String(n))));
  assert.ok(notes.some((n) => /day-first/.test(String(n))));
});

test("an unreadable value in a SYSTEM column is a failure, not a silent blank", () => {
  const { report } = importDelimited(["Task Name\tDur", "Excavate\tsoon"].join("\n"));
  assert.equal(report.failures.length, 1);
  assert.match(report.failures[0].reason, /Duration/);
  assert.equal(report.failures[0].line, 2, "the line number a person can go to");
});

test("a mixed column infers as text, so nothing needs rescuing", () => {
  // Inference requires EVERY sampled value to fit, so "100, TBC" is text and
  // both values survive untouched. This is the common case and it loses nothing.
  const { sheet, report } = importDelimited(["Task Name\tCost", "A\t100", "B\tTBC"].join("\n"));
  const cost = sheet.columns.find((c) => c.name === "Cost")!;
  assert.equal(cost.type, "text");
  assert.equal(sheet.rows[1].cells[cost.id], "TBC");
  assert.equal(report.failures.length, 0);
});

test("a value the USER's chosen type cannot hold is preserved as text, not lost", () => {
  // §17.3's fourth level, and it only arises when someone overrules the
  // inference — "this IS a cost column" — and one row disagrees. We keep it
  // without understanding it, so a round trip does not destroy it.
  const { sheet, report } = importDelimited(["Task Name\tCost", "A\t100", "B\tTBC"].join("\n"), {
    mapping: [{ kind: "name" }, { kind: "new", name: "Cost", type: "number" }],
  });
  const cost = sheet.columns.find((c) => c.name === "Cost")!;
  assert.equal(sheet.rows[0].cells[cost.id], 100, "the good value coerces");
  assert.equal(sheet.rows[1].cells[cost.id], "TBC", "the bad one survives verbatim");
  const kept = report.entries.find((e) => e.level === "preserved")!;
  assert.match(String(kept.detail), /TBC/);
});

test("⚠ predecessors are resolved to IDS, not stored as the row numbers written", () => {
  // Invariant 7: "predecessor cells display row NUMBERS and store IDS".
  //
  // ⚠ This test previously asserted the OPPOSITE and passed: the importer wrote
  // the raw "1" into the cell and reported it as "approximated". `coerce`
  // accepts any string for this column, so nothing complained — but `readLinks`
  // returns NOTHING for "1", so the sheet scheduled with no dependencies at all
  // while the report told the reader the logic had been read. The old test
  // encoded a behaviour the product should never have had.
  const { sheet, report } = importDelimited(
    ["Task Name\tPredecessors", "A\t", "B\t1"].join("\n"),
  );
  const pred = sheet.columns.find((c) => c.system === "predecessors")!.id;
  const links = readLinks(sheet.rows[1].cells[pred]);
  assert.equal(links.length, 1, "the engine sees no logic");
  assert.equal(links[0].from, sheet.rows[0].id, "the link stores an id, not a number");
  assert.equal(report.entries.find((e) => e.what === "relationship")?.level, "carried");
});

test("⚠ a row number that does not exist FAILS its line rather than being stored", () => {
  // Invariant 8, and the reason this is per-line: a file with one bad reference
  // among forty good ones should say which line, not fold it into a single
  // sentence about the whole column.
  const { sheet, report } = importDelimited(
    ["Task Name\tPredecessors", "A\t", "B\t99"].join("\n"),
  );
  const pred = sheet.columns.find((c) => c.system === "predecessors")!.id;
  assert.equal(sheet.rows[1].cells[pred], undefined, "a bad reference was stored anyway");
  assert.match(String(report.failures[0]?.reason), /Row 99 does not exist/);
});

test("lag survives the import — \"2FS+1d\" is a link, not text", () => {
  const { sheet } = importDelimited(
    ["Task Name\tPredecessors", "A\t", "B\t", "C\t2FS+1d"].join("\n"),
  );
  const pred = sheet.columns.find((c) => c.system === "predecessors")!.id;
  const [link] = readLinks(sheet.rows[2].cells[pred]);
  assert.equal(link.from, sheet.rows[1].id);
  assert.equal(link.type, "FS");
  assert.equal(link.lagDays, 1);
});

test("the report leads with the bad news and summarises in one line", () => {
  const { report } = importDelimited(
    ["Task Name\tDur\tTrade", "A\tsoon\tCivils", "B\t2w\tCivils"].join("\n"),
  );
  assert.equal(needsAttention(report), true);
  // Dropped and approximated must sort above carried — a reader scanning the top
  // should see what they lost, not a list of what went fine.
  const levels = report.entries.map((e) => e.level);
  assert.ok(levels.indexOf("carried") >= levels.lastIndexOf("approximated"));
  assert.match(summarize(report), /rows from TSV/);
  assert.match(summarize(report), /could not be read/);
});

test("a clean import needs no attention", () => {
  const { report } = importDelimited(["Task Name\tDur", "A\t5d", "B\t2d"].join("\n"));
  assert.equal(report.failures.length, 0);
  assert.equal(needsAttention(report), false);
  assert.equal(report.rows, 2);
});

test("comma-separated files work too", () => {
  const { sheet } = importDelimited("Task Name,Dur\nExcavate,5d");
  assert.equal(name(sheet, 0), "Excavate");
  assert.equal(cell(sheet, 0, "duration"), "5d");
});

test("⚠ COMPUTED columns are refused, not written to the authored record", () => {
  // Invariant 2 / A5. A delimited export from an established CPM scheduler carries Start, Finish
  // and Total Float as columns. Writing them stores values the engine
  // recomputes and ignores — inert on arrival, stale the moment anything moves.
  const { sheet, report } = importDelimited(
    ["Task Name\tDuration\tStart\tFinish\tTotal Float", "A\t5d\t2026-01-05\t2026-01-09\t0"].join("\n"),
  );
  for (const system of ["start", "finish", "totalFloat"]) {
    const col = sheet.columns.find((c) => c.system === system)!;
    assert.equal(sheet.rows[0].cells[col.id], undefined, `${system} was written`);
  }
  // Dropped AND named — §17.3. Silence here would read as "imported fine".
  const dropped = report.entries.filter((e) => e.level === "dropped").map((e) => e.what);
  assert.deepEqual(dropped.sort(), ["Finish", "Start", "Total float"]);
});

test("the authored columns beside them still import", () => {
  // The control: refusing computed columns must not throw the row away.
  const { sheet } = importDelimited(
    ["Task Name\tDuration\tStart", "A\t5d\t2026-01-05"].join("\n"),
  );
  const dur = sheet.columns.find((c) => c.system === "duration")!;
  assert.equal(sheet.rows[0].cells[dur.id], "5d");
});

test("⚠ a computed column is reported ONCE, not once per row", () => {
  // A 400-row file would otherwise bury its real failures under 400 identical
  // notes.
  const rows = Array.from({ length: 20 }, (_, i) => `T${i}\t2026-01-05`);
  const { report } = importDelimited(["Task Name\tStart", ...rows].join("\n"));
  const starts = report.entries.filter((e) => e.level === "dropped" && e.what === "Start");
  assert.equal(starts.length, 1);
});

/**
 * §17.3's report must not claim data loss that did not happen.
 *
 * ⚠⚠ Driven 2026-08-13 through the real Import menu with a five-row CSV
 * carrying two bad cells: all five rows landed and the panel read "5 rows from
 * CSV · 2 dropped · 2 could not be read". `ImportReport.failures` was
 * documented as "rows that could not be read at all", and NO importer has ever
 * used it that way — `csv.ts` reports a cell or a link and keeps the row, and
 * `scheduleXml.ts` never calls `failed` at all.
 *
 * A scheduler reading "2 could not be read" next to "5 rows" goes looking for
 * two missing rows. The import is meant to be trustworthy; a false alarm about
 * lost data is worse than saying nothing.
 */
test("⚠⚠ a row with an unreadable VALUE is still imported, and the report says so", () => {
  const { sheet, report } = importDelimited(
    [
      "Task Name\tDur\tPredecessors",
      "A\t5d\t",
      "B\tnot-a-duration\t1",
      "C\t2d\t999",
    ].join("\n"),
  );

  // Every row survives — losing a row over one bad cell would be the real loss.
  assert.equal(sheet.rows.length, 3, "a bad cell must not cost the whole row");
  assert.equal(report.rows, 3);

  // Both problems are reported, per line.
  assert.equal(report.failures.length, 2);
  assert.ok(report.failures.every((f) => typeof f.line === "number" && f.reason.length > 0));

  // ⚠ And the sentence must name the UNIT. Without "values", this reads as two
  // rows that did not arrive, which is the defect this test exists for.
  const line = summarize(report);
  assert.match(line, /3 rows from TSV/);
  assert.match(line, /2 values could not be read/);
  assert.match(line, /rows were kept/);
});

test("⚠ one bad value is singular — a report that says '1 values' is not trusted either", () => {
  const { report } = importDelimited(["Task Name\tDur", "A\t5d", "B\tsoon"].join("\n"));
  assert.equal(report.failures.length, 1);
  assert.match(summarize(report), /1 value could not be read/);
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────── */

test("⛔⛔ A DEPTH THAT JUMPS PAST THE STACK IS TOP-LEVEL, not attached to an abandoned branch", () => {
  // ⚠ The mutant: `stack.length = Math.min(stack.length, d)` → `Math.max`, so
  // the parent stack **never truncates** when a row dedents. The entries from the
  // branch just left stay in it, and the next row deep enough to read one is
  // parented to a node it has nothing to do with.
  //
  // ⚠⚠ **IT ONLY SHOWS ON A DEPTH JUMP AFTER A DEDENT, and no fixture had one.**
  // With contiguous depths a dedent to `d` can only be followed by at most `d+1`,
  // whose parent is `stack[d]` — assigned on the previous line either way. The
  // discriminating file goes 1, 2, 3, back to 2, then jumps to 4.
  //
  // ⚠ An outline column is authored by a person in a spreadsheet, so a skipped
  // level is not a contrived input; it is a typo.
  const { sheet } = importDelimited(
    [
      "Outline Level\tTask Name",
      "1\tPhase",
      "2\tGroundworks",
      "3\tExcavate",
      "2\tPiling",
      "4\tOrphan",
    ].join("\n"),
  );
  const [phase, groundworks, excavate, piling, orphan] = sheet.rows;

  assert.equal(groundworks.parentId, phase.id, "the ordinary nesting broke");
  assert.equal(excavate.parentId, groundworks.id);
  assert.equal(piling.parentId, phase.id, "the dedent did not return to the phase");
  // ⚠⚠ The one the mutant gets wrong: `Excavate` is still in a stale stack at
  // depth 2, so `Orphan` reads it as an ancestor of a branch it never entered.
  assert.equal(orphan.parentId, null, "a row whose depth skips a level attached to an abandoned branch");
});

/**
 * ⚠⚠ **EQUIVALENT, PROVEN BY CONTROL.** `csv.ts:291` — `d > 0 ? (stack[d - 1] ??
 * null) : null` → `d >= 0`. At `d === 0` the mutant evaluates `stack[-1]`, which
 * is `undefined`, and `?? null` turns it into the same `null` the guard returned.
 * **The guard is a clarification, not a decision.**
 *
 * ⚠ `csv.ts:214`'s `Number(value) - 1` → `- 0` is equivalent too and is argued in
 * full in `outlineDepth.test.ts`: only RELATIVE depth builds the parent chain.
 * **Do not retry either.**
 */

test("⚠⚠ a checkbox column needs EVERY value to be one, not merely one of them", () => {
  // ⚠ The mutant: `all("checkbox") && values.some(...)` → `||`. With `||` a
  // column containing the word "Yes" **anywhere** becomes a checkbox, and every
  // other value in it stops being representable.
  //
  // ⚠ The `some(...)` half exists to stop `1`/`0` columns being read as ticks;
  // the `all(...)` half is what makes it a checkbox at all. **A conjunction is
  // two claims, and the tests only ever exercised the case where both held.**
  assert.equal(inferType(["Yes", "No", "Yes", "No"]), "checkbox");
  // ⚠ Four DISTINCT values also fail the dropdown threshold below, so this lands
  // on `text` — which is the honest answer for a status column and, more to the
  // point, is not `checkbox`.
  assert.equal(
    inferType(["Yes", "Pending", "Approved", "Rejected"]),
    "text",
    "a status column with 'Yes' in it was read as something else",
  );
  // ⚠ And a repeated status set, which IS a dropdown and still must not be a
  // checkbox merely because "No" appears in it.
  assert.equal(inferType(["No", "Pending", "No", "Pending"]), "dropdown");
});

test("⚠⚠ the dropdown heuristic's boundaries are the boundaries — four samples, half distinct", () => {
  // ⚠ Two mutants at one line: `values.length >= 4` → `> 4`, and the two `<=`
  // → `<`. Every dropdown fixture in this file sits comfortably inside the
  // thresholds, so all three boundaries were free to move.
  //
  // ⚠ The comment beside the code explains the 4 exactly — *"at two samples
  // every column looks repetitive, which is how a Cost column of '100, TBC'
  // briefly became a dropdown"*. **Four is the decision; it deserves a test at
  // four.**
  assert.equal(inferType(["A", "B", "A", "B"]), "dropdown", "exactly four samples, exactly half distinct");
  assert.equal(inferType(["A", "B", "C"]), "text", "three samples is not enough evidence");
  assert.equal(inferType(["A", "B", "C", "D"]), "text", "four DISTINCT values are not a repeated set");
});

test("⚠ a headerless file numbers its columns from ONE, and the report names the same one", () => {
  // ⚠ Two mutants, both `+ 1` → `+ 2`, in a generated column NAME and in the
  // sentence that tells the user which column was dropped. Neither changes any
  // data, and both are read by a person: a report naming "column 2" for the
  // first column sends them to the wrong place in their own file.
  const { sheet } = importDelimited(["Phase one\t5d", "Phase two\t3d"].join("\n"), { hasHeader: false });
  const names = sheet.columns.filter((c) => !c.system).map((c) => c.name);
  assert.ok(
    names.some((n) => n === "Column 1") || sheet.columns[0].name === "Column 1",
    `no column is named "Column 1" — got ${JSON.stringify(names)}`,
  );
  assert.ok(!names.includes(`Column ${names.length + 1}`), "the generated names are numbered off the end");
});

test("⚠⚠ a FLAT file reports no hierarchy at all", () => {
  // ⚠ The mutant: `depths.some((d) => d > 0)` → `d >= 0`, which is true of every
  // row ever imported — so a flat two-column file reports that hierarchy was
  // carried, and the count is the row count.
  //
  // ⚠ The fidelity report is the only account the user gets of what an import
  // did. **Claiming to have carried something that was not there is the same
  // class of error as failing to report something that was lost**, and this
  // repository has now found one of each in a week.
  const flat = importDelimited(["Task Name\tDuration", "Excavate\t5d", "Blinding\t2d"].join("\n"));
  assert.equal(
    flat.report.entries.find((e) => e.what === "hierarchy"),
    undefined,
    "a flat file reported carrying a hierarchy",
  );

  // ⚠ And the positive control, so this is not passing because nothing is ever
  // reported: an indented file must still say so.
  const nested = importDelimited(["Task Name\tDuration", "Phase\t", "  Excavate\t5d"].join("\n"));
  const entry = nested.report.entries.find((e) => e.what === "hierarchy");
  assert.ok(entry, "a nested file stopped reporting its hierarchy");
  assert.equal(entry.count, 1, "the hierarchy count is not the number of nested rows");
});

/**
 * ⚠⚠ **UNREACHABLE RATHER THAN EQUIVALENT, and the distinction is worth
 * keeping.** `csv.ts:314` — `if (predId && pending.length)` → `||`. The body
 * writes `row.cells[predId]`, so with `predId` undefined it would write under an
 * `undefined` key. **It cannot happen**: `predecessors` is a system column
 * `createScheduleSheet` always creates, and `importGrid` builds its own sheet
 * rather than accepting one. ⛔ So the guard is dead code protecting against a
 * state this function cannot be in — **not the same thing as a mutant that
 * changes nothing**, and it would become live the moment this took a caller's
 * sheet.
 */

test("⚠ the report names the column the user would count to, and indentation does not override an outline column", () => {
  // ⚠ Two more mutants, neither of which touches any data.
  //
  //   `:167` `rb.dropped(\`column ${i + 1}\`)` → `${i + 2}`. The report tells the
  //          user which column was dropped, and off by one sends them to the
  //          wrong place in their own file. **Nothing had ever read that string.**
  //   `:200` `if (!sawDepth && indent)` → `||`. With `||`, leading whitespace in
  //          the NAME overrides a depth already taken from an outline or WBS
  //          column — the explicit statement loses to the accidental one.
  const dropped = importDelimited(["Task Name\t\tDuration", "Excavate\tx\t5d"].join("\n"));
  const entry = dropped.report.entries.find((e) => e.what.startsWith("column "));
  assert.ok(entry, "an unheadered column was not reported as dropped");
  assert.equal(entry.what, "column 2", "the report names the wrong column — the user is sent to the wrong place");

  // ⚠ Outline says depth 2; the indentation says depth 1. The outline column is
  // the explicit statement and must win.
  const { sheet } = importDelimited(
    ["Outline Level\tTask Name", "1\tPhase", "2\tGroundworks", "3\t  Excavate"].join("\n"),
  );
  const [phase, groundworks, excavate] = sheet.rows;
  assert.equal(groundworks.parentId, phase.id);
  assert.equal(
    excavate.parentId,
    groundworks.id,
    "leading whitespace overrode the outline column, and the row moved up a level",
  );
});

test("⚠⚠ a 10,000-row import keys its rows SHORT — the importer's append loop steps (2026-10-06)", () => {
  // The importer chains `orderBetween(prev, null)` per row. Until 2026-10-06 that took the midpoint
  // of the space above each time and reached ~2,000-character keys here; it now steps, so the
  // longest is a handful of characters.
  const lines = ["Task Name\tDur", ...Array.from({ length: 10_000 }, (_, i) => `Task ${i}\t${(i % 9) + 1}d`)];
  const { sheet } = importDelimited(lines.join("\n"));
  assert.equal(sheet.rows.length, 10_000);
  assert.ok(ordersWellFormed(sheet.rows), "the imported keys do not match the order");
  assert.equal(name(sheet, 9_999), "Task 9999", "the import's row order moved");
  const longest = sheet.rows.reduce((m, r) => Math.max(m, r.order.length), 0);
  assert.ok(longest <= 6, `a 10,000-row import minted a ${longest}-character key`);
});

/* ── Quoted commas (fixed 2026-10-18, ported to 0.6.4) ─────────────────────────────────────────
 * Every comma used to become a tab, quoted or not, so a quoted "Excavate, north" arrived as
 * `Excavate<TAB> north`. Only the commas BETWEEN fields are delimiters. */

test("⚠ a quoted comma in a task name survives a CSV import, and the field after it still lands in its column", () => {
  const { sheet, report } = importDelimited('Task Name,Dur\n"Excavate, north",5d\nPour,3d');
  assert.equal(name(sheet, 0), "Excavate, north");
  assert.equal(cell(sheet, 0, "duration"), "5d", "the comma after the closing quote separates");
  assert.equal(name(sheet, 1), "Pour");
  assert.equal(report.rows, 2);
});

test("⚠ an unquoted comma still separates — only quotes protect one", () => {
  assert.equal(commasToTabs('a,"b, c",d'), 'a\t"b, c"\td');
  assert.equal(commasToTabs("a,b,,c"), "a\tb\t\tc", "an empty field between two commas is kept");
  const { sheet } = importDelimited("Task Name,Dur,Notes\nExcavate north,5d,dry");
  assert.equal(name(sheet, 0), "Excavate north");
  assert.equal(cell(sheet, 0, "duration"), "5d");
  const notes = sheet.columns.find((c) => c.name === "Notes");
  assert.ok(notes, "a third column was read");
  assert.equal(sheet.rows[0].cells[notes.id], "dry");
});

test("⚠ escaped (doubled) quotes do not end the field — a comma after one is still inside it", () => {
  assert.equal(commasToTabs('"say ""hi"", then",x'), '"say ""hi"", then"\tx');
  const { sheet } = importDelimited('Task Name,Dur\n"say ""hi"", then",2d');
  assert.equal(name(sheet, 0), 'say "hi", then');
  assert.equal(cell(sheet, 0, "duration"), "2d");
});

test("⚠ a quoted predecessor list keeps both links", () => {
  const { sheet, report } = importDelimited('Task Name,Predecessors\nA,\nB,\nC,"1, 2"');
  const pred = sheet.columns.find((c) => c.system === "predecessors")!.id;
  const links = readLinks(sheet.rows[2].cells[pred]);
  assert.deepEqual(links.map((l) => l.from), [sheet.rows[0].id, sheet.rows[1].id]);
  assert.equal(report.failures.length, 0, JSON.stringify(report.failures));
});

test("a field holding a comma AND a tab keeps both, and the next field is still its own", () => {
  // ⚠ Measured at commasToTabs → parseTsv: `importDelimited` sniffs ANY tab in the text as a TSV
  // file, so a whole CSV containing a tab never reaches commasToTabs (unchanged by this fix).
  assert.equal(commasToTabs('"Excavate,\tnorth",5d'), '"Excavate,\tnorth"\t5d');
  assert.deepEqual(parseTsv(commasToTabs('Task Name,Dur\n"Excavate,\tnorth",5d')), [
    ["Task Name", "Dur"],
    ["Excavate,\tnorth", "5d"],
  ]);
});
