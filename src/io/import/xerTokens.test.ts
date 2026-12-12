/**
 * The `.xer` container reader.
 *
 * ⚠⚠ **A hand-written sample is legitimate HERE and nowhere above it.** The
 * scoping note's rule — *"when the thing under test is a reader, the writer
 * beside it is the wrong fixture generator"* — is about SEMANTICS: what a
 * duration means, what a status code implies, how many hours the XER scheduler means by a day.
 * Those must come from a real XER export and this repo has none. Whether `%F`
 * names the columns of the `%R` lines beneath it is the format's own definition,
 * and a written-out sample tests that honestly.
 *
 * ⚠ Nothing in this file asserts a schedule fact, because nothing in the module
 * produces one.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseXer, rowsOf } from "./xerTokens";

/** Tabs are the format, so they are written explicitly rather than typed in. */
const rec = (...cells: string[]) => cells.join("\t");
const file = (...lines: string[]) => lines.join("\n");

const SAMPLE = file(
  rec("ERMHDR", "19.12", "2026-09-17", "Project", "admin", "", "", "Project Management"),
  rec("%T", "PROJECT"),
  rec("%F", "proj_id", "proj_short_name", "last_recalc_date"),
  rec("%R", "1", "SITE-A", "2026-09-01"),
  rec("%T", "TASK"),
  rec("%F", "task_id", "task_code", "task_name", "target_drtn_hr_cnt"),
  rec("%R", "101", "A1000", "Excavate", "40"),
  rec("%R", "102", "A1010", "Blinding", "16"),
  rec("%E"),
);

test("⛔⛔ ROWS ARE KEYED BY FIELD NAME, NEVER BY POSITION", () => {
  /*
   * §6 item 11: which `%F` names a scheduler version emits, and in what order, VARIES.
   * A positional reader works perfectly against the file it was written for and
   * silently reads the wrong column from the next one — a task name arriving as
   * a duration, with nothing anywhere reporting it.
   */
  const doc = parseXer(SAMPLE);
  assert.deepEqual(doc.tables.TASK.fields, ["task_id", "task_code", "task_name", "target_drtn_hr_cnt"]);
  assert.deepEqual(rowsOf(doc, "TASK")[0], {
    task_id: "101",
    task_code: "A1000",
    task_name: "Excavate",
    target_drtn_hr_cnt: "40",
  });

  /*
   * ⛔ THE DISCRIMINATOR: the same table with its columns in a DIFFERENT order
   * must read identically. Without this the test passes against a reader that
   * quietly uses position, because the sample's order happens to match.
   */
  const swapped = parseXer(
    file(
      rec("%T", "TASK"),
      rec("%F", "target_drtn_hr_cnt", "task_name", "task_code", "task_id"),
      rec("%R", "40", "Excavate", "A1000", "101"),
      rec("%E"),
    ),
  );
  assert.deepEqual(rowsOf(swapped, "TASK")[0], rowsOf(parseXer(SAMPLE), "TASK")[0], "order must not matter");
});

test("⛔⛔ A ROW WITH THE WRONG NUMBER OF VALUES IS REPORTED — and KEPT", () => {
  /*
   * The format has no quoting and no escape mechanism, so a tab inside a value
   * shifts every later field on that row into the wrong column: a task name
   * becomes a duration and the file still parses. Counting is the only defence
   * the format allows.
   *
   * ⚠ Kept, not dropped. The row may still be the one somebody needs, and
   * dropping it loses an activity silently — the failure mode being guarded
   * against, arriving from the other side.
   */
  const doc = parseXer(
    file(rec("%T", "TASK"), rec("%F", "task_id", "task_name"), rec("%R", "101", "Ex", "cavate"), rec("%E")),
  );
  assert.equal(rowsOf(doc, "TASK").length, 1, "the row survives");
  assert.match(doc.problems.join("\n"), /3 values for 2 fields/, "and the mismatch is named");
  assert.match(doc.problems.join("\n"), /tab inside a value/, "with the reason it happens");
  assert.match(doc.problems.join("\n"), /line 3/, "and where");
});

