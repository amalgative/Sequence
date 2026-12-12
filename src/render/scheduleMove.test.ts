import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyMove,
  limitText,
  logicEarliest,
  moveNoticeText,
  moveWrites,
  proposeMove,
} from "./scheduleMove";
import { fromDayIndex } from "../model/dates";
import { scheduleSheet } from "../engine/bridge";
import { createRow, createScheduleSheet } from "../model/factory";
import { findSystemColumn, type Sheet } from "../model";
import { useSettingsStore } from "../state/settingsStore";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { writeSetting } from "../model/settingsTree";

function programme(): { sheet: Sheet; ids: string[] } {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const dur = findSystemColumn(base.columns, "duration")!.id;

  const parent = createRow({ [name]: "Phase" });
  const a = createRow({ [name]: "Excavate", [dur]: "5d" }, parent.id);
  return {
    sheet: { ...base, rows: [parent, a] },
    ids: [parent.id, a.id],
  };
}

const here = dirname(fileURLToPath(import.meta.url));

const col = (sheet: Sheet, k: string) => findSystemColumn(sheet.columns, k as never)!.id;

/**
 * Records batches instead of performing them.
 *
 * ⚠ `batches` is what the one-undo-step rule is actually about: two writes in
 * ONE batch is one undo press, two batches is two. Counting writes alone would
 * not tell the two apart.
 */
function recorder() {
  const writes: { rowId: string; columnId: string; value: string }[] = [];
  const batches: number[] = [];
  return {
    writes,
    batches,
    setCells: (ws: { rowId: string; columnId: string; value: string }[]) => {
      batches.push(ws.length);
      writes.push(...ws);
    },
  };
}

test("dragging an AUTO row proposes a constraint, never a start (§4.5)", () => {
  // The decision the whole module exists for. On an auto row the engine owns the
  // dates, so a drag that wrote Start would be overwritten by the next
  // recalculation — it would look like the drag silently failed.
  const { sheet, ids } = programme();
  const result = scheduleSheet(sheet)!;
  const p = proposeMove(sheet, result, ids[1], 3);

  assert.equal(p.kind, "constraint");
  if (p.kind !== "constraint") return;
  assert.equal(p.constraintColumnId, col(sheet, "constraint"));
  assert.equal(p.dateColumnId, col(sheet, "constraintDate"));
});

test("dragging a MANUAL row writes its start directly", () => {
  const { sheet, ids } = programme();
  const withManual: Sheet = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === ids[1] ? { ...r, cells: { ...r.cells, [col(sheet, "scheduling")]: "manual" } } : r,
    ),
  };
  const result = scheduleSheet(withManual)!;
  const p = proposeMove(withManual, result, ids[1], 3);

  assert.equal(p.kind, "manual");
  if (p.kind !== "manual") return;
  assert.equal(p.columnId, col(sheet, "start"));
});

test("the new date is the row's start moved by the drag, in CALENDAR days", () => {
  // ⚠ Calendar days, deliberately: a drag is a gesture across a timeline, and the
  // day under the pointer is the day the user means. The engine then re-forecasts
  // from that constraint on the row's own working calendar.
  const { sheet, ids } = programme();
  const result = scheduleSheet(sheet)!;
  const start = result.tasks.get(ids[1])!.start;
  const p = proposeMove(sheet, result, ids[1], 3);

  assert.equal(p.kind, "constraint");
  if (p.kind !== "constraint") return;
  const expected = new Date(`${start}T00:00:00Z`);
  expected.setUTCDate(expected.getUTCDate() + 3);
  assert.equal(p.date, expected.toISOString().slice(0, 10));
});

test("a SUMMARY refuses to move — its dates are its children's (§4.8)", () => {
  const { sheet, ids } = programme();
  const result = scheduleSheet(sheet)!;
  const p = proposeMove(sheet, result, ids[0], 3);
  assert.equal(p.kind, "noop");
  if (p.kind !== "noop") return;
  assert.match(p.reason, /children/);
});

test("a zero-day drag does nothing", () => {
  const { sheet, ids } = programme();
  const result = scheduleSheet(sheet)!;
  assert.equal(proposeMove(sheet, result, ids[1], 0).kind, "noop");
});

/**
 * ⛔⛔ A drag must never stop to ask (2026-10-03). Installs a `window.confirm` (and `alert`,
 * `prompt`) that RECORDS a call, runs `fn`, and restores whatever was there. A node test has no
 * `window`, so without this trap a reintroduced `window.confirm(...)` would throw a ReferenceError
 * that a caller's try/catch could swallow — the trap makes the call itself the failure.
 */
function trapDialogs<T>(fn: () => T): { value: T; asked: string[] } {
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  const had = Object.prototype.hasOwnProperty.call(g, "window");
  const before = g.window;
  const asked: string[] = [];
  const trap = (kind: string) => (m?: unknown) => {
    asked.push(`${kind}: ${String(m)}`);
    return true;
  };
  g.window = { ...(before ?? {}), confirm: trap("confirm"), alert: trap("alert"), prompt: trap("prompt") };
  try {
    return { value: fn(), asked };
  } finally {
    if (had) g.window = before;
    else delete g.window;
  }
}

