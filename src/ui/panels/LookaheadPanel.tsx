/**
 * §5.5's look-ahead — "the construction working artifact".
 *
 * ⚠⚠ **The engine has existed since Phase 3 and only an agent could reach it.**
 * `schedule.lookAhead` is registered and complete; there was no screen. That is
 * defensible for a *scheduler's* tool and indefensible for this one — §5.5 asks
 * for something "printable at a size that survives a site office wall", read by
 * a foreman who is not going to open a command palette.
 *
 * ⚠ The selection rule is the feature, so the panel names it rather than
 * presenting a filtered list: **active or starting in the window, plus unstarted
 * predecessors**. A row pulled in from outside says what it is holding up, which
 * is the sentence the whole clause exists for — the reason a wall cannot go up
 * next week is usually a task nowhere near next week.
 *
 * ⚠⚠ **What the window is anchored to is shown, always.** §5.5's window rolls
 * "from the data date" and invariant 1 keeps the engine off the clock. A look-ahead
 * whose origin is invisible is un-reproducible: "the three-week look-ahead" is not
 * a document, "the three-week look-ahead as of the 14th" is. Since 2026-10-03 it can
 * also start today or next Monday and be stepped a week at a time, which makes the
 * header line MORE necessary, not less: it names the anchor and the step every time.
 *
 * ## Fleshed out, 2026-10-03 (decided: the panel was rough; more choices of length in weeks, and
 * the look-ahead viewable in the Gantt or the Calendar)
 *
 * - Presets 1, 2, 3, 4, 6, 8, 12 weeks, and a LABELLED custom length in weeks or days.
 * - Start from the data date, today or next Monday; step a week earlier or later.
 * - "Show in Gantt" / "Show in Calendar" put the MAIN view into look-ahead mode
 *   (`view.lookAhead`); clicking a row here selects it there and scrolls it into view.
 * - A wall print (PDF, with bars) beside the spreadsheet.
 * - Everything but the step is remembered with the schedule (`Sheet.lookAhead`).
 *
 * ⚠ Every control dispatches a registered action (invariant 9) — `schedule.setLookAhead`,
 * `view.lookAhead`, the two exports — so an agent can do exactly what this panel does.
 *
 * ⚠ Laid out for the rail's 220px floor, like `ResourcesPanel` — everything
 * stacks, each control under its own label, and nothing here is a two-column form.
 */

