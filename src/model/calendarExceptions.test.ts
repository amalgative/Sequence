import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCalendarExceptions, parseCalendarExceptions } from "./calendarExceptions";

test("parseCalendarExceptions parses bare dates and YYYY-MM-DD: Label notes", () => {
  const parsed = parseCalendarExceptions("2026-04-03: Site Shutdown, 2026-12-25 : Christmas", false);
  assert.deepEqual(parsed.bad, []);
  assert.deepEqual(parsed.exceptions, [
    { date: "2026-04-03", working: false, note: "Site Shutdown" },
    { date: "2026-12-25", working: false, note: "Christmas" },
  ]);
});

test("parseCalendarExceptions rejects invalid dates like 2026-02-30", () => {
  const parsed = parseCalendarExceptions("2026-02-30: Nope, bad-token", false);
  assert.deepEqual(parsed.exceptions, []);
  assert.deepEqual(parsed.bad, ["2026-02-30: Nope", "bad-token"]);
});

test("formatCalendarExceptions round-trips notes per working flag", () => {
  const entries = [
    { date: "2026-04-03", working: false, note: "Site Shutdown" },
    { date: "2026-07-04", working: true, note: "Saturday pour" },
    { date: "2026-12-28", working: false },
  ];
  assert.equal(formatCalendarExceptions(entries, false), "2026-04-03: Site Shutdown, 2026-12-28");
  assert.equal(formatCalendarExceptions(entries, true), "2026-07-04: Saturday pour");
});
