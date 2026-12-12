import { test } from "node:test";
import assert from "node:assert/strict";
import { AutomationRuleSchema, type AutomationRule } from "./automation";
import { ruleSentence, type SentenceNames } from "./automationSentence";

/**
 * §11.1 — a rule "stated in a sentence the user can read back". These pin the sentence to the RULE:
 * every clause of it comes from a field, so a sentence that dropped one would read as a different
 * rule than the one that runs.
 */

const COLS: Record<string, string> = { col_status: "Status", col_float: "Total float", col_priority: "Priority", col_finish: "Finish", col_crit: "Critical" };
const names: SentenceNames = { column: (id) => COLS[id], report: (id) => (id === "rpt_1" ? "Weekly" : undefined), pack: (id) => (id === "pck_1" ? "Monthly" : undefined), resource: (id) => (id === "res_1" ? "Crane" : undefined) };

const rule = (r: Record<string, unknown>): AutomationRule => AutomationRuleSchema.parse({ id: "aut_1", name: "R", actions: [], ...r });

test("⛔ §11.1's own example reads back as §11.1 writes it", () => {
  const r = rule({
    trigger: { kind: "valueChanged", columnId: "col_status", to: "Delayed" },
    conditions: { groups: [{ conditions: [{ columnId: "col_float", op: "lessThan", value: 5 }] }] },
    actions: [
      { kind: "alert", to: { owner: true, me: false }, message: "{row} is delayed" },
      { kind: "setCell", columnId: "col_priority", value: "High" },
    ],
  });
  assert.equal(
    ruleSentence(r, names),
    "When Status changes to Delayed, if Total float is less than 5, alert the row's owner: “{row} is delayed” and set Priority to High.",
  );
});

test("every trigger has its own phrase — none falls through to another's", () => {
  const phrases = [
    rule({ trigger: { kind: "rowAdded" } }),
    rule({ trigger: { kind: "rowChanged" } }),
    rule({ trigger: { kind: "rowChanged", columnIds: ["col_status", "col_priority"] } }),
    rule({ trigger: { kind: "valueChanged", columnId: "col_status", from: "Open", to: "Closed" } }),
    rule({ trigger: { kind: "dateReached", columnId: "col_finish", offsetDays: -3, time: "07:30" } }),
    rule({ trigger: { kind: "dateReached", columnId: "col_finish", offsetDays: 2 } }),
    rule({ trigger: { kind: "recurring", every: "day", workingDaysOnly: true } }),
    rule({ trigger: { kind: "recurring", every: "week", weekday: 1, time: "09:00" } }),
    rule({ trigger: { kind: "recurring", every: "month", dayOfMonth: 1 } }),
    rule({ trigger: { kind: "qualityCheck", check: "M3" } }),
    rule({ trigger: { kind: "datesMoved", days: 5, measure: "finish" } }),
  ].map((r) => ruleSentence(r, names).split(",")[0]);
  assert.deepEqual(phrases, [
    "When a row is added",
    "When a row changes",
    "When Status or Priority changes on a row",
    "When Status changes from Open to Closed",
    "3 days before a row's Finish",
    "2 days after a row's Finish",
    "Every working day at 08:00",
    "Every Monday at 09:00",
    "On the 1st of every month at 08:00",
    "When the quality check runs and check M3 fails",
    "When a row's finish moves by more than 5 days",
  ]);
});

test("⚠ AND/OR GROUPING is visible — brackets appear when groups combine, and only then", () => {
  const grouped = rule({
    trigger: { kind: "rowAdded" },
    conditions: {
      combinator: "or",
      groups: [
        { combinator: "and", conditions: [{ columnId: "col_float", op: "lessThan", value: 5 }, { columnId: "col_crit", op: "equals", value: "false" }] },
        { conditions: [{ columnId: "col_status", op: "equals", value: "Delayed" }] },
      ],
    },
    actions: [{ kind: "lockRow" }],
  });
  assert.equal(ruleSentence(grouped, names), "When a row is added, if (Total float is less than 5 and Critical is false) or Status is Delayed, lock the row.");
  // The control: one group reads without brackets, so the brackets above ARE the grouping.
  const single = rule({ trigger: { kind: "rowAdded" }, conditions: { groups: [{ combinator: "or", conditions: [{ columnId: "col_float", op: "lessThan", value: 5 }, { columnId: "col_status", op: "isEmpty" }] }] }, actions: [{ kind: "lockRow", locked: false }] });
  assert.equal(ruleSentence(single, names), "When a row is added, if Total float is less than 5 or Status is empty, unlock the row.");
});

