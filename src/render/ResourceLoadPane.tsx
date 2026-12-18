/**
 * The resource-load chart — a pane under the Gantt, lined up with its timescale.
 *
 * ⚠⚠ **Placed UNDER THE GANTT, the classic resource-graph layout, rather than in the
 * Resources panel.** The panel is a ~220px rail; a load chart is a time axis, and the
 * one time axis the reader is already looking at is the Gantt's. Under it, a red
 * bucket sits beneath the very bars causing it. The panel keeps the over-allocation
 * LIST and a button that opens this.
 *
 * ⚠ Aligned, not merely similar: same window start, same zoom, the Gantt's own live
 * `scrollLeft` (`resourceLoadGeometry.ts`). Zooming or scrolling the Gantt moves this.
 *
 * ⛔ Draws `engine/resourceLoad.ts`, which folds `scheduleLoad` — the reading levelling
 * and the Resources panel's list use. A red bucket here is a day levelling would act on.
 *
 * ⚠ One resource at a time, chosen in the header. §7.5's heatmap (every resource down,
 * time across) is the dashboard's resource-load widget, which prints.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useSettingsStore } from "../state/settingsStore";
import { autoUnit, useResourceLoadStore, type LoadUnitChoice } from "../state/resourceLoadStore";
import { peopleCalendarsOf, scheduleProject } from "../engine/bridge";
import { bucketLabel, loadBlocker, pct, projectLoadBlocker, projectResourceLoad, resourceLoad, resourceLoadToCsv, type LoadBucket, type LoadScope, type LoadUnit, type ProjectResourceLoadResult } from "../engine/resourceLoad";
import { fromDayIndex, toDayIndex } from "../model/dates";
import type { RowId } from "../model";
import { timelineWindow } from "./gantt/viewport";
import { bucketAt, bucketRect, chartMax, overPeriods, overPeriodWords, stackSegments, yOf, type LoadViewport } from "./resourceLoadGeometry";
import { useLevellingReviewStore } from "../state/levellingReviewStore";
import { saveAttachedFile } from "../state/fileExplorerStore";
import { conductor } from "../conductor/actions";
import { Select } from "../common/Select";
import { jumpTo } from "../conductor/search";
import { timelineReveal } from "../model/timelineSurface";
import { useT } from "../i18n";

/** Days the chart runs on past the timeline window, to cover the Gantt's label room. */
const RUN_ON_DAYS = 120;

/** The pane's height, header included. */
export const LOAD_PANE_HEIGHT = 190;

/** Row colours for the stacked mode — the dashboards' series palette, so a theme reads alike. */
const ROW_COLOURS = ["#4e79a7", "#f28e2b", "#59a14f", "#b07aa1", "#76b7b2", "#edc948", "#9c755f", "#86bcb6"];

const UNIT_LABEL: Record<LoadUnitChoice, string> = { auto: "Auto", day: "By day", week: "By week", month: "By month" };

