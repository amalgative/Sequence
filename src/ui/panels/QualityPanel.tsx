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

import { useMemo } from "react";
import { useSheetStore } from "../../store/sheetStore";
import {
  CHECK_STATUS_TEXT,
  qualityScore,
  type CheckResult,
} from "../../engine/schedule/quality";
import { useSettingsStore } from "../../state/settingsStore";
import { qualityChecksFor } from "../../engine/schedule/qualityFor";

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
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const select = useSheetStore((s) => s.select);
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

  return (
    <div style={{ overflow: "auto", height: "100%", fontSize: 12 }}>
      <div
        style={{
          padding: "8px 12px",
          borderBottom: "1px solid var(--border)",
          color: "var(--text-dim)",
          fontSize: 11,
        }}
      >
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
      {checks.map((c) => (
        <div key={c.ref} style={{ padding: "7px 12px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <span style={{ color: "var(--text-dim)", fontSize: 10, width: 22 }}>{c.ref}</span>
            <span style={{ color: "var(--text)" }}>{c.name}</span>
            <span style={{ flex: 1 }} />
            <span style={{ color: COLOUR[c.status], fontSize: 11 }}>
              {c.status === "notApplicable" || c.status === "deselected"
                ? CHECK_STATUS_TEXT[c.status]
                : `${c.value ?? ""}${typeof c.value === "number" && c.threshold.includes("%") ? "%" : ""} ${CHECK_STATUS_TEXT[c.status]}`}
            </span>
          </div>
          <div style={{ paddingLeft: 30, color: "var(--text-dim)", fontSize: 10, marginTop: 2 }}>
            {c.threshold}
            {c.note ? ` — ${c.note}` : ""}
          </div>
          {c.rows.length > 0 && (
            <div style={{ paddingLeft: 30, marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4 }}>
              {/* Clickable, per §5.4: "a clickable row list", so a failing check
                  is a place to go rather than a number to worry about. */}
              {c.rows.slice(0, 24).map((id) => {
                const n = sheet.rows.findIndex((r) => r.id === id) + 1;
                if (n === 0) return null;
                return (
                  <button
                    key={id}
                    onClick={() => select(id as never, sheet.columns[0].id)}
                    style={{
                      background: "transparent",
                      border: "1px solid var(--border)",
                      borderRadius: 3,
                      color: "var(--text-dim)",
                      cursor: "pointer",
                      font: "inherit",
                      fontSize: 10,
                      padding: "0 5px",
                    }}
                  >
                    {n}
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
      ))}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: 16, fontSize: 12, color: "var(--text-dim)" }}>{children}</div>;
}
