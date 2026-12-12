/**
 * A deterministic LARGE programme — the input every performance budget is measured against.
 *
 * ⚠⚠ **Deterministic by construction, not by seed alone.** Ids are counters (`row_p000001`), the
 * PRNG is a fixed mulberry32, and nothing reads the clock. Two calls with the same options return
 * byte-identical sheets, so a budget that moves is the CODE moving, never the fixture.
 *
 * ⚠ **Shaped like a real programme rather than a chain**, because a chain is the one shape every
 * engine is fast on. What it carries, and why:
 *   - WBS **3–4 deep** — phase ▸ area ▸ package ▸ task, with a share of packages flattened so tasks
 *     sit at depth 2 as well. Summary rollups and `wbsCodes` walk this.
 *   - **~1.5 links per leaf**, mixed FS / SS / FF with leads and lags. Every link points from an
 *     EARLIER leaf, so the graph is acyclic and the engine schedules rather than reporting a cycle.
 *     About a third of links cross packages, which is what makes fan-in and fan-out real.
 *   - **Constraints** (SNET / FNLT) and **deadlines** on a few percent of rows.
 *   - **Three calendars** — the project's 5-day with a shutdown, a 6-day and a 7-day — on ~15%.
 *   - **Progress**: a data date, with the earliest ~15% of leaves complete or in progress.
 *   - A **baseline** covering every row, so the variance columns have something to compute.
 *   - A few **resources** with day rates, assigned to ~30% of leaves, and costing on.
 *   - **Conditional-format rules** that read DERIVED values (float, critical) as well as cells.
 *
 * Lives under `test/` and not `src/`: it is a fixture BUILDER, not product code, and
 * `architecture.test.ts` walks every non-test module under `src/` as a layer.
 */

import { createScheduleSheet } from "../../src/model/factory";
import { initialOrders } from "../../src/model/order";
import type { Column, Row, Sheet } from "../../src/model";
import type { Resource } from "../../src/model/resource";
import type { FormatRule } from "../../src/model/formatting";
import type { Baseline } from "../../src/model/baseline";
import type { ProjectCalendar } from "../../src/model/scheduleSettings";
import type { Assignment } from "../../src/model/assignment";

export interface LargeScheduleOptions {
  /** Total rows, summaries included. Hit exactly. */
  rows: number;
  /** PRNG seed. The default is what the budgets were measured on. */
  seed?: number;
}

export interface LargeSchedule {
  sheet: Sheet;
  /** The resource pool the assignments name — it lives in a store, not on the sheet. */
  pool: Resource[];
  /** Every leaf (non-summary) row id, in sheet order. */
  leafIds: string[];
  /** Column ids by system name, plus `name`, `budget` and `trade`. */
  col: Record<string, string>;
}