export function ResourceLoadPane({
  pxPerDay,
  split,
  divider,
  ganttScroll,
}: {
  pxPerDay: number;
  /** The grid's share of the width — the chart's left edge is the Gantt's. */
  split: number;
  divider: number;
  /** The Gantt's scrolling element, read live for `scrollLeft`. */
  ganttScroll: () => HTMLDivElement | null;
}) {
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const derived = useSheetStore((s) => s.derived);
  const pool = useResourcePoolStore((s) => s.pool);
  const weekStart = useSettingsStore((s) => s.settings.grid.firstDayOfWeek);
  const { resourceId, unit: unitChoice, mode, scope, setResource, setUnit, setMode, setScope, setShown } = useResourceLoadStore();

  const unit: LoadUnit = unitChoice === "auto" ? autoUnit(pxPerDay) : unitChoice;
  const proposedResult = useLevellingReviewStore((s) => (s.open && s.basis?.sheet === sheet ? s.result : null));
  const [showProposal, setShowProposal] = useState(true);
  const [activeOverPeriod, setActiveOverPeriod] = useState<string | null>(null);
  const proposing = proposedResult !== null && showProposal;
  const multiSheet = scope === "allProjectSheets" && sheets.length > 1 && !proposing;

  const projectInputs = useMemo(() => {
    if (!multiSheet) return null;
    const results = new Map<string, typeof derived>();
    const people = new Map<string, ReturnType<typeof peopleCalendarsOf>>();
    for (const s of sheets) {
      if (!s.scheduleEnabled) continue;
      results.set(String(s.id), s.id === sheet.id ? derived : scheduleProject(sheets, s.id));
      people.set(String(s.id), peopleCalendarsOf(s));
    }
    return { results, people };
  }, [multiSheet, sheets, sheet.id, derived]);

  const blocker = multiSheet && projectInputs
    ? projectLoadBlocker(sheets, pool, projectInputs.results, projectInputs.people)
    : loadBlocker(sheet, pool, derived, peopleCalendarsOf(sheet));

  const win = timelineWindow(derived);
  const load = useMemo(
    () => {
      if (blocker) return null;
      if (multiSheet && projectInputs) {
        return projectResourceLoad(sheets, projectInputs.results, pool, {
          unit,
          weekStart,
          peopleBySheet: projectInputs.people,
          ...(win ? { from: win.from, to: fromDayIndex(toDayIndex(win.to) + RUN_ON_DAYS) } : {}),
        });
      }
      return derived
        ? resourceLoad(derived, sheet.assignments, pool, {
            unit,
            weekStart,
            people: peopleCalendarsOf(sheet),
            ...(win ? { from: win.from, to: fromDayIndex(toDayIndex(win.to) + RUN_ON_DAYS) } : {}),
          })
        : null;
    },
    [derived, blocker, multiSheet, projectInputs, sheets, sheet, pool, unit, weekStart, win?.from, win?.to],
  );
  const proposedLoad = useMemo(
    () =>
      proposing && proposedResult && !blocker
        ? resourceLoad(proposedResult, sheet.assignments, pool, {
            unit,
            weekStart,
            people: peopleCalendarsOf(sheet),
            ...(win ? { from: win.from, to: fromDayIndex(toDayIndex(win.to) + RUN_ON_DAYS) } : {}),
          })
        : null,
    [proposing, proposedResult, blocker, sheet, pool, unit, weekStart, win?.from, win?.to],
  );
  const nowSeries = load?.series.find((s) => s.resourceId === resourceId) ?? load?.series[0] ?? null;
  // ⚠ The same person in both: the proposal is looked up by the id the reader chose (or was shown).
  const series = proposedLoad ? (proposedLoad.series.find((s) => s.resourceId === nowSeries?.resourceId) ?? nowSeries) : nowSeries;
  /** In words, beside the chart: the over-allocated stretches of what is drawn. */
  const periods = useMemo(() => (series ? overPeriods(series.buckets) : []), [series]);

  const projectRowMeta = load && "rowMeta" in load ? (load as ProjectResourceLoadResult).rowMeta : null;
  const rowName = useCallback(
    (id: string) => {
      const meta = projectRowMeta?.get(id);
      if (meta) {
        return meta.sheetId === String(sheet.id) ? meta.rowName : `${meta.sheetName} · ${meta.rowName}`;
      }
      const row = sheet.rows.find((r) => String(r.id) === id);
      return row ? String(row.cells[sheet.columns[0]?.id ?? ""] ?? "") || "Untitled" : "A row no longer on this sheet";
    },
    [projectRowMeta, sheet],
  );
  const rowOrder = useMemo(
    () => (multiSheet ? sheets.flatMap((s) => s.rows.map((r) => String(r.id))) : sheet.rows.map((r) => String(r.id))),
    [multiSheet, sheets, sheet.rows],
  );

  // ---- the chart ----
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<number>(-1);
  const [pinned, setPinned] = useState<number>(-1);

  const jumpToOverPeriod = useCallback(
    (fromIso: string) => {
      timelineReveal(fromIso);
      setActiveOverPeriod(fromIso);
      if (!series) return;
      const idx = series.buckets.findIndex(
        (b) => b.over && ((b.start <= fromIso && b.end >= fromIso) || b.end >= fromIso),
      );
      if (idx >= 0) setPinned(idx);
    },
    [series, setPinned],
  );

  // Follow the Gantt's horizontal scroll. ⚠ The element can arrive after this mounts
  // (the Gantt sets its ref in a callback), so it is looked for again each frame until
  // found, then listened to.
  useEffect(() => {
    let el: HTMLDivElement | null = null;
    let raf = 0;
    const onScroll = () => el && setScrollLeft(el.scrollLeft);
    const attach = () => {
      el = ganttScroll();
      if (!el) {
        raf = requestAnimationFrame(attach);
        return;
      }
      setScrollLeft(el.scrollLeft);
      el.addEventListener("scroll", onScroll, { passive: true });
    };
    attach();
    return () => {
      cancelAnimationFrame(raf);
      el?.removeEventListener("scroll", onScroll);
    };
  }, [ganttScroll, pxPerDay]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const ro = new ResizeObserver(() => setSize({ w: box.clientWidth, h: box.clientHeight }));
    ro.observe(box);
    setSize({ w: box.clientWidth, h: box.clientHeight });
    return () => ro.disconnect();
  }, [blocker, series === null]);

  // A different resource or bucket size makes a pinned bucket index meaningless.
  useEffect(() => {
    setPinned(-1);
    setHover(-1);
  }, [series?.resourceId, unit]);

  const viewport: LoadViewport | null = win ? { fromDay: toDayIndex(win.from), pxPerDay, scrollLeft } : null;
  const max = series ? chartMax(series.buckets.map((b) => b.peak), series.capacity.map((c) => c.capacity)) : 100;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !series || !viewport || size.w === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    canvas.style.width = `${size.w}px`;
    canvas.style.height = `${size.h}px`;
    const c = canvas.getContext("2d");
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(canvas);
    const v = (n: string, f: string) => css.getPropertyValue(n).trim() || f;
    const text = v("--text", "#e6e8ec");
    const dim = v("--text-dim", "#9aa0ab");
    const border = v("--border", "#2a2e37");
    const accent = v("--accent", "#22c55e");
    const danger = v("--danger", "#ff5c5c");
    c.clearRect(0, 0, size.w, size.h);

    const top = 16;
    const base = size.h - 6;
    const y = (n: number) => yOf(n, max, top, base);

    // Gridlines at each full-time unit, labelled at the left edge.
    c.font = "10px system-ui, sans-serif";
    for (let g = 100; g < max; g += 100) {
      c.strokeStyle = border;
      c.lineWidth = 1;
      c.setLineDash([2, 3]);
      c.beginPath();
      c.moveTo(0, Math.round(y(g)) + 0.5);
      c.lineTo(size.w, Math.round(y(g)) + 0.5);
      c.stroke();
    }
    c.setLineDash([]);
    c.strokeStyle = border;
    c.beginPath();
    c.moveTo(0, base + 0.5);
    c.lineTo(size.w, base + 0.5);
    c.stroke();

    // §7.5 — "availability gaps (leave…) are drawn on the same surface". The person's own leave,
    // at DAY resolution, as a hatched band along the base: the capacity line drops to nothing
    // across it too, so a booking on leave stands up out of a gap. Drawn FIRST, so the bars sit on top.
    c.strokeStyle = dim;
    c.lineWidth = 1;
    for (const run of series.leave) {
      const x0 = (run.startDay - viewport.fromDay) * pxPerDay - scrollLeft;
      const x1 = (run.endDay + 1 - viewport.fromDay) * pxPerDay - scrollLeft;
      if (x1 < 0 || x0 > size.w) continue;
      c.globalAlpha = 0.18;
      c.fillStyle = dim;
      c.fillRect(x0, top, x1 - x0, base - top);
      c.globalAlpha = 0.6;
      c.save();
      c.beginPath();
      c.rect(x0, top, x1 - x0, base - top);
      c.clip();
      c.beginPath();
      const h = base - top;
      for (let hx = x0 - h; hx < x1; hx += 6) {
        c.moveTo(hx, base);
        c.lineTo(hx + h, top);
      }
      c.stroke();
      c.restore();
      c.globalAlpha = 1;
    }

    series.buckets.forEach((b, i) => {
      if (b.peak <= 0 && b.indeterminateDays === 0) return;
      const r = bucketRect(b, viewport);
      if (r.x + r.w < 0 || r.x > size.w) return;
      const inset = r.w > 6 ? 1 : 0;
      const x = r.x + inset;
      const w = Math.max(1, r.w - inset * 2);
      if (mode === "stacked") {
        for (const seg of stackSegments(b, rowOrder)) {
          const idx = rowOrder.indexOf(seg.rowId);
          c.fillStyle = ROW_COLOURS[(idx < 0 ? 0 : idx) % ROW_COLOURS.length];
          c.fillRect(x, y(seg.to), w, y(seg.from) - y(seg.to));
        }
        // ⚠ Over-allocated: the part ABOVE capacity is red, so the stack still says who.
        if (b.over) {
          c.fillStyle = danger;
          c.globalAlpha = 0.85;
          c.fillRect(x, y(b.peak), w, Math.max(0, y(b.capacity) - y(b.peak)));
          c.globalAlpha = 1;
        }
      } else {
        c.fillStyle = b.over ? danger : b.indeterminateDays > 0 ? dim : accent;
        c.globalAlpha = b.over ? 1 : 0.8;
        c.fillRect(x, y(b.peak), w, base - y(b.peak));
        c.globalAlpha = 1;
      }
      if (b.over) {
        c.strokeStyle = danger;
        c.lineWidth = 1.5;
        c.strokeRect(x + 0.75, y(b.peak) + 0.75, Math.max(0, w - 1.5), base - y(b.peak) - 1.5);
        // ⚠ A SHAPE as well as the colour (0.6.6): a small triangle over every over-capacity
        // bar, so it reads in a monochrome theme, a print of the screen, or to a reader who cannot
        // tell the red from the blue.
        const cx = r.x + r.w / 2;
        const ty = Math.max(2, y(b.peak) - (r.w >= 24 ? 15 : 8));
        c.fillStyle = danger;
        c.beginPath();
        c.moveTo(cx - 4, ty + 6);
        c.lineTo(cx + 4, ty + 6);
        c.lineTo(cx, ty);
        c.closePath();
        c.fill();
      }
      // §7.5: "shows the figure, not just the colour".
      if (b.over && r.w >= 24) {
        c.fillStyle = danger;
        c.textAlign = "center";
        c.fillText(pct(b.peak), r.x + r.w / 2, Math.max(10, y(b.peak) - 3));
        c.textAlign = "left";
      }
      // 0.6.6 — the load NOW, as a dashed outline, under a bar drawn from the levelling proposal.
      const was = proposing ? nowSeries?.buckets[i] : undefined;
      if (was && was.peak !== b.peak && was.peak > 0) {
        c.strokeStyle = text;
        c.lineWidth = 1;
        c.setLineDash([3, 2]);
        c.strokeRect(x + 0.5, y(was.peak) + 0.5, Math.max(0, w - 1), base - y(was.peak) - 1);
        c.setLineDash([]);
      }
      if (i === hover || i === pinned) {
        c.strokeStyle = text;
        c.lineWidth = 1;
        c.strokeRect(Math.round(r.x) + 0.5, top - 4.5, Math.max(1, Math.round(r.w) - 1), base - top + 4);
      }
    });

    // The capacity line, at DAY resolution whatever the bucket size: a crew that grows
    // mid-week steps where it grows.
    c.strokeStyle = text;
    c.lineWidth = 1.5;
    c.beginPath();
    let started = false;
    for (const run of series.capacity) {
      const x0 = (run.startDay - viewport.fromDay) * pxPerDay - scrollLeft;
      const x1 = (run.endDay + 1 - viewport.fromDay) * pxPerDay - scrollLeft;
      if (x1 < 0 || x0 > size.w) continue;
      const yy = Math.round(y(run.capacity)) + 0.5;
      if (!started) {
        c.moveTo(x0, yy);
        started = true;
      } else c.lineTo(x0, yy);
      c.lineTo(x1, yy);
    }
    c.stroke();

    // Scale labels last, over the bars, on a backing so they stay legible.
    for (let g = 100; g < max; g += 100) {
      const label = pct(g);
      c.fillStyle = v("--bg-app", "#0f1013");
      c.globalAlpha = 0.75;
      c.fillRect(2, y(g) - 11, c.measureText(label).width + 6, 12);
      c.globalAlpha = 1;
      c.fillStyle = dim;
      c.fillText(label, 5, y(g) - 2);
    }
  }, [series, nowSeries, proposing, viewport?.fromDay, pxPerDay, scrollLeft, size, mode, max, hover, pinned, rowOrder]);

  const { tr } = useT();
  const [resourceQuery, setResourceQuery] = useState("");
  const [overOnly, setOverOnly] = useState(false);

  const filteredSeries = useMemo(() => {
    const all = load?.series ?? [];
    const q = resourceQuery.trim().toLowerCase();
    return all.filter((s) => {
      if (overOnly && s.overDays <= 0) return false;
      if (q && !(s.name ?? "Unknown resource").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [load?.series, resourceQuery, overOnly]);

  const shownBucket: LoadBucket | null = series ? (series.buckets[pinned >= 0 ? pinned : hover] ?? null) : null;
  const shownRect = shownBucket && viewport ? bucketRect(shownBucket, viewport) : null;

  const exportSeriesCsv = async () => {
    if (!series) return;
    const csv = resourceLoadToCsv(series, series.name);
    const bytes = new TextEncoder().encode(csv);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
    const safeName = (series.name ?? series.resourceId).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-|-$/g, "") || "resource";
    await saveAttachedFile(`resource-load-${safeName}.csv`, `data:text/csv;charset=utf-8;base64,${btoa(bin)}`, "text/csv;charset=utf-8");
  };

  const selectBucketTasks = () => {
    if (!shownBucket || shownBucket.rows.length === 0) return;
    const store = useSheetStore.getState();
    const rowSet = new Set(store.sheet.rows.map((r) => String(r.id)));
    const activeIds = shownBucket.rows.map((r) => r.rowId).filter((id) => rowSet.has(id));
    if (activeIds.length > 0) {
      const firstId = activeIds[0]! as RowId;
      const colId = store.selection.columnId ?? store.sheet.columns[0]?.id ?? null;
      store.setSelection({
        rowId: firstId,
        columnId: colId,
        anchorRowId: firstId,
        anchorColumnId: colId,
        rows: activeIds as RowId[],
      });
      requestAnimationFrame(() => void timelineReveal(firstId));
      return;
    }
    goTo(shownBucket.rows[0]!.rowId);
  };

  const goTo = (rowId: string) => {
    const targetSheetId = projectRowMeta?.get(rowId)?.sheetId;
    jumpTo({ kind: "row", id: rowId, ...(targetSheetId ? { sheetId: targetSheetId } : {}) });
    requestAnimationFrame(() => void timelineReveal(rowId));
  };

  // ⚠ The ✕ takes the whole pane away, itself included: focus to the grid, not `<body>` (0.6.6
  // accessibility walk). ⚠ `render/` may not import `ui/` (`architecture.test.ts`), so the grid is
  // found here rather than through `focusRescue.ts` — the same rule: only focus that was lost moves.
  const close = () => {
    setShown(false);
    requestAnimationFrame(() => {
      const a = document.activeElement;
      if (a && a !== document.body && a.isConnected) return;
      document.querySelector<HTMLElement>(".grid-root")?.focus();
    });
  };

  // ---- layout ----
  const header = (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 8px", borderBottom: "1px solid var(--border)", fontSize: 11 }}>
      <strong style={{ fontSize: 10, letterSpacing: 0.4, color: "var(--text-dim)" }}>RESOURCE LOAD</strong>
      {sheets.length > 1 ? (
        <Select
          ariaLabel="Resource load scope"
          value={scope}
          options={[
            { value: "activeSheet", label: "This schedule" },
            { value: "allProjectSheets", label: "All project sheets" },
          ]}
          onChange={(v) => setScope(v as LoadScope)}
        />
      ) : (
        <span style={{ color: "var(--text-dim)", fontSize: 10 }}>this schedule only</span>
      )}
      {load && load.series.length > 0 && (
        <>
          <input
            type="search"
            data-load-resource-search
            aria-label={tr("Filter resources")}
            placeholder={tr("Filter resources…")}
            value={resourceQuery}
            onChange={(e) => {
              const nextQ = e.target.value;
              setResourceQuery(nextQ);
              const q = nextQ.trim().toLowerCase();
              const nextList = load.series.filter((s) => (!overOnly || s.overDays > 0) && (!q || (s.name ?? "Unknown resource").toLowerCase().includes(q)));
              if (nextList.length > 0 && !nextList.some((s) => s.resourceId === series?.resourceId)) {
                setResource(nextList[0]!.resourceId);
              }
            }}
            style={{
              width: 120,
              fontSize: 11,
              padding: "2px 6px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg-app)",
              color: "var(--text)",
            }}
          />
          <button
            type="button"
            className="tool"
            data-load-over-only
            aria-pressed={overOnly}
            onClick={() => {
              const next = !overOnly;
              setOverOnly(next);
              const q = resourceQuery.trim().toLowerCase();
              const nextList = load.series.filter((s) => (!next || s.overDays > 0) && (!q || (s.name ?? "Unknown resource").toLowerCase().includes(q)));
              if (nextList.length > 0 && !nextList.some((s) => s.resourceId === series?.resourceId)) {
                setResource(nextList[0]!.resourceId);
              }
            }}
            style={overOnly ? { borderColor: "var(--danger)", color: "var(--danger)", fontWeight: 600 } : undefined}
          >
            {tr("Over-allocated only")}
          </button>
          <Select
            ariaLabel="Resource to chart"
            value={filteredSeries.some((s) => s.resourceId === series?.resourceId) ? (series?.resourceId ?? "") : (filteredSeries[0]?.resourceId ?? "")}
            options={
              filteredSeries.length > 0
                ? filteredSeries.map((s) => ({
                    value: s.resourceId,
                    label: `${s.name ?? "Unknown resource"}${s.overDays ? ` — ${s.overDays} over-allocated day${s.overDays === 1 ? "" : "s"}` : ""}`,
                  }))
                : [{ value: "", label: tr("No matching resources") }]
            }
            onChange={(v) => {
              if (v) setResource(v);
            }}
          />
          <button
            type="button"
            className="tool"
            data-load-export-csv
            disabled={!series}
            onClick={() => void exportSeriesCsv()}
            title={tr("Export resource load buckets as CSV")}
          >
            {tr("Export CSV…")}
          </button>
          <Select
            ariaLabel="Load bucket size"
            value={unitChoice}
            options={(["auto", "day", "week", "month"] as const).map((u) => ({
              value: u,
              label: u === "auto" ? `Auto — ${UNIT_LABEL[unit].toLowerCase()}` : UNIT_LABEL[u],
            }))}
            onChange={(v) => setUnit(v as LoadUnitChoice)}
          />
          <Select
            ariaLabel="Load bars"
            value={mode}
            options={[
              { value: "stacked", label: "Stacked by task" },
              { value: "single", label: "One bar per period" },
              { value: "heatmap", label: "Capacity heatmap" },
            ]}
            onChange={(v) => setMode(v as "single" | "stacked" | "heatmap")}
          />
        </>
      )}
      {series && (
        <span data-load-summary style={{ color: series.overDays ? "var(--danger)" : "var(--text-dim)", fontSize: 10 }}>
          {proposing && "With the proposal: "}
          {series.overDays
            ? `Peak ${pct(series.peak)} · over capacity on ${series.overDays} day${series.overDays === 1 ? "" : "s"}`
            : `Peak ${pct(series.peak)} · never over capacity`}
          {series.indeterminateDays > 0 && ` · ${series.indeterminateDays} day${series.indeterminateDays === 1 ? "" : "s"} cannot be measured (hours with no hours-per-day)`}
          {leaveTotal(series) > 0 && ` · off ${leaveTotal(series)} working day${leaveTotal(series) === 1 ? "" : "s"} by their own calendar (hatched)`}
        </span>
      )}
      <span style={{ flex: 1 }} />
      {/*
        ⚠ Words that say what pressing DOES, and no `aria-pressed` (0.6.6 accessibility walk): it was
        "Showing: with the proposal", pressed — a state in the words AND in the pressed flag, both
        flipping, so a screen reader heard "Showing: now, toggle button, not pressed". One button whose
        words change, as the Scenarios panel's Share/Unshare is; what is shown is said beside the chart.
      */}
      {proposedResult && (
        <button
          className="tool"
          data-load-proposal-toggle
          onClick={() => setShowProposal(!showProposal)}
          title="Switch between the load now and the load with the levelling moves you have accepted"
        >
          {showProposal ? "Show the load now" : "Show the load with the proposal"}
        </button>
      )}
      {series && (
        <button
          className="tool"
          data-load-level-person
          onClick={() => void conductor.dispatch("schedule.levelReview", { resource: series.resourceId })}
          title="Propose moves that clear this person's over-allocation — you review them before anything changes"
        >
          Level this person…
        </button>
      )}
      {!blocker && (
        <button
          className="tool"
          data-load-level-selected
          onClick={() => void conductor.dispatch("schedule.levelReview", { selected: true })}
          title="Propose moves for the selected tasks only — you review them before anything changes"
        >
          Level selected tasks…
        </button>
      )}
      <button className="tool" onClick={close} aria-label="Close the resource load chart" title="Close">
        ✕
      </button>
    </div>
  );

  if (blocker || !series) {
    return (
      <div data-resource-load style={{ height: LOAD_PANE_HEIGHT, maxHeight: "48%", flex: "0 1 auto", overflow: "hidden", display: "flex", flexDirection: "column", borderTop: "1px solid var(--border)", background: "var(--bg-panel)" }}>
        {header}
        <p data-load-blocker style={{ margin: 0, padding: "14px 16px", fontSize: 12, lineHeight: 1.6, color: "var(--text)", maxWidth: 760 }}>
          {blocker ?? "Nothing to chart."}
        </p>
      </div>
    );
  }

  if (mode === "heatmap" && load) {
    const templateBuckets = series.buckets;
    const activeIndices = templateBuckets
      .map((_, i) => ({
        i,
        any: load.series.some((s) => (s.buckets[i]?.peak ?? 0) > 0),
      }))
      .filter((x) => x.any)
      .map((x) => x.i);
    const startIdx = activeIndices.length > 0 ? Math.max(0, activeIndices[0]! - 1) : 0;
    const shownCols = templateBuckets.slice(startIdx, startIdx + 24);
    return (
      <div data-resource-load data-resource-heatmap="true" style={{ height: LOAD_PANE_HEIGHT, maxHeight: "48%", flex: "0 1 auto", overflow: "hidden", display: "flex", flexDirection: "column", borderTop: "1px solid var(--border)", background: "var(--bg-panel)" }}>
        {header}
        <div style={{ flex: "1 1 auto", overflow: "auto", padding: "4px 8px" }}>
          <table style={{ borderCollapse: "collapse", fontSize: 10, width: "100%", tableLayout: "fixed" }}>
            <thead>
              <tr>
                <th
                  style={{
                    position: "sticky",
                    left: 0,
                    top: 0,
                    zIndex: 2,
                    width: 150,
                    textAlign: "left",
                    padding: "4px 6px",
                    background: "var(--bg-panel)",
                    borderBottom: "1px solid var(--border)",
                    borderRight: "1px solid var(--border)",
                    color: "var(--text-dim)",
                  }}
                >
                  Resource
                </th>
                {shownCols.map((b) => (
                  <th
                    key={b.start}
                    style={{
                      position: "sticky",
                      top: 0,
                      zIndex: 1,
                      minWidth: 54,
                      padding: "4px 3px",
                      textAlign: "center",
                      background: "var(--bg-panel)",
                      borderBottom: "1px solid var(--border)",
                      color: "var(--text-dim)",
                      fontWeight: 500,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {bucketLabel(unit, b.start)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {load.series.map((rs) => (
                <tr key={rs.resourceId}>
                  <td
                    style={{
                      position: "sticky",
                      left: 0,
                      zIndex: 1,
                      padding: "4px 6px",
                      background: "var(--bg-panel)",
                      borderBottom: "1px solid var(--border)",
                      borderRight: "1px solid var(--border)",
                      color: "var(--text)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={rs.name ?? "Unknown resource"}
                  >
                    {rs.name ?? "Unknown resource"}
                  </td>
                  {shownCols.map((colB, offset) => {
                    const b = rs.buckets[startIdx + offset] ?? colB;
                    const cap = b.capacity > 0 ? b.capacity : 100;
                    const util = b.peak > 0 ? Math.round((b.peak / cap) * 100) : 0;
                    const bg =
                      util === 0
                        ? "transparent"
                        : util > 100
                          ? "rgba(210, 75, 75, 0.28)"
                          : util >= 85
                            ? "rgba(224, 145, 50, 0.24)"
                            : "rgba(62, 168, 108, 0.22)";
                    const fg =
                      util === 0
                        ? "var(--text-dim)"
                        : util > 100
                          ? "var(--danger, #e06c75)"
                          : "var(--text)";
                    const firstRowId = b.rows[0]?.rowId;
                    return (
                      <td
                        key={b.start}
                        onClick={() => firstRowId && goTo(firstRowId)}
                        title={
                          util > 0
                            ? `${rs.name ?? "Resource"} · ${bucketLabel(unit, b.start)}: ${util}% (${pct(b.peak)} / ${pct(cap)})${firstRowId ? ` — click to jump to ${rowName(firstRowId)}` : ""}`
                            : `${bucketLabel(unit, b.start)}: 0%`
                        }
                        style={{
                          padding: "4px 3px",
                          textAlign: "center",
                          borderBottom: "1px solid var(--border)",
                          borderRight: "1px solid var(--border)",
                          background: bg,
                          color: fg,
                          fontWeight: util > 100 ? 700 : 500,
                          cursor: firstRowId ? "pointer" : "default",
                        }}
                      >
                        {util > 0 ? `${util}%` : "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div data-resource-load style={{ height: LOAD_PANE_HEIGHT, maxHeight: "48%", flex: "0 1 auto", overflow: "hidden", display: "flex", flexDirection: "column", borderTop: "1px solid var(--border)", background: "var(--bg-panel)" }}>
      {header}
      <div style={{ flex: "1 1 auto", display: "flex", minHeight: 0 }}>
        {/* Under the grid: what the chart means, and — when the Gantt is hidden — where it went. */}
        <div style={{ width: `calc(${split * 100}% - ${divider / 2}px)`, flexShrink: 0, minWidth: 0, overflow: "auto", padding: split > 0 ? "6px 10px" : 0, fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
          {split > 0 && (
            <>
              <div style={{ color: "var(--text)", fontSize: 11, marginBottom: 2 }}>{series.name ?? "Unknown resource"}</div>
              <div>
                {mode === "stacked" ? "Each bar is the busiest day in the period, stacked by task." : "Each bar is the busiest day in the period."} The line is capacity
                {series.capacity.length > 1 ? ", stepping where it changes" : ""}. <span style={{ color: "var(--danger)" }}>Red</span>, with a ▲ over the bar, is over capacity on at least one day — the same days
                levelling would resolve.
              </div>
              <div style={{ marginTop: 3 }}>{round(series.personDays)} person-days in all. Point at a bar for its tasks; click to keep the list open.</div>
              {proposing && (
                <div data-load-proposal style={{ marginTop: 3, color: "var(--text)" }}>
                  With the levelling moves you have accepted — over capacity on {series.overDays} day{series.overDays === 1 ? "" : "s"}, now{" "}
                  {nowSeries?.overDays ?? 0}. The dashed outline is the load now.
                </div>
              )}
              <div data-load-over-periods style={{ marginTop: 4 }}>
                {periods.length === 0 ? (
                  "Never over capacity in this range."
                ) : (
                  <>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <span style={{ color: "var(--text)" }}>▲ Over capacity:</span>
                      <button
                        type="button"
                        className="tool"
                        data-load-next-overload
                        onClick={() => {
                          const curIdx = activeOverPeriod ? periods.findIndex((p) => p.from === activeOverPeriod) : -1;
                          const next = periods[(curIdx + 1) % periods.length]!;
                          jumpToOverPeriod(next.from);
                        }}
                        style={{ fontSize: 10, padding: "1px 6px" }}
                      >
                        Next overload
                      </button>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
                      {periods.slice(0, 6).map((p) => (
                        <button
                          key={p.from}
                          type="button"
                          className="tool"
                          data-load-over-period={p.from}
                          aria-pressed={activeOverPeriod === p.from}
                          onClick={() => jumpToOverPeriod(p.from)}
                          style={{
                            fontSize: 10,
                            padding: "1px 5px",
                            borderColor: activeOverPeriod === p.from ? "var(--accent)" : undefined,
                            color: activeOverPeriod === p.from ? "var(--accent)" : undefined,
                          }}
                          title="Jump timeline to this overload period"
                        >
                          {overPeriodWords(p)}
                        </button>
                      ))}
                    </div>
                    {/* ⚠ Invariant 8 — a truncated list says it was truncated. */}
                    {periods.length > 6 && <div style={{ marginTop: 2 }}>…and {periods.length - 6} more.</div>}
                  </>
                )}
              </div>
              {split >= 0.98 && <div style={{ marginTop: 4, color: "var(--text)" }}>The chart lines up under the Gantt — choose Split or drag the divider to see it.</div>}
            </>
          )}
        </div>
        <div style={{ width: divider, flex: "0 0 auto", background: "var(--border)" }} />
        <div
          ref={boxRef}
          style={{ flex: "1 1 auto", minWidth: 0, position: "relative", overflow: "hidden" }}
          onMouseMove={(e) => {
            if (!viewport) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const i = bucketAt(series.buckets, e.clientX - rect.left, viewport);
            setHover(i >= 0 && (series.buckets[i].peak > 0 || series.buckets[i].indeterminateDays > 0) ? i : -1);
          }}
          onMouseLeave={() => setHover(-1)}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("[data-load-detail]")) return;
            setPinned(hover >= 0 && hover !== pinned ? hover : -1);
          }}
          onWheel={(e) => {
            // ⚠ Pans the Gantt, so the two cannot come apart: this pane has no scroll of its own.
            const el = ganttScroll();
            if (!el) return;
            const dx = e.shiftKey ? e.deltaY : e.deltaX;
            if (dx) el.scrollLeft += dx;
          }}
        >
          <canvas
            ref={canvasRef}
            data-load-chart
            aria-label={`Resource load for ${series.name ?? "an unknown resource"}${proposing ? ", with the levelling proposal" : ""}: ${
              periods.length ? `over capacity ${periods.map(overPeriodWords).join("; ")}` : "never over capacity"
            }`}
            role="img"
            style={{ display: "block" }}
          />
          {shownBucket && shownRect && (
            <div
              data-load-detail
              data-over={shownBucket.over ? "true" : "false"}
              style={{
                position: "absolute",
                top: 4,
                left: Math.max(4, Math.min(size.w - 270, shownRect.x + shownRect.w + 6)),
                width: 260,
                maxHeight: LOAD_PANE_HEIGHT - 40,
                overflow: "auto",
                background: "var(--bg-app)",
                border: `1px solid ${shownBucket.over ? "var(--danger)" : "var(--border)"}`,
                borderRadius: 4,
                padding: "6px 8px",
                fontSize: 11,
                boxShadow: "0 4px 14px rgba(0,0,0,0.3)",
              }}
            >
              <div style={{ fontWeight: 600 }}>
                {bucketLabel(unit, shownBucket.start)}
                {unit !== "day" && <span style={{ color: "var(--text-dim)", fontWeight: 400 }}> · to {shownBucket.end}</span>}
              </div>
              <div style={{ color: shownBucket.over ? "var(--danger)" : "var(--text-dim)", margin: "2px 0 4px" }}>
                {shownBucket.peakDate ? `Peak ${pct(shownBucket.peak)} of ${pct(shownBucket.capacity)}${unit !== "day" ? ` on ${shownBucket.peakDate}` : ""}` : "No measurable load"}
                {shownBucket.over && ` · over on ${shownBucket.overDays.length} day${shownBucket.overDays.length === 1 ? "" : "s"}`}
                {` · ${round(shownBucket.personDays)} person-days`}
              </div>
              {shownBucket.leaveDays.length > 0 && (
                <div style={{ color: "var(--text-dim)", marginBottom: 4 }} data-load-leave={shownBucket.leaveDays.length}>
                  Off by their own calendar {shownBucket.leaveDays.length === 1 ? shownBucket.leaveDays[0] : `${shownBucket.leaveDays.length} days`}
                  {" "}— no capacity{shownBucket.leaveDays.length === 1 ? " that day" : " on those days"}.
                </div>
              )}
              {shownBucket.indeterminateDays > 0 && (
                <div style={{ color: "var(--text-dim)", marginBottom: 4 }}>
                  {shownBucket.indeterminateDays} day{shownBucket.indeterminateDays === 1 ? "" : "s"} cannot be measured — an assignment is in hours and the resource has no hours per day.
                </div>
              )}
              {shownBucket.rows.map((r) => (
                <button
                  key={r.rowId}
                  className="tool"
                  data-load-row={r.rowId}
                  onClick={() => goTo(r.rowId)}
                  style={{ display: "flex", width: "100%", gap: 6, textAlign: "left", padding: "1px 2px" }}
                  title="Select this task in the schedule"
                >
                  {mode === "stacked" && (
                    <span style={{ width: 8, height: 8, marginTop: 4, flex: "0 0 auto", background: ROW_COLOURS[Math.max(0, rowOrder.indexOf(r.rowId)) % ROW_COLOURS.length] }} />
                  )}
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{rowName(r.rowId)}</span>
                  <span style={{ color: "var(--text-dim)" }}>{r.atPeak > 0 ? pct(r.atPeak) : ""} {round(r.personDays)}d</span>
                </button>
              ))}
              {shownBucket.rows.length > 0 && (
                <div style={{ display: "flex", gap: 6, marginTop: 4, alignItems: "center" }}>
                  <button
                    type="button"
                    className="tool"
                    data-load-select-bucket-tasks
                    onClick={selectBucketTasks}
                  >
                    {tr("Select tasks")} ({shownBucket.rows.length})
                  </button>
                </div>
              )}
              {pinned < 0 && <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 3 }}>Click to keep this open.</div>}
              {pinned >= 0 && (
                <button className="tool" style={{ marginTop: 4 }} onClick={() => setPinned(-1)}>
                  Close
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Days of leave across the chart's range. */
const leaveTotal = (s: { leave: { startDay: number; endDay: number }[] }) =>
  s.leave.reduce((n, r) => n + r.endDay - r.startDay + 1, 0);
