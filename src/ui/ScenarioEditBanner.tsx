import { useEffect, useState } from "react";
import { conductor } from "../conductor/actions";
import { roomScenarioOf, useSheetStore, type RoomScenario } from "../store/sheetStore";
import { useScenarioCompareStore } from "../state/scenarioCompareStore";
import { useNoticeStore } from "../state/noticeStore";
import { rescueFocusSoon } from "./focusRescue";
import { watchScenarioUnshared } from "./scenarioUnshared";

/**
 * Return to the live schedule from a button — the banner's, the status bar's, the panel's — and say
 * what happened to the edits when there were any (the action's own sentence, `resultSentence.ts`).
 */
export async function returnToLive(): Promise<void> {
  const r = await conductor.dispatch("schedule.scenario.stopEditing", {});
  // ⚠ The banner's button and the status bar's go with the scenario, and focus with them: on to the
  // grid, so the next key works (0.6.5 accessibility re-walk). The panel's stays — it turns into Edit.
  rescueFocusSoon();
  const { describe } = await import("./resultSentence");
  const said = describe("schedule.scenario.stopEditing", r.ok ? r.result : { error: String(r.error) });
  if (said && (said.kind === "notice" || said.kind === "error")) {
    useNoticeStore.getState().show(said.text, { tone: said.kind === "error" ? "refusal" : "info" });
  }
}

/** How much accent the banner's background takes over the panel colour — see its `background`. */
export const BANNER_TINT_PERCENT = 12;

/**
 * Editing a scenario (0.6.5) — the line above the grid that says so, for as long as it is true.
 *
 * ⚠ In the flow of the page rather than floating, and in the accent colour: while it is up, every
 * edit goes to the scenario and not to the live schedule, and that is the one thing a person must
 * not be able to miss. The status bar says it too (`data-scenario-editing`), with the same way back.
 * ⚠ Both buttons are actions — `schedule.scenario.stopEditing` and the Compare view — so nothing
 * here is reachable only by clicking.
 */
export function ScenarioEditBanner() {
  const open = useSheetStore((s) => {
    const id = s.scenarioEdit?.scenarioId;
    return id ? (s.sheet.scenarios.find((x) => x.id === id) ?? null) : null;
  });
  /** A scenario the ROOM holds, open to look at (0.6.6) — a colleague's, not in `sheet.scenarios`. */
  const looking = useSheetStore((s) => (s.scenarioEdit?.readOnly ? roomScenarioOf(s, s.scenarioEdit.scenarioId) : null));
  const shared = useSheetStore((s) => (open ? open.id in s.scenarioShares : false));
  if (looking) return <LookingBanner room={looking} />;
  if (!open) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-scenario-edit-banner={open.id}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        flex: "0 0 auto",
        padding: "5px 12px",
        /**
         * ⚠ 12%, not 16% (0.6.5 accessibility re-walk): at 16% the light theme's accent title read
         * 4.34:1 on this tint (axe, `a11y-065.steps.mjs`) — under AA's 4.5:1 for 12px text. 12% gives
         * about 4.6:1 and leaves the banner as unmistakable as it was. `BANNER_TINT_PERCENT` is what
         * `scenarioEditBanner.test.ts` computes the contrast of, in both themes.
         */
        background: `color-mix(in srgb, var(--accent) ${BANNER_TINT_PERCENT}%, var(--bg-panel))`,
        borderTop: "1px solid var(--accent)",
        borderBottom: "1px solid var(--accent)",
        color: "var(--text)",
        fontSize: 12,
      }}
    >
      <strong style={{ color: "var(--accent)" }}>Editing scenario “{open.name}”</strong>
      <span style={{ color: "var(--text-dim)", flex: 1, minWidth: 0 }}>
        {shared
          ? "Changes here go to this scenario only — and, because it is shared, to your colleagues' copy of it. The live schedule is untouched."
          : "Changes here go to this scenario only. The live schedule is untouched, and collaborators see none of it until the scenario is adopted."}
      </span>
      <button className="tool" onClick={() => useScenarioCompareStore.getState().show(["current", open.id])}>
        Compare with live…
      </button>
      <button className="tool" onClick={() => void returnToLive()}>
        Return to the live schedule
      </button>
    </div>
  );
}

/**
 * A colleague's shared scenario, open to LOOK AT (0.6.6) — the editing banner's place and colours, and
 * words that say whose it is and that nothing in it can be changed.
 */
function LookingBanner({ room }: { room: RoomScenario }) {
  const who = room.mine ? "you, from another copy of this schedule" : room.sharedByName || room.sharedBy;
  return (
    <div
      role="status"
      aria-live="polite"
      data-scenario-edit-banner={room.scenario.id}
      data-scenario-read-only
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        flex: "0 0 auto",
        padding: "5px 12px",
        background: `color-mix(in srgb, var(--accent) ${BANNER_TINT_PERCENT}%, var(--bg-panel))`,
        borderTop: "1px solid var(--accent)",
        borderBottom: "1px solid var(--accent)",
        color: "var(--text)",
        fontSize: 12,
      }}
    >
      <strong style={{ color: "var(--accent)" }}>Looking at shared scenario “{room.scenario.name}”</strong>
      <span style={{ color: "var(--text-dim)", flex: 1, minWidth: 0 }}>
        Shared by {who}. Read-only: nothing here can be changed. Comment on it in the Scenarios panel, or adopt it.
      </span>
      <button className="tool" onClick={() => useScenarioCompareStore.getState().show(["current", room.scenario.id])}>
        Compare with live…
      </button>
      <button className="tool" onClick={() => void returnToLive()}>
        Return to the live schedule
      </button>
    </div>
  );
}

/**
 * Said when a colleague unshares a scenario this person can see (0.6.6) — who did it, and what became
 * of it here — while `watchScenarioUnshared` puts focus somewhere that still exists.
 *
 * ⚠ ALWAYS mounted, off-screen, polite: the banner it might replace is gone in the same render, and a
 * live region that arrives already holding its words says nothing (the 0.6.5 re-walk's rule).
 */
export function ScenarioUnsharedSaid() {
  const [said, setSaid] = useState("");
  useEffect(() => watchScenarioUnshared(useSheetStore, setSaid), []);
  return (
    <div
      data-scenario-unshared-said
      role="status"
      aria-live="polite"
      style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}
    >
      {said}
    </div>
  );
}
