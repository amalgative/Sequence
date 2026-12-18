import type { Snapshot } from "../model/snapshot";
import type { ReportResult } from "../model/reportRun";
import type { DashboardData, SCurveData } from "./dashboard";

/**
 * §12.3 — what a snapshot IS once taken, and what two of them say about each other.
 *
 * ⚠ Pure. Snapshots compare by what they FROZE: a report's rows by row id and its values by COLUMN
 * NAME (§12.1's key, and what survives a column being recreated), a dashboard's widgets by widget
 * id. Comparing against today's schedule instead would be re-running the report — the thing a
 * snapshot exists not to do.
 */

/** The next §12.3 number for a source: one past the highest ever used, so a deletion never recycles a number. */
export function nextNumber(snapshots: readonly Snapshot[], sourceId: string): number {
  return 1 + snapshots.filter((s) => s.sourceId === sourceId).reduce((m, s) => Math.max(m, s.number), 0);
}

/** §12.3's own example shape: `Progress Report #14, data date 2026-07-24`. */
export function defaultName(sourceName: string, number: number, dataDate: string | null): string {
  return `${sourceName} #${number}, ${dataDate ? `data date ${dataDate}` : "no data date set"}`;
}

/** The snapshots of one source, newest (highest number) first. */
export function snapshotsOf(snapshots: readonly Snapshot[], sourceId: string): Snapshot[] {
  return snapshots.filter((s) => s.sourceId === sourceId).sort((a, b) => b.number - a.number);
}

// ── comparing ───────────────────────────────────────────────────────────────────────────────

export interface ReportComparison {
  added: { rowId: string; label: string }[];
  removed: { rowId: string; label: string }[];
  changed: { rowId: string; label: string; column: string; from: string; to: string }[];
  /** Columns only one side had, so a "no change" is not mistaken for "not compared". */
  columnsOnlyIn: { earlier: string[]; later: string[] };
  summaries: { what: string; from: string; to: string }[];
}

type OkReport = Extract<ReportResult, { ok: true }>;

function rowsByIdAndName(r: OkReport): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const line of r.lines) {
    if (line.kind !== "row") continue;
    out.set(line.rowId, new Map(r.columns.map((c) => [c.name, line.text[c.id] ?? ""])));
  }
  return out;
}

/** Two frozen report results, `earlier` then `later`. */
export function compareReports(earlier: OkReport, later: OkReport): ReportComparison {
  const a = rowsByIdAndName(earlier);
  const b = rowsByIdAndName(later);
  const label = (m: Map<string, string> | undefined) => (m ? [...m.values()][0] ?? "" : "");
  const namesA = earlier.columns.map((c) => c.name);
  const namesB = later.columns.map((c) => c.name);
  const shared = namesA.filter((n) => namesB.includes(n));
  const changed: ReportComparison["changed"] = [];
  for (const [id, before] of a) {
    const after = b.get(id);
    if (!after) continue;
    for (const col of shared) {
      const from = before.get(col) ?? "";
      const to = after.get(col) ?? "";
      if (from !== to) changed.push({ rowId: id, label: label(after), column: col, from, to });
    }
  }
  const summaryKey = (s: { fn: string; column: string }) => `${s.fn} of ${s.column}`;
  const sa = new Map(earlier.summaries.map((s) => [summaryKey(s), s.value]));
  return {
    added: [...b.keys()].filter((id) => !a.has(id)).map((id) => ({ rowId: id, label: label(b.get(id)) })),
    removed: [...a.keys()].filter((id) => !b.has(id)).map((id) => ({ rowId: id, label: label(a.get(id)) })),
    changed,
    columnsOnlyIn: { earlier: namesA.filter((n) => !namesB.includes(n)), later: namesB.filter((n) => !namesA.includes(n)) },
    summaries: later.summaries
      .filter((s) => sa.has(summaryKey(s)) && sa.get(summaryKey(s)) !== s.value)
      .map((s) => ({ what: summaryKey(s), from: sa.get(summaryKey(s)) ?? "", to: s.value })),
  };
}

export interface DashboardComparison {
  widgets: { title: string; kind: string; changes: string[] }[];
}

