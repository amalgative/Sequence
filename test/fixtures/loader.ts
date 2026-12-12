/**
 * Engine fixture loader — `plan.md` §4.4, ROADMAP 0.5.
 *
 * The scheduling engine is graded against hand-computed projects: a set of rows,
 * logic and calendars, plus the dates, float and critical path a human worked out
 * on paper. If the engine and the fixture disagree, one of them is wrong and both
 * are worth re-reading — which is the point.
 *
 * Fixtures are JSON so they can be authored without touching TypeScript, and read
 * by someone checking the arithmetic rather than the code.
 */

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));

export interface ExpectedRow {
  id: string;
  start?: string;
  finish?: string;
  totalFloat?: number;
  freeFloat?: number;
  critical?: boolean;
}

export interface Fixture {
  name: string;
  /** Why this fixture exists — which rule it pins down. */
  proves: string;
  /** A `ScheduleInput`, kept as JSON so it is readable by whoever checks the maths. */
  input: unknown;
  expect: { rows: ExpectedRow[]; projectFinish?: string };
}

export function loadFixture(name: string): Fixture {
  return JSON.parse(readFileSync(join(DIR, `${name}.json`), "utf8")) as Fixture;
}

export function allFixtures(): Fixture[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => loadFixture(f.replace(/\.json$/, "")));
}
