/**
 * Baselines — `spec.md` §5.1.
 *
 * Lists what has been captured and which one variance compares against. There is
 * no edit affordance anywhere here, deliberately: a baseline is immutable once
 * taken, because it is what a delay claim is argued against.
 */

import { useSheetStore } from "../../store/sheetStore";
import { coverage } from "../../model/baseline";

export function BaselinesPanel() {
  const sheet = useSheetStore((s) => s.sheet);
  const setPrimary = useSheetStore((s) => s.setPrimaryBaseline);
  const takeBaseline = useSheetStore((s) => s.takeBaseline);
  /** A baseline records the LIVE schedule, so none is taken while a scenario is open for editing. */
  const scenarioOpen = useSheetStore((s) => s.scenarioEdit !== null);
  const rowIds = sheet.rows.map((r) => r.id as string);

  return (
    <div style={{ overflow: "auto", height: "100%", fontSize: 12 }}>
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <button
          disabled={scenarioOpen}
          title={scenarioOpen ? "A scenario is open for editing. Return to the live schedule to take a baseline of it." : undefined}
          onClick={() => {
            const name = window.prompt(
              "Name this baseline — something that will mean something in six months:",
              "Contract baseline",
            );
            if (name) takeBaseline(name, new Date().toISOString());
          }}
          style={{
            background: "transparent",
            border: "1px solid var(--border)",
            borderRadius: 3,
            color: scenarioOpen ? "var(--text-dim)" : "var(--text)",
            cursor: scenarioOpen ? "default" : "pointer",
            font: "inherit",
            fontSize: 11,
            padding: "3px 8px",
          }}
        >
          Take a baseline
        </button>
      </div>

      {sheet.baselines.length === 0 && (
        <div style={{ padding: 16, color: "var(--text-dim)", fontSize: 11, lineHeight: 1.6 }}>
          No baselines yet. Until one exists, variance is unmeasurable and DCMA
          checks 11 and 14 report <em>not applicable</em> rather than passing.
        </div>
      )}

      {sheet.baselines.map((b) => {
        const primary = b.id === sheet.schedule.primaryBaselineId;
        const cov = coverage(b, rowIds);
        return (
          <div key={b.id} style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
              <span style={{ color: "var(--text)" }}>{b.name}</span>
              <span style={{ flex: 1 }} />
              {primary ? (
                <span style={{ fontSize: 10, color: "var(--accent)" }}>primary</span>
              ) : (
                <button
                  onClick={() => setPrimary(b.id)}
                  style={{
                    background: "transparent",
                    border: 0,
                    color: "var(--text-dim)",
                    cursor: "pointer",
                    font: "inherit",
                    fontSize: 10,
                    textDecoration: "underline",
                  }}
                >
                  compare against this
                </button>
              )}
            </div>
            <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 3, lineHeight: 1.5 }}>
              {b.takenAt.slice(0, 10)}
              {b.takenBy ? ` · ${b.takenBy}` : ""} · {cov.covered} of {cov.total} rows
              {/* A partial baseline must never let the rows it skipped look like
                  they were on plan (§5.1), so the panel says so up front. */}
              {cov.missing.length > 0 && (
                <span style={{ color: "var(--danger)" }}>
                  {" "}
                  · {cov.missing.length} unbaselined
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
