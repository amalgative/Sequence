import { test } from "node:test";
import assert from "node:assert/strict";
import { baselineCellValue, captureBaseline, coverage, varianceFor, type Baseline } from "./baseline";

const AT = "2026-03-14T09:00:00.000Z";

const baseline = (rows: Record<string, [string, string, number]>, partial = false): Baseline =>
  captureBaseline({
    id: "bsl_1",
    name: "Rev C — approved 2026-03-14",
    takenAt: AT,
    takenBy: "morgan",
    partial,
    rows: Object.fromEntries(
      Object.entries(rows).map(([k, [start, finish, durationDays]]) => [
        k,
        { start, finish, durationDays },
      ]),
    ),
  });

test("a baseline is named, timestamped and attributed", () => {
  // "Baseline" tells you nothing six months on; "Rev C — approved 2026-03-14"
  // does, and a claim is argued against a specific one.
  const b = baseline({ a: ["2026-03-02", "2026-03-06", 5] });
  assert.match(b.name, /Rev C/);
  assert.equal(b.takenAt, AT);
  assert.equal(b.takenBy, "morgan");
});

test("positive variance is LATE, in calendar days", () => {
  // spec.md Conventions, stated once and applied everywhere. Calendar days
  // deliberately: "three days late" meaning three WORKING days is a distinction
  // that starts arguments rather than settling them.
  const b = baseline({ a: ["2026-03-02", "2026-03-06", 5] });
  const late = varianceFor(b, "a", { start: "2026-03-04", finish: "2026-03-10", durationDays: 5 });
  assert.equal(late.status, "late");
  assert.equal(late.finishDays, 4);
  assert.equal(late.startDays, 2);
});

test("early is negative, on plan is zero", () => {
  const b = baseline({ a: ["2026-03-02", "2026-03-06", 5] });
  assert.equal(
    varianceFor(b, "a", { start: "2026-03-02", finish: "2026-03-04", durationDays: 3 }).status,
    "early",
  );
  assert.equal(
    varianceFor(b, "a", { start: "2026-03-02", finish: "2026-03-06", durationDays: 5 }).status,
    "onPlan",
  );
});

test("a row outside the baseline is UNBASELINED, not zero variance", () => {
  // The distinction §5.1 insists on: zero variance means "on plan", no baseline
  // means "we never said". Conflating them makes a programme report itself
  // healthy for work nobody ever planned.
  const b = baseline({ a: ["2026-03-02", "2026-03-06", 5] }, true);
  const v = varianceFor(b, "b", { start: "2026-03-02", finish: "2026-03-06", durationDays: 5 });
  assert.equal(v.status, "unbaselined");
  assert.equal(v.finishDays, null, "not 0 — there is nothing to compare against");
  assert.equal(v.baseline, null);
});

test("no baseline at all reports unbaselined rather than throwing", () => {
  const v = varianceFor(undefined, "a", { start: "2026-03-02", finish: "2026-03-06", durationDays: 5 });
  assert.equal(v.status, "unbaselined");
});

test("coverage reports what a partial baseline actually missed", () => {
  const b = baseline({ a: ["2026-03-02", "2026-03-06", 5] }, true);
  const c = coverage(b, ["a", "b", "c"]);
  assert.equal(c.covered, 1);
  assert.equal(c.total, 3);
  assert.deepEqual(c.missing, ["b", "c"]);
});

test("a captured baseline is a plain immutable record — no live references", () => {
  // It must not hold anything that could change underneath it. Round-tripping
  // through JSON is the cheapest proof that it is pure data.
  const b = baseline({ a: ["2026-03-02", "2026-03-06", 5] });
  assert.deepEqual(JSON.parse(JSON.stringify(b)), b);
});

// ── §5.1's Baseline Cost, added 2026-08-12 ───────────────────────────────────

test("⚠⚠ an uncosted baseline captures null, and null is NOT zero", () => {
  // The distinction §8.5's PV turns on. A stored 0 would make every later cost
  // read as a variance of the entire budget, rather than as "we never said what
  // this was meant to cost" — §5.1's own rule about dates, applied to money.
  const b = captureBaseline({
    id: "bsl_1",
    name: "Rev A",
    takenAt: "2026-01-01T00:00:00Z",
    partial: false,
    rows: { a: { start: "2026-01-05", finish: "2026-01-09", durationDays: 5 } },
  });
  assert.equal(b.rows.a.cost, null, "an unsupplied cost defaulted to something other than null");
});

test("a captured cost survives the round trip", () => {
  const b = captureBaseline({
    id: "bsl_1",
    name: "Rev A",
    takenAt: "2026-01-01T00:00:00Z",
    partial: false,
    rows: { a: { start: "2026-01-05", finish: "2026-01-09", durationDays: 5, cost: 1750 } },
  });
  assert.equal(b.rows.a.cost, 1750);
  assert.equal(baselineCellValue("baselineCost", "a", { start: "2026-01-05", finish: "2026-01-09" }, b), 1750);
});