import { useMemo, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { lookaheadFor, type LookaheadRow } from "../../engine/lookahead";
import {
  anchorLabel,
  lengthLabel,
  LOOKAHEAD_PRESETS,
  LOOKAHEAD_PRINT_SIZES,
  LOOKAHEAD_START_LABELS,
  LOOKAHEAD_STARTS,
  LookaheadSettingsSchema,
  parseLength,
  type LookaheadUnit,
} from "../../model/lookAheadSettings";
import { pageSize } from "../../output/template";
import { hasOwnerColumn } from "../../model/owner";
import { lookaheadReaders } from "../../model/lookaheadReaders";
import { conductor } from "../../conductor/actions";
import { jumpTo } from "../../conductor/search";
import { timelineReveal } from "../../model/timelineSurface";
import { openPanel } from "../../model/viewSurfaces";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { hasTauri } from "../../ipc/commands";
import { todayLocal } from "../../render/gantt/viewport";
import { specRef } from "../../specRef";
import { noteFor, type DocumentNote } from "./documentNote";
import { useT } from "../../i18n";

type Exported = { error?: string; filename?: string; mime?: string; base64?: string };

export function LookaheadPanel() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const pool = useResourcePoolStore((s) => s.pool);
  const offsetWeeks = useSheetStore((s) => s.view.lookAhead?.offsetWeeks ?? 0);
  const showing = useSheetStore((s) => s.view.lookAhead?.showing ?? null);

  /** The remembered settings — `Sheet.lookAhead`, parsed so a file written before it reads as the defaults. */
  const settings = useMemo(() => LookaheadSettingsSchema.parse(sheet.lookAhead ?? {}), [sheet.lookAhead]);

  // ⚠ The custom field keeps its OWN text while somebody types: "1" on the way to "10" is not a
  // window anyone chose, and a field that snapped back to the last valid length mid-keystroke
  // would fight them. The setting changes only when the text is a valid length.
  const [customText, setCustomText] = useState<string | null>(null);
  const [customUnit, setCustomUnit] = useState<LookaheadUnit | null>(null);
  const [search, setSearch] = useState("");
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [constrainedOnly, setConstrainedOnly] = useState(false);
  const unit = customUnit ?? settings.unit;
  // ⚠ Kept with the schedule it was written about, and dropped when that schedule is replaced —
  // `documentNote.ts`. `at` is the epoch the message belongs to: an export's, from when it began.
  const epoch = useSheetStore((s) => s.documentEpoch);
  const [noteState, setNoteState] = useState<DocumentNote | null>(null);
  const note = noteFor(noteState, epoch);
  const setNote = (text: string | null, at: number = useSheetStore.getState().documentEpoch) =>
    setNoteState(text === null ? null : { text, epoch: at });

  const set = (params: Record<string, unknown>) => void conductor.dispatch("schedule.setLookAhead", params);

  const la = useMemo(() => {
    if (!derived) return null;
    return lookaheadFor(sheet, derived, settings, {
      today: todayLocal(),
      offsetWeeks,
      // ⚠ Gated on §7.2 inside, not on the pool being empty: resourcing off
      // means assignments are kept but mean nothing, and a crew column filled
      // from them would contradict the Resources panel two icons away. The SAME
      // readers the export and the pack take, so their flags match these.
      ...lookaheadReaders(sheet, pool),
    });
  }, [sheet, derived, settings, offsetWeeks, pool]);

  /**
   * §5.5's "Exportable to PDF and XLSX in one action" — the window ON SCREEN, not a default one.
   * ⚠ Through the registered action, so an agent asking for the same window gets the same bytes,
   * and saved here because an action an agent dispatches must not open a file chooser (the
   * `HistoryPanel` pattern). The step is passed explicitly: it is the one thing not remembered.
   */
  const exportAs = async (kind: "xlsx" | "pdf") => {
    // ⚠ The epoch the export BEGAN in: a file chosen after the schedule was replaced is still the old one's.
    const at = useSheetStore.getState().documentEpoch;
    const say = (text: string | null) => setNote(text, at);
    say(kind === "pdf" ? "Plotting the wall print…" : null);
    const action = kind === "pdf" ? "schedule.exportLookAheadPdf" : "schedule.exportLookAheadXlsx";
    const r = await conductor.dispatch(action, { offsetWeeks });
    const res = (r.ok ? r.result : { error: r.error }) as Exported;
    if (res.error || !res.base64 || !res.filename) return say(res.error ?? "Nothing to export.");
    const bin = atob(res.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    let written: string | null;
    try {
      written = await saveArtifact({
        defaultName: res.filename,
        data: bytes,
        mime: res.mime ?? (kind === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        format: ARTIFACT_FORMATS[kind],
        title: kind === "pdf" ? "Export the look-ahead wall print" : "Export the look-ahead",
      });
    } catch (e) {
      return say(`Could not write the file: ${e instanceof Error ? e.message : String(e)}`);
    }
    // ⚠ Cancelling is not exporting, and must not report success.
    say(written ? (hasTauri() ? `Written to ${written}` : `Downloaded ${written}.`) : "Export cancelled.");
  };

  /**
   * Ruling 3 — a row clicked here is SELECTED in the grid and the Gantt and scrolled into
   * view. ⚠ Through `jumpTo`, search's own "take me to this row", so a folded phase above it is
   * unfolded the same way; and a row a filter hides is SAID, never un-filtered behind somebody's back.
   */
  const goTo = (rowId: string) => {
    // The schedule forward — unless the look-ahead is being read on the calendar, which shows the
    // selection too and should not be swapped out from under the person reading it.
    if (showing?.target !== "calendar") openPanel("schedule");
    const r = jumpTo({ kind: "row", id: rowId });
    if ("error" in r) return setNote(String(r.error));
    // ⚠ Not while the look-ahead is SHOWING: the view draws the look-ahead's rows then, and the
    // filter `jumpTo` measures against is set aside, so the row is on screen whatever it says.
    setNote(r.hiddenByFilter && !showing ? "That row is hidden by the current filter — clear it, or show the look-ahead in the Gantt, to see it." : null);
    // ⚠ A frame later: an unfolded phase has to be drawn before its row has a line to scroll to.
    requestAnimationFrame(() => void timelineReveal(rowId));
  };

  const nameOf = (rowId: string) => la?.la.rows.find((r) => r.rowId === rowId)?.name ?? rowId;

  /**
   * §5.5's "area, contractor, trade or any column".
   *
   * ⚠ **The first column is excluded, and driving is what showed why.** It was
   * offered as "Group by Task name", which puts every row in a group of one —
   * a control that looks like grouping and is a no-op with extra headings.
   * §5.5's own examples are all attributes many rows share.
   */
  const groupable = sheet.columns
    .slice(1)
    .filter((c) => !c.system || c.system === "owner");
  const groupBy = settings.groupBy && groupable.some((c) => c.id === settings.groupBy) ? settings.groupBy : "";

  const isPreset = settings.unit === "weeks" && (LOOKAHEAD_PRESETS as readonly number[]).includes(settings.length);
  const customShown = customText ?? (isPreset ? "" : String(settings.length));
  const customValid = customText === null || customText.trim() === "" || parseLength(customText, unit) !== null;

  return (
    <div className="rail-panel-body">
      <div className="rail-card" style={{ gap: 6 }}>
        <div className="rail-card-head" style={{ fontSize: 11, color: "var(--text-dim)" }}>
          {tr("Look-ahead")}
        </div>

        {!derived ? (
          <Note>
            This sheet has no schedule enabled{specRef("§1.2")}, so there is no window to
            open.
          </Note>
        ) : (
          <>
            {/* ---- how long ---- */}
            <Label id="la-length">Window length</Label>
            <div role="group" aria-labelledby="la-length" style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 6 }}>
              {LOOKAHEAD_PRESETS.map((w) => {
                const on = settings.unit === "weeks" && settings.length === w;
                return (
                  <button
                    key={w}
                    aria-pressed={on}
                    data-preset={w}
                    data-lookahead-preset={w}
                    onClick={() => {
                      setCustomText(null);
                      setCustomUnit(null);
                      set({ weeks: w });
                    }}
                    title={`${w} ${w === 1 ? "week" : "weeks"}`}
                    style={{ ...chip, ...(on ? chipOn : {}) }}
                  >
                    {w} wk
                  </button>
                );
              })}
            </div>

            {/* ⚠ §5.5 is "3 weeks and 6 weeks as presets, **any window configurable**" — the
                presets are a shortcut, not the offer. Labelled, because a bare number box under a
                row of buttons read as nothing in particular (found rough, 2026-10-03). */}
            <Label htmlFor="la-custom">Custom length</Label>
            <div style={{ display: "flex", gap: 4, marginBottom: 2 }}>
              <input
                id="la-custom"
                value={customShown}
                placeholder={isPreset ? "e.g. 5" : undefined}
                onChange={(e) => {
                  setCustomText(e.target.value);
                  const n = parseLength(e.target.value, unit);
                  if (n !== null) set(unit === "weeks" ? { weeks: n } : { days: n });
                }}
                onBlur={() => setCustomText(null)}
                inputMode="numeric"
                aria-invalid={!customValid}
                style={{ ...field, flex: 1, minWidth: 0, border: `1px solid ${customValid ? "var(--border)" : "var(--danger)"}` }}
              />
              <select
                aria-label="Custom length unit"
                value={unit}
                onChange={(e) => {
                  const u = e.target.value as LookaheadUnit;
                  setCustomUnit(u);
                  // Re-read whatever is in the box in the new unit, so "10" + Days means 10 days.
                  const n = parseLength(customShown, u);
                  if (n !== null) set(u === "weeks" ? { weeks: n } : { days: n });
                }}
                style={{ ...field, width: "auto" }}
              >
                <option value="weeks">weeks</option>
                <option value="days">days</option>
              </select>
            </div>
            {!customValid && (
              <div style={{ color: "var(--danger)", fontSize: 10, marginBottom: 4 }}>
                A whole number of {unit}, from 1 to {unit === "weeks" ? 52 : 366}.
              </div>
            )}

            {/* ---- where it starts, and moving it ---- */}
            <Label htmlFor="la-start" style={{ marginTop: 6 }}>Starts from</Label>
            <select
              id="la-start"
              value={settings.start}
              onChange={(e) => set({ start: e.target.value, offsetWeeks: 0 })}
              style={{ ...field, marginBottom: 4 }}
            >
              {LOOKAHEAD_STARTS.map((s) => (
                <option key={s} value={s}>
                  {LOOKAHEAD_START_LABELS[s]}
                </option>
              ))}
            </select>
            <div role="group" aria-label="Move the window" style={{ display: "flex", gap: 4, marginBottom: 6 }}>
              <button onClick={() => set({ step: -1 })} style={{ ...chip, flex: 1 }} title="Move the window a week earlier">
                ‹ Week earlier
              </button>
              <button onClick={() => set({ step: 1 })} style={{ ...chip, flex: 1 }} title="Move the window a week later">
                Week later ›
              </button>
            </div>
            {offsetWeeks !== 0 && (
              <button onClick={() => set({ offsetWeeks: 0 })} style={{ ...chip, width: "100%", marginBottom: 6 }}>
                Back to {LOOKAHEAD_START_LABELS[settings.start].toLowerCase()}
              </button>
            )}

            {/* ---- what it shows ---- */}
            <Label htmlFor="la-group">Group by</Label>
            <select
              id="la-group"
              value={groupBy}
              onChange={(e) => set({ groupBy: e.target.value || null })}
              style={{ ...field, marginBottom: 6 }}
            >
              <option value="">No grouping</option>
              {groupable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={settings.includePredecessors}
                onChange={(e) => set({ includePredecessors: e.target.checked })}
              />
              <span style={{ color: "var(--text)", fontSize: 11 }}>Show what is holding it up</span>
            </label>

            {/* ⚠⚠ Turning the second clause off makes this something else, and
                the panel says so rather than letting a quieter list read as a
                shorter programme. */}
            {!settings.includePredecessors && (
              <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4, lineHeight: 1.5 }}>
                Off, so this is a date filter rather than a look-ahead. The unstarted
                predecessors are what make it a constraints document{specRef("§5.5")}.
              </div>
            )}

            {/* ---- see it big ---- */}
            <Label style={{ marginTop: 10 }}>See it full size</Label>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                onClick={() => void conductor.dispatch("view.lookAhead", { in: "gantt" })}
                aria-pressed={showing?.target === "gantt"}
                style={{ ...chip, flex: 1, ...(showing?.target === "gantt" ? chipOn : {}) }}
                title="Show only these rows in the main Gantt and grid, fitted to the window"
              >
                Show in Gantt
              </button>
              <button
                onClick={() => void conductor.dispatch("view.lookAhead", { in: "calendar" })}
                aria-pressed={showing?.target === "calendar"}
                style={{ ...chip, flex: 1, ...(showing?.target === "calendar" ? chipOn : {}) }}
                title="Show only these rows on the calendar, over the window's weeks"
              >
                Show in Calendar
              </button>
            </div>
            {showing && (
              <button
                onClick={() => void conductor.dispatch("view.lookAhead", { on: false })}
                style={{ ...chip, width: "100%", marginTop: 4 }}
                title="Go back to the view as it was (Esc)"
              >
                Exit the look-ahead view
              </button>
            )}

            {/* ---- take it away ---- */}
            <Label style={{ marginTop: 10 }}>Export</Label>
            <button
              onClick={() => void exportAs("xlsx")}
              style={{ ...chip, width: "100%" }}
              title="This window, grouping and all, with each row's constraints in a column"
            >
              Export as a spreadsheet…
            </button>
            <Label htmlFor="la-print" style={{ marginTop: 6 }}>Wall print size</Label>
            <div style={{ display: "flex", gap: 4 }}>
              <select
                id="la-print"
                value={settings.printSize}
                onChange={(e) => set({ printSize: e.target.value })}
                style={{ ...field, width: "auto" }}
              >
                {LOOKAHEAD_PRINT_SIZES.map((id) => (
                  <option key={id} value={id}>
                    {pageSize(id)?.label ?? id}
                  </option>
                ))}
              </select>
              <button
                onClick={() => void exportAs("pdf")}
                style={{ ...chip, flex: 1 }}
                title="One large sheet with the bars over the window and the foreman's columns, then every constraint in full"
              >
                Export wall print (PDF)…
              </button>
            </div>
            {note && (
              <div role="status" style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 4 }}>{note}</div>
            )}
          </>
        )}
      </div>

      {la && (
        <>
          <div
            data-lookahead-window
            style={{
              padding: "6px 12px",
              borderBottom: "1px solid var(--border)",
              color: "var(--text-dim)",
              fontSize: 10,
              lineHeight: 1.6,
            }}
          >
            {/* ⚠ The origin AND any step, not just the window — see the header. */}
            <div style={{ color: "var(--text)", fontSize: 11 }}>
              {lengthLabel(settings)} · {la.window.from} → {la.window.to}
            </div>
            <div>Anchored to {anchorLabel(la.window, { dataDateIsFallback: la.dataDateIsFallback })}</div>
            {/* Invariant 8: the counts, so a short list is legible as a short
                list rather than as something that went missing. */}
            <div>
              {la.la.counts.starting} starting · {la.la.counts.active} already under way ·{" "}
              {la.la.counts.predecessor} holding work up ·{" "}
              {la.la.rows.filter((r) => r.flags.length > 0).length} with constraints
            </div>
            <div>Click a row to select it in the schedule.</div>
            <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 5 }}>
              <input
                type="search"
                data-lookahead-search
                aria-label={tr("Filter look-ahead tasks")}
                placeholder={tr("Filter look-ahead tasks…")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ ...field, fontSize: 11 }}
              />
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                {(
                  [
                    ["critical", tr("Critical"), criticalOnly, () => setCriticalOnly((v) => !v)],
                    ["overdue", tr("Overdue"), overdueOnly, () => setOverdueOnly((v) => !v)],
                    ["constrained", tr("Constrained"), constrainedOnly, () => setConstrainedOnly((v) => !v)],
                  ] as const
                ).map(([key, label, active, toggle]) => (
                  <button
                    key={key}
                    type="button"
                    data-lookahead-filter={key}
                    aria-pressed={active}
                    onClick={toggle}
                    style={{
                      ...chip,
                      padding: "2px 6px",
                      fontSize: 10,
                      ...(active ? chipOn : {}),
                    }}
                  >
                    {label}
                  </button>
                ))}
                {(search.trim() || criticalOnly || overdueOnly || constrainedOnly) && (
                  <button
                    type="button"
                    data-lookahead-filter-clear
                    onClick={() => {
                      setSearch("");
                      setCriticalOnly(false);
                      setOverdueOnly(false);
                      setConstrainedOnly(false);
                    }}
                    style={{ ...chip, padding: "2px 6px", fontSize: 10 }}
                  >
                    {tr("Clear")}
                  </button>
                )}
              </div>
            </div>
          </div>

          {(() => {
            const q = search.trim().toLowerCase();
            const cutoff = sheet.schedule.dataDate ?? la.window.from;
            const filtering = Boolean(q || criticalOnly || overdueOnly || constrainedOnly);
            const matchesRow = (r: LookaheadRow, groupKey = "") => {
              if (criticalOnly && !r.critical) return false;
              if (overdueOnly && !(r.finish < cutoff && r.percentComplete < 100)) return false;
              if (constrainedOnly && r.flags.length === 0) return false;
              if (q) {
                const hay = `${r.name} ${r.owner ?? ""} ${groupKey}`.toLowerCase();
                if (!hay.includes(q)) return false;
              }
              return true;
            };
            const filteredGroups = filtering
              ? la.la.groups
                  .map((g) => ({ ...g, rows: g.rows.filter((r) => matchesRow(r, g.key)) }))
                  .filter((g) => g.rows.length > 0)
              : la.la.groups;
            const shownCount = filteredGroups.reduce((s, g) => s + g.rows.length, 0);
            if (la.la.rows.length === 0) {
              return (
                <Note>
                  Nothing is active or starting in this window. A longer window, or a data date
                  that has moved on, will show more.
                </Note>
              );
            }
            if (shownCount === 0) {
              return (
                <Note>
                  {tr("No look-ahead tasks match the active standup filters.")}
                </Note>
              );
            }
            return (
              <>
                {filtering && (
                  <div style={{ padding: "4px 12px", fontSize: 10, color: "var(--text-dim)", borderBottom: "1px solid var(--border)" }}>
                    {shownCount} / {la.la.rows.length} shown
                  </div>
                )}
                {filteredGroups.map((g) => (
                  <div key={g.key}>
                    {groupBy && (
                      <div
                        style={{
                          padding: "4px 12px",
                          background: "var(--bg-alt, transparent)",
                          borderBottom: "1px solid var(--border)",
                          color: "var(--text-dim)",
                          fontSize: 10,
                        }}
                      >
                        {g.key} · {g.rows.length}
                      </div>
                    )}
                    {g.rows.map((r) => (
                      <LookaheadItem key={r.rowId} row={r} nameOf={nameOf} onPick={goTo} />
                    ))}
                  </div>
                ))}
              </>
            );
          })()}
        </>
      )}

      {/**
       * ⚠ What this is NOT, named once at the bottom rather than implied by
       * blank columns. §5.5's flags are "any open linked record — RFI,
       * submittal, delivery, permit"; since the split those records are
       * Record's, and the flags here come from the schedule alone. The person
       * printing it should know which half they are holding.
       */}
      <Note>
        Constraints come from this schedule: an unfinished predecessor, a start constraint
        after the data date
        {sheet.resourcingEnabled ? ", the order-by date of a resource with a lead time, and work with nobody assigned" : ""}
        {specRef("§5.5")}. Open RFIs, submittals, permits and document approvals are kept in
        Record and are not flagged here.
        {!sheet.resourcingEnabled && ` Crew, lead times and unassigned work are not checked because resourcing is off for this project${specRef("§7.2")}.`}
        {sheet.resourcingEnabled && pool.length === 0 && " Crew is blank because the resource pool is empty."}
        {!hasOwnerColumn(sheet) && ` Owner is blank because this sheet has no Owner column${specRef("§7.7")}.`}
        {" "}Quantity needs a takeoff binding{specRef("§16.2")}.
      </Note>
    </div>
  );
}

