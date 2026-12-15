/**
 * ⛔ Every PRODUCTION reading of resource load passes each person's own calendar.
 *
 * `scheduleLoad` and `resourceLoad` take the people's calendars as an optional last argument, so a
 * caller that forgets it compiles, runs, and reads load as though nobody had any leave — a second
 * opinion beside levelling's, about exactly the days the chart is meant to show. The type system
 * cannot catch the omission; this does, by reading every call site's own text.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

/** The text of every call to `fn(` in `source` — up to its matching close parenthesis. */
export function callsOf(source: string, fn: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`(?<![\\w.])${fn}\\(`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    // A declaration is not a call.
    if (/function\s+$/.test(source.slice(Math.max(0, m.index - 12), m.index))) continue;
    let depth = 0;
    let i = m.index + fn.length;
    for (; i < source.length; i++) {
      if (source[i] === "(") depth++;
      else if (source[i] === ")" && --depth === 0) break;
    }
    out.push(source.slice(m.index, i + 1));
  }
  return out;
}

test("the call finder finds a call, skips a declaration, and spans nested parentheses — the control", () => {
  const src = "export function scheduleLoad(a, b) {}\nconst x = scheduleLoad(r, s.assignments, pool, f(g(sheet)));\nfoo.scheduleLoad(1);";
  assert.deepEqual(callsOf(src, "scheduleLoad"), ["scheduleLoad(r, s.assignments, pool, f(g(sheet)))"]);
});

test("⛔ every production scheduleLoad / resourceLoad call passes the people's calendars", () => {
  const missing: string[] = [];
  let seen = 0;
  for (const file of files(SRC)) {
    const text = readFileSync(file, "utf8");
    for (const fn of ["scheduleLoad", "resourceLoad"]) {
      for (const call of callsOf(text, fn)) {
        // `resourceLoad.ts` calling `scheduleLoad(…, people)` from its own option is the plumbing itself.
        seen++;
        if (!/\bpeople\b|peopleCalendarsOf\(/.test(call)) missing.push(`${relative(SRC, file)}: ${call.replace(/\s+/g, " ")}`);
      }
    }
  }
  assert.ok(seen >= 8, `found only ${seen} calls — the finder has stopped finding them`);
  assert.deepEqual(missing, [], `load read without the people's calendars:\n  ${missing.join("\n  ")}`);
});
