import { test } from "node:test";
import assert from "node:assert/strict";
import { coerce, editText, formatCell, parseDate, parseNumber, parsePercent, validate, type CoerceResult } from "./coerce";
import { createColumn } from "./factory";

/**
 * The value of a successful coercion, or `false`.
 *
 * ⚠ **This exists because narrowing does not survive two separate CALLS.**
 * `val(parseDate(x))` reads fine and does not typecheck: the
 * second call is a new expression, so `.ok` on the first narrows nothing about it.
 * Passing one result through one function narrows once and keeps the assertions as
 * short as they were.
 */
const val = (r: CoerceResult) => (r.ok ? r.value : false);

test("dates are read day-first where ambiguous, and say so", () => {
  // The single most dangerous coercion in the product: 3/4 and 4/3 are both
  // valid and only one is right. Sequence's market types day-first.
  const r = parseDate("3/4/2026");
  assert.equal(r.ok && r.value, "2026-04-03");
  assert.match(String(r.ok && r.note), /day-first/);
});

test("an unambiguously month-first date is read as written, not forced", () => {
  // 13 cannot be a month, so the writer clearly meant m/d. Forcing day-first
  // here would reject a date that has only one possible reading.
  const r = parseDate("3/13/2026");
  assert.equal(r.ok && r.value, "2026-03-13");
  assert.match(String(r.ok && r.note), /month-first/);
});

test("ISO and named-month dates need no interpretation", () => {
  assert.equal(val(parseDate("2026-03-02")), "2026-03-02");
  assert.equal(val(parseDate("2 Mar 2026")), "2026-03-02");
  assert.equal(val(parseDate("2-March-26")), "2026-03-02");
});

test("an impossible date is rejected, never rolled forward", () => {
  const r = parseDate("31/02/2026");
  assert.equal(r.ok, false);
  assert.match(String(!r.ok && r.reason), /no such day/);
});

test("numbers survive the way people actually type them", () => {
  assert.equal(val(parseNumber("1,250")), 1250);
  assert.equal(val(parseNumber("£1,250.50")), 1250.5);
  assert.equal(val(parseNumber("(400)")), -400, "accountants' negative");
  assert.equal(parseNumber("n/a").ok, false);
});

test("percent stores 0–1 and displays 0–100 (spec.md §2.1)", () => {
  assert.equal(val(parsePercent("60%")), 0.6);
  assert.equal(val(parsePercent("60")), 0.6, "a bare 60 means 60%");
  assert.equal(val(parsePercent("0.6")), 0.6, "and so does 0.6");
  const col = createColumn("Done", "percent");
  assert.equal(formatCell(0.605, col), "60.5%");
});

test("durations store canonically, and weeks really are five days", () => {
  // The first version of this stored "2w" as "2d" — a fortnight silently became
  // two days, and because "2d" looks plausible nothing downstream would flag it.
  const col = createColumn("Duration", "duration");
  const w = coerce("2w", col);
  assert.equal(w.ok && w.value, "10d", "2 working weeks");
  assert.match(String(w.ok && w.note), /2w = 10 working days/);
  assert.equal(val(coerce("1mo", col)), "20d");
  assert.equal(val(coerce("40h", col)), "5d");
  assert.equal(val(coerce("7 ed", col)), "7ed");
  assert.equal(val(coerce("5 days", col)), "5d");
  assert.equal(coerce("soon", col).ok, false);
});

test("a restricted dropdown rejects, and matches case-insensitively", () => {
  const col = createColumn("Status", "dropdown", {
    options: { values: ["Not started", "In progress", "Delayed"] },
    validation: { restrictToListValues: true },
  });
  const hit = coerce("in progress", col);
  assert.equal(hit.ok && hit.value, "In progress");
  assert.match(String(hit.ok && hit.note), /matched/);
  const miss = coerce("Nearly done", col);
  assert.equal(miss.ok, false);
  assert.match(String(!miss.ok && miss.reason), /is not one of/);
});

test("checkboxes accept what a spreadsheet actually contains", () => {
  const col = createColumn("Done", "checkbox");
  for (const yes of ["yes", "TRUE", "1", "✓", "x"]) {
    assert.equal(val(coerce(yes, col)), true, yes);
  }
  assert.equal(val(coerce("no", col)), false);
  assert.equal(coerce("maybe", col).ok, false);
});

test("validation enforces required, range, unique and pattern", () => {
  const req = createColumn("Name", "text", { validation: { required: true } });
  assert.match(String(validate("", req)), /required/);
  assert.equal(validate("Excavate", req), null);

  const range = createColumn("Qty", "number", { validation: { min: 1, max: 10 } });
  assert.match(String(validate(0, range)), /at least 1/);
  assert.match(String(validate(11, range)), /at most 10/);
  assert.equal(validate(5, range), null);

  const uniq = createColumn("Ref", "text", { validation: { unique: true } });
  assert.match(String(validate("A1", uniq, { others: ["A1"] })), /must be unique/);

  const pat = createColumn("Code", "text", { validation: { pattern: "^[A-Z]{2}-\\d+$" } });
  assert.match(String(validate("nope", pat)), /required format/);
  assert.equal(validate("AB-12", pat), null);
});

test("the editor opens on the RAW value, not the formatted one", () => {
  // Opening a percent cell showing "60%" must give you "60" to edit, or every
  // re-save multiplies or divides by a hundred.
  const col = createColumn("Done", "percent");
  assert.equal(formatCell(0.6, col), "60%");
  assert.equal(editText(0.6, col), "60");
});
