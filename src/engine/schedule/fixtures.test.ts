import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { allFixtures } from "../../../test/fixtures/loader";
import type { ScheduleInput } from "./types";

/**
 * The engine graded against hand-computed projects — `plan.md` §4.4.
 *
 * Each fixture carries a `proves` field explaining the arithmetic in prose, so a
 * reader can check the maths without reading the engine. If a fixture and the
 * engine disagree, BOTH are worth re-reading: the fixture is a claim about what
 * a scheduler would expect, and it is not automatically right either.
 */
test("hand-computed fixtures", async (t) => {
  const fixtures = allFixtures();
  assert.ok(fixtures.length > 0, "no fixtures found — the loader is pointed at the wrong place");

  for (const f of fixtures) {
    await t.test(`${f.name} — ${f.proves.split(".")[0]}`, () => {
      const r = schedule(f.input as ScheduleInput);
      assert.deepEqual(r.cycles, [], "fixture should schedule cleanly");
      if (f.expect.projectFinish) assert.equal(r.projectFinish, f.expect.projectFinish);
      for (const row of f.expect.rows) {
        const got = r.tasks.get(row.id);
        assert.ok(got, `${f.name}: no result for row ${row.id}`);
        for (const key of ["start", "finish", "totalFloat", "freeFloat", "critical"] as const) {
          if (row[key] !== undefined) {
            assert.equal(got[key], row[key], `${f.name}/${row.id}.${key}`);
          }
        }
      }
    });
  }
});
