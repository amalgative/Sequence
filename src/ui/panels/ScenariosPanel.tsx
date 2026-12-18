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

import { useMemo, useState } from "react";
import { liveSheet, sameIdSharedByColleague, sameIdWords, scenariosSheet, useSheetStore, type RoomScenario } from "../../store/sheetStore";
import { useCollabStore } from "../../state/collabStore";
import { shareSaidNow } from "../../state/offlineChanges";
import { useCommentsStore } from "../../state/commentsStore";
import { scenarioThreadId } from "../../model/scenarioShare";
import { useT } from "../../i18n";
import type { Scenario } from "../../model/scenario";
import { Conversation } from "./CommentsPanel";
import { describe } from "../resultSentence";
import { rescueFocusSoon } from "../focusRescue";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { diffScenario } from "../../engine/scenarioDiff";
import { scheduleSheet } from "../../engine/bridge";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import type { RowDelta } from "../../model/scenario";
import { hasTauri } from "../../ipc/commands";
import { confirmApply } from "../webApply";
import { ProposalReview, type ProposalItem } from "./ProposalReview";
import { specRef } from "../specRef";
import { useScenarioCompareStore } from "../../state/scenarioCompareStore";
import { conductor } from "../../conductor/actions";
import { returnToLive } from "../ScenarioEditBanner";

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function ScenariosPanel() {
  /**
   * ⚠ The LIVE schedule, whichever version is on screen: while a scenario is open for editing the
   * sheet on screen IS that scenario, and diffing it against itself would say nothing changed.
   */
  const sheet = useSheetStore(liveSheet);
  /** This schedule's scenarios AND every one a colleague shared with the room (0.6.6) — read only. */
  const every = useSheetStore(scenariosSheet);
  const { tr } = useT();
  /** The scenario open for editing, or null — `schedule.scenario.edit`. */
  const editingId = useSheetStore((s) => s.scenarioEdit?.scenarioId ?? null);
  const pool = useResourcePoolStore((s) => s.pool);
  /** 0.6.6 — which of this schedule's scenarios this person shares, and what the room holds. */
  const shares = useSheetStore((s) => s.scenarioShares);
  const roomScenarios = useSheetStore((s) => s.sharedScenarios);
  const inRoom = useCollabStore((s) => s.room !== null);
  const problems = useCollabStore((s) => s.shareProblems);
  const refusals = useCollabStore((s) => s.refusals);
  const comments = useCommentsStore((s) => s.comments);

  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  /**
   * What the last Share, Unshare or Look at did, in words — said by the live region below. `shared`
   * is the scenario a Share reported shared, so the line can stop saying so when the room refuses it.
   */
  const [said, setSaid] = useState<{ text: string; error?: boolean; shared?: { scenarioId: string; name: string } } | null>(null);
  /** ⚠ The words as they stand NOW — a share the room refused since is said refused (`shareSaidNow`). */
  const saying = said?.shared ? (shareSaidNow(said.shared, shares, refusals) ?? said) : said;

  /**
   * The room's scenarios that are not this file's own — a colleague's, or one of this person's
   * shared from another copy of the schedule. This file's own shared ones are in its own list.
   */
  const colleagues: RoomScenario[] = roomScenarios.filter((r) => !(r.mine && sheet.scenarios.some((x) => x.id === r.scenario.id)));
  const isShared = (id: string) => id in shares || colleagues.some((r) => r.scenario.id === id);
  const talk = (id: string) => comments.filter((c) => c.rowId === scenarioThreadId(id) && c.deletedAt === null).length;

  const scenarioQuery = search.trim().toLowerCase();
  const filteredOwn = scenarioQuery
    ? sheet.scenarios.filter((s) => s.name.toLowerCase().includes(scenarioQuery))
    : sheet.scenarios;
  const filteredColleagues = scenarioQuery
    ? colleagues.filter(
        (r) =>
          r.scenario.name.toLowerCase().includes(scenarioQuery) ||
          (r.sharedByName || r.sharedBy || "").toLowerCase().includes(scenarioQuery),
      )
    : colleagues;

  const deltaByScenario = useMemo(() => {
    const out = new Map<string, { finishDeltaDays: number; criticalCount: number; criticalDelta: number }>();
    if (!sheet.scheduleEnabled) return out;
    const baseSched = scheduleSheet(sheet);
    if (!baseSched || baseSched.cycles.length > 0) return out;
    let baseCrit = 0;
    for (const t of baseSched.tasks.values()) if (t.critical) baseCrit++;
    for (const s of every.scenarios.slice(0, 24)) {
      const sSched = scheduleSheet({ ...sheet, columns: s.columns, rows: s.rows, schedule: s.schedule });
      if (!sSched || sSched.cycles.length > 0) continue;
      let sCrit = 0;
      for (const t of sSched.tasks.values()) if (t.critical) sCrit++;
      out.set(s.id, {
        finishDeltaDays: sSched.projectFinishDay - baseSched.projectFinishDay,
        criticalCount: sCrit,
        criticalDelta: sCrit - baseCrit,
      });
    }
    return out;
  }, [sheet, every.scenarios]);

  const open = every.scenarios.find((s) => s.id === openId) ?? null;
  const diff = open ? diffScenario(sheet, open, pool) : null;

  const duplicateOne = async (scenarioId: string) => {
    const r = await conductor.dispatch("schedule.scenario.duplicate", { scenarioId });
    const res = r.ok ? (r.result as { id?: string; name?: string; error?: string }) : { error: String(r.error) };
    if (res.error) {
      setSaid({ text: res.error, error: true });
      return;
    }
    if (res.id) {
      setOpenId(res.id);
      setAccepted(new Set());
    }
    if (res.name) setSaid({ text: `Duplicated scenario as “${res.name}”.` });
  };

  const exportComparison = async (format: "csv" | "xlsx") => {
    const versions = ["current", ...every.scenarios.slice(0, 3).map((s) => s.id)];
    const r = await conductor.dispatch("schedule.scenario.exportComparison", { versions, format });
    const res = r.ok
      ? (r.result as { filename?: string; mime?: string; text?: string; base64?: string; summary?: string; error?: string })
      : { error: String(r.error) };
    if (res.error) {
      setSaid({ text: res.error, error: true });
      return;
    }
    try {
      if (format === "csv" && typeof res.text === "string") {
        await saveArtifact({
          defaultName: res.filename ?? "scenario-comparison.csv",
          data: res.text,
          mime: res.mime ?? "text/csv;charset=utf-8",
          format: ARTIFACT_FORMATS.csv,
          title: tr("Export scenario comparison CSV"),
        });
      } else if (format === "xlsx" && typeof res.base64 === "string") {
        await saveArtifact({
          defaultName: res.filename ?? "scenario-comparison.xlsx",
          data: base64ToBytes(res.base64),
          mime: res.mime ?? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          format: ARTIFACT_FORMATS.xlsx,
          title: tr("Export scenario comparison XLSX"),
        });
      }
      setSaid({ text: `Exported scenario comparison (${format.toUpperCase()}${res.summary ? ` · ${res.summary}` : ""}).` });
    } catch (e) {
      setSaid({ text: e instanceof Error ? e.message : String(e), error: true });
    }
  };

  /** Run a share action and say what came of it — the action's own words (`resultSentence.ts`). */
  const run = async (action: string, scenarioId: string, extra: Record<string, unknown> = {}) => {
    const r = await conductor.dispatch(action, { scenarioId, ...extra });
    const d = describe(action, r.ok ? r.result : { error: String(r.error) });
    const text = d && "text" in d ? d.text : null;
    const made = r.ok && action === "schedule.scenario.share" ? (r.result as { shared?: unknown; scenario?: { id?: unknown; name?: unknown } }) : null;
    const shared =
      made?.shared === true && typeof made.scenario?.id === "string" && typeof made.scenario.name === "string"
        ? { scenarioId: made.scenario.id, name: made.scenario.name }
        : undefined;
    if (text) setSaid({ text, error: d?.kind === "error", ...(shared ? { shared } : {}) });
    return d?.kind !== "error";
  };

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
    <div className="rail-panel-body">
      <div className="rail-card" style={{ gap: 6 }}>
        <div className="rail-card-head" style={{ fontSize: 11, color: "var(--text-dim)" }}>
          Sandboxed forks · nobody is notified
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
              aria-label={tr("New scenario name")}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") fork();
              }}
              className="rail-input"
            />
            <button type="button" onClick={fork} className="rail-btn rail-btn-primary">
              {editingId ? "Fork this scenario" : "Fork this schedule"}
            </button>
          </>
        )}
      </div>

      {every.scenarios.length > 0 && (
        <div style={{ padding: "0 12px 6px" }}>
          <input
            type="search"
            data-scenario-search
            aria-label={tr("Search scenarios")}
            placeholder={tr("Search scenarios…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rail-input"
          />
        </div>
      )}

      {sheet.scenarios.length === 0 ? (
        <Note>No scenarios. A fork reschedules independently and changes nothing here.</Note>
      ) : filteredOwn.length === 0 && filteredColleagues.length === 0 ? (
        <Note>{tr("No scenarios match search.")}</Note>
      ) : (
        filteredOwn.map((s) => {
          const shared = s.id in shares;
          const problem = problems[s.id];
          const delta = deltaByScenario.get(s.id);
          /**
           * ⚠ A colleague already shares this id (0.6.6) — two copies of one schedule carry the same
           * scenario ids, and the room keeps the first one shared and refuses the other (`not-sharer`).
           * Said beside it, and Share becomes Share as a copy: a new id, the original left as it is.
           */
          const clash = shared ? null : sameIdSharedByColleague({ sheet, scenarioEdit: null, sharedScenarios: roomScenarios }, s.id);
          return (
            <div key={s.id} data-scenario-row={s.id} style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)" }}>
              <div style={{ display: "flex", gap: 4, alignItems: "baseline", flexWrap: "wrap" }}>
                <button
                  type="button"
                  aria-expanded={openId === s.id}
                  onClick={() => {
                    setOpenId(openId === s.id ? null : s.id);
                    setAccepted(new Set());
                  }}
                  style={{ ...ghost, flex: 1, minWidth: 80, textAlign: "left" }}
                >
                  {openId === s.id ? "▾" : "▸"} {s.name}
                </button>
                {/*
                  Share with the room (0.6.6) — only while this schedule is shared, or to unshare one that
                  is. ⚠ ONE button whose words change, so focus stays on it when it is pressed — and when a
                  colleague's share of the same id arrives and it becomes Share as a copy.
                */}
                {(inRoom || shared) && (
                  <button
                    type="button"
                    data-scenario-share={s.id}
                    data-scenario-share-copy={clash ? s.id : undefined}
                    // ⚠ A label naming the action and the scenario, not `aria-pressed`: the words already
                    // change with the state, and "Share, pressed" beside "Unshare" says it twice.
                    // ⚠ Each STARTS with the words on the button (0.6.6 accessibility walk, WCAG 2.5.3):
                    // "Stop sharing …" on a button reading Unshare is a name a voice-control user cannot
                    // say, and axe's label-content-name-mismatch failed it — `shareButtonLabel`.
                    aria-label={shareButtonLabel(s.name, clash ? "copy" : shared ? "unshare" : "share")}
                    onClick={() =>
                      void (clash
                        ? run("schedule.scenario.share", s.id, { asCopy: true })
                        : run(shared ? "schedule.scenario.unshare" : "schedule.scenario.share", s.id))
                    }
                    title={
                      clash
                        ? "A colleague already shares a scenario with this one's id. Share a copy of yours under a new id; this one stays as it is, unshared."
                        : shared
                          ? "Stop sharing this scenario. It goes from your colleagues' Scenarios panels; your copy stays."
                          : "Share this scenario with everyone in the shared schedule who sees all of it. They can compare it, look at it and comment on it; only you can change it."
                    }
                    style={shared ? { ...ghost, color: "var(--accent)", border: "1px solid var(--accent)" } : ghost}
                  >
                    {clash ? "Share as a copy" : shared ? "Unshare" : "Share"}
                  </button>
                )}
                {/* Edit its tasks on the grid and the Gantt — or, for the one open, go back. */}
                {editingId === s.id ? (
                  <button
                    type="button"
                    data-scenario-return={s.id}
                    onClick={() => void returnToLive()}
                    title="Stop editing this scenario and put the live schedule back. The scenario keeps its edits."
                    style={{ ...ghost, color: "var(--accent)", border: "1px solid var(--accent)" }}
                  >
                    Return to live
                  </button>
                ) : (
                  <button
                    type="button"
                    data-scenario-edit={s.id}
                    onClick={() => void conductor.dispatch("schedule.scenario.edit", { scenarioId: s.id })}
                    title={
                      shared
                        ? "Edit this scenario's tasks on the grid and the Gantt. Changes go to the scenario — and, because it is shared, to your colleagues' copy — never the live schedule."
                        : "Edit this scenario's tasks on the grid and the Gantt. Changes go to the scenario, never the live schedule."
                    }
                    style={ghost}
                  >
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  data-scenario-duplicate={s.id}
                  onClick={() => void duplicateOne(s.id)}
                  title={tr("Duplicate this scenario into a new independent copy")}
                  style={ghost}
                >
                  {tr("Duplicate")}
                </button>
                <button
                  type="button"
                  aria-label={`Discard scenario ${s.name}`}
                  onClick={() => {
                    // ⚠ Its row goes with it (0.6.6 accessibility walk): focus on to the next scenario's
                    // row, else the one before, else the fork field — never `<body>`.
                    const row = (e: Element | null | undefined) => e?.querySelector<HTMLElement>("button") ?? null;
                    const here = document.querySelector(`[data-scenario-row="${CSS.escape(s.id)}"]`);
                    const next = row(here?.nextElementSibling?.matches("[data-scenario-row]") ? here.nextElementSibling : null);
                    const prev = row(here?.previousElementSibling?.matches("[data-scenario-row]") ? here.previousElementSibling : null);
                    useSheetStore.getState().removeScenario(s.id);
                    rescueFocusSoon(() => [next, prev, document.querySelector<HTMLElement>('input[placeholder="Recovery — 6 week pull…"]')]);
                  }}
                  title={`Discard this scenario${specRef("§4.10")}. The live schedule is untouched.${shared ? " It stops being shared too." : ""}`}
                  style={ghost}
                >
                  ✕
                </button>
              </div>
              <div style={{ color: "var(--text-dim)", fontSize: 10, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 2 }}>
                <span>
                  {s.rows.length} rows · forked {s.createdAt.slice(0, 10)}
                  {editingId === s.id && <span style={{ color: "var(--accent)" }}> · editing now</span>}
                  {shared && (
                    <span data-scenario-shared-badge={s.id} style={{ color: "var(--accent)" }}>
                      {" "}· shared with the room
                    </span>
                  )}
                  {shared && talk(s.id) > 0 && <span> · {talk(s.id)} comment{talk(s.id) === 1 ? "" : "s"}</span>}
                </span>
                {delta && (
                  <span
                    data-scenario-delta={s.id}
                    style={{
                      padding: "0 4px",
                      border: "1px solid var(--border)",
                      borderRadius: 3,
                      color: delta.finishDeltaDays > 0 ? "var(--danger)" : delta.finishDeltaDays < 0 ? "var(--accent)" : "var(--text-dim)",
                    }}
                  >
                    {delta.finishDeltaDays > 0 ? `+${delta.finishDeltaDays}d` : `${delta.finishDeltaDays}d`} · {delta.criticalCount} crit
                    {delta.criticalDelta !== 0 ? ` (${delta.criticalDelta > 0 ? "+" : ""}${delta.criticalDelta})` : ""}
                  </span>
                )}
              </div>
              {clash && (
                <div data-scenario-same-id={s.id} style={{ color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
                  {sameIdWords(s.name, clash)}
                </div>
              )}
              {/* ⚠ Always there, empty until it speaks — an alert that arrives holding its words may go unread. */}
              <div role="alert" data-scenario-problem={s.id} style={{ color: "var(--danger)", fontSize: 10, lineHeight: 1.5 }}>
                {problem ? `⚠ Not sent as it now stands: ${problem}` : ""}
              </div>
            </div>
          );
        })
      )}

      {/*
        Shared with the room by colleagues (0.6.6) — theirs to change; here to look at, compare, comment
        on and adopt. ⚠ Only someone who sees the whole schedule is ever sent one (§14.2).
      */}
      {filteredColleagues.length > 0 && (
        <div data-room-scenarios>
          <div style={{ padding: "8px 12px 2px", color: "var(--text-dim)", fontSize: 10 }}>SHARED WITH THE ROOM</div>
          {filteredColleagues.map((r) => (
            <SharedRow
              key={r.scenario.id}
              room={r}
              open={openId === r.scenario.id}
              looking={editingId === r.scenario.id}
              comments={talk(r.scenario.id)}
              delta={deltaByScenario.get(r.scenario.id)}
              onToggle={() => {
                setOpenId(openId === r.scenario.id ? null : r.scenario.id);
                setAccepted(new Set());
              }}
              onLook={async () => {
                const id = r.scenario.id;
                await run("schedule.scenario.view", id);
                // ⚠ "Look at" turns into "Return to live" — a different button — so focus follows it there.
                rescueFocusSoon(() => [document.querySelector<HTMLElement>(`[data-scenario-return="${id}"]`)]);
              }}
              onUnshare={() => void run("schedule.scenario.unshare", r.scenario.id)}
            />
          ))}
        </div>
      )}

      {every.scenarios.length > 0 && (
        <div style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)", display: "flex", gap: 4, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() =>
              useScenarioCompareStore.getState().show(["current", ...every.scenarios.slice(0, 3).map((s) => s.id)])
            }
            title="The current schedule beside up to three scenarios — yours, or ones shared with the room: finish, critical path, cost and every task that differs — and Adopt."
            style={{ ...field, flex: 1, minWidth: 110, cursor: "pointer" }}
          >
            {tr("Compare scenarios")}…
          </button>
          <button
            type="button"
            data-scenario-export-csv
            onClick={() => void exportComparison("csv")}
            style={{ ...field, width: "auto", cursor: "pointer" }}
          >
            {tr("CSV…")}
          </button>
          <button
            type="button"
            data-scenario-export-xlsx
            onClick={() => void exportComparison("xlsx")}
            style={{ ...field, width: "auto", cursor: "pointer" }}
          >
            {tr("XLSX…")}
          </button>
        </div>
      )}

      {/*
        ⚠ ALWAYS present and polite (the 0.6.5 re-walk's rule): a live region that arrives already
        holding its words says nothing.
      */}
      <div data-scenario-share-said role="status" aria-live="polite" style={{ padding: saying ? "4px 12px" : 0, fontSize: 11, color: saying?.error ? "var(--danger)" : "var(--text-dim)", lineHeight: 1.5 }}>
        {saying?.text ?? ""}
      </div>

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
                type="button"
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

      {/*
        §4.10's "shared and commented on" (0.6.6) — the open scenario's conversation, when it is shared.
        §13.1's comments, the same component as the schedule's own thread (`Conversation`), on the
        scenario's thread key. A task inside it has its own thread in the Detail panel while it is open.
      */}
      {open && isShared(open.id) && (
        <div data-scenario-conversation={open.id} style={{ borderTop: "1px solid var(--border)" }}>
          <div style={{ padding: "8px 12px 0", color: "var(--text-dim)", fontSize: 10 }}>
            DISCUSS “{open.name.toUpperCase()}”{specRef("§13.1", "dot")}
          </div>
          <Conversation
            threadKey={scenarioThreadId(open.id)}
            placeholder={`Comment on “${open.name}”…`}
            label={`Comment on scenario ${open.name}`}
            empty="No comments yet. Everyone the scenario is shared with sees what is said here — and who adopts it, and when."
            mentionNote={false}
          />
        </div>
      )}

      <Note>
        A scenario carries rows, columns and schedule settings — not baselines, comments
        or history, each for a reason. In a shared schedule, Share puts one in your colleagues&rsquo;
        Scenarios panels to compare, look at and discuss{specRef("§4.10")}; only you change it,
        and anyone who may change the live schedule can adopt it. People whose access is limited to
        some rows or columns are not sent shared scenarios{specRef("§14.2")}.
      </Note>
    </div>
  );
}

/**
 * One scenario a colleague shared with the room (0.6.6): its name, who shared it, and — since it is
 * theirs — Look at rather than Edit. Unshare appears only on one this person shared from another copy
 * of the schedule (`mine`).
 */
function SharedRow({
  room,
  open,
  looking,
  comments,
  delta,
  onToggle,
  onLook,
  onUnshare,
}: {
  room: RoomScenario;
  open: boolean;
  looking: boolean;
  comments: number;
  delta?: { finishDeltaDays: number; criticalCount: number; criticalDelta: number };
  onToggle: () => void;
  onLook: () => void;
  onUnshare: () => void;
}) {
  const s: Scenario = room.scenario;
  const who = room.mine ? "you, from another copy of this schedule" : room.sharedByName || room.sharedBy;
  return (
    <div data-room-scenario={s.id} style={{ padding: "6px 12px", borderBottom: "1px solid var(--border)" }}>
      <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
        <button type="button" aria-expanded={open} onClick={onToggle} style={{ ...ghost, flex: 1, textAlign: "left" }}>
          {open ? "▾" : "▸"} {s.name}
        </button>
        {looking ? (
          <button
            type="button"
            data-scenario-return={s.id}
            onClick={() => void returnToLive()}
            title="Stop looking at this scenario and put the live schedule back."
            style={{ ...ghost, color: "var(--accent)", border: "1px solid var(--accent)" }}
          >
            Return to live
          </button>
        ) : (
          <button
            type="button"
            data-scenario-view={s.id}
            aria-label={`Look at ${s.name}, shared by ${who}`}
            onClick={onLook}
            title={`Open “${s.name}” on the grid and the Gantt to look at. It is ${room.mine ? "yours, from another copy" : `${who}'s`}: nothing in it can be changed here.`}
            style={ghost}
          >
            Look at
          </button>
        )}
        {room.mine && (
          <button type="button" data-scenario-share={s.id} aria-label={shareButtonLabel(s.name, "unshare")} onClick={onUnshare} title="Stop sharing this scenario." style={ghost}>
            Unshare
          </button>
        )}
      </div>
      <div style={{ color: "var(--text-dim)", fontSize: 10, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 2 }}>
        <span>
          <span data-scenario-shared-by={s.id}>shared by {who}</span> · {s.rows.length} rows · {new Date(room.sharedAt).toLocaleDateString()}
          {looking && <span style={{ color: "var(--accent)" }}> · open to look at</span>}
          {comments > 0 && <span> · {comments} comment{comments === 1 ? "" : "s"}</span>}
        </span>
        {delta && (
          <span
            data-scenario-delta={s.id}
            style={{
              padding: "0 4px",
              border: "1px solid var(--border)",
              borderRadius: 3,
              color: delta.finishDeltaDays > 0 ? "var(--danger)" : delta.finishDeltaDays < 0 ? "var(--accent)" : "var(--text-dim)",
            }}
          >
            {delta.finishDeltaDays > 0 ? `+${delta.finishDeltaDays}d` : `${delta.finishDeltaDays}d`} · {delta.criticalCount} crit
            {delta.criticalDelta !== 0 ? ` (${delta.criticalDelta > 0 ? "+" : ""}${delta.criticalDelta})` : ""}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * The accessible name of a scenario's Share / Unshare / Share as a copy button — the words ON the
 * button first, then which scenario and what it means (0.6.6 accessibility walk). WCAG 2.5.3, label in
 * name: a person driving by voice says what they see, and "Unshare" must be part of the name of the
 * button that reads Unshare. It was "Stop sharing …", which has none of it.
 */
export function shareButtonLabel(name: string, kind: "share" | "unshare" | "copy"): string {
  if (kind === "copy") return `Share as a copy: ${name}, under a new id`;
  if (kind === "unshare") return `Unshare ${name} — stop sharing it with the room`;
  return `Share ${name} with the room`;
}

const field: React.CSSProperties = {
  width: "100%",
  minWidth: 0,
  boxSizing: "border-box",
  background: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "4px 7px",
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
