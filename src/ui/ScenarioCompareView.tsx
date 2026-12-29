import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { Select } from "../common/Select";
import { scenariosSheet, useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useCostCodeStore } from "../state/costCodeStore";
import { useScenarioCompareStore } from "../state/scenarioCompareStore";
import { conductor } from "../conductor/actions";
import {
  adoptionSentence,
  compareScenarios,
  CURRENT_SCHEDULE,
  CURRENT_SCHEDULE_NAME,
  describeTaskDiff,
  finishWords,
  type CompareSide,
  type ScenarioComparison,
  type TaskComparison,
} from "../engine/scenarioCompare";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import { fileStem } from "./resultSentence";
import { hasTauri } from "../ipc/commands";
import { rescueFocusSoon } from "./focusRescue";
import { useT } from "../i18n";
import { RibbonIcon, onRibbonTabListKeyDown, type RibbonIconName } from "../render/RibbonIcon";

type CompareRibbonTab = "versions" | "export";
const COMPARE_RIBBON_TABS: readonly CompareRibbonTab[] = ["versions", "export"];

/**
 * Compare scenarios — two to four versions side by side, the first being the one the others are
 * measured against: a summary table (finish, critical path, cost and cost by code, tasks changed),
 * every task that differs, a scenario drawn on the Gantt as ghost bars, and Adopt.
 *
 * ⚠ Everything here is a READING except Adopt, which goes through `schedule.scenario.adopt` — the
 * merge-back taken whole, one undo step — after saying what it will change.
 */
