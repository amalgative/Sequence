/**
 * §4.10's scenarios — fork, compare, and merge back row by row.
 *
 * ⚠⚠ **This is the first surface to render `engine/proposal.ts`'s shape as a
 * list of checkboxes**, which is what §4.10's "merged back whole or row by row"
 * and §7.6's "each move is individually acceptable or rejectable" both need.
 * Levelling returns the same shape and has no renderer yet; if a second one is
 * built, it should be this component generalised rather than a second copy.
 *
 * ⚠ **Merging works on the web surface too, behind confirmation** — the owner's ruling of
 * 2026-09-23 lifted §15.2's exclusion (WEB_PARITY.md #30). The web asks first
 * (`ui/webApply.ts`); forking and comparing were always open there.
 *
 * ⚠ Laid out for the rail's 220px floor, like the Resources and Cost panels.
 */

import { useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { diffScenario } from "../../engine/scenarioDiff";
import type { RowDelta } from "../../model/scenario";
import { hasTauri } from "../../ipc/commands";
import { confirmApply } from "../webApply";
import { ProposalReview, type ProposalItem } from "./ProposalReview";
import { specRef } from "../specRef";

export function ScenariosPanel() {
  const sheet = useSheetStore((s) => s.sheet);
  const pool = useResourcePoolStore((s) => s.pool);

  const [name, setName] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());

  const open = sheet.scenarios.find((s) => s.id === openId) ?? null;
  const diff = open ? diffScenario(sheet, open, pool) : null;

  const fork = () => {
    if (!sheet.scheduleEnabled) return;
    // ⚠ The instant is supplied here, at the edge — the model is clock-free and
    // `forkScenario` takes `createdAt` for exactly this reason.
    const created = useSheetStore.getState().forkScenario(name, new Date().toISOString());
    setName("");
    setOpenId(created.id);
    setAccepted(new Set());
  };

  const toggle = (rowId: string) =>
    setAccepted((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });

  const money = (v: number | null) =>
    v === null ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: 0 });

  /**
   * One row of the diff as a `ProposalItem`.
   *
   * ⚠ The rendering moved to `ProposalReview` — invariant 4 says levelling,
   * scenario merge and progress-from-actuals "share one accept/reject
   * mechanism", and that was true of the engine and false of the screen until
   * this panel's copy became the shared one.
   */
  const toItem = (d: RowDelta, kind: "added" | "removed" | "changed"): ProposalItem => ({
    id: d.rowId,
    label: d.name,
    trailing: kind === "changed" ? undefined : kind,
    detail: [
      d.before && d.after && d.before.finish !== d.after.finish ? (
        <>
          {d.before.finish} → {d.after.finish}
          {d.finishDeltaDays !== null && ` (${d.finishDeltaDays > 0 ? "+" : ""}${d.finishDeltaDays}d)`}
        </>
      ) : null,
      // ⚠⚠ §4.10's cost half, beside the dates. A diff showing only dates would
      // be missing half of what the clause promises — and this is the reason the
      // whole row waited for §8.
      d.costDelta !== null && d.costDelta !== 0 ? (
        <>
          {money(d.costBefore)} → {money(d.costAfter)} ({d.costDelta > 0 ? "+" : ""}
          {money(d.costDelta)})
        </>
      ) : null,
    ].filter(Boolean) as React.ReactNode[],
  });

  return (
    <div style={{ overflow: "auto", height: "100%", fontSize: 12 }}>
      <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
          SCENARIOS · SANDBOXED, AND NOBODY IS NOTIFIED
        </div>
        {!sheet.scheduleEnabled ? (
          <Note>
            This sheet has no schedule enabled, so there is nothing to fork{specRef("§1.2")}.
          </Note>
        ) : (
          <>
            <input
              value={name}
              placeholder="Recovery — 6 week pull…"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") fork();
              }}
              style={{ ...field, marginBottom: 4 }}
            />
            <button onClick={fork} style={{ ...field, cursor: "pointer" }}>
              Fork this schedule
            </button>
          </>
        )}
      </div>

      {sheet.scenarios.length === 0 ? (
        <Note>No scenarios. A fork reschedules independently and changes nothing here.</Note>
      ) : (
        sheet.scenarios.map((s) => (
          <div key={s.id} style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)" }}>
            <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
              <button
                onClick={() => {
                  setOpenId(openId === s.id ? null : s.id);
                  setAccepted(new Set());
                }}
                style={{ ...ghost, flex: 1, textAlign: "left" }}
              >
                {openId === s.id ? "▾" : "▸"} {s.name}
              </button>
              <button
                onClick={() => useSheetStore.getState().removeScenario(s.id)}
                title={`Discard this scenario${specRef("§4.10")}. The live schedule is untouched.`}
                style={ghost}
              >
                ✕
              </button>
            </div>
            <div style={{ color: "var(--text-dim)", fontSize: 10 }}>
              {s.rows.length} rows · forked {s.createdAt.slice(0, 10)}
            </div>
          </div>
        ))
      )}

      {open && diff && (
        <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
          <div style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.45, marginBottom: 6 }}>
            Snapshot taken when forked. Grid edits change the live schedule; select rows below to merge from this scenario.
          </div>
          {diff.blocked ? (
            /* ⚠ Surfaced, not swallowed — a diff that could not be computed is
               not "no differences". */
            <div style={{ color: "var(--danger)", fontSize: 11, lineHeight: 1.5 }}>⚠ {diff.blocked}</div>
          ) : (
            <>
              <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 6 }}>
                AGAINST LIVE · {diff.changed.length + diff.added.length + diff.removed.length} differ,{" "}
                {diff.unchangedCount} identical
              </div>

              <ProposalReview
                items={[
                  ...diff.changed.map((d) => toItem(d, "changed")),
                  ...diff.added.map((d) => toItem(d, "added")),
                  ...diff.removed.map((d) => toItem(d, "removed")),
                ]}
                accepted={accepted}
                onToggle={toggle}
                emptyLabel="Identical to the live schedule."
              />

              <div style={{ marginTop: 6, color: "var(--text-dim)", fontSize: 10, lineHeight: 1.6 }}>
                <div>
                  Project finish {diff.projectFinish.before} → {diff.projectFinish.after}
                  {diff.projectFinish.deltaDays !== 0 &&
                    ` (${diff.projectFinish.deltaDays > 0 ? "+" : ""}${diff.projectFinish.deltaDays}d)`}
                </div>
                {diff.cost.delta !== null && (
                  <div>
                    Cost {money(diff.cost.before)} → {money(diff.cost.after)} (
                    {diff.cost.delta > 0 ? "+" : ""}
                    {money(diff.cost.delta)})
                  </div>
                )}
              </div>

              {/* ⛔ Allowed on the web behind confirmation since 2026-09-23 — it asks first. */}
              <button
                disabled={accepted.size === 0}
                onClick={() => {
                  if (!confirmApply("merge", accepted.size, { web: !hasTauri(), confirm: (m) => window.confirm(m) })) return;
                  useSheetStore.getState().mergeScenario(open.id, [...accepted]);
                  setAccepted(new Set());
                }}
                style={{ ...field, marginTop: 6, cursor: accepted.size ? "pointer" : "default" }}
              >
                Merge {accepted.size} row{accepted.size === 1 ? "" : "s"} back
              </button>
            </>
          )}
        </div>
      )}

      <Note>
        A scenario carries rows, columns and schedule settings — not baselines, comments
        or history, each for a reason. Sharing and commenting on one
        {specRef("§4.10")} needs comments pointed at a scenario{specRef("§13.1")} and is not built.
      </Note>
    </div>
  );
}

const field: React.CSSProperties = {
  width: "100%",
  background: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "3px 5px",
};

const ghost: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text-dim)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 10,
  padding: "1px 5px",
};

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "8px 12px", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}