test("⛔⛔ A TRUNCATED FILE IS NOT A COMPLETE ONE", () => {
  /*
   * ⚠ A download that stopped early parses perfectly — every record it DID
   * receive is well-formed. `%E` is the only thing that distinguishes "this is
   * the whole programme" from "this is the first half of it", and importing half
   * a programme as if it were whole is a silent, plausible, wrong schedule.
   */
  const whole = parseXer(SAMPLE);
  assert.equal(whole.complete, true);
  assert.ok(!whole.problems.some((p) => /truncated/.test(p)), "the control: a complete file says nothing");

  const cut = parseXer(SAMPLE.split("\n").slice(0, -1).join("\n"));
  assert.equal(cut.complete, false, "no %E means not complete");
  assert.match(cut.problems.join("\n"), /truncated/);
  assert.equal(rowsOf(cut, "TASK").length, 2, "⚠ and what did arrive is still readable");
});

test("⚠ RECORDS THAT BELONG TO NO TABLE ARE NAMED, not silently absorbed", () => {
  const doc = parseXer(file(rec("%F", "a", "b"), rec("%R", "1", "2"), rec("%T", ""), rec("%E")));
  const all = doc.problems.join("\n");
  assert.match(all, /%F before any %T/);
  assert.match(all, /%R before any %T/);
  assert.match(all, /names no table/);
  assert.deepEqual(doc.tables, {}, "and nothing was invented to hold them");
});

test("⚠ THE HEADER IS NOT A PROBLEM, and an unknown record type IS", () => {
  /*
   * `ERMHDR` is every XER file's first line and is not a table. Reporting it
   * would put a complaint on every single import — noise that teaches people to
   * ignore the list that also carries the field-count mismatches.
   * ⚠ Anything else unrecognised IS reported: a future scheduler version emitting a new record
   * type should surface as a question rather than as silence.
   */
  const doc = parseXer(file(rec("ERMHDR", "19.12"), rec("%Z", "what"), rec("%E")));
  assert.ok(!doc.problems.some((p) => /ERMHDR/.test(p)), "the header is expected");
  assert.match(doc.problems.join("\n"), /unknown record type "%Z"/, "an unknown one is not");
});

test("⚠ CRLF DOES NOT BECOME PART OF THE LAST FIELD", () => {
  // §6 item 10: The XER scheduler writes CRLF. Unstripped, every row's final value would end in
  // \r — so "40\r" is not 40, and a duration silently becomes unparseable.
  const doc = parseXer(
    [rec("%T", "TASK"), rec("%F", "task_id", "hrs"), rec("%R", "101", "40"), rec("%E")].join("\r\n"),
  );
  assert.deepEqual(rowsOf(doc, "TASK")[0], { task_id: "101", hrs: "40" });
  assert.equal(doc.complete, true, "and %E is still recognised with a \\r after it");
});

test("⚠ A TABLE SPLIT ACROSS TWO %T BLOCKS APPENDS rather than replacing", () => {
  /*
   * Nothing here has seen the XER scheduler do this. Replacing would silently discard the first
   * half if it ever does, which leaves a schedule short of activities with no
   * error anywhere — so the safe direction is chosen deliberately, not by
   * accident of implementation.
   */
  const doc = parseXer(
    file(
      rec("%T", "TASK"),
      rec("%F", "task_id"),
      rec("%R", "101"),
      rec("%T", "TASK"),
      rec("%R", "102"),
      rec("%E"),
    ),
  );
  assert.deepEqual(rowsOf(doc, "TASK").map((r) => r.task_id), ["101", "102"]);
});

test("⚠ AN ABSENT TABLE IS NOT AN ERROR", () => {
  // A programme with no logic has no TASKPRED, and a reader that threw would
  // refuse files the XER scheduler considers perfectly ordinary.
  const doc = parseXer(SAMPLE);
  assert.deepEqual(rowsOf(doc, "TASKPRED"), []);
  assert.ok(!doc.problems.some((p) => /TASKPRED/.test(p)));
});
