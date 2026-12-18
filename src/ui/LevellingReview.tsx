import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useLevellingReviewStore, type LevelReviewOptions } from "../state/levellingReviewStore";
import { useNoticeStore } from "../state/noticeStore";
import { conductor } from "../conductor/actions";
import type { LevellingProposal } from "../engine/levelling";
import { occurrenceRowIds } from "../model/recurrence";
import { hasTauri } from "../ipc/commands";
import { confirmApply } from "./webApply";
import { describe } from "./resultSentence";
import { rescueFocusSoon } from "./focusRescue";
import { ProposalReview, type ProposalItem } from "./panels/ProposalReview";
import { Select } from "../common/Select";
import { ARTIFACT_FORMATS, saveArtifact } from "../platform/exportFile";
import {
  LEVELLING_CAVEAT,
  OCCURRENCE_NOTE,
  levelParamsOf,
  levellingProposalToCsv,
  moveLine,
  reviewSummary,
  runHeading,
  scopeSentence,
  unresolvedRuns,
} from "./levellingReviewModel";

/**
 * Levelling you approve (0.6.6) — §7.6's proposal as a review: the moves, each ticked or not, the
 * project finish as the ticks change, what could not be resolved and why, and Apply.
 *
 * ⚠ NON-modal, on purpose: the proposed positions are drawn on the Gantt as ghost bars (the
 * Compare scenarios drawing, `levellingReviewStore.ghostOf`) and the load chart shows the proposed
 * load, and a modal backdrop would hide exactly what the person is deciding about. It sits over the
 * right of the window like Find and replace, and `Esc` inside it cancels (the `Esc` ladder defers to
 * it — `escLadder.escapeBelongsToLevellingReview`).
 *
 * ⚠ Nothing here writes. The proposal comes from `schedule.levelPropose` (a read); the ticks and
 * the live figures are `levellingReviewStore`'s; Apply is `schedule.levelApply` with the proposal's
 * `basis`, so what lands is exactly what was reviewed — as ONE undo step.
 */
export function LevellingReview() {
  const open = useLevellingReviewStore((s) => s.open);
  return open ? <ReviewBody /> : null;
}