test("every action has its own phrase, joined as a list", () => {
  const r = rule({
    trigger: { kind: "recurring", every: "month", dayOfMonth: 31 },
    actions: [
      { kind: "baseline", name: "Month end {today}" },
      { kind: "snapshot", source: "report", sourceId: "rpt_1" },
      { kind: "producePack", packId: "pck_1" },
      { kind: "comment", body: "@ann look" },
      { kind: "assignOwner", owner: "Ann" },
      { kind: "assignResource", resourceId: "res_1", units: 50 },
      { kind: "setCell", columnId: "col_priority", value: "=[Total float]*2" },
    ],
  });
  assert.equal(
    ruleSentence(r, names),
    "On the 31st of every month at 08:00 (or its last day), record a baseline named “Month end {today}”, take a snapshot of the report “Weekly”, produce the pack “Monthly”, post the comment “@ann look”, make Ann the owner, assign Crane at 50% and set Priority to the result of =[Total float]*2.",
  );
});

test("⚠ a rule pointing at something deleted SAYS so rather than printing an id", () => {
  const r = rule({ trigger: { kind: "valueChanged", columnId: "col_gone" }, actions: [{ kind: "snapshot", source: "report", sourceId: "rpt_gone" }] });
  const s = ruleSentence(r, names);
  assert.match(s, /When a column that no longer exists changes/);
  assert.match(s, /the report that no longer exists/);
  assert.doesNotMatch(s, /col_gone|rpt_gone/);
});

/* ── The 0.6.x sweep: each test sits ON the boundary a surviving mutant moved ── */

test("⚠ ordinals: 11th, 12th and 13th are the exceptions, and only they", () => {
  const on = (dayOfMonth: number) => ruleSentence(rule({ trigger: { kind: "recurring", every: "month", dayOfMonth } }), names).split(" of every")[0];
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(on), ["On the 1st", "On the 2nd", "On the 3rd", "On the 4th", "On the 11th", "On the 12th", "On the 13th", "On the 21st", "On the 22nd", "On the 23rd"]);
});

test("⚠ a monthly rule warns about short months from the 29th — every month has a 28th", () => {
  const sentence = (dayOfMonth: number) => ruleSentence(rule({ trigger: { kind: "recurring", every: "month", dayOfMonth } }), names);
  assert.doesNotMatch(sentence(28), /last day/);
  assert.match(sentence(29), /\(or its last day\)/);
});

test("⚠ a date reached ON the day says so, rather than counting zero days", () => {
  const phrase = (offsetDays: number) => ruleSentence(rule({ trigger: { kind: "dateReached", columnId: "col_finish", offsetDays } }), names).split(", at")[0];
  assert.equal(phrase(0), "When a row's Finish is reached");
  assert.equal(phrase(-1), "1 day before a row's Finish");
});

test("⚠ a quality-check rule that runs on completion names its check only when it has one", () => {
  const phrase = (check: string | null) => ruleSentence(rule({ trigger: { kind: "qualityCheck", check, onlyWhenFailing: false } }), names).split(",")[0];
  assert.equal(phrase(null), "When the quality check runs");
  assert.equal(phrase("M3"), "When the quality check runs check M3");
});

test("⚠ a group with no conditions adds no `if`", () => {
  assert.equal(ruleSentence(rule({ trigger: { kind: "rowAdded" }, conditions: { groups: [{ conditions: [] }] } }), names), "When a row is added, do nothing yet.");
});
