import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * `ordersBetween` TERMINATES — run in a child, because a synchronous loop that never ends cannot
 * be stopped by `--test-timeout` from inside the same process.
 *
 * ⚠ Found by the mutation sweep of 2026-10-06: `if (lo >= hi) continue;` as `lo > hi` turns every
 * empty half-range into a job that writes one past its end and queues itself again, forever. The
 * in-process tests could not name that as a failure — the suite simply never finished, which reads
 * as an indeterminate run rather than a kill. This file is the named failure.
 * The child pattern is `rowGeometryTermination.test.ts`'s.
 */

/** Generous next to a few hundred midpoints, decisive against an infinite loop. */
const CHILD_BUDGET_MS = 20_000;

function ordersInChild(before: string | null, after: string | null, count: number): { timedOut: boolean; status: number | null; out: string } {
  const src = pathToFileURL(resolve(process.cwd(), "src/model/order.ts")).href;
  // ⛔ Under `node_modules/`, never `tmpdir()` and never the repo root — `fixtureIsolation.test.ts`.
  const dir = mkdtempSync(join(resolve(process.cwd(), "node_modules"), ".order-termination-"));
  try {
    const driver = join(dir, "driver.ts");
    writeFileSync(
      driver,
      `import { ordersBetween } from ${JSON.stringify(src)};\n` +
        `process.stdout.write(JSON.stringify(ordersBetween(${JSON.stringify(before)}, ${JSON.stringify(after)}, ${count})));\n`,
    );
    const r = spawnSync("node", ["--import", "tsx", driver], {
      encoding: "utf8",
      timeout: CHILD_BUDGET_MS,
      maxBuffer: 1e8,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT" || r.signal !== null;
    return { timedOut, status: r.status, out: (r.stdout ?? "").trim() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("⛔⛔ ordersBetween TERMINATES and returns exactly `count` keys, in order", () => {
  for (const [before, after, count] of [
    [null, null, 1],
    [null, null, 5],
    ["c", "x", 3],
  ] as const) {
    const { timedOut, status, out } = ordersInChild(before, after, count);
    assert.equal(timedOut, false, `ordersBetween(${before}, ${after}, ${count}) did not return within ${CHILD_BUDGET_MS}ms`);
    assert.equal(status, 0, `the child exited ${status}`);
    const keys = JSON.parse(out) as string[];
    assert.equal(keys.length, count, `exactly ${count} keys, not one written past the end`);
    for (let i = 1; i < keys.length; i++) assert.ok(keys[i - 1]! < keys[i]!, `${keys[i - 1]} sorts before ${keys[i]}`);
    if (before !== null) assert.ok(before < keys[0]!);
    if (after !== null) assert.ok(keys[keys.length - 1]! < after);
  }
});
