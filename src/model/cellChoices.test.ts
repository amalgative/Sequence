/**
 * The cell picker's decisions — what it offers, what it shows for a draft, where
 * the highlight goes, and what a pick writes. `Grid.tsx` and `ReportView.tsx` are
 * the switch on these and nothing else; the probe
 * `tools/probes/contact-symbol-pickers.steps.mjs` drives the switch.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  choiceContext,
  choicesFor,
  highlightFor,
  openingHighlight,
  resolveTyped,
  stepHighlight,
  visibleChoices,
  withChoice,
  type CellChoice,
} from "./cellChoices";
import { createColumn } from "./factory";

const c = (...values: string[]): CellChoice[] => values.map((value) => ({ value }));

test("which column types have a picker — and which do not", () => {
  for (const type of ["dropdown", "symbol", "contact", "resourceAssignment", "predecessors"] as const) {
    assert.notEqual(choicesFor(createColumn("x", type)), null, `${type} should have a picker`);
  }
  for (const type of ["text", "number", "date", "duration", "checkbox"] as const) {
    assert.equal(choicesFor(createColumn("x", type)), null, `${type} should have none`);
  }
});

test("⚠ a SYMBOL column offers its set WITH the marks, and accepts nothing else", () => {
  const p = choicesFor(createColumn("Priority", "symbol", { options: { symbolSet: "priority" } }))!;
  assert.deepEqual(p.choices.map((x) => [x.value, x.glyph]), [["High", "↑"], ["Medium", "→"], ["Low", "↓"]]);
  assert.ok(p.choices.every((x) => typeof x.color === "string" && x.color !== ""), "a mark with no colour");
  assert.equal(p.free, false);
  assert.equal(p.many, false);
});

test("⚠⚠ a CONTACT column is FREE — a person nobody has typed yet can still be entered", () => {
  const col = createColumn("Reviewers", "contact");
  const p = choicesFor(col, { contacts: { members: ["Sam Reid"] } })!;
  assert.equal(p.free, true);
  assert.equal(p.many, true, "a contact column that is not the Owner holds many");
  assert.deepEqual(p.choices, [{ value: "Sam Reid", hint: "member" }]);
  const ownerCol = { ...createColumn("Owner", "contact"), system: "owner" as const };
  assert.equal(choicesFor(ownerCol)!.many, false, "the Owner is ONE person");
});

test("⚠ a dropdown is free UNLESS restricted — and restricted only with a list to refuse against", () => {
  const listed = createColumn("Stage", "dropdown", { options: { values: ["To do", "Done"] } });
  assert.equal(choicesFor(listed)!.free, true);
  const restricted = { ...listed, validation: { restrictToListValues: true } };
  assert.equal(choicesFor(restricted)!.free, false);
  const emptyRestricted = { ...createColumn("Stage", "dropdown"), validation: { restrictToListValues: true } };
  assert.equal(choicesFor(emptyRestricted)!.free, true, "coerce accepts anything with no list, so the picker must too");
});

test("the resource column offers the pool's names and accepts nothing else", () => {
  const p = choicesFor(createColumn("Resources", "resourceAssignment"), { pool: [{ name: "Crane" }, { name: "Sam" }] })!;
  assert.deepEqual(p.choices.map((x) => x.value), ["Crane", "Sam"]);
  assert.equal(p.free, false);
});

test("choiceContext: you are your display name, else your identity; a GROUP is not a person", () => {
  const base = { pool: [], columns: [], rows: [] };
  const named = choiceContext({ ...base, grants: [], collab: { displayName: " Lee ", identity: "lee@x" } });
  assert.equal(named.contacts?.self, "Lee");
  const bare = choiceContext({ ...base, grants: [], collab: { displayName: "  ", identity: "lee@x" } });
  assert.equal(bare.contacts?.self, "lee@x");
  const ctx = choiceContext({
    ...base,
    collab: { displayName: "", identity: "" },
    grants: [{ principal: { kind: "user", id: "ana@x" } }, { principal: { kind: "group", id: "Site team" } }],
  });
  assert.deepEqual(ctx.contacts?.members, ["ana@x"]);
});

test("⚠⚠ UNFILTERED while the draft is what the editor opened with — or the palette is a palette of one", () => {
  const all = c("Red", "Yellow", "Green");
  assert.deepEqual(visibleChoices(all, "Green", "Green", false), all);
  assert.deepEqual(visibleChoices(all, "Gree", "Green", false), c("Green"), "typing must filter");
});

test("typing filters by CONTAINS, any case — 'reid' finds 'Sam Reid'", () => {
  const people = c("Sam Reid", "Ana Lopez", "Reid Moss");
  assert.deepEqual(visibleChoices(people, "reid", "", false), c("Sam Reid", "Reid Moss"));
  assert.deepEqual(visibleChoices(people, "zz", "", false), []);
});

test("⚠ many-valued: only the text after the last comma filters, and people already named are not offered again", () => {
  const people = c("Kit", "Lou", "Max");
  assert.deepEqual(visibleChoices(people, "Kit, ", "", true), c("Lou", "Max"));
  assert.deepEqual(visibleChoices(people, "Kit, m", "", true), c("Max"));
  // CONTROL: single-valued, the whole draft filters and nothing is excluded.
  assert.deepEqual(visibleChoices(people, "Kit", "", false), c("Kit"));
});

test("⚠ a pick REPLACES the cell — or, many-valued, only the name being typed", () => {
  assert.equal(withChoice("gr", "Green", false), "Green");
  assert.equal(withChoice("Kit, lo", "Lou", true), "Kit, Lou");
  assert.equal(withChoice("Kit,Lou, m", "Max", true), "Kit, Lou, Max");
  assert.equal(withChoice("Kit, lo", "Lou", false), "Lou", "the Owner gained a second person");
});

test("on opening, the CURRENT value is highlighted; nothing when it is empty or off the list", () => {
  const all = c("Red", "Yellow", "Green");
  assert.equal(openingHighlight(all, "Yellow", false), 1);
  assert.equal(openingHighlight(all, "yellow", false), 1, "case");
  assert.equal(openingHighlight(all, "", false), -1);
  assert.equal(openingHighlight(all, "Blue", false), -1);
  assert.equal(openingHighlight(c("Kit", "Lou"), "Kit, Lou", true), 1, "many-valued: the LAST person");
});

test("⚠⚠ a CLOSED list highlights its first match as you type; a FREE one never does", () => {
  const closed = { free: false, many: false };
  const free = { free: true, many: false };
  assert.equal(highlightFor(c("Green"), "g", "", closed), 0, "'g' then Enter must be Green");
  // ⚠ On a contact column, typing a NEW "Sam" while "Samantha" is known must not
  // put Samantha in the cell.
  assert.equal(highlightFor(c("Samantha"), "Sam", "", free), -1, "a free list chose for the typist");
  assert.equal(highlightFor([], "zz", "", closed), -1, "nothing to highlight");
});

test("⚠⚠ an EMPTIED editor highlights nothing even on a closed list — Enter must clear, not pick", () => {
  const closed = { free: false, many: false };
  const all = c("Red", "Yellow", "Green");
  assert.equal(highlightFor(all, "", "Green", closed), -1);
  assert.equal(highlightFor(all, "  ", "Green", closed), -1);
  // At the seed it is the opening highlight, which is the stored value's place.
  assert.equal(highlightFor(all, "Green", "Green", closed), 2);
});

test("the arrows walk the list and WRAP; from nothing, Down is the first and Up the last", () => {
  assert.equal(stepHighlight(-1, 1, 3), 0);
  assert.equal(stepHighlight(-1, -1, 3), 2);
  assert.equal(stepHighlight(0, 1, 3), 1);
  assert.equal(stepHighlight(2, 1, 3), 0, "Down from the last wraps to the first");
  assert.equal(stepHighlight(0, -1, 3), 2, "Up from the first wraps to the last");
  assert.equal(stepHighlight(5, 1, 3), 0, "a stale highlight past the end restarts");
  assert.equal(stepHighlight(5, -1, 3), 2, "…from the END when going up");
  assert.equal(stepHighlight(0, 1, 0), -1, "an empty list highlights nothing");
});

test("⚠ a highlight EXACTLY one past the end is stale too — the list shrank under it (sweep 2026-10-02)", () => {
  // The highlight sat on the 4th of 4 choices and typing filtered the list to 3, so it now
  // points at index 3 of 3. ⚠ ON the boundary, not past it: `stepHighlight(5, …)` above sits
  // outside it and cannot tell `index >= count` from `index > count` — with `>`, index 3 falls
  // through to the wrap arithmetic and Down lands on the SECOND choice, not the first.
  assert.equal(stepHighlight(3, 1, 3), 0, "Down from a stale highlight restarts at the first choice");
  assert.equal(stepHighlight(3, -1, 3), 2, "…and Up at the last");
});

test("⚠⚠ a TYPED known name is written the way the list spells it — a new name is kept", () => {
  const people = c("Sam Reid", "Ana Lopez");
  assert.equal(resolveTyped("sam reid", people, false), "Sam Reid");
  assert.equal(resolveTyped("  Jo New ", people, false), "Jo New", "a new person is kept, trimmed");
  assert.equal(resolveTyped("ana lopez,  jo new, SAM REID", people, true), "Ana Lopez, jo new, Sam Reid");
  assert.equal(resolveTyped("Kit,,", people, true), "Kit", "empty names dropped");
});

test("predecessorChoices suggests local rows and cross-sheet Sheetname:row targets, filters by title, and appends cleanly", () => {
  const nameCol = createColumn("Task", "text");
  const predCol = createColumn("Predecessors", "predecessors");
  const ctx = choiceContext({
    pool: [],
    grants: [],
    collab: { displayName: "", identity: "" },
    columns: [nameCol, predCol],
    rows: [],
    sheets: [
      {
        id: "sh_1",
        name: "Phase 1",
        columns: [nameCol, predCol],
        rows: [
          { id: "row_1", cells: { [nameCol.id]: "Clear site" } },
          { id: "row_2", cells: { [nameCol.id]: "Excavate" } },
        ],
      },
      {
        id: "sh_2",
        name: "M&E, Fitout",
        columns: [nameCol, predCol],
        rows: [{ id: "row_3", cells: { [nameCol.id]: "Switchgear install" } }],
      },
    ],
    activeSheetId: "sh_1",
    activeRowId: "row_2",
  });
  const p = choicesFor(predCol, ctx)!;
  assert.equal(p.free, true);
  assert.equal(p.many, true);
  assert.deepEqual(p.choices.map((x) => [x.value, x.hint]), [
    ["1", "Clear site"],
    ["'M&E, Fitout':1", "Switchgear install"],
  ]);
  const byTitle = visibleChoices(p.choices, "1, Switchgear", "", p.many);
  assert.deepEqual(byTitle.map((x) => x.value), ["'M&E, Fitout':1"]);
  assert.equal(withChoice("1, Switchgear", "'M&E, Fitout':1", p.many), "1, 'M&E, Fitout':1");
});