test("⛔⛔ a drag writes AT ONCE — no confirm, one batch (2026-10-03)", () => {
  const { sheet, ids } = programme();
  const result = scheduleSheet(sheet)!;
  const r = recorder();
  const { value, asked } = trapDialogs(() => applyMove(proposeMove(sheet, result, ids[1], 3), { setCells: r.setCells }));
  assert.equal(value, true);
  assert.deepEqual(asked, [], "a dialog was raised — the ruling is a notice after, never a question before");
  assert.deepEqual(r.batches, [2], "the constraint and its date, in exactly one batch");
});

test("⛔ the move module carries no dialog call at all — the source, not only the behaviour", () => {
  // ⚠ The behavioural trap above only sees the paths a test drives. A `confirm(` reintroduced on a
  // branch no test reaches would pass it, so the three files that own a drag are read too.
  for (const f of ["scheduleMove.ts", "gantt/Gantt.tsx", "gantt/dragPreview.ts", "calendar/CalendarView.tsx"]) {
    const src = readFileSync(join(here, f), "utf8")
      .split("\n")
      .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
      .join("\n");
    assert.doesNotMatch(src, /\b(window\.)?confirm\s*\(/, `${f} calls confirm()`);
  }
});

test("a MANUAL row writes its start — one cell, no constraint", () => {
  const { sheet, ids } = programme();
  const withManual: Sheet = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === ids[1] ? { ...r, cells: { ...r.cells, [col(sheet, "scheduling")]: "manual" } } : r,
    ),
  };
  const result = scheduleSheet(withManual)!;
  const p = proposeMove(withManual, result, ids[1], 3);
  const r = recorder();
  assert.equal(applyMove(p, { setCells: r.setCells }), true);
  assert.equal(r.writes.length, 1);
  assert.equal(r.writes[0]!.columnId, col(sheet, "start"));
});

test("a noop writes no batch at all", () => {
  const { sheet, ids } = programme();
  const result = scheduleSheet(sheet)!;
  const r = recorder();
  assert.equal(applyMove(proposeMove(sheet, result, ids[0], 3), { setCells: r.setCells }), false, "a summary");
  assert.deepEqual(r.batches, []);
});

/** Excavate (5d) → Blinding (2d), FS — the worked example's first link. */
function chain(): { sheet: Sheet; excavate: string; blinding: string } {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const dur = findSystemColumn(base.columns, "duration")!.id;
  const pred = findSystemColumn(base.columns, "predecessors")!.id;
  const excavate = createRow({ [name]: "Excavate", [dur]: "5d" });
  const blinding = createRow({ [name]: "Blinding", [dur]: "2d", [pred]: [`${excavate.id}:FS:0`] });
  return { sheet: { ...base, rows: [excavate, blinding] }, excavate: excavate.id, blinding: blinding.id };
}

test("⚠⚠ the move limit: the earliest start LOGIC permits, and what it is waiting on", () => {
  const { sheet, excavate, blinding } = chain();
  const result = scheduleSheet(sheet)!;
  const lim = logicEarliest(sheet, blinding)!;
  assert.equal(lim.day, result.tasks.get(blinding)!.startDay, "unconstrained, it sits at its logic start");
  assert.equal(lim.cause, "predecessor");
  assert.equal(lim.byRowId, excavate);
  assert.ok(lim.day > result.tasks.get(excavate)!.finishDay, "after its predecessor finishes");
});

test("⚠⚠ the limit ignores the row's OWN constraint — an earlier drag's SNET is not logic", () => {
  const { sheet, blinding } = chain();
  const logic = logicEarliest(sheet, blinding)!;
  // Pushed 10 days later by a constraint, as a drag would have left it.
  const pushed: Sheet = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === blinding
        ? { ...r, cells: { ...r.cells, [col(sheet, "constraint")]: "startNoEarlierThan", [col(sheet, "constraintDate")]: fromDayIndex(logic.day + 10) } }
        : r,
    ),
  };
  assert.equal(scheduleSheet(pushed)!.tasks.get(blinding)!.startDay, logic.day + 10, "control: the constraint does push it");
  assert.equal(logicEarliest(pushed, blinding)!.day, logic.day, "the limit is still the logic start, not the constraint");
});