export function ScenarioCompareView() {
  const { tr } = useT();
  const open = useScenarioCompareStore((s) => s.open);
  const versions = useScenarioCompareStore((s) => s.versions);
  const setVersions = useScenarioCompareStore((s) => s.setVersions);
  const close = useScenarioCompareStore((s) => s.close);
  // ⚠ The LIVE schedule is "the current schedule", even while a scenario is open for editing — with
  // every scenario a colleague shared with the room beside this schedule's own (0.6.6), read only.
  const sheet = useSheetStore(scenariosSheet);
  /** Who shared each of the room's scenarios, for the version list (0.6.6). */
  const sharedBy = useSheetStore((s) => s.sharedScenarios);
  const showing = useSheetStore((s) => s.view.compareScenarioId ?? null);
  const pool = useResourcePoolStore((s) => s.pool);
  const codes = useCostCodeStore((s) => s.codes);
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [taskQuery, setTaskQuery] = useState("");
  const [deltaFilter, setDeltaFilter] = useState<DeltaFilter>("all");
  const [adopting, setAdopting] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [compareTab, setCompareTab] = useState<CompareRibbonTab>("versions");
  const [ribbonCollapsed, setRibbonCollapsed] = useState(false);

  // ⚠ Versions that no longer exist (a scenario discarded while the view was open) drop out.
  const live = versions.filter((v) => v === CURRENT_SCHEDULE || sheet.scenarios.some((s) => s.id === v));
  const cmp = useMemo(
    () => (open && live.length >= 2 ? compareScenarios(sheet, live, { pool, codes, allocations: sheet.costAllocations }) : null),
    [open, sheet, live.join("|"), pool, codes],
  );

  useEffect(() => {
    if (!open) return;
    setNote(null);
    setAdopting(null);
  }, [open]);

  /**
   * What adopting the chosen scenario would change — a second comparison, current schedule against
   * it. ⚠ A memo: it was worked out afresh on every render while the confirmation was up (ticking
   * "Only changed tasks", a note appearing), each a full schedule of both versions.
   */
  const adoptCmp = useMemo(() => {
    const scenario = open && adopting ? sheet.scenarios.find((s) => s.id === adopting) : undefined;
    return scenario ? compareScenarios(sheet, [CURRENT_SCHEDULE, scenario.id], { pool, codes, allocations: sheet.costAllocations }) : null;
  }, [open, adopting, sheet, pool, codes]);
  /**
   * The scrolling body — the long task list draws only the rows in view of it (`CompareTasks`). ⚠ STATE, not
   * a ref: the list measures against it in its own layout effect, which runs before an ancestor's
   * ref is attached — read from a ref, the first draw found no scroller and drew no rows.
   */
  const [bodyEl, setBodyEl] = useState<HTMLDivElement | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  /**
   * ⚠⚠ `useModalFocus` gives focus BACK on close, and nothing else here may (0.6.5 accessibility
   * re-walk). This effect had a second return of its own, which ran AFTER the hook's: it had read
   * `document.activeElement` once the hook had already moved focus INTO the view, so on close it held
   * an element that had left the page and fell back to the grid — overriding the hook, which had just
   * put focus back on the Scenarios panel's Compare scenarios… button (or the status bar's Compare…,
   * or the banner's Compare with live…). Opened from a button, the keyboard came back somewhere else.
   */
  useModalFocus(dialogRef, { open });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTopModalNow(dialogRef.current)) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  /**
   * Adopt's confirmation takes focus when it opens — onto its Adopt button, described by the
   * sentence saying what will change, or Cancel when adopting is blocked — and gives it back to the
   * Adopt this scenario… button that opened it when it closes (Cancel, or the adoption done). It
   * appeared below the table with focus left on the button above, so a keyboard or screen-reader
   * user was not told it was there; and both of its buttons unmount on press, dropping focus to
   * `<body>`.
   */
  const adoptOpener = useRef<HTMLElement | null>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!adopting) return;
    const box = confirmRef.current;
    const buttons = box ? [...box.querySelectorAll<HTMLButtonElement>("button")] : [];
    (buttons.find((b) => !b.disabled) ?? box)?.focus();
  }, [adopting]);
  const closeConfirm = () => {
    setAdopting(null);
    rescueFocusSoon(() => [adoptOpener.current, dialogRef.current]);
  };

  if (!open) return null;

  const options = [
    { id: CURRENT_SCHEDULE, name: CURRENT_SCHEDULE_NAME },
    ...sheet.scenarios.map((s) => {
      // ⚠ The room's OWN object, not just its id: a colleague may share a scenario under an id this
      // file's own carries too, and matching by id labelled this person's "shared by" the colleague.
      const room = sharedBy.find((r) => r.scenario === s && !r.mine);
      return { id: s.id, name: room ? `${s.name} (shared by ${room.sharedByName || room.sharedBy})` : s.name };
    }),
  ];
  const slots = Math.min(4, options.length);
  const setSlot = (i: number, id: string) => {
    const next = [...live];
    if (id === "") next.splice(i, 1);
    else next[i] = id;
    setVersions(next.filter((v, k) => v && next.indexOf(v) === k));
  };

  const exportIt = async (format: "xlsx" | "csv") => {
    const r = await conductor.dispatch("schedule.scenario.exportComparison", { versions: live, format, onlyChanged });
    const res = (r.ok ? r.result : { error: r.error }) as { text?: string; base64?: string; filename?: string; error?: string };
    if (res.error || !res.filename) return setNote({ text: res.error ?? "The comparison could not be exported.", error: true });
    try {
      let data: string | Uint8Array = res.text ?? "";
      if (res.base64) {
        const bin = atob(res.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        data = bytes;
      }
      const written = await saveArtifact({
        defaultName: `${fileStem(res.filename.replace(/\.(xlsx|csv)$/, ""))}.${format}`,
        data,
        mime: format === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        format: ARTIFACT_FORMATS[format],
        title: "Export the comparison",
      });
      setNote(written ? { text: hasTauri() ? `Written to ${written}` : `Downloaded ${written}.` } : { text: "Export cancelled." });
    } catch (e) {
      setNote({ text: `Could not write the file: ${e instanceof Error ? e.message : String(e)}`, error: true });
    }
  };

  const adopt = async (scenarioId: string) => {
    const r = await conductor.dispatch("schedule.scenario.adopt", { scenarioId, apply: true }, { consent: "proposal" });
    const res = (r.ok ? r.result : { error: r.error }) as {
      applied?: boolean;
      error?: string;
      scenario?: string;
      changed?: number;
      added?: number;
      removed?: number;
      addsColumns?: string[];
    };
    closeConfirm();
    if (!res.applied) return setNote({ text: res.error ?? "The scenario was not adopted.", error: true });
    const cols = res.addsColumns?.length ?? 0;
    setNote({
      text: `Adopted "${res.scenario}": ${res.changed} task${res.changed === 1 ? "" : "s"} changed, ${res.added} added, ${res.removed} removed${cols ? `, ${cols} column${cols === 1 ? "" : "s"} added` : ""}. Edit ▸ Undo puts the schedule back.`,
    });
  };

  const adoptScenario = adopting ? sheet.scenarios.find((s) => s.id === adopting) : undefined;

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Compare scenarios" data-scenario-compare style={backdrop} onClick={close}>
      <div style={frame} onClick={(e) => e.stopPropagation()}>
        {(() => {
          const tabsMeta: readonly [CompareRibbonTab, string, RibbonIconName][] = [
            ["versions", tr("Versions"), "compare"],
            ["export", tr("Export"), "export"],
          ];
          return (
            <div data-board-ribbon="true" data-ribbon-open={!ribbonCollapsed ? "true" : "false"}>
              <div data-ribbon-tabs="true">
                <div data-ribbon-strip-item="true">
                  <RibbonIcon name="compare" />
                  <strong style={{ fontSize: 13 }}>Compare scenarios</strong>
                  {live.length >= 1 && (
                    <span style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                      vs {nameOf(options, live[0])}
                    </span>
                  )}
                </div>
                <div
                  role="tablist"
                  aria-label={tr("Scenario comparison ribbon")}
                  data-ribbon-tablist="true"
                  onKeyDown={(e) =>
                    onRibbonTabListKeyDown(e, COMPARE_RIBBON_TABS, compareTab, (next) => {
                      setCompareTab(next);
                      setRibbonCollapsed(false);
                    })
                  }
                >
                  {tabsMeta.map(([id, label, icon]) => {
                    const isOpen = !ribbonCollapsed && compareTab === id;
                    const isRemembered = ribbonCollapsed && compareTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        data-ribbon-tab={id}
                        data-ribbon-remembered={isRemembered ? "true" : undefined}
                        aria-selected={isOpen}
                        onClick={() => {
                          if (isOpen) {
                            setRibbonCollapsed(true);
                          } else {
                            setCompareTab(id);
                            setRibbonCollapsed(false);
                          }
                        }}
                      >
                        <RibbonIcon name={icon} />
                        <span>{label}</span>
                        {isOpen && <span data-ribbon-tab-flag="true" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
                <span style={{ flex: 1 }} />
                <div data-ribbon-strip-item="true">
                  {/*
                    ⚠ A polite live region that is ALWAYS there (0.6.5 accessibility re-walk): "Adopted …",
                    "Downloaded …", "Could not write the file" were shown and never said, because the note
                    arrived already holding its text and a live region speaks only when its text changes.
                  */}
                  <span data-compare-note role="status" style={{ fontSize: 11, color: note?.error ? "var(--danger)" : "var(--text-dim)" }}>
                    {note?.text ?? ""}
                  </span>
                  <button type="button" data-ribbon-btn="" onClick={close}>
                    <RibbonIcon name="clear" size={11} />
                    <span>Close</span>
                  </button>
                  <button
                    type="button"
                    data-ribbon-collapse
                    aria-expanded={!ribbonCollapsed}
                    title={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
                    aria-label={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
                    onClick={() => setRibbonCollapsed((v) => !v)}
                  >
                    <RibbonIcon name={ribbonCollapsed ? "chevronDown" : "chevronUp"} size={12} />
                  </button>
                </div>
              </div>

              {!ribbonCollapsed && (
                <div
                  key={compareTab}
                  data-ribbon-tray="true"
                  role="tabpanel"
                  aria-label={tr(compareTab === "versions" ? "Versions" : "Export")}
                >
                  {compareTab === "versions" && (
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true" style={{ flexWrap: "wrap" }}>
                        {Array.from({ length: slots }, (_, i) => (
                          <label key={i} style={{ display: "inline-flex", gap: 4, alignItems: "center", fontSize: 11 }}>
                            <span style={{ color: "var(--text-dim)" }}>{i === 0 ? "Measure against" : `Version ${i + 1}`}</span>
                            <Select
                              ariaLabel={i === 0 ? "The version the others are measured against" : `Version ${i + 1}`}
                              value={live[i] ?? ""}
                              onChange={(v) => setSlot(i, v)}
                              style={{ ...field, height: 24, fontSize: 11, padding: "0 6px" }}
                              options={[
                                ...(i >= 2 ? [{ value: "", label: "(none)" }] : []),
                                ...(i >= live.length && i < 2 ? [{ value: "", label: "Choose…" }] : []),
                                ...options.map((o) => ({
                                  value: o.id,
                                  label: o.name,
                                  disabled: live.includes(o.id) && live[i] !== o.id,
                                })),
                              ]}
                            />
                          </label>
                        ))}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Compare Against")}</div>
                    </div>
                  )}

                  {compareTab === "export" && (
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button type="button" data-ribbon-btn="" disabled={!cmp || "error" in cmp || !!cmp.blocked} onClick={() => void exportIt("xlsx")}>
                          <RibbonIcon name="csv" />
                          <span>Export as XLSX…</span>
                        </button>
                        <button type="button" data-ribbon-btn="" disabled={!cmp || "error" in cmp || !!cmp.blocked} onClick={() => void exportIt("csv")}>
                          <RibbonIcon name="csv" />
                          <span>Export as CSV…</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Spreadsheets")}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        <div ref={setBodyEl} style={{ overflow: "auto", flex: 1, padding: 12, fontSize: 12 }}>
          {!cmp ? (
            <Dim>Choose at least two versions to compare.</Dim>
          ) : "error" in cmp ? (
            <div style={{ color: "var(--danger)" }}>⚠ {cmp.error}</div>
          ) : (
            <>
              {cmp.blocked && <div style={{ color: "var(--danger)", marginBottom: 8 }}>⚠ {cmp.blocked}</div>}
              <Summary
                cmp={cmp}
                showing={showing}
                onShow={(id) => {
                  void conductor.dispatch("view.compareScenario", { scenario: id });
                  // ⚠ The view covers the Gantt, so showing a scenario on it closes the view; the
                  // status bar says what the ghost bars are and reopens this.
                  if (id) close();
                }}
                onAdopt={(id) => {
                  adoptOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                  setAdopting(id);
                }}
              />

              {adoptScenario && adoptCmp && !("error" in adoptCmp) && (
                <div ref={confirmRef} tabIndex={-1} data-adopt-confirm role="group" aria-label={`Adopt ${adoptScenario.name}`} style={confirmBox}>
                  <div id="adopt-confirm-words" style={{ marginBottom: 6, lineHeight: 1.5 }}>
                    {adoptCmp.blocked ?? adoptCmp.sides[1].blocked ?? adoptionSentence(adoptCmp, adoptScenario, sheet)}
                  </div>
                  <button
                    className="btn"
                    aria-describedby="adopt-confirm-words"
                    disabled={!!(adoptCmp.blocked ?? adoptCmp.sides[1].blocked)}
                    onClick={() => void adopt(adoptScenario.id)}
                  >
                    Adopt "{adoptScenario.name}"
                  </button>{" "}
                  <button className="tool" aria-describedby="adopt-confirm-words" onClick={closeConfirm}>
                    Cancel
                  </button>
                </div>
              )}

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", margin: "14px 0 6px" }}>
                <strong>Tasks</strong>
                <label style={{ display: "flex", gap: 4, alignItems: "center", color: "var(--text-dim)" }}>
                  <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
                  Only changed tasks
                </label>
                <input
                  type="search"
                  value={taskQuery}
                  onChange={(e) => setTaskQuery(e.target.value)}
                  placeholder="Search tasks…"
                  aria-label="Search compared tasks"
                  data-compare-task-search
                  style={{
                    padding: "2px 6px",
                    fontSize: 11,
                    background: "var(--bg-app)",
                    color: "var(--text)",
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    minWidth: 140,
                  }}
                />
                <div role="group" aria-label="Filter by schedule delta" style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
                  {(
                    [
                      ["all", "All"],
                      ["slipped", "Slipped"],
                      ["improved", "Improved"],
                      ["critical", "Critical changed"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className="tool"
                      data-compare-delta-filter={id}
                      aria-pressed={deltaFilter === id}
                      onClick={() => setDeltaFilter(id)}
                      style={{
                        fontSize: 11,
                        padding: "2px 7px",
                        borderColor: deltaFilter === id ? "var(--accent)" : undefined,
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span style={{ color: "var(--text-dim)" }}>
                  {cmp.tasks.filter((t) => t.changed).length} of {cmp.tasks.length} differ
                </span>
              </div>
              <CompareTasks
                cmp={cmp}
                onlyChanged={onlyChanged}
                taskQuery={taskQuery}
                deltaFilter={deltaFilter}
                onJumpRow={(rowId) => {
                  useSheetStore.getState().select(rowId as never, null);
                  close();
                }}
                scrollEl={bodyEl}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const nameOf = (options: { id: string; name: string }[], id: string) => options.find((o) => o.id === id)?.name ?? id;

const money = (v: number | null) => (v === null ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: 0 }));
const signedMoney = (v: number | null) => (v === null ? "" : v === 0 ? "no change" : `${v > 0 ? "+" : "−"}${money(Math.abs(v))}`);
const count = (n: number | null) => (n === null ? "—" : String(n));

function Summary({
  cmp,
  showing,
  onShow,
  onAdopt,
}: {
  cmp: ScenarioComparison;
  showing: string | null;
  onShow: (id: string | null) => void;
  onAdopt: (id: string) => void;
}) {
  const sides = cmp.sides;
  const row = (label: string, cell: (s: CompareSide, i: number) => React.ReactNode, key = label) => (
    <tr key={key}>
      <th scope="row" style={th}>{label}</th>
      {sides.map((s, i) => (
        <td key={s.id} style={td}>
          {s.blocked && label !== "Finish" ? "" : cell(s, i)}
        </td>
      ))}
    </tr>
  );
  const codeRows = new Map<string, string>();
  for (const s of sides) for (const c of s.costByCode ?? []) if (!codeRows.has(c.codeId)) codeRows.set(c.codeId, c.label);
  return (
    <table data-compare-summary style={{ borderCollapse: "collapse", width: "100%" }}>
      <thead>
        <tr>
          <th style={th} />
          {sides.map((s, i) => (
            <th key={s.id} scope="col" style={{ ...th, textAlign: "left" }}>
              {s.name}
              {i === 0 && <span style={{ color: "var(--text-dim)", fontWeight: 400 }}> · measured against</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {row("Finish", (s, i) =>
          s.blocked ? (
            <span style={{ color: "var(--danger)" }}>⚠ {s.blocked}</span>
          ) : (
            <>
              {s.finish}
              {i > 0 && s.finishDeltaDays !== null && (
                <span style={{ color: tone(s.finishDeltaDays) }}> ({finishWords(s.finishDeltaDays)})</span>
              )}
            </>
          ),
        )}
        {row("Critical path float", (s) => (s.criticalFloat === null ? "—" : `${s.criticalFloat}d`))}
        {row("Critical tasks", (s, i) => (
          <>
            {count(s.criticalCount)}
            {i > 0 && (s.becameCritical > 0 || s.leftCritical > 0) && (
              <span style={{ color: "var(--text-dim)" }}>
                {" "}
                ({s.becameCritical} joined, {s.leftCritical} left)
              </span>
            )}
          </>
        ))}
        {row("Cost", (s, i) => (
          <>
            {money(s.cost)}
            {i > 0 && s.costDelta !== null && <span style={{ color: tone(s.costDelta) }}> ({signedMoney(s.costDelta)})</span>}
          </>
        ))}
        {[...codeRows].map(([codeId, label]) =>
          row(`Cost — ${label}`, (s) => money(s.costByCode?.find((c) => c.codeId === codeId)?.total ?? null), `code:${codeId}`),
        )}
        {row("Tasks changed", (s, i) => (i === 0 ? "" : String(s.changedCount)))}
        <tr>
          <th style={th} />
          {sides.map((s) => (
            <td key={s.id} style={td}>
              {!s.isCurrent && (
                <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button className="tool" onClick={() => onShow(showing === s.id ? null : s.id)}>
                    {showing === s.id ? "Hide from the Gantt" : "Show on the Gantt"}
                  </button>
                  <button className="btn" disabled={!!s.blocked} onClick={() => onAdopt(s.id)}>
                    Adopt this scenario…
                  </button>
                </span>
              )}
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

/**
 * Above this many tasks the list draws only the rows in view of the scroll (`WindowedTaskRows`).
 *
 * ⚠ Why (0.6.5 performance pass): every changed task was a table row of four cells, so comparing
 * four versions of a 6,700-row programme put ~6,000 rows (~100,000 elements) into the page and
 * opening the view took ~2.9 s, nearly all of it building them. A list this long or shorter is
 * drawn whole, exactly as before.
 */
export const TASK_LIST_WINDOW_FROM = 200;

export type DeltaFilter = "all" | "slipped" | "improved" | "critical";

export function matchesDeltaFilter(t: TaskComparison, filter: DeltaFilter): boolean {
  if (filter === "all") return true;
  const sideDiffs = t.diffs.slice(1);
  if (filter === "slipped") return sideDiffs.some((d) => (d.finishDays ?? 0) > 0);
  if (filter === "improved") return sideDiffs.some((d) => (d.finishDays ?? 0) < 0);
  return sideDiffs.some((d) => Boolean(d.critical));
}

export function CompareTasks({
  cmp,
  onlyChanged,
  taskQuery = "",
  deltaFilter = "all",
  onJumpRow,
  scrollEl,
}: {
  cmp: ScenarioComparison;
  onlyChanged: boolean;
  taskQuery?: string;
  deltaFilter?: DeltaFilter;
  onJumpRow?: (rowId: string) => void;
  scrollEl: HTMLDivElement | null;
}) {
  const needle = taskQuery.trim().toLowerCase();
  const rows = cmp.tasks.filter((t) => {
    if (onlyChanged && !t.changed) return false;
    if (needle && !t.name.toLowerCase().includes(needle)) return false;
    if (deltaFilter !== "all" && !matchesDeltaFilter(t, deltaFilter)) return false;
    return true;
  });
  if (rows.length === 0) {
    const emptyMsg = needle || deltaFilter !== "all"
      ? "No task matches these filters."
      : onlyChanged
        ? "No task differs between these versions."
        : "No tasks.";
    return <Dim>{emptyMsg}</Dim>;
  }
  const windowed = rows.length > TASK_LIST_WINDOW_FROM;
  return (
    <table
      data-compare-tasks
      // ⚠ Windowed, the columns are FIXED: sized by content, they would change width as rows
      // scroll in and out. The row count is stated for assistive technology, which sees only the
      // rows drawn.
      style={windowed ? { borderCollapse: "collapse", width: "100%", tableLayout: "fixed" } : { borderCollapse: "collapse", width: "100%" }}
      aria-rowcount={windowed ? rows.length + 1 : undefined}
    >
      <thead>
        <tr>
          <th scope="col" style={{ ...th, textAlign: "left" }}>Task</th>
          {cmp.sides.map((s) => (
            <th key={s.id} scope="col" style={{ ...th, textAlign: "left" }}>
              {s.name}
            </th>
          ))}
        </tr>
      </thead>
      {windowed ? (
        <WindowedTaskRows rows={rows} cmp={cmp} scrollEl={scrollEl} onJumpRow={onJumpRow} />
      ) : (
        <tbody>{rows.map((t) => taskRow(t, cmp, undefined, onJumpRow))}</tbody>
      )}
    </table>
  );
}

/** One task's row. `windowed` adds what the windowed list needs to measure and number it. */
function taskRow(
  t: TaskComparison,
  cmp: ScenarioComparison,
  windowed?: { index: number; measure: (el: Element | null) => void },
  onJumpRow?: (rowId: string) => void,
) {
  return (
    <tr
      key={t.rowId}
      data-task-row={t.rowId}
      {...(windowed ? { ref: windowed.measure, "data-index": windowed.index, "aria-rowindex": windowed.index + 2 } : {})}
    >
      <th scope="row" style={windowed ? { ...th, fontWeight: 400, whiteSpace: "normal", overflowWrap: "anywhere" } : { ...th, fontWeight: 400 }}>
        {onJumpRow ? (
          <button
            type="button"
            data-compare-jump-row={t.rowId}
            onClick={() => onJumpRow(t.rowId)}
            title="Select this row on the sheet"
            style={{
              background: "none",
              border: 0,
              padding: 0,
              font: "inherit",
              color: "inherit",
              cursor: "pointer",
              textAlign: "left",
              textDecoration: "underline",
              textDecorationColor: "var(--border)",
            }}
          >
            {t.name}
          </button>
        ) : (
          t.name
        )}
      </th>
      {t.states.map((st, i) => {
        const d = t.diffs[i];
        const words = i === 0 ? "" : describeTaskDiff(d);
        return (
          <td key={cmp.sides[i].id} style={td}>
            {st ? (
              <>
                <div>
                  {st.start} → {st.finish}
                </div>
                <div style={{ color: "var(--text-dim)", fontSize: 11 }}>
                  {st.durationDays !== null ? `${st.durationDays}d · ` : ""}float {st.totalFloat === null ? "—" : `${st.totalFloat}d`}
                  {st.critical ? " · critical" : ""}
                </div>
              </>
            ) : (
              <div style={{ color: "var(--text-dim)" }}>—</div>
            )}
            {words && words !== "no change" && (
              <div data-change style={{ fontSize: 11, color: d.status === "removed" ? "var(--danger)" : "var(--accent)" }}>
                {words}
              </div>
            )}
          </td>
        );
      })}
    </tr>
  );
}

/**
 * A long task list, drawn only where the view's body has scrolled to — the rows above and below are
 * one spacer each, as tall as the rows they stand for. Each drawn row is measured, so a row whose
 * name or change words wrap takes the height it needs.
 */
function WindowedTaskRows({
  rows,
  cmp,
  scrollEl,
  onJumpRow,
}: {
  rows: TaskComparison[];
  cmp: ScenarioComparison;
  scrollEl: HTMLDivElement | null;
  onJumpRow?: (rowId: string) => void;
}) {
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  // Where the rows start within the scrolling body — below the summary, which can change height.
  const [margin, setMargin] = useState(0);
  useLayoutEffect(() => {
    const el = scrollEl;
    const body = bodyRef.current;
    if (!el || !body) return;
    const at = Math.round(body.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop);
    if (at !== margin) setMargin(at);
  });
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollEl,
    estimateSize: () => 58,
    overscan: 12,
    scrollMargin: margin,
    getItemKey: (i) => rows[i]!.rowId,
  });
  const items = virtualizer.getVirtualItems();
  const above = items.length > 0 ? items[0]!.start - margin : 0;
  const below = items.length > 0 ? virtualizer.getTotalSize() - (items[items.length - 1]!.end - margin) : 0;
  const spacer = (height: number) => (
    <tr aria-hidden="true">
      <td colSpan={cmp.sides.length + 1} style={{ height, padding: 0, border: 0 }} />
    </tr>
  );
  return (
    <tbody ref={bodyRef}>
      {above > 0 && spacer(above)}
      {items.map((v) => taskRow(rows[v.index]!, cmp, { index: v.index, measure: virtualizer.measureElement }, onJumpRow))}
      {below > 0 && spacer(below)}
    </tbody>
  );
}

const tone = (n: number) => (n > 0 ? "var(--danger)" : n < 0 ? "var(--success, var(--accent))" : "var(--text-dim)");

function Dim({ children }: { children: React.ReactNode }) {
  return <div style={{ color: "var(--text-dim)" }}>{children}</div>;
}

const th: React.CSSProperties = {
  textAlign: "left",
  padding: "4px 8px",
  borderBottom: "1px solid var(--border)",
  verticalAlign: "top",
  whiteSpace: "nowrap",
};
const td: React.CSSProperties = { padding: "4px 8px", borderBottom: "1px solid var(--border)", verticalAlign: "top" };
const field: React.CSSProperties = {
  background: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  font: "inherit",
  fontSize: 12,
  padding: "2px 4px",
};
const confirmBox: React.CSSProperties = {
  border: "1px solid var(--border)",
  borderRadius: 6,
  padding: 10,
  marginTop: 10,
  background: "var(--bg-panel)",
};
const backdrop: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  // ⚠ 60, the report, dashboard and snapshot views' layer — see `theme/popupStacking.test.ts`.
  zIndex: 60,
};
const frame: React.CSSProperties = {
  width: "min(1280px, 96vw)",
  height: "min(860px, 92vh)",
  display: "flex",
  flexDirection: "column",
  background: "var(--bg-app)",
  color: "var(--text)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  overflow: "hidden",
};