test("⚠⚠ the cost variance is BLANK unless both figures exist", () => {
  // An uncosted baseline against a costed row is not a variance of the whole
  // amount, and a costed baseline against an uncosted row is not a saving. Each
  // would report the budget as the number — the most alarming wrong answer
  // available on a cost report.
  const current = { start: "2026-01-05", finish: "2026-01-09" };
  const uncosted = captureBaseline({
    id: "bsl_1", name: "A", takenAt: "t", partial: false,
    rows: { a: { start: "2026-01-05", finish: "2026-01-09", durationDays: 5 } },
  });
  assert.equal(baselineCellValue("costVariance", "a", current, uncosted, 1750), null);

  const costed = captureBaseline({
    id: "bsl_2", name: "B", takenAt: "t", partial: false,
    rows: { a: { start: "2026-01-05", finish: "2026-01-09", durationDays: 5, cost: 1500 } },
  });
  assert.equal(baselineCellValue("costVariance", "a", current, costed, null), null);
  assert.equal(baselineCellValue("costVariance", "a", current, costed, undefined), null);

  // ⚠ The control: with BOTH, it computes — and positive is over, per §8.4.
  assert.equal(baselineCellValue("costVariance", "a", current, costed, 1750), 250);
  assert.equal(baselineCellValue("costVariance", "a", current, costed, 1200), -300);
});

test("⚠⚠ activeBaseline is the ONE answer to 'which baseline' — eighteen sites asked it themselves", async () => {
  /**
   * §5.1's primary. Before 2026-08-22 the CSV and XLSX exporters, `earnedValue`,
   * `bridge`, five actions, the Gantt twice, the row detail panel twice, the
   * quality panel, the notifications store, the output preview, `ScheduleView`
   * and the grid each hand-resolved it. **They all agreed** — checked expression
   * by expression before collapsing, because a silent disagreement would have
   * meant the export showing one baseline's variances while the screen showed
   * another's.
   *
   * ⚠ The reason to have one is §5.1's UNBUILT half: "any other baseline can be
   * compared against on demand without changing the primary" cannot be built
   * while eighteen call sites each decide for themselves.
   */
  const { activeBaseline } = await import("./baseline");
  const b = { id: "baseline_1", name: "Rev C" };
  const other = { id: "baseline_2", name: "Rev D" };

  assert.equal(activeBaseline({ baselines: [b, other] }), undefined, "no schedule means no primary");
  assert.equal(activeBaseline({ schedule: null, baselines: [b] }), undefined);
  assert.equal(activeBaseline({ schedule: { primaryBaselineId: null }, baselines: [b] }), undefined);
  assert.equal(
    activeBaseline({ schedule: { primaryBaselineId: "baseline_2" }, baselines: [b, other] }),
    other,
    "it returned the wrong baseline",
  );
  // ⚠ A named id that is not in the list — a baseline deleted while still
  // designated. `undefined`, never a wrong one.
  assert.equal(
    activeBaseline({ schedule: { primaryBaselineId: "baseline_gone" }, baselines: [b] }),
    undefined,
    "a dangling primaryBaselineId resolved to something",
  );
});

test("⚠⚠ nothing hand-resolves the primary baseline a nineteenth time", async () => {
  /**
   * ⚠ The collapse only holds if the next author finds the helper instead of
   * retyping the expression — which is precisely what happened with §3.4's
   * `isFiltering`, where the session that FIXED the duplication added a third
   * copy an hour later.
   *
   * ⚠ `baseline.ts` itself is exempt: it is the one definition.
   */
  const { readFileSync, readdirSync, statSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  // ⚠ `fileURLToPath`, never `.pathname` — this repo's path contains a SPACE.
  const src = join(dirname(fileURLToPath(import.meta.url)), "..");

  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir)) {
      const full = join(dir, e);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(e) && !/\.test\.tsx?$/.test(e)) files.push(full);
    }
  };
  walk(src);
  assert.ok(files.length > 100, `only ${files.length} files walked — the walk is not reading the tree`);

  const offenders = files.filter((f) => {
    if (f.endsWith(join("model", "baseline.ts"))) return false;
    const text = readFileSync(f, "utf8");
    // The distinctive shape: a find() over baselines keyed on primaryBaselineId.
    return /find\(\s*\([^)]*\)\s*=>[^;]*primaryBaselineId/.test(text);
  });
  assert.deepEqual(
    offenders.map((f) => f.slice(src.length + 1)),
    [],
    "the primary baseline is resolved by hand again — call `activeBaseline` from model/baseline.ts",
  );
});