test("⚠⚠ a drag EARLIER than logic allows stops AT the limit — never a dead constraint before it", () => {
  const { sheet, blinding } = chain();
  const logic = logicEarliest(sheet, blinding)!;
  const pushed: Sheet = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === blinding
        ? { ...r, cells: { ...r.cells, [col(sheet, "constraint")]: "startNoEarlierThan", [col(sheet, "constraintDate")]: fromDayIndex(logic.day + 10) } }
        : r,
    ),
  };
  const result = scheduleSheet(pushed)!;
  // Asked for 15 days earlier; only 10 are possible.
  const p = proposeMove(pushed, result, blinding, -15, logicEarliest(pushed, blinding));
  assert.equal(p.kind, "constraint");
  if (p.kind !== "constraint") return;
  assert.equal(p.date, logic.date, "stopped at the earliest date logic permits");
  assert.equal(p.limit?.day, logic.day, "and it says it was stopped");
  // A drag earlier that stays inside the limit is NOT marked as stopped.
  const ok = proposeMove(pushed, result, blinding, -3, logicEarliest(pushed, blinding));
  assert.equal(ok.kind === "constraint" && ok.limit, undefined, "a reachable date carries no limit");
  assert.equal(ok.kind === "constraint" && ok.date, fromDayIndex(logic.day + 7));
  // Exactly TO the limit is reachable too — it is not "stopped", so the notice must not say so.
  const exact = proposeMove(pushed, result, blinding, -10, logicEarliest(pushed, blinding));
  assert.equal(exact.kind === "constraint" && exact.date, logic.date);
  assert.equal(exact.kind === "constraint" && exact.limit, undefined, "landing exactly on the limit is not being stopped");
});

test("⚠ already AT the limit, a drag earlier writes nothing — and still says why", () => {
  const { sheet, excavate, blinding } = chain();
  const result = scheduleSheet(sheet)!;
  const p = proposeMove(sheet, result, blinding, -3, logicEarliest(sheet, blinding));
  assert.equal(p.kind, "noop");
  assert.deepEqual(moveWrites(p, "startNoEarlierThan"), []);
  const text = moveNoticeText(p, (id) => (id === excavate ? "Excavate" : "Blinding"), (d) => d, "startNoEarlierThan");
  assert.equal(text, `Can't start before ${result.tasks.get(blinding)!.start} — waiting on Excavate.`);
});

test("without a limit to hand, an earlier drag is taken as asked — the caller must supply it", () => {
  // ⚠ The control for the two tests above: the clamp comes from `earliest`, not from anywhere else.
  const { sheet, blinding } = chain();
  const result = scheduleSheet(sheet)!;
  const p = proposeMove(sheet, result, blinding, -3);
  assert.equal(p.kind, "constraint");
  assert.equal(p.kind === "constraint" && p.date, fromDayIndex(result.tasks.get(blinding)!.startDay - 3));
});

test("the limit names the data date when nothing else holds the row", () => {
  const { sheet, excavate } = chain();
  const dated: Sheet = { ...sheet, schedule: { ...sheet.schedule, dataDate: "2026-03-02" } };
  const lim = logicEarliest(dated, excavate)!;
  assert.equal(lim.cause, "dataDate");
  assert.match(limitText(lim, () => ""), /data date/);
  const undated = logicEarliest(sheet, excavate)!;
  assert.equal(undated.cause, "projectStart");
  assert.match(limitText(undated, () => ""), /project starts/);
});

/**
 * §18.2.1's Scheduling ▸ Defaults — *"default constraint behaviour"*.
 *
 * ⚠⚠ **THE NOTICE IS ASSERTED ALONGSIDE THE WRITE.** With no prompt any more, the notice is the
 * only place a person learns a constraint was written. A notice that says "Start No Earlier Than"
 * while the write says `mustStartOn` would misreport the act.
 *
 * ⚠ The setting is read INSIDE the module rather than injected through `ApplyMoveDeps`, so the
 * Gantt and the calendar cannot come to different conclusions.
 */
test("⚠ the shipped default is Start No Earlier Than — the behaviour that shipped", () => {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSettingsStore.getState().applyWorkspace({});
  const { sheet, ids } = programme();
  const rec = recorder();
  applyMove(proposeMove(sheet, scheduleSheet(sheet)!, ids[1], 3), rec);
  assert.equal(rec.writes.find((w) => w.columnId === col(sheet, "constraint"))?.value, "startNoEarlierThan");
});

test("⚠⚠ the workspace default changes what a drag WRITES", () => {
  useSettingsStore.getState().setSettings(
    writeSetting(DEFAULT_SETTINGS, "scheduling.dragConstraint", "mustStartOn"),
  );
  const { sheet, ids } = programme();
  const rec = recorder();
  applyMove(proposeMove(sheet, scheduleSheet(sheet)!, ids[1], 3), rec);
  assert.equal(rec.writes.find((w) => w.columnId === col(sheet, "constraint"))?.value, "mustStartOn");
  // ⚠ Still ONE batch — §2.2's one-undo-step rule does not bend for a setting.
  assert.deepEqual(rec.batches, [2]);
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
});

test("⛔⛔ the NOTICE names the constraint that is actually written", () => {
  for (const [value, phrase] of [
    ["startNoEarlierThan", "Start No Earlier Than"],
    ["mustStartOn", "Must Start On"],
  ] as const) {
    useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, "scheduling.dragConstraint", value));
    const { sheet, ids } = programme();
    const rec = recorder();
    const p = proposeMove(sheet, scheduleSheet(sheet)!, ids[1], 3);
    applyMove(p, rec);
    const said = moveNoticeText(p, () => "Excavate");
    assert.ok(said.includes(phrase), `the notice did not say "${phrase}": ${said}`);
    assert.equal(rec.writes.find((w) => w.columnId === col(sheet, "constraint"))?.value, value);
  }
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
});