/**
 * One row of the look-ahead — a button, because clicking it takes you to the row (ruling 3).
 *
 * ⚠ The reason badge is not decoration. "Starting" is work to organise,
 * "under way" is work to check, and "holding up" is a row that is not in this
 * window at all and is the only reason the other two are late.
 */
function LookaheadItem({
  row,
  nameOf,
  onPick,
}: {
  row: LookaheadRow;
  nameOf: (rowId: string) => string;
  onPick: (rowId: string) => void;
}) {
  const blocked = row.reason === "predecessor";
  const selected = useSheetStore((s) => s.selection.rowId === row.rowId);
  return (
    <button
      data-lookahead-row={row.rowId}
      onClick={() => onPick(row.rowId)}
      aria-current={selected ? "true" : undefined}
      title="Select this row in the schedule"
      style={{
        display: "block",
        width: "100%",
        textAlign: "left",
        font: "inherit",
        color: "inherit",
        cursor: "pointer",
        padding: "6px 12px",
        border: 0,
        borderBottom: "1px solid var(--border)",
        // A selected row is marked here too, so the panel and the schedule agree on which it is.
        background: selected ? "var(--row-selected, rgba(var(--wash-rgb), 0.08))" : "transparent",
        boxShadow: selected ? "inset 3px 0 0 var(--accent)" : undefined,
      }}
    >
      <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
        <span
          style={{
            color: blocked ? "var(--danger)" : "var(--text)",
            wordBreak: "break-word",
          }}
        >
          {row.name}
        </span>
        <span style={{ flex: 1 }} />
        {/* ⚠ Critical is carried through from the engine, never recomputed here
            — `model/derived.ts` is explicit that a second opinion is how the
            grid and the plotter come to disagree. */}
        {row.critical && <span style={{ color: "var(--danger)", fontSize: 10 }}>critical</span>}
      </div>

      <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
        <div>
          {row.start} → {row.finish}
          {row.reason === "active" && " · under way"}
          {row.percentComplete > 0 && ` · ${Math.round(row.percentComplete)}%`}
          {/* ⚠ Not on a finished row: it has no float (blank, as the established schedulers show it). */}
          {!row.critical && row.totalFloat !== null && ` · ${row.totalFloat}d float`}
        </div>

        {/* §5.5's foreman fields. Omitted when blank rather than printed as a
            dash on every line — the panel says once, at the bottom, why. */}
        {row.crew && <div>{row.crew}</div>}
        {row.owner && <div>{row.owner}</div>}

        {/* ⚠⚠ The sentence the clause exists for. */}
        {blocked && (
          <div style={{ color: "var(--danger)" }}>
            Not started — holding up {row.blocking.map(nameOf).join(", ")}
          </div>
        )}

        {/* §5.5's constraint flags — what would stop this row starting. The
            same sentences the spreadsheet and the printed pack carry. */}
        {row.flags.map((f, i) => (
          <div key={`${f.kind}:${i}`} data-flag={f.kind} style={{ color: "var(--warning, #f5b301)" }}>
            ⚑ {f.text}
          </div>
        ))}
      </div>
    </button>
  );
}

/** A control's label — above it, for the rail's width. */
function Label({
  children,
  htmlFor,
  id,
  style,
}: {
  children: React.ReactNode;
  htmlFor?: string;
  id?: string;
  style?: React.CSSProperties;
}) {
  return (
    <label
      htmlFor={htmlFor}
      id={id}
      style={{ display: "block", color: "var(--text-dim)", fontSize: 10, marginBottom: 3, ...style }}
    >
      {children}
    </label>
  );
}

const field: React.CSSProperties = {
  width: "100%",
  minWidth: 0,
  boxSizing: "border-box",
  backgroundColor: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "4px 7px",
};

const chip: React.CSSProperties = {
  ...field,
  width: "auto",
  cursor: "pointer",
  color: "var(--text-dim)",
  padding: "3px 7px",
};

const chipOn: React.CSSProperties = {
  color: "var(--text)",
  border: "1px solid var(--accent, var(--text))",
  boxShadow: "inset 0 0 0 1px var(--accent, var(--text))",
};

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "8px 12px", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}
