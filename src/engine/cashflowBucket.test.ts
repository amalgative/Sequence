import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * §8.7's bucketing of a daily cost spread into periods — its own FILE, on purpose.
 *
 * ⛔ The 0.6.2 mutation sweep found two one-character changes to `bucket`'s binary search
 * (`while (lo <= hi)`, `hi = mid`) that spin forever. `cashflow.test.ts` calls it in-process, so
 * under either mutant that whole file hangs until the runner kills it — a file-level timeout that
 * NAMES NO TEST, which the sweep rightly refuses to count as a kill. This file runs the search in a
 * CHILD with a deadline, and only here, so the hang is reported by name.
 */

test("⛔ bucketing a spread FINISHES, and puts each day in the last period that starts on or before it", () => {
  // ⚠ Run in a CHILD with a deadline. `while (lo <= hi)` and `hi = mid` both turn the search into an
  //   infinite loop; in this process that would hang the file and no assertion would ever report it.
  const here = dirname(fileURLToPath(import.meta.url));
  const code =
    `const { bucket } = await import(${JSON.stringify(pathToFileURL(join(here, "cashflow.ts")).href)});` +
    // Periods starting on days 0, 7 and 14; a day before the first belongs to the first.
    "const days = new Map([[-2, 1], [0, 2], [6, 4], [7, 8], [13, 16], [14, 32], [40, 64]]);" +
    "console.log(JSON.stringify([bucket({ days }, [0, 7, 14]), bucket({ days }, [0])]));";
  // ⚠ The deadline sits well inside the runner's own 60 s `--test-timeout`: past that, the runner kills this file
  //   and reports it by FILE name only, which is the silence this file exists to avoid.
  const r = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { encoding: "utf8", timeout: 30_000 });
  assert.equal(r.error?.message ?? null, null, "the bucket search did not finish");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [[1 + 2 + 4, 8 + 16, 32 + 64], [127]]);
});
