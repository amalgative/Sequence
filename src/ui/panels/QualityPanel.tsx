/**
 * The quality scorecard — `spec.md` §5.4.
 *
 * Renders `schedule.checkQuality`'s result. The panel adds no judgement of its
 * own: a check that could not run shows `notApplicable` **with its reason**,
 * because a 14-point report where four points quietly scored themselves is
 * worse than one that admits to ten.
 *
 * ⚠⚠ **And a check somebody switched off is DRAWN, saying so.** §18.2.1's
 * `quality.checksSkipped` names the checks not to grade; every one of them still
 * gets its row, reading "switched off" rather than "n/a", because the two are
 * different findings — see `CheckStatus` in the engine. A panel that dropped
 * those rows would be the truncation the paragraph above forbids, done by the
 * one component a person actually looks at.
 */

import { useMemo, useState } from "react";
import type { RowId } from "../../model";
import { useSheetStore } from "../../store/sheetStore";
import {
  CHECK_STATUS_TEXT,
  qualityScore,
  type CheckResult,
} from "../../engine/schedule/quality";
import { useSettingsStore } from "../../state/settingsStore";
import { qualityChecksFor } from "../../engine/schedule/qualityFor";
import { conductor } from "../../conductor/actions";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { fileStem } from "../resultSentence";
import { useT } from "../../i18n";

const COLOUR: Record<CheckResult["status"], string> = {
  pass: "var(--text-dim)",
  fail: "var(--danger)",
  notApplicable: "var(--text-dim)",
  /**
   * ⚠ Dim like the other two that scored nothing — a switched-off check is not
   * a problem with the programme, and colouring it would be this panel adding a
   * judgement of its own. What tells it apart from `notApplicable` is the WORD:
   * "switched off" against "n/a", from `CHECK_STATUS_TEXT`.
   */
  deselected: "var(--text-dim)",
};

