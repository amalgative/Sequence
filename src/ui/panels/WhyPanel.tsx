import { useState } from "react";
import type React from "react";
import { drivingPathForward, drivingPathSummary } from "../../engine/schedule/drivingPath";
import { formatWhyExplanationJson, formatWhyExplanationMarkdown, type WhyExplanationExportInput } from "../../engine/schedule/explainExport";
import { freeFloatConsumer, totalFloatConsumer } from "../../engine/schedule/floatConsumers";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { formatLag } from "../../model/predecessorCell";
import { hasSubDayDuration } from "../../model/scheduleSettings";
import { explainCalendar } from "../../engine/resourceCalendar";
import { assignmentsFor } from "../../model/assignment";
import { explainPausesFor } from "../../engine/schedule/explainPauses";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useSheetStore } from "../../store/sheetStore";
import { openPanel, toggleDetail } from "../../model/viewSurfaces";
import { SpecRef } from "../specRef";
import { useT } from "../../i18n";
import {
  DetailSectionTitle,
  RowActivity,
  RowComments,
  RowDetailFields,
  RowDetailStubs,
  RowEarnedValue,
  RowFormatProvenance,
  RowHammock,
  RowSplits,
} from "./RowDetailPanel";

function Placeholder({ title, note }: { title: string; note: string }) {
  return (
    <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 13 }}>
      <div style={{ color: "var(--text)", fontSize: 15, marginBottom: 8 }}>{title}</div>
      <div style={{ maxWidth: 460, lineHeight: 1.6 }}>{note}</div>
    </div>
  );
}

/**
 * The row detail panel — `spec.md` §3.7, with §4.9 inside it.
 *
 * ⚠ This WAS §4.9's "Why is this date?" panel and still is, as a section: §3.7
 * says the detail panel *contains* it. The dock id, the rail icon and
 * `Ctrl+Shift+Y` are unchanged, so everything that opened Detail still lands on
 * the same answer with the row's fields above it.
 *
 * Every §4.9 field below is read straight off the engine's explanation
 * (invariant 3); nothing here is recomputed, which is the whole reason the
 * passes emit it as they go.
 */