/** mulberry32 — small, fast and the same on every engine. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n: number, w = 6) => String(n).padStart(w, "0");
const DAY_MS = 86_400_000;
const isoPlus = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const PROJECT_START = "2026-01-05";
const DATA_DATE = "2026-04-06";
const TRADES = ["Civils", "Structure", "MEP", "Envelope", "Fit-out", "Commissioning"];

export function largeSchedule(opts: LargeScheduleOptions): LargeSchedule {
  const rand = prng(opts.seed ?? 0x5eed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const between = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

  // ── columns: the shipped schedule set, with deterministic ids ────────────────────────────────
  const base = createScheduleSheet("Large programme");
  let colN = 0;
  const columns: Column[] = base.columns.map((c) => ({ ...c, id: `col_p${pad(++colN, 4)}` as Column["id"] }));
  const budget: Column = { ...columns[0]!, id: `col_p${pad(++colN, 4)}` as Column["id"], name: "Budget", type: "currency", width: 100 };
  const trade: Column = { ...columns[0]!, id: `col_p${pad(++colN, 4)}` as Column["id"], name: "Trade", type: "text", width: 120 };
  columns.push(budget, trade);
  const col: Record<string, string> = { name: columns[0]!.id, budget: budget.id, trade: trade.id };
  for (const c of columns) if (c.system) col[c.system] = c.id;

  // ── hierarchy: phase ▸ area ▸ package ▸ task, built depth-first until `rows` is reached ──────
  type Draft = {
    id: string;
    parentId: string | null;
    cells: Record<string, unknown>;
    leaf: boolean;
    /** Where a leaf sits — its logic is drawn from these. */
    phase: number;
    area: string;
    pkg: string;
  };
  const drafts: Draft[] = [];
  let rowN = 0;
  const add = (parentId: string | null, name: string, leaf: boolean, phase: number, area: string, pkg: string): Draft => {
    const d: Draft = { id: `row_p${pad(++rowN)}`, parentId, cells: { [col.name!]: name }, leaf, phase, area, pkg };
    drafts.push(d);
    return d;
  };
  const full = () => drafts.length >= opts.rows;
  let phaseN = 0;
  outer: while (!full()) {
    const phase = add(null, `Phase ${++phaseN}`, false, phaseN, "", "");
    const areas = between(3, 6);
    for (let a = 1; a <= areas; a++) {
      if (full()) break outer;
      const area = add(phase.id, `Phase ${phaseN} · Area ${a}`, false, phaseN, "", "");
      const packages = between(4, 8);
      for (let p = 1; p <= packages; p++) {
        if (full()) break outer;
        // ⚠ One package in five is FLATTENED — its tasks sit directly under the area, so the
        // outline mixes depth-3 and depth-4 leaves as real programmes do.
        const flat = rand() < 0.2;
        const parent = flat ? area : add(area.id, `Phase ${phaseN} · Area ${a} · Package ${p}`, false, phaseN, area.id, "");
        const pkg = `${area.id}/${p}`;
        const tasks = between(6, 14);
        for (let t = 1; t <= tasks; t++) {
          if (full()) break outer;
          add(parent.id, `${pick(TRADES)} task ${phaseN}.${a}.${p}.${t}`, true, phaseN, area.id, pkg);
        }
      }
    }
  }
  // ⚠ A summary cut off with no children by the row cap is a leaf in fact — role is emergent.
  const hasChild = new Set(drafts.map((d) => d.parentId).filter((p): p is string => p !== null));
  for (const d of drafts) d.leaf = !hasChild.has(d.id);

  // ── leaves: duration, logic, constraints, calendars, progress, money ─────────────────────────
  /**
   * ⚠⚠ **The logic is shaped so the programme runs ~4–5 years at 10,000 rows, not decades.** A first
   * draft linked every leaf to recent work wherever it sat, which chained the whole sheet into one
   * thirty-five-year sequence: every summary then spanned years, and the engine's per-summary work
   * (its non-working-day list) was measured on a programme nobody builds. Here, as on a real job:
   *   - tasks in a package chain (mostly FS, some SS/FF, a few lags);
   *   - packages in an area follow one another as overlapping TRADES (SS + lag, sometimes FS);
   *   - areas in a phase start STAGGERED off the phase's first package (SS + lag);
   *   - each phase starts a month or two into the one before (SS + lag);
   *   - extra links stay inside the AREA, to earlier work, with every type and a few leads.
   * Every link points from an EARLIER leaf, so the network is acyclic by construction.
   */
  const leaves = drafts.filter((d) => d.leaf);
  const durations = new Map<string, number>();
  const firstOfPkg = new Map<string, Draft>();
  const lastOfPkg = new Map<string, Draft>();
  const pkgsOfArea = new Map<string, string[]>();
  const areaLeaves = new Map<string, number[]>();
  const firstOfPhase = new Map<number, Draft>();
  // Nominal calendar-day offsets, for constraint dates, progress and the baseline.
  const nominal = (d: Draft) => (d.phase - 1) * 45;
  const PHASE_SPAN = 420;

  for (let i = 0; i < leaves.length; i++) {
    const d = leaves[i]!;
    const milestone = rand() < 0.04;
    const days = milestone ? 0 : between(1, 15);
    durations.set(d.id, days);
    d.cells[col.duration!] = rand() < 0.03 && !milestone ? `${days}ed` : `${days}d`;
    d.cells[col.trade!] = String(d.cells[col.name!]).split(" ")[0]!;
    if (!milestone) d.cells[col.budget!] = between(5, 400) * 100;

    const links: string[] = [];
    const used = new Set<string>();
    const link = (from: Draft | undefined, type: string, lag: number) => {
      if (!from || used.has(from.id) || from.id === d.id) return;
      used.add(from.id);
      links.push(`${from.id}:${type}:${lag}`);
    };
    const prev = leaves[i - 1];
    if (prev && prev.pkg === d.pkg) {
      // The chain within a package.
      if (rand() < 0.95) {
        const r = rand();
        link(prev, r < 0.75 ? "FS" : r < 0.9 ? "SS" : "FF", r < 0.85 ? 0 : between(1, 3));
      }
    } else {
      // The first task of a package: hang it off the trade before it, the area, or the phase.
      const pkgs = pkgsOfArea.get(d.area) ?? [];
      const before = pkgs.length ? lastOfPkg.get(pkgs[pkgs.length - 1]!) : undefined;
      const beforeFirst = pkgs.length ? firstOfPkg.get(pkgs[pkgs.length - 1]!) : undefined;
      if (before && beforeFirst) {
        if (rand() < 0.7) link(beforeFirst, "SS", between(5, 15));
        else link(before, "FS", 0);
      } else if (firstOfPhase.has(d.phase)) {
        link(firstOfPhase.get(d.phase), "SS", between(5, 20));
      } else if (firstOfPhase.has(d.phase - 1)) {
        link(firstOfPhase.get(d.phase - 1), "SS", between(20, 40));
      }
    }
    // Extra links inside the AREA, to earlier work — fan-in and fan-out across trades.
    const mates = areaLeaves.get(d.area) ?? [];
    let extra = rand() < 0.5 ? 1 : 0;
    if (rand() < 0.08) extra++;
    for (let k = 0; k < extra && mates.length > 0; k++) {
      const from = leaves[mates[Math.max(0, mates.length - 1 - Math.floor(rand() * 30))]!]!;
      const r = rand();
      const type = r < 0.55 ? "FS" : r < 0.8 ? "SS" : "FF";
      const lr = rand();
      const lag = lr < 0.7 ? 0 : lr < 0.9 ? between(1, 5) : -between(1, 2);
      link(from, type, lag);
    }
    if (links.length) d.cells[col.predecessors!] = links;

    if (!firstOfPkg.has(d.pkg)) {
      firstOfPkg.set(d.pkg, d);
      pkgsOfArea.set(d.area, [...(pkgsOfArea.get(d.area) ?? []), d.pkg]);
    }
    lastOfPkg.set(d.pkg, d);
    if (!firstOfPhase.has(d.phase)) firstOfPhase.set(d.phase, d);
    if (!areaLeaves.has(d.area)) areaLeaves.set(d.area, mates);
    mates.push(i);

    const c = rand();
    if (c < 0.03) {
      d.cells[col.constraint!] = "startNoEarlierThan";
      d.cells[col.constraintDate!] = isoPlus(PROJECT_START, nominal(d) + between(20, 250));
    } else if (c < 0.045) {
      d.cells[col.constraint!] = "finishNoLaterThan";
      d.cells[col.constraintDate!] = isoPlus(PROJECT_START, nominal(d) + between(400, 900));
    }
    if (rand() < 0.03) d.cells[col.deadline!] = isoPlus(PROJECT_START, nominal(d) + between(100, 500));
    const cal = rand();
    if (cal < 0.1) d.cells[col.calendar!] = "cal_six";
    else if (cal < 0.15) d.cells[col.calendar!] = "cal_seven";
  }

  // Progress: in the first two phases, each area's opening run of tasks is done or under way by
  // the data date — dated back-to-back from the area's start, so no actual lies past the data date.
  const dataDay = Date.parse(`${DATA_DATE}T00:00:00Z`) / DAY_MS;
  const startDay = Date.parse(`${PROJECT_START}T00:00:00Z`) / DAY_MS;
  let areaNo = 0;
  for (const idxs of areaLeaves.values()) {
    const first = leaves[idxs[0]!]!;
    if (first.phase > 2) continue;
    let cursor = nominal(first) + (areaNo++ % 6) * 7;
    for (const i of idxs) {
      const d = leaves[i]!;
      const span = Math.ceil(((durations.get(d.id) ?? 1) * 7) / 5);
      if (startDay + cursor >= dataDay) break;
      d.cells[col.actualStart!] = isoPlus(PROJECT_START, cursor);
      if (startDay + cursor + span < dataDay) {
        d.cells[col.actualFinish!] = isoPlus(PROJECT_START, cursor + span);
        d.cells[col.percentCompleteDuration!] = 1;
      } else {
        d.cells[col.percentCompleteDuration!] = Math.round(rand() * 80) / 100;
        break;
      }
      cursor += span + 1;
    }
  }

  // ── rows, with the flat initial keys a depth-first list gets ─────────────────────────────────
  const orders = initialOrders(drafts.length);
  const rows: Row[] = drafts.map((d, i) => ({
    id: d.id as Row["id"],
    parentId: d.parentId as Row["parentId"],
    order: orders[i]!,
    cells: d.cells as Row["cells"],
  }));

  // ── resources and assignments ────────────────────────────────────────────────────────────────
  const pool: Resource[] = ["Groundworks gang", "Concrete crew", "Steel erectors", "Electricians", "Plumbers", "Tower crane"].map(
    (name, i) =>
      ({
        id: `res_p${pad(i + 1, 4)}`,
        kind: i === 5 ? "equipment" : "crew",
        name,
        contact: "",
        role: "",
        calendarId: null,
        costCode: "",
        tags: [],
        rates: [{ name: "standard", amount: 400 + i * 150, unit: "day", effectiveFrom: null }],
        capacity: [],
        leadTimeDays: 0,
        unitOfMeasure: "",
        supplier: "",
        external: false,
      }) as unknown as Resource,
  );
  const assignments: Record<string, Assignment[]> = {};
  let asgN = 0;
  for (const d of leaves) {
    if (rand() >= 0.3) continue;
    assignments[d.id] = [
      {
        id: `asg_p${pad(++asgN)}`,
        resourceId: pick(pool).id,
        units: pick([50, 100, 100, 200]),
        unitKind: "percent",
        rateName: "standard",
        driving: true,
        from: null,
        to: null,
      } as unknown as Assignment,
    ];
  }

  // ── calendars ────────────────────────────────────────────────────────────────────────────────
  const shutdown = Array.from({ length: 10 }, (_, k) => ({ date: isoPlus("2026-12-21", k), working: false, note: "Shutdown" }));
  const projectCalendar: ProjectCalendar = {
    id: "cal_project",
    name: "Site 5-day",
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    hoursPerDay: 8,
    exceptions: shutdown,
  };
  const calendars: ProjectCalendar[] = [
    { id: "cal_six", name: "6-day", workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"], hoursPerDay: 8, exceptions: shutdown },
    { id: "cal_seven", name: "7-day", workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"], hoursPerDay: 8 },
  ];

  // ── a baseline: every row, planned a little earlier than it will now run ──────────────────────
  const baselineRows: Baseline["rows"] = {};
  for (let i = 0; i < drafts.length; i++) {
    const d = drafts[i]!;
    const start = isoPlus(PROJECT_START, Math.floor(nominal(d) + rand() * PHASE_SPAN * 0.8));
    const days = durations.get(d.id) ?? 20;
    baselineRows[d.id] = { start, finish: isoPlus(start, days), durationDays: days, cost: (d.cells[col.budget!] as number | undefined) ?? null };
  }
  const baseline: Baseline = { id: "bl_p0001", name: "Contract", takenAt: "2026-01-02T09:00:00.000Z", takenBy: "", rows: baselineRows, partial: false };

  // ── conditional formatting that reads DERIVED values, as §3.5's own example does ─────────────
  const rule = (n: number, name: string, condition: unknown, format: FormatRule["format"], columnIds: string[] = []): FormatRule =>
    ({ id: `rul_p${pad(n, 4)}`, name, enabled: true, columnIds, condition, format }) as unknown as FormatRule;
  const formatRules: FormatRule[] = [
    rule(1, "Critical", { combinator: "and", conditions: [{ columnId: col.critical!, op: "equals", value: "true" }] }, { textColor: "#b00020", barFill: undefined }),
    rule(2, "Near-critical", {
      combinator: "and",
      conditions: [
        { columnId: col.totalFloat!, op: "lessThan", value: 5 },
        { columnId: col.critical!, op: "equals", value: "false" },
      ],
    }, { background: "#fff3cd" }),
    rule(3, "Late against baseline", { combinator: "and", conditions: [{ columnId: col.finishVariance!, op: "greaterThan", value: 10 }] }, { bold: true }, [col.finish!]),
    rule(4, "MEP", { combinator: "or", conditions: [{ columnId: col.trade!, op: "equals", value: "MEP" }, { columnId: col.trade!, op: "contains", value: "Commission" }] }, { italic: true }),
  ];
  for (const r of formatRules) if (r.format.barFill === undefined) delete r.format.barFill;

  const sheet: Sheet = {
    ...base,
    id: "sht_p000001" as Sheet["id"],
    columns,
    rows,
    schedule: {
      ...base.schedule,
      projectStart: PROJECT_START,
      dataDate: DATA_DATE,
      projectCalendar,
      calendars,
      primaryBaselineId: baseline.id,
    },
    baselines: [baseline],
    formatRules,
    resourcingEnabled: true,
    costingEnabled: true,
    assignments,
  };
  return { sheet, pool, leafIds: leaves.map((d) => d.id), col };
}