export function QualityPanel() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const select = useSheetStore((s) => s.select);
  const setSelection = useSheetStore((s) => s.setSelection);
  const [failingOnly, setFailingOnly] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /**
   * §5.4's thresholds, authored at WORKSPACE scope (Scheduling ▸ Quality).
   *
   * ⚠ The EFFECTIVE value, so a firm's standard applies here without this panel
   * knowing that §18.1 exists — `state/settingsStore.ts` resolves at the source.
   */
  const quality = useSettingsStore((s) => s.settings.quality);

  // ⚠ The ONE call, shared with the `schedule.checkQuality` action and §12.2's quality widget.
  const checks = useMemo(() => qualityChecksFor(sheet, derived, quality), [sheet, derived, quality]);

  if (!checks) {
    return <Empty>Enable the schedule on this sheet to grade it.</Empty>;
  }
  const score = qualityScore(checks);
  const firstCol = sheet.columns[0];
  const rowById = new Map(sheet.rows.map((r, i) => [String(r.id), { row: r, index: i + 1 }]));

  const selectAllFlagged = (rowIds: readonly string[]) => {
    const valid = rowIds.filter((id) => rowById.has(id));
    if (valid.length === 0 || !firstCol) return;
    setSelection({
      rowId: valid[0] as RowId,
      anchorRowId: valid[0] as RowId,
      columnId: firstCol.id,
      anchorColumnId: firstCol.id,
      rows: valid as RowId[],
    });
  };

  const exportScorecard = async (kind: "csv" | "pdf") => {
    const action = kind === "csv" ? "schedule.exportQualityCsv" : "schedule.exportQualityPdf";
    const r = await conductor.dispatch(action, {});
    const res = (r.ok ? r.result : { error: r.error }) as { name?: string; csv?: string; base64?: string; error?: string };
    if (res.error) return setNote(res.error);
    const stem = fileStem(res.name || sheet.name || "schedule");
    if (kind === "csv" && typeof res.csv === "string") {
      const written = await saveArtifact({
        defaultName: `${stem}-quality.csv`,
        data: res.csv,
        mime: "text/csv",
        format: ARTIFACT_FORMATS.csv,
        title: "Export schedule quality CSV",
      });
      if (written) setNote(`Saved ${written}`);
    } else if (kind === "pdf" && res.base64) {
      const bin = atob(res.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const written = await saveArtifact({
        defaultName: `${stem}-quality.pdf`,
        data: bytes,
        mime: "application/pdf",
        format: ARTIFACT_FORMATS.pdf,
        title: "Export schedule quality PDF",
      });
      if (written) setNote(`Saved ${written}`);
    }
  };

  return (
    <div className="rail-panel-body">
      <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11, gap: 6 }}>
        <div>
          <strong style={{ color: score.failed ? "var(--danger)" : "var(--text)" }}>
            {score.passed} of {score.ran} passed
          </strong>
          {score.notApplicable > 0 && ` · ${score.notApplicable} could not run`}
          {/*
            ⚠ Counted SEPARATELY from "could not run", for the reason the status
            exists: one of those sentences is about the programme and the other is
            about a setting, and adding them together would tell a person their
            schedule could not be graded when they had switched the check off
            themselves.
          */}
          {score.deselected > 0 && ` · ${score.deselected} switched off`}
        </div>
        <div className="rail-row" style={{ flexWrap: "wrap", gap: 4 }}>
          <button
            type="button"
            className="rail-btn"
            data-quality-failing-only
            aria-pressed={failingOnly}
            onClick={() => setFailingOnly((v) => !v)}
            style={failingOnly ? { borderColor: "var(--danger)", color: "var(--danger)" } : undefined}
          >
            {tr("Failing only")}
          </button>
          <span style={{ flex: 1 }} />
          <button type="button" className="rail-btn" data-quality-export-csv onClick={() => void exportScorecard("csv")}>
            CSV…
          </button>
          <button type="button" className="rail-btn" data-quality-export-pdf onClick={() => void exportScorecard("pdf")}>
            PDF…
          </button>
        </div>
        {note && <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{note}</div>}
      </div>
      {checks.map((c) => {
        const dimmed = failingOnly && c.status !== "fail";
        return (
        <div key={c.ref} className="rail-card" style={{ gap: 4, opacity: dimmed ? 0.38 : 1 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <span style={{ color: "var(--text-dim)", fontSize: 10, width: 22, flex: "0 0 auto" }}>{c.ref}</span>
            <span style={{ color: "var(--text)", fontWeight: 500, flex: 1, minWidth: 0 }}>{c.name}</span>
            <span style={{ color: COLOUR[c.status], fontSize: 11, whiteSpace: "nowrap" }}>
              {c.status === "notApplicable" || c.status === "deselected"
                ? CHECK_STATUS_TEXT[c.status]
                : `${c.value ?? ""}${typeof c.value === "number" && c.threshold.includes("%") ? "%" : ""} ${CHECK_STATUS_TEXT[c.status]}`}
            </span>
          </div>
          <div style={{ paddingLeft: 30, color: "var(--text-dim)", fontSize: 10, lineHeight: 1.4 }}>
            {c.threshold}
            {c.note ? ` — ${c.note}` : ""}
          </div>
          {c.rows.length > 0 && !dimmed && (
            <div style={{ paddingLeft: 30, marginTop: 2, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
              <button
                type="button"
                data-quality-select-all={c.ref}
                className="rail-btn"
                style={{ fontSize: 10, padding: "1px 6px", minHeight: 20, fontWeight: 600 }}
                onClick={() => selectAllFlagged(c.rows)}
              >
                {tr("Select all")} ({c.rows.length})
              </button>
              {/* Clickable, per §5.4: "a clickable row list", so a failing check
                  is a place to go rather than a number to worry about. */}
              {c.rows.slice(0, 24).map((id) => {
                const hit = rowById.get(id);
                if (!hit || !firstCol) return null;
                const taskName = String(hit.row.cells[firstCol.id] ?? "").trim();
                return (
                  <button
                    key={id}
                    onClick={() => select(id as never, firstCol.id)}
                    title={taskName || `Row ${hit.index}`}
                    className="rail-btn"
                    style={{ fontSize: 10, padding: "1px 6px", minHeight: 20, color: "var(--text-dim)" }}
                  >
                    {hit.index}
                  </button>
                );
              })}
              {c.rows.length > 24 && (
                <span style={{ color: "var(--text-dim)", fontSize: 10 }}>
                  +{c.rows.length - 24} more
                </span>
              )}
            </div>
          )}
        </div>
        );
      })}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: 16, fontSize: 12, color: "var(--text-dim)" }}>{children}</div>;
}