/** Two frozen dashboards: what each widget that exists in both now says differently. */
export function compareDashboards(earlier: DashboardData, later: DashboardData): DashboardComparison {
  const before = new Map(earlier.widgets.map((w) => [w.id, w]));
  const widgets = later.widgets.flatMap((w) => {
    const prev = before.get(w.id);
    if (!prev || prev.data.kind !== w.data.kind) return [];
    const changes: string[] = [];
    const d = w.data;
    const p = prev.data;
    if (d.kind === "metric" && p.kind === "metric" && d.value !== p.value) changes.push(`${p.value || "—"} → ${d.value || "—"}`);
    // ⚠ A widget that HAD a result and now has none — or the reverse — is a change, and the biggest one there is
    // (owner's ruling, 2026-09-24: the sweep found compare said nothing when a schedule was switched off).
    const lost = (before: boolean, after: boolean, why: string | undefined, now: string) => {
      if (before && !after) changes.push(`had a result, now none${why ? ` (${why})` : ""}`);
      if (!before && after) changes.push(`no result before, now ${now}`);
    };
    if (d.kind === "quality" && p.kind === "quality") lost(!!p.summary, !!d.summary, d.notes[0], d.summary ? `${d.summary.passed} passed, ${d.summary.failed} failed` : "");
    if (d.kind === "report" && p.kind === "report") {
      const rows = (r: typeof d.result) => (r?.ok ? r.rowCount : null);
      lost(rows(p.result) !== null, rows(d.result) !== null, d.result && !d.result.ok ? d.result.error : d.notes[0], `${rows(d.result)} rows`);
    }
    if (d.kind === "quality" && p.kind === "quality" && d.summary && p.summary) {
      if (d.summary.failed !== p.summary.failed) changes.push(`failed checks ${p.summary.failed} → ${d.summary.failed}`);
      if (d.summary.passed !== p.summary.passed) changes.push(`passed checks ${p.summary.passed} → ${d.summary.passed}`);
    }
    if (d.kind === "report" && p.kind === "report" && d.result?.ok && p.result?.ok && d.result.rowCount !== p.result.rowCount) {
      changes.push(`rows ${p.result.rowCount} → ${d.result.rowCount}`);
    }
    if (d.kind === "chart" && p.kind === "chart") {
      const total = (x: typeof d) => x.series.reduce((n, s) => n + s.values.reduce((a, v) => a + v, 0), 0);
      if (total(d) !== total(p)) changes.push(`total ${round(total(p))} → ${round(total(d))}`);
    }
    if (d.kind === "sCurve" && p.kind === "sCurve") {
      const ev = (x: typeof d) => x.data?.earned?.value ?? null;
      if (ev(d) !== ev(p)) changes.push(`earned ${fmt(ev(p))} → ${fmt(ev(d))}`);
    }
    // §8.1's cost widgets: costing switched on or off is the biggest change; then each figure.
    if (d.kind === "costSummary" && p.kind === "costSummary") {
      lost(!!p.figures, !!d.figures, d.off ?? d.notes[0], "costed");
      if (d.figures && p.figures) {
        const was = new Map(p.figures.map((f) => [f.key, f.value]));
        for (const f of d.figures) {
          const from = was.get(f.key);
          if (from !== undefined && from !== f.value) changes.push(`${f.label} ${from || "—"} → ${f.value || "—"}`);
        }
      }
    }
    // §7.5 for this schedule: resourcing switched on or off first; then over-allocated days per resource.
    if (d.kind === "resourceLoad" && p.kind === "resourceLoad") {
      lost(!p.off, !d.off, d.off ?? d.notes[0], "resourced");
      if (!d.off && !p.off) {
        const was = new Map(p.resources.map((r) => [r.id, r.overDays]));
        for (const r of d.resources) {
          const from = was.get(r.id);
          if (from !== undefined && from !== r.overDays) changes.push(`${r.name} over-allocated days ${from} → ${r.overDays}`);
        }
      }
    }
    if (d.kind === "earnedValue" && p.kind === "earnedValue") {
      lost(!!p.cpi, !!d.cpi, d.off ?? d.notes[0], "costed");
      if (d.cpi && p.cpi && d.cpi.value !== p.cpi.value) changes.push(`CPI ${p.cpi.value || "—"} → ${d.cpi.value || "—"}`);
      if (d.spi && p.spi && d.spi.value !== p.spi.value) changes.push(`SPI ${p.spi.value || "—"} → ${d.spi.value || "—"}`);
    }
    return changes.length ? [{ title: w.title, kind: d.kind, changes }] : [];
  });
  return { widgets };
}

const round = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number | null) => (n === null ? "—" : String(round(n)));

// ── what the live dashboard borrows from its snapshots ─────────────────────────────────────

/**
 * §8.7's earned and actual HISTORY, from the dashboard snapshots that froze an S-curve: one point
 * per data date. ⚠ Only what was frozen — a data date nobody snapshotted has no point, and the
 * curve joins the points it has rather than inventing the ones between.
 */