function ReviewBody() {
  const options = useLevellingReviewStore((s) => s.options);
  const proposal = useLevellingReviewStore((s) => s.proposal);
  const selection = useLevellingReviewStore((s) => s.selection);
  const accepted = useLevellingReviewStore((s) => s.accepted);
  const review = useLevellingReviewStore.getState;
  const sheet = useSheetStore((s) => s.sheet);
  const scenarioName = useSheetStore((s) => {
    const id = s.scenarioEdit?.scenarioId;
    return id ? (s.sheet.scenarios.find((x) => x.id === id)?.name ?? id) : null;
  });
  const pool = useResourcePoolStore((s) => s.pool);
  const [error, setError] = useState<string | null>(null);
  const [remade, setRemade] = useState(false);
  const titleId = useId();
  const summaryId = useId();
  const idPrefix = useId().replace(/:/g, "");
  const frameRef = useRef<HTMLDivElement | null>(null);
  /** What had focus when the review opened — where it goes back to. */
  const opener = useRef<HTMLElement | null>(null);
  const request = useRef(0);
  const applying = useRef(false);
  const lastBasis = useRef<unknown>(null);

  // In on open, so a keyboard user lands in the review and a screen reader reads its name.
  // ⚠ The opener is taken ONCE and never from inside the review (0.6.6 accessibility walk): React runs
  // this effect twice in development, and the second run read the review's own frame — focused by the
  // first — so Esc after the load chart's "Level this person…" went to the grid, not back to the button.
  useEffect(() => {
    const a = document.activeElement;
    if (!opener.current && a instanceof HTMLElement && a !== document.body && !frameRef.current?.contains(a)) opener.current = a;
    frameRef.current?.focus();
  }, []);
  const acceptAllRef = useRef<HTMLButtonElement | null>(null);
  const rejectAllRef = useRef<HTMLButtonElement | null>(null);
  /** The "How to level" choice that is ticked — where focus goes when a control in the options goes. */
  const finishChoice = () => frameRef.current?.querySelector<HTMLElement>(`input[name="${idPrefix}-finish"]:checked`) ?? frameRef.current;

  /**
   * Propose — on opening, when an option changes, and when the schedule itself changes under the
   * review (an edit, a colleague's, an undo, a scenario opened): a proposal is about one sheet.
   * ⚠ Ticks survive a re-proposal for moves still on offer (`setProposal`'s `keepChoices`).
   */
  useEffect(() => {
    if (applying.current) return;
    const n = ++request.current;
    const basisSheet = useSheetStore.getState().sheet;
    const basisPool = useResourcePoolStore.getState().pool;
    const scenarioId = useSheetStore.getState().scenarioEdit?.scenarioId ?? null;
    const hadProposal = review().proposal !== null;
    const sheetMoved = lastBasis.current !== null && lastBasis.current !== basisSheet;
    void conductor.dispatch("schedule.levelPropose", levelParamsOf(options)).then((r) => {
      if (n !== request.current || applying.current) return;
      if (!r.ok) {
        setError(String(r.error));
        return;
      }
      const res = r.result as LevellingProposal & { error?: string };
      if (res.error) {
        setError(res.error);
        return;
      }
      setError(null);
      lastBasis.current = basisSheet;
      setRemade(hadProposal && sheetMoved);
      review().setProposal(res, { sheet: basisSheet, pool: basisPool, scenarioId }, hadProposal);
    });
  }, [options, sheet, pool]);

  const close = () => {
    review().close();
    // Back where the person was, or the grid — never `<body>`, where no key works.
    rescueFocusSoon(() => [opener.current]);
  };

  const apply = async () => {
    const st = review();
    if (!st.proposal || st.accepted.length === 0) return;
    if (!confirmApply("levelling", st.accepted.length, { web: !hasTauri(), confirm: (m) => window.confirm(m) })) return;
    applying.current = true;
    const r = await conductor.dispatch(
      "schedule.levelApply",
      { ...levelParamsOf(st.options), accept: st.accepted, basis: st.proposal.basis },
      { consent: "proposal" },
    );
    const result = r.ok ? (r.result as { applied?: boolean; error?: string }) : { error: String(r.error) };
    if (result.applied === true) {
      const said = describe("schedule.levelApply", result);
      close();
      useNoticeStore.getState().show(said && "text" in said ? said.text : "Levelling applied.", { undoAfter: useSheetStore.getState().sheet });
      return;
    }
    applying.current = false;
    setError(result.error ?? "Levelling could not be applied.");
  };

  const setOptions = (o: Partial<LevelReviewOptions>) => review().setOptions(o);
  const resourceName = (id: string) => pool.find((r) => r.id === id)?.name ?? "an unknown resource";

  // The people this schedule books — the only ones levelling could act on.
  const people = useMemo(() => {
    const ids = new Set<string>();
    for (const list of Object.values(sheet.assignments)) for (const a of list) ids.add(a.resourceId);
    return [...ids].map((id) => ({ id, name: pool.find((r) => r.id === id)?.name ?? "Unknown resource" })).sort((a, b) => a.name.localeCompare(b.name));
  }, [sheet.assignments, pool]);
  const numberColumns = sheet.columns.filter((c) => c.type === "number");
  const hasOccurrences = useMemo(() => occurrenceRowIds(sheet).size > 0, [sheet]);

  const acceptedSet = new Set(accepted);
  const [moveQuery, setMoveQuery] = useState("");
  const items: ProposalItem[] = (proposal?.moves ?? []).map((m) => {
    const line = moveLine(m, resourceName);
    return { id: m.rowId, label: line.label, trailing: line.trailing, emphasis: line.emphasis, detail: line.detail };
  });
  const moveNeedle = moveQuery.trim().toLowerCase();
  const shownItems = moveNeedle
    ? items.filter((it, idx) => {
        const m = proposal?.moves[idx];
        const haystack = [
          it.label,
          it.trailing ?? "",
          m ? resourceName(m.resolves.resourceId) : "",
          m ? m.resolves.date : "",
          m ? `${m.before.start} ${m.after.start}` : "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(moveNeedle);
      })
    : items;
  const exportCsv = () => {
    if (!proposal || proposal.moves.length === 0) return;
    const csv = levellingProposalToCsv(proposal, acceptedSet, resourceName);
    void saveArtifact({
      defaultName: "levelling-proposal.csv",
      data: csv,
      mime: "text/csv;charset=utf-8",
      format: ARTIFACT_FORMATS.csv,
      title: "Export levelling proposal",
    });
  };
  const runs = unresolvedRuns(selection?.remaining ?? proposal?.unresolved ?? []);
  const summary = error ?? reviewSummary(proposal, selection);

  return (
    <div
      ref={frameRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={summaryId}
      tabIndex={-1}
      data-levelling-review
      onKeyDown={(e) => {
        // ⚠ A dropdown inside the review closes ITSELF on Esc and marks the event handled.
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
      style={{
        position: "fixed",
        top: 112,
        right: 24,
        // Below the menu bar (50) and any modal (100) — Find and replace's layer.
        zIndex: 30,
        width: 440,
        maxWidth: "92vw",
        maxHeight: "calc(100vh - 160px)",
        display: "flex",
        flexDirection: "column",
        background: "var(--bg-panel)",
        border: "1px solid var(--border)",
        boxShadow: "0 12px 40px rgba(0,0,0,0.5)",
        fontSize: 12,
        outline: "none",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
        <h2 id={titleId} style={{ flex: "1 1 auto", margin: 0, fontSize: 13 }}>
          Level resources
        </h2>
        <button className="tool" aria-label="Cancel levelling — nothing changes" title="Cancel — nothing changes" onClick={close}>
          ✕
        </button>
      </div>

      <div style={{ overflow: "auto", padding: "8px 12px", flex: "1 1 auto" }}>
        <p data-levelling-scope style={{ margin: "0 0 8px", color: "var(--text-dim)", lineHeight: 1.5 }}>
          {scopeSentence(scenarioName)}
        </p>

        <fieldset style={{ border: "1px solid var(--border)", padding: "6px 8px", margin: "0 0 8px" }}>
          <legend style={{ fontSize: 11, color: "var(--text-dim)" }}>How to level</legend>
          <div role="radiogroup" aria-label="The finish date" style={{ display: "grid", gap: 3, marginBottom: 6 }}>
            <label style={choice}>
              <input
                type="radio"
                name={`${idPrefix}-finish`}
                checked={options.withinFloatOnly}
                onChange={() => setOptions({ withinFloatOnly: true })}
              />
              Keep the finish date — move tasks only into their spare time (float)
            </label>
            <label style={choice}>
              <input
                type="radio"
                name={`${idPrefix}-finish`}
                checked={!options.withinFloatOnly}
                onChange={() => setOptions({ withinFloatOnly: false })}
              />
              Let the finish date move if it has to
            </label>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
            <span style={{ color: "var(--text-dim)" }}>Who moves first</span>
            <Select
              ariaLabel="Who moves first"
              value={options.priorityColumnId ?? ""}
              options={[
                { value: "", label: "Tasks with the most spare time" },
                ...numberColumns.map((c) => ({ value: String(c.id), label: `Highest “${c.name}” first; lowest stays put` })),
              ]}
              onChange={(v) => setOptions({ priorityColumnId: v || null })}
            />
          </div>

          {people.length > 0 && (
            <div role="group" aria-label="Whose bookings to fix" style={{ marginBottom: 6 }}>
              <div style={{ color: "var(--text-dim)", marginBottom: 2 }}>
                Whose bookings to fix {options.resourceIds.length === 0 ? "— everyone" : ""}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 10px" }}>
                {people.map((p) => (
                  <label key={p.id} style={choice}>
                    <input
                      type="checkbox"
                      checked={options.resourceIds.includes(p.id)}
                      onChange={(e) =>
                        setOptions({
                          resourceIds: e.target.checked
                            ? [...options.resourceIds, p.id]
                            : options.resourceIds.filter((id) => id !== p.id),
                        })
                      }
                    />
                    {p.name}
                  </label>
                ))}
              </div>
              <div style={{ color: "var(--text-dim)", fontSize: 10 }}>Tick nobody to level everyone.</div>
            </div>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span style={{ color: "var(--text-dim)" }}>Only between</span>
            <input
              type="date"
              aria-label="Level from this date"
              value={options.windowFrom ?? ""}
              onChange={(e) => setOptions({ windowFrom: e.target.value || null })}
              style={dateInput}
            />
            <span style={{ color: "var(--text-dim)" }}>and</span>
            <input
              type="date"
              aria-label="Level up to this date"
              value={options.windowTo ?? ""}
              onChange={(e) => setOptions({ windowTo: e.target.value || null })}
              style={dateInput}
            />
            {(options.windowFrom || options.windowTo) && !(options.windowFrom && options.windowTo) && (
              <span style={{ color: "var(--text-dim)", fontSize: 10 }}>Give both dates — until then the whole programme is levelled.</span>
            )}
          </div>

          {options.rowIds.length > 0 && (
            <div data-levelling-rows style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 6 }}>
              <span>
                Only the {options.rowIds.length === 1 ? "selected task" : `${options.rowIds.length} selected tasks`} may move.
              </span>
              <button
                className="tool"
                onClick={() => {
                  setOptions({ rowIds: [] });
                  // ⚠ The line goes with the choice it offered; focus on to the options above it.
                  rescueFocusSoon(() => [finishChoice()]);
                }}
              >
                Let any task move
              </button>
            </div>
          )}
        </fieldset>

        <div
          id={summaryId}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-levelling-summary
          style={{ margin: "0 0 6px", color: error ? "var(--danger)" : "var(--text)", lineHeight: 1.5 }}
        >
          {summary}
          {remade && !error && " The schedule changed while you were reviewing, so the moves were worked out again."}
        </div>

        {proposal && !proposal.blocked && items.length > 0 && (
          // ⚠⚠ Each DISABLES ITSELF when pressed — every move ticked, or none — and a disabled button
          // loses focus to <body> (0.6.6 accessibility walk). So focus goes to the other one, which
          // pressing this has just made useful.
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 4 }}>
            <button
              type="button"
              ref={acceptAllRef}
              className="tool"
              onClick={() => {
                review().acceptAll();
                rescueFocusSoon(() => [rejectAllRef.current, finishChoice()]);
              }}
              disabled={accepted.length === items.length}
            >
              Accept all
            </button>
            <button
              type="button"
              ref={rejectAllRef}
              className="tool"
              onClick={() => {
                review().rejectAll();
                rescueFocusSoon(() => [acceptAllRef.current, finishChoice()]);
              }}
              disabled={accepted.length === 0}
            >
              Reject all
            </button>
            <input
              type="search"
              value={moveQuery}
              onChange={(e) => setMoveQuery(e.target.value)}
              placeholder="Search proposed moves…"
              aria-label="Search proposed levelling moves"
              data-levelling-move-search
              style={{
                flex: "1 1 150px",
                minWidth: 130,
                padding: "2px 6px",
                fontSize: 11,
                background: "var(--bg-app)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: 4,
              }}
            />
            <button
              type="button"
              className="tool"
              data-levelling-export-csv
              onClick={exportCsv}
            >
              Export CSV…
            </button>
          </div>
        )}

        {proposal && !proposal.blocked && items.length > 0 && (
          <div role="group" aria-label="Proposed moves" data-levelling-moves>
            {shownItems.length === 0 ? (
              <div style={{ fontSize: 11, color: "var(--text-dim)", padding: "6px 0" }}>No proposed move matches “{moveQuery}”.</div>
            ) : (
              <ProposalReview items={shownItems} accepted={acceptedSet} onToggle={(id) => review().toggle(id)} idPrefix={idPrefix} />
            )}
          </div>
        )}

        {proposal && !proposal.blocked && runs.length > 0 && (
          <section aria-label="Left as they are" data-levelling-unresolved style={{ marginTop: 10 }}>
            <h3 style={{ margin: "0 0 4px", fontSize: 11, color: "var(--text-dim)", fontWeight: 600 }}>
              LEFT AS THEY ARE ({runs.length})
            </h3>
            <ul style={{ margin: 0, paddingLeft: 16, lineHeight: 1.5 }}>
              {runs.map((r) => (
                <li key={`${r.resourceId}:${r.from}`} data-reason={r.reason} style={{ marginBottom: 4 }}>
                  <div>{runHeading(r, resourceName(r.resourceId))}</div>
                  <div style={{ color: "var(--text-dim)" }}>{r.why}</div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div style={{ marginTop: 8, color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
          {hasOccurrences && <p style={{ margin: "0 0 4px" }}>{OCCURRENCE_NOTE}</p>}
          <p style={{ margin: 0 }}>{LEVELLING_CAVEAT}</p>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
        <span style={{ flex: "1 1 auto", color: "var(--text-dim)", fontSize: 10 }}>
          Applying is one step — Undo puts every move back.
        </span>
        <button className="tool" onClick={close}>
          Cancel
        </button>
        <button
          className="tool"
          data-levelling-apply
          onClick={() => void apply()}
          disabled={!proposal || !!proposal.blocked || accepted.length === 0}
          style={{ fontWeight: 600, whiteSpace: "nowrap" }}
        >
          Apply {accepted.length} move{accepted.length === 1 ? "" : "s"}
        </button>
      </div>
    </div>
  );
}

const choice: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, cursor: "pointer" };
const dateInput: React.CSSProperties = {
  backgroundColor: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "2px 4px",
};
