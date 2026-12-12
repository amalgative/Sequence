import { useState } from "react";
import { useAutomationStore } from "../state/automationStore";
import { conductor } from "../conductor/actions";

/**
 * §11's two questions, asked by the SHELL so they are asked whether or not the Automation panel is
 * open:
 *
 * - **Catch-up on open** (owner's ruling, 2026-09-24): *"3 rules came due while this was closed. Run
 *   them now?"* — listing each, every one ticked, and nothing runs until you answer.
 * - **A paused run** (§11.1): a rule that would act on more rows than you allow at once waits here.
 *
 * ⚠ Both answer through the conductor (`automation.catchUp`, `automation.answer`), the doors an agent
 * uses, and both answers land in the rule's history — including "no".
 */
export function AutomationQuestions() {
  const catchUp = useAutomationStore((s) => s.catchUp);
  const paused = useAutomationStore((s) => s.paused);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  if (!catchUp && paused.length === 0) return null;

  const answerCatchUp = async (runAny: boolean) => {
    setBusy(true);
    const run = runAny ? (catchUp ?? []).map((c) => c.ruleId).filter((id) => !unticked.has(id)) : [];
    await conductor.dispatch("automation.catchUp", { run });
    setUnticked(new Set());
    setBusy(false);
  };

  return (
    <div role="dialog" aria-label="Automation is waiting for you" data-automation-questions style={panel}>
      {catchUp && (
        <div style={{ display: "grid", gap: 6 }}>
          <strong>
            {catchUp.length} rule{catchUp.length === 1 ? "" : "s"} came due while this was closed. Run {catchUp.length === 1 ? "it" : "them"} now?
          </strong>
          {catchUp.map((c) => (
            <label key={c.ruleId} style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
              <input
                type="checkbox"
                aria-label={`Run ${c.ruleName}`}
                checked={!unticked.has(c.ruleId)}
                onChange={(e) => {
                  const next = new Set(unticked);
                  if (e.target.checked) next.delete(c.ruleId);
                  else next.add(c.ruleId);
                  setUnticked(next);
                }}
              />
              <span>
                <strong>{c.ruleName}</strong> — {c.summary}
                <br />
                <span style={{ color: "var(--text-dim)" }}>{c.sentence}</span>
              </span>
            </label>
          ))}
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" disabled={busy} onClick={() => void answerCatchUp(true)}>
              Run the ticked rules
            </button>
            <button className="tool" disabled={busy} onClick={() => void answerCatchUp(false)}>
              Skip all
            </button>
          </div>
        </div>
      )}
      {paused.map((p) => (
        <div key={p.id} data-automation-paused style={{ display: "grid", gap: 6, marginTop: catchUp ? 10 : 0 }}>
          <strong>
            “{p.ruleName}” would act on {p.rows.length} rows at once. Go ahead?
          </strong>
          <span style={{ color: "var(--text-dim)" }}>{p.cause}</span>
          <span>{p.sentence}</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" onClick={() => void conductor.dispatch("automation.answer", { pausedId: p.id, run: true })}>
              Run it on {p.rows.length} rows
            </button>
            <button className="tool" onClick={() => void conductor.dispatch("automation.answer", { pausedId: p.id, run: false })}>
              Don't run it
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

const panel: React.CSSProperties = {
  position: "fixed",
  right: 16,
  bottom: 40,
  // ⚠ Above the report, dashboard and snapshot views (60) so an open report cannot hide the question;
  // BELOW .modal-backdrop (100), so a dialog opened on top of it is not hidden. See `popupStacking.test.ts`.
  zIndex: 70,
  maxWidth: 440,
  maxHeight: "60vh",
  overflow: "auto",
  background: "var(--bg-elev)",
  color: "var(--text)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  boxShadow: "0 6px 24px rgba(0,0,0,0.25)",
  padding: 12,
  fontSize: 12,
  lineHeight: 1.45,
};
