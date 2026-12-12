/**
 * The look-ahead mode's banner — on the Gantt and on the Calendar while either shows the
 * look-ahead (decided 2026-10-03, reading like "Look-ahead · 3 weeks from <date> · Exit").
 *
 * ⚠⚠ **It says what the window is ANCHORED to, always** — the data date, today or next Monday, and
 * any step — because a stepped or re-anchored window that read like the plain one would be a
 * different document passing for the usual one (`model/lookAheadSettings.ts`).
 *
 * ⚠ Every control here dispatches a registered action (invariant 9), so an agent can do exactly
 * what the buttons do: `schedule.setLookAhead` to step, `view.lookAhead` to leave.
 */

import { conductor } from "../conductor/actions";
import { anchorLabel, bannerLabel } from "../model/lookAheadSettings";
import type { LookAheadLens } from "./lookAheadLens";

const btn: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--accent-fg, #fff)",
  borderRadius: 3,
  color: "inherit",
  cursor: "pointer",
  font: "inherit",
  fontSize: 11,
  padding: "1px 8px",
};

export function LookAheadBanner({ lens }: { lens: LookAheadLens }) {
  const { la } = lens;
  return (
    <div
      role="status"
      data-lookahead-banner
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 10px",
        background: "var(--accent, #2c6fb5)",
        color: "var(--accent-fg, #fff)",
        fontSize: 12,
        flex: "0 0 auto",
      }}
    >
      {/* ⚠ The words wrap and the buttons do not: on a narrow pane the sentence takes a second
          line rather than pushing Exit onto one by itself (found in the probe's screenshots). */}
      <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexWrap: "wrap", columnGap: 8 }}>
        <strong>{bannerLabel(lens.settings, lens.window)}</strong>
        <span style={{ opacity: 0.9 }}>
          · to {lens.window.to} · anchored to {anchorLabel(lens.window, { dataDateIsFallback: lens.dataDateIsFallback })}
        </span>
        {/* Invariant 8: the counts, so a short list reads as a short list. */}
        <span style={{ opacity: 0.9 }}>
          · {la.counts.starting} starting · {la.counts.active} under way · {la.counts.predecessor} holding work up
        </span>
      </div>
      <div style={{ flex: "0 0 auto", display: "flex", gap: 6, whiteSpace: "nowrap" }}>
      <button
        style={btn}
        title="Move the window a week earlier"
        onClick={() => void conductor.dispatch("schedule.setLookAhead", { step: -1 })}
      >
        ‹ Week earlier
      </button>
      <button
        style={btn}
        title="Move the window a week later"
        onClick={() => void conductor.dispatch("schedule.setLookAhead", { step: 1 })}
      >
        Week later ›
      </button>
      <button
        style={{ ...btn, fontWeight: 600 }}
        title="Leave the look-ahead and go back to the view as it was (Esc)"
        onClick={() => void conductor.dispatch("view.lookAhead", { on: false })}
      >
        Exit
      </button>
      </div>
    </div>
  );
}