export function WhyPanel() {
  const { tr } = useT();
  const [whyStatus, setWhyStatus] = useState<string | null>(null);
  const selection = useSheetStore((s) => s.selection);
  const derived = useSheetStore((s) => s.derived);
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const select = useSheetStore((s) => s.select);
  const switchSheet = useSheetStore((s) => s.switchSheet);
  const r = selection.rowId ? derived?.tasks.get(selection.rowId) : undefined;
  const rowNumber = (id: string) => sheet.rows.findIndex((x) => x.id === id) + 1;
  const name = (id: string) => String(sheet.rows.find((x) => x.id === id)?.cells[sheet.columns[0].id] ?? id);
  const crossRowRef = (id: string): { sheetId: typeof sheet.id; sheetName: string; rowNum: number; label: string } | null => {
    if (sheet.rows.some((x) => x.id === id)) return null;
    for (const s of sheets) {
      if (s.id === sheet.id) continue;
      const idx = s.rows.findIndex((x) => x.id === id);
      if (idx >= 0) {
        const lbl = String(s.rows[idx]!.cells[s.columns[0]?.id] ?? id);
        return { sheetId: s.id, sheetName: s.name, rowNum: idx + 1, label: lbl };
      }
    }
    return null;
  };

  /**
   * §4.2's hour precision is OFF by default, and a sub-day duration is then
   * accepted, echoed here, and ignored by the schedule — see
   * `hasSubDayDuration`, which carries the reasoning and the two wrong ways to
   * key this.
   */
  const durationCol = sheet.columns.find((c) => c.system === "duration");
  const durationCell =
    durationCol && selection.rowId
      ? sheet.rows.find((x) => x.id === selection.rowId)?.cells[durationCol.id]
      : undefined;
  const subDayDuration = hasSubDayDuration(sheet.schedule, durationCell);
  const pauseLines = selection.rowId && r ? explainPausesFor(sheet, selection.rowId, r) : [];
  const { t } = useT();

  const DetailHeader = () => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        paddingBottom: 8,
        marginBottom: 8,
        borderBottom: "1px solid var(--border)",
      }}
    >
      <strong style={{ fontSize: 12, letterSpacing: 0.2 }}>{t("detail.title")}</strong>
      <button
        type="button"
        className="tool"
        aria-label={t("detail.hide")}
        data-hide-row-detail=""
        onClick={() => {
          toggleDetail();
        }}
        title={t("detail.hide")}
        style={{ fontSize: 11, padding: "2px 8px" }}
      >
        {t("detail.hide")} ✕
      </button>
    </div>
  );

  // §3.7 — the panel exists for ANY row; §4.9's explanation is the part that
  // needs a scheduled one. A row with no schedule result still shows its fields,
  // which on a plain table (§1.2) is the whole panel.
  if (!r) {
    return (
      <div style={{ padding: "10px 18px 14px", overflow: "auto", height: "100%", boxSizing: "border-box" }}>
        <DetailHeader />
        {selection.rowId ? (
          <>
            <RowDetailFields />
            <DetailSectionTitle>Why is this date?<SpecRef style="dot">§4.9</SpecRef></DetailSectionTitle>
            <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
              Not scheduled — this row has no computed dates to explain.
            </div>
            {/* ⚠ Shown on an UNSCHEDULED row too. §3.5's rules are not a
                scheduling feature — a plain table (§1.2) can be formatted, and
                "why is this row amber" is just as answerable there. */}
            <RowFormatProvenance />
            {/* §13.4's log, on the unscheduled branch too — a plain table's rows
                are edited exactly as often, and history is not a scheduling
                feature any more than §3.5's rules are. */}
            <RowEarnedValue />
            <RowComments />
            <RowActivity />
            <RowDetailStubs />
          </>
        ) : (
          <Placeholder title="Row detail" note="Select a row." />
        )}
      </div>
    );
  }
  const e = r.explanation;

  /** §4.9 item 1: "Named, and clickable." A named row you cannot jump to is a
   *  reference the reader has to go and find by hand. */
  const RowLink = ({
    id,
    children,
    otherPredId,
  }: {
    id: string;
    children: React.ReactNode;
    otherPredId?: string;
  }) => (
    <button
      type="button"
      data-why-other-pred={otherPredId}
      onClick={() => select(id as never, selection.columnId)}
      style={{
        background: "transparent",
        border: 0,
        padding: 0,
        font: "inherit",
        color: "var(--accent, #22c55e)",
        cursor: "pointer",
        textAlign: "left",
      }}
    >
      {children}
    </button>
  );
  const freeConsumer = derived && selection.rowId ? freeFloatConsumer(derived, selection.rowId) : null;
  const totalConsumer = derived && selection.rowId ? totalFloatConsumer(derived, selection.rowId) : null;

  /**
   * §4.9 item 4's second half, as one clause after the number.
   *
   * ⚠ It reads as a CONSEQUENCE — "spend it and X starts late" — rather than as a
   * label. A reviewer is asking what happens if this slips, and a noun phrase
   * ("bound by row 12") makes them do the last step of the reasoning themselves.
   * ⚠⚠ A row with nothing waiting on it gets a DIFFERENT sentence, not a blank:
   * "0d and something would eat it" and "nothing depends on this row" are opposite
   * readings and the panel must never print one for the other.
   */
  const FloatSpent = ({ consumer }: { consumer: ReturnType<typeof freeFloatConsumer> }) => {
    if (!consumer) return null;
    const a = consumer.against;
    /*
     * ⛔ "SPEND IT" IS THE WRONG VERB AT ZERO, and zero is the commonest case in a
     * real programme — every critical row has it. Seen on the first driven run:
     * "0d — spend it and Row 3 — Blinding starts late" asks the reader to spend
     * something they have none of. ▶ A row with no float has nothing to spend and
     * everything to lose, so it gets the sentence that says that.
     */
    const lead = consumer.days === 0 ? "any slip at all and " : "spend it and ";
    if (a.kind === "projectFinish") {
      return <span style={{ color: "var(--text-dim)" }}>{` — ${lead}the project finish moves`}</span>;
    }
    const others = a.kind === "successor" && a.andOthers > 0 ? ` and ${a.andOthers} other${a.andOthers > 1 ? "s" : ""}` : "";
    const how = a.kind === "successor" ? ` (${a.type})` : a.hops > 1 ? `, ${a.hops} hops on` : "";
    return (
      <span style={{ color: "var(--text-dim)" }}>
        {` — ${lead}`}
        <RowLink id={a.id}>{`Row ${rowNumber(a.id)} — ${name(a.id)}`}</RowLink>
        {how}
        {others}
        {a.kind === "successor" ? " starts late" : " is pushed"}
      </span>
    );
  };

  const Item = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div style={{ display: "flex", gap: 10, padding: "3px 0", fontSize: 12 }}>
      <div style={{ width: 150, flex: "0 0 auto", color: "var(--text-dim)" }}>{label}</div>
      <div style={{ color: "var(--text)" }}>{children}</div>
    </div>
  );
  const calendarText = explainCalendar(e.calendar, (id) => useResourcePoolStore.getState().pool.find((p) => p.id === id)?.name);
  const assignedForCals = assignmentsFor(sheet.assignments, r.id);
  const resCalsMap = sheet.resourceCalendars ?? {};
  const poolSnapshot = useResourcePoolStore.getState().pool;
  const calEntries = assignedForCals
    .map((a) => {
      const rc = resCalsMap[a.resourceId];
      if (!rc) return null;
      const res = poolSnapshot.find((p) => p.id === a.resourceId);
      const parts: string[] = [];
      if (rc.workdays?.length) parts.push(`${rc.workdays.length}d/wk`);
      if (typeof rc.hoursPerDay === "number") parts.push(`${rc.hoursPerDay}h/d`);
      if (rc.exceptions.length) parts.push(`${rc.exceptions.length} exception${rc.exceptions.length === 1 ? "" : "s"}`);
      if (parts.length === 0 && rc.baseCalendarId) parts.push(`base ${rc.baseCalendarId}`);
      return {
        id: a.resourceId,
        name: res?.name ?? a.resourceId,
        driving: a.driving !== false,
        summary: parts.length ? parts.join(", ") : "custom",
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const forwardPath = derived && selection.rowId ? drivingPathForward(derived, selection.rowId) : [];
  const forwardSummary = drivingPathSummary(forwardPath);
  const drivenByText = e.hammock
    ? "Hammock row — driven by its endpoints, never driving or critical."
    : e.drivingPredecessor
      ? (() => {
          const cross = crossRowRef(e.drivingPredecessor.id);
          const lagStr = `${e.drivingPredecessor.type}${formatLag(e.drivingPredecessor.lagDays, e.drivingPredecessor.lagElapsed)}`;
          return cross
            ? `${cross.sheetName}:${cross.rowNum} — ${cross.label} (${lagStr})`
            : `Row ${rowNumber(e.drivingPredecessor.id)} — ${name(e.drivingPredecessor.id)} (${lagStr})`;
        })()
      : "Nothing — this row starts as early as the project allows.";
  const drivingKind = e.hammock ? "Hammock" : e.drivingPredecessor ? "Predecessor" : "Unconstrained";
  const exportInput: WhyExplanationExportInput = {
    sheetName: sheet.name,
    rowId: String(r.id),
    rowNumber: rowNumber(String(r.id)),
    rowName: name(String(r.id)),
    start: r.start,
    finish: r.finish,
    critical: r.critical,
    totalFloat: r.totalFloat,
    freeFloat: r.freeFloat,
    drivenBy: drivenByText,
    otherPredecessors: e.otherPredecessors.map((p) => ({
      rowId: p.id,
      label: `Row ${rowNumber(p.id)} — ${name(p.id)}`,
      detail: `${p.slackDays}d slack`,
    })),
    constraint: e.bindingConstraint ? `${e.bindingConstraint.type} — ${e.bindingConstraint.effect}` : null,
    calendar: calendarText,
    resourceCalendars: calEntries.map((ce) => `${ce.name} (${ce.summary}${ce.driving ? "" : ", non-driving"})`),
    pauseLines,
    chainSummary:
      forwardSummary.hops === 0
        ? "Nothing is driven by this row — it is the end of its chain."
        : `${forwardSummary.hops} hop${forwardSummary.hops === 1 ? "" : "s"} to ${forwardSummary.endDate}${forwardSummary.criticalThroughout ? " · critical throughout" : " · float present"}`,
    chainHops: forwardPath.map((h) => ({
      rowId: h.id,
      label: `${rowNumber(h.id)} ${name(h.id)}`,
      critical: h.critical,
      link: h.type ? `→${h.type}${formatLag(h.lagDays ?? 0, h.lagElapsed)}→` : undefined,
    })),
  };

  const copyExplanationMd = async () => {
    const md = formatWhyExplanationMarkdown(exportInput);
    try {
      await navigator.clipboard?.writeText(md);
      setWhyStatus(tr("Copied explanation Markdown."));
    } catch {
      setWhyStatus(tr("Clipboard unavailable; use Export JSON…"));
    }
  };

  const exportExplanationJson = async () => {
    const json = formatWhyExplanationJson(exportInput);
    const stem = (name(String(r.id)) || `row-${rowNumber(String(r.id))}`).replace(/[^\w-]+/g, "_") || "why-trace";
    const ok = await saveArtifact({
      defaultName: `${stem}-explanation.json`,
      data: json,
      mime: "application/json",
      format: ARTIFACT_FORMATS.json,
      title: tr("Export schedule explanation JSON"),
    });
    if (ok) setWhyStatus(tr("Exported explanation JSON."));
  };

  return (
    <div style={{ padding: "10px 18px 14px", overflow: "auto", height: "100%", boxSizing: "border-box" }}>
      <DetailHeader />
      {/* §3.7's own first clause — every column, hidden ones marked. */}
      <RowDetailFields />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <DetailSectionTitle>Why is this date?<SpecRef style="dot">§4.9</SpecRef></DetailSectionTitle>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <button
            type="button"
            className="tool"
            data-why-copy-md=""
            onClick={() => void copyExplanationMd()}
            style={{ fontSize: 10, padding: "2px 7px" }}
          >
            {tr("Copy MD")}
          </button>
          <button
            type="button"
            className="tool"
            data-why-export-json=""
            onClick={() => void exportExplanationJson()}
            style={{ fontSize: 10, padding: "2px 7px" }}
          >
            {tr("Export JSON…")}
          </button>
        </div>
      </div>
      {whyStatus && (
        <div role="status" data-why-status="" style={{ fontSize: 11, color: "var(--accent)", marginBottom: 6 }}>
          {whyStatus}
        </div>
      )}
      <div style={{ fontSize: 14, marginBottom: 6, color: "var(--text)" }}>
        {r.start} → {r.finish}
      </div>
      <div
        data-why-summary-strip=""
        style={{
          display: "flex",
          gap: 6,
          flexWrap: "wrap",
          marginBottom: 10,
          fontSize: 11,
        }}
      >
        <span
          style={{
            padding: "1px 7px",
            borderRadius: 10,
            border: "1px solid var(--border)",
            color: r.critical ? "var(--danger)" : "var(--text)",
          }}
        >
          {r.critical ? tr("Critical path") : `${r.totalFloat ?? "—"}d ${tr("total float")}`}
        </span>
        <span style={{ padding: "1px 7px", borderRadius: 10, border: "1px solid var(--border)", color: "var(--text-dim)" }}>
          {tr("Driver")}: {tr(drivingKind)}
        </span>
        <span style={{ padding: "1px 7px", borderRadius: 10, border: "1px solid var(--border)", color: "var(--text-dim)" }}>
          {tr("Forward chain")}: {forwardSummary.hops} {forwardSummary.hops === 1 ? tr("hop") : tr("hops")}
        </span>
      </div>
      <Item label="Driven by">
        {e.hammock ? (
          "Hammock row — driven by its endpoints, never driving or critical."
        ) : e.drivingPredecessor ? (() => {
          const cross = crossRowRef(e.drivingPredecessor.id);
          const lagStr = `${e.drivingPredecessor.type}${formatLag(e.drivingPredecessor.lagDays, e.drivingPredecessor.lagElapsed)}`;
          if (cross) {
            return (
              <button
                type="button"
                onClick={() => {
                  switchSheet(cross.sheetId);
                  select(e.drivingPredecessor!.id as never, selection.columnId);
                }}
                style={{
                  background: "transparent",
                  border: 0,
                  padding: 0,
                  font: "inherit",
                  color: "var(--accent, #22c55e)",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                {`${cross.sheetName}:${cross.rowNum} — ${cross.label} (${lagStr})`}
              </button>
            );
          }
          return (
            <RowLink id={e.drivingPredecessor.id}>
              {`Row ${rowNumber(e.drivingPredecessor.id)} — ${name(e.drivingPredecessor.id)} (${lagStr})`}
            </RowLink>
          );
        })() : (
          "Nothing — this row starts as early as the project allows."
        )}
      </Item>
      {e.hammock && (
        <>
          <Item label="Hammock start">
            {e.hammock.start.missing ? (
              <span style={{ color: "var(--danger)" }}>
                Missing row (deleted) — {e.hammock.start.end}
              </span>
            ) : (
              <RowLink id={e.hammock.start.id}>
                {`Row ${rowNumber(e.hammock.start.id)} — ${name(e.hammock.start.id)} (${e.hammock.start.end})`}
              </RowLink>
            )}
          </Item>
          <Item label="Hammock finish">
            {e.hammock.finish.missing ? (
              <span style={{ color: "var(--danger)" }}>
                Missing row (deleted) — {e.hammock.finish.end}
              </span>
            ) : (
              <RowLink id={e.hammock.finish.id}>
                {`Row ${rowNumber(e.hammock.finish.id)} — ${name(e.hammock.finish.id)} (${e.hammock.finish.end})`}
              </RowLink>
            )}
          </Item>
          {e.hammock.broken && (
            <Item label="⚠ Broken hammock">
              <span style={{ color: "var(--danger)" }}>
                An endpoint row was deleted — keeping its last span rather than collapsing to zero.
              </span>
            </Item>
          )}
          {e.hammock.inverted && (
            <Item label="⚠ Inverted endpoints">
              <span style={{ color: "var(--danger)" }}>
                Finish endpoint falls earlier than start endpoint — clamped to the start date.
              </span>
            </Item>
          )}
        </>
      )}
      {e.otherPredecessors.length > 0 && (
        <Item label="Other predecessors">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {e.otherPredecessors.map((p) => (
              <RowLink key={p.id} id={p.id} otherPredId={p.id}>
                {`Row ${rowNumber(p.id)} — ${name(p.id)} (${p.slackDays}d slack)`}
              </RowLink>
            ))}
          </div>
        </Item>
      )}
      {e.bindingConstraint && (
        <Item label="Constraint">{`${e.bindingConstraint.type} — ${e.bindingConstraint.effect}`}</Item>
      )}
      <Item label="Calendar">{calendarText}</Item>
      {calEntries.length > 0 && (
        <Item label="Resource calendars">
          <div data-why-resource-calendars style={{ display: "grid", gap: 3 }}>
            {calEntries.map((ce) => (
              <div key={ce.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <span>
                  {ce.name} ({ce.summary}{ce.driving ? "" : ", non-driving"})
                </span>
              </div>
            ))}
            <button
              type="button"
              className="rail-btn"
              onClick={() => openPanel("resources")}
              style={{ justifySelf: "start", fontSize: 10, padding: "1px 6px", minHeight: 20 }}
            >
              {tr("Open Resources")}
            </button>
          </div>
        </Item>
      )}
      {/*
        * §4.9 item 4 is "Total and free float, AND WHAT WOULD CONSUME THEM". The
        * two numbers alone were the least actionable lines in this panel: `7d`
        * says how much room there is and nothing about what holds the other end,
        * which is the half a reviewer came to find out.
        *
        * ⚠⚠ The two floats have DIFFERENT subjects and that is the point — free
        * float against this row's own successor, total float against the far end
        * of the chain it drives, often a row it has no link to. Both come from
        * the engine's own arithmetic rather than being derived a second time here.
        */}
      {/*
        * ⚠ BLANK on a finished row — the engine gives `null`, no float, as the established
        * schedulers show it (ruled 2026-10-02; it read `0d`).
        * The consumers are null too, so no "spend it and…" clause follows.
        */}
      <Item label="Total float">
        {r.totalFloat !== null && (
          <span style={{ color: r.totalFloat < 0 ? "var(--danger)" : undefined }}>
            {r.totalFloat}d{r.critical ? " — critical" : ""}
          </span>
        )}
        <FloatSpent consumer={totalConsumer} />
      </Item>
      <Item label="Free float">
        {r.freeFloat !== null && `${r.freeFloat}d`}
        <FloatSpent consumer={freeConsumer} />
      </Item>
      {e.nonWorkingDaysInSpan.length > 0 && (
        <Item label="Non-working days">
          {e.nonWorkingDaysInSpan.length} inside the span ({e.nonWorkingDaysInSpan.slice(0, 4).join(", ")}
          {e.nonWorkingDaysInSpan.length > 4 ? "…" : ""})
        </Item>
      )}
      {e.progress && (
        <Item label="Progress">
          {`${e.progress.status}, ${e.progress.remainingDays}d remaining`}
          {subDayDuration && " — planned as a whole day (hour precision is off)"}
        </Item>
      )}
      {e.manualConflict && (
        <Item label="⚠ Manual conflict">
          <span style={{ color: "var(--danger)" }}>{e.manualConflict}</span>
        </Item>
      )}
      {e.deadlineMissed && (
        <Item label="⚠ Deadline">
          <span style={{ color: "var(--danger)" }}>
            {`${e.deadlineMissed.byDays}d past ${e.deadlineMissed.deadline}`}
          </span>
        </Item>
      )}
      {pauseLines.length > 0 && (
        <Item label="Paused">
          <div data-why-pauses="">
            {pauseLines.map((line, i) => (
              <div key={i} data-why-pause={i}>
                {line}
              </div>
            ))}
          </div>
        </Item>
      )}

      {/* §4.9 item 5 — "the chain to the project finish, walkable one hop at a
          time". Items 1–4 say why this row sits where it does; this says what a
          day lost here costs, which is the sentence that ends the argument. */}
      {(() => {
        if (!derived || !selection.rowId) return null;
        const path = drivingPathForward(derived, selection.rowId);
        const s = drivingPathSummary(path);
        if (s.hops === 0) {
          return (
            <Item label="Chain forward">
              <span style={{ color: "var(--text-dim)" }}>
                Nothing is driven by this row — it is the end of its chain.
              </span>
            </Item>
          );
        }
        return (
          <div style={{ marginTop: 10, paddingTop: 8, borderTop: "1px solid var(--border)" }}>
            <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 4 }}>
              Chain forward — {s.hops} hop{s.hops === 1 ? "" : "s"} to {s.endDate}
              {s.criticalThroughout ? (
                <span style={{ color: "var(--danger)" }}>
                  {" "}· critical throughout, so a day lost here is a day lost at the end
                </span>
              ) : (
                <span> · there is float on this route</span>
              )}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center", fontSize: 12 }}>
              {path.map((h, i) => (
                <span key={h.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  {i > 0 && (
                    <span style={{ color: "var(--text-dim)" }}>
                      {`→${h.type ?? ""}${formatLag(h.lagDays ?? 0, h.lagElapsed)}→`}
                    </span>
                  )}
                  <RowLink id={h.id}>
                    <span style={{ color: h.critical ? "var(--danger)" : undefined }}>
                      {rowNumber(h.id)} {name(h.id)}
                    </span>
                  </RowLink>
                </span>
              ))}
            </div>
          </div>
        );
      })()}

      {/* §4.2's split task — the row's pauses, each to lengthen, shorten or remove. */}
      <RowSplits />

      {/* §4.11's hammock / level-of-effort endpoints. */}
      <RowHammock />

      {/* §3.8's other half. §4.9 above answers "why is this DATE"; this answers
          "why does this row LOOK like this", and the spec asks for both in the
          same breath — "the same question §4.9 answers for dates". */}
      <RowFormatProvenance />

      {/* §8.5's earned value, above the conversation: it is a fact about the row
          and belongs with the other facts, not among the discussion of them. */}
      <RowEarnedValue />

      {/* §13.1's thread, above the log: a conversation is what somebody opens
          the panel for, and the audit trail is what they consult. */}
      <RowComments />

      {/* §13.4's activity log — D16's local half. */}
      <RowActivity />

      {/* §3.7's remaining three parts, each naming what blocks it. */}
      <RowDetailStubs />
    </div>
  );
}
