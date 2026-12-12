/**
 * **§4.1's calendar is defined TWICE, and the two definitions must not drift.**
 *
 * `engine/calendar/calendar.ts` declares `CalendarDef`, the shape the engine
 * consumes; `scheduleSettings.ts` declares `ProjectCalendarSchema`, the shape
 * that is STORED. `engine/` is pure (A3) and carries no zod, so the split is
 * deliberate and permanent.
 *
 * ## ⚠⚠ Why a test, when there are already two type-level guards
 *
 * `scheduleSettings.ts` asserts assignability in BOTH directions. Neither can
 * see an **optional** field added to one side alone — `{} as T` is a cast, and
 * casts get no excess-property check — and optional is what every field of a
 * calendar past `id`/`name`/`workdays` actually is.
 *
 * That is not hypothetical: `shifts` (§4.2's hour precision) is optional on
 * both sides, and adding it to the engine alone would have compiled cleanly
 * while every stored calendar carrying one was rejected by `.strict()` at load.
 *
 * ⚠ So this compares the KEY SETS, which is the only thing that catches it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ProjectCalendarSchema } from "./scheduleSettings";

/** The top-level field names of an interface, read from source. */
function interfaceFields(source: string, name: string): string[] {
  // ⚠⚠ Comments stripped FIRST — this repo's most-repeated instrument failure,
  // and the field docs below are full of `word:` that would read as fields.
  const src = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const at = src.indexOf(`export interface ${name} {`);
  assert.notEqual(at, -1, `${name} not found — this test is reading the wrong file`);

  const open = src.indexOf("{", at);
  const fields: string[] = [];
  let depth = 0;
  let line = "";
  for (let i = open; i < src.length; i++) {
    const c = src[i]!;
    if (c === "{") {
      depth++;
      continue;
    }
    if (c === "}") {
      depth--;
      if (depth === 0) break;
      continue;
    }
    // ⚠⚠ Depth 1 gates the TERMINATOR as well as the text. `exceptions` has an
    // inline object type, and a `;` inside it firing the check would have reset
    // the line that already held the word `exceptions` — losing the real field
    // AND reporting the nested `note` as one. The instrument assertions in the
    // test below caught exactly that.
    if (depth !== 1) continue;
    if (c === ";" || c === "\n") {
      const m = /^\s*(\w+)\??\s*:/.exec(line);
      if (m) fields.push(m[1]!);
      line = "";
    } else line += c;
  }
  return fields;
}

test("⚠⚠ the STORED calendar and the ENGINE's calendar name the same fields", () => {
  const source = readFileSync(new URL("../engine/calendar/calendar.ts", import.meta.url), "utf8");
  const engine = interfaceFields(source, "CalendarDef");

  // ⚠ The instrument first. A parser that returns nothing would agree with
  // anything, and a parser that swallowed the inline `exceptions` object would
  // report `date`/`working`/`note` as calendar fields.
  assert.ok(engine.length >= 4, `only parsed ${engine.length} fields — the reader is broken`);
  for (const known of ["id", "name", "workdays"]) {
    assert.ok(engine.includes(known), `the reader missed the known field ${known}`);
  }
  for (const nested of ["date", "working", "note"]) {
    assert.ok(!engine.includes(nested), `the reader descended into a nested type and found ${nested}`);
  }

  const stored = Object.keys(ProjectCalendarSchema.shape);
  assert.deepEqual(
    [...engine].sort(),
    [...stored].sort(),
    "CalendarDef and ProjectCalendarSchema disagree about the fields of a calendar. " +
      "A field on the engine alone cannot be stored; a field on the schema alone is " +
      "one the engine will ignore.",
  );
});
