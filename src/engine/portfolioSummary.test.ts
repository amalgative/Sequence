import { test } from "node:test";
import assert from "node:assert/strict";
import { createRow, createScheduleSheet, demoSheet } from "../model/factory";
import { findSystemColumn } from "../model/column";
import { scheduleSheet } from "./bridge";
import { computePortfolioSummary } from "./portfolioSummary";

test("computePortfolioSummary aggregates metrics and date spans across multiple sheets", () => {
  const s1 = demoSheet();
  const s1Derived = scheduleSheet(s1);

  const s2Base = createScheduleSheet("Phase 2 — Fit-out");
  const dur2 = findSystemColumn(s2Base.columns, "duration")!;
  const start2 = findSystemColumn(s2Base.columns, "start")!;
  const pct2 = findSystemColumn(s2Base.columns, "percentCompleteDuration")!;
  const r2 = createRow({
    [s2Base.columns[0]!.id]: "Lobby finishes",
    [start2.id]: "2026-06-01",
    [dur2.id]: "5d",
    [pct2.id]: 0,
  });
  const s2 = { ...s2Base, rows: [r2] };

  const summary = computePortfolioSummary([s1, s2], String(s1.id), s1Derived, "2099-01-01");
  assert.equal(summary.sheetCount, 2);
  assert.equal(summary.sheets.length, 2);
  assert.ok(summary.scheduledTasks > 2);
  assert.ok(summary.milestones >= 1);
  assert.ok(summary.overdueTasks >= 1);
  assert.ok(summary.earliestStart !== null && summary.latestFinish !== null);
  assert.ok(summary.earliestStart <= summary.latestFinish);
});