export function earnedHistory(snapshots: readonly Snapshot[]): { earned: SCurvePointDated[]; actual: SCurvePointDated[] } {
  const earned = new Map<string, number>();
  const actual = new Map<string, number>();
  for (const s of [...snapshots].sort((a, b) => a.takenAt.localeCompare(b.takenAt))) {
    if (s.kind !== "dashboard") continue;
    const content = s.content as { data?: DashboardData } | undefined;
    for (const w of content?.data?.widgets ?? []) {
      // ⚠ A frozen COST SUMMARY carries the same earned and actual at its data date — from the
      //   same reader (`projectEarnedValue`) — so it is history as much as a frozen S-curve is.
      if (w.data.kind === "costSummary" && w.data.figures && w.data.dataDate) {
        const date = w.data.dataDate;
        for (const f of w.data.figures) {
          if (f.raw === null) continue;
          if (f.key === "ev") earned.set(date, f.raw);
          if (f.key === "ac") actual.set(date, f.raw);
        }
        continue;
      }
      if (w.data.kind !== "sCurve" || !w.data.data) continue;
      const d: SCurveData = w.data.data;
      if (d.earned) earned.set(d.earned.date, d.earned.value);
      if (d.actual) actual.set(d.actual.date, d.actual.value);
    }
  }
  const list = (m: Map<string, number>) => [...m].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
  return { earned: list(earned), actual: list(actual) };
}
export interface SCurvePointDated {
  date: string;
  value: number;
}

/**
 * A frozen report as CSV — §12.3's "exportable". The FROZEN text, exactly as the snapshot shows
 * it, with the summaries after a blank line. ⚠ RFC 4180 quoting: a comma, a quote or a line break
 * inside a value is quoted, and a quote doubled — a task called `Pour, cure` must not become two
 * columns in the spreadsheet somebody opens this in.
 */
export function reportCsv(result: OkReport): string {
  const q = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [result.columns.map((c) => q(c.name)).join(",")];
  for (const line of result.lines) {
    if (line.kind !== "row") continue;
    lines.push(result.columns.map((c) => q(line.text[c.id] ?? "")).join(","));
  }
  if (result.summaries.length) {
    lines.push("");
    for (const s of result.summaries) lines.push([q(`${s.fn} of ${s.column}`), q(s.value)].join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

/** Format a frozen report, dashboard, or report-pack snapshot as portable Markdown summary notes. */
export function formatSnapshotSummaryMarkdown(snap: Snapshot): string {
  const lines: string[] = [
    `# Snapshot: ${snap.name}`,
    "",
    `- **Kind:** ${snap.kind}`,
    `- **Snapshot #:** ${snap.number}`,
    `- **Taken at:** ${snap.takenAt}`,
    `- **Data date:** ${snap.dataDate ?? "None"}`,
  ];
  const content = snap.content as Record<string, unknown> | undefined;
  if (snap.kind === "report") {
    const res = content?.result as ReportResult | undefined;
    if (res && res.ok) {
      lines.push(`- **Scope:** ${res.scope}`, `- **Rows:** ${res.rowCount}`, `- **Columns:** ${res.columns.map((c) => c.name).join(", ")}`);
      if (res.summaries.length > 0) {
        lines.push("", "## Summaries", "");
        for (const s of res.summaries) lines.push(`- **${s.fn} of ${s.column}:** ${s.value || "—"}`);
      }
    }
  } else if (snap.kind === "dashboard") {
    const data = content?.data as DashboardData | undefined;
    if (data) {
      lines.push(`- **Widgets:** ${data.widgets.length}`);
      if (data.widgets.length > 0) {
        lines.push("", "## Widgets", "");
        for (const w of data.widgets) {
          lines.push(`- ${w.title || w.data.kind} (${w.data.kind})`);
        }
      }
    }
  } else if (snap.kind === "pack") {
    const pages = Array.isArray(content?.pages) ? content.pages.length : 0;
    const sections = Array.isArray(content?.sections) ? (content.sections as { title?: string }[]) : [];
    const problems = Array.isArray(content?.problems) ? (content.problems as string[]) : [];
    lines.push(`- **Pages:** ${pages}`, `- **Sections:** ${sections.length}`);
    if (sections.length > 0) {
      lines.push("", "## Sections", "");
      for (const s of sections) lines.push(`- ${s.title ?? "Section"}`);
    }
    if (problems.length > 0) {
      lines.push("", "## Warnings", "");
      for (const p of problems) lines.push(`- ${p}`);
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}
