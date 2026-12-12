// FORKED from Redline (src/ui/common/Toggle.tsx) on 2026-07-27.
// Sequence owns this copy and may diverge freely — that is the decision,
// not a lapse. The path is kept identical to the editor's so a shared
// package stays extractable if it is ever worth doing, which is a maybe,
// not a plan. Record divergence in ../../../SHARED_UI.md so the seam
// stays honest.

import type { ReactNode } from "react";

/**
 * A switch-style toggle for options that turn a behaviour on rather than pick a
 * value from a set.
 *
 * Checkboxes and switches read differently: a checkbox says "include this in the
 * thing I'm about to do", a switch says "this mode is on". Search's Pages /
 * Markups / Case / Whole Words are the former and stay checkboxes; Search
 * Markups, rotations, colour filtering and the like are modes, so they're these.
 *
 * `role="switch"` rather than a styled `<input type="checkbox">` so screen
 * readers announce on/off instead of checked/unchecked, and a disabled one still
 * carries its reason in `title`.
 */
export function Toggle({
  label,
  checked,
  onChange,
  disabled,
  title,
  note,
  ariaLabel,
  inline,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  title?: string;
  /** Trailing hint, e.g. why a disabled toggle is disabled. */
  note?: string;
  /**
   * The accessible name when `label` is empty.
   *
   * ⚠ **Sequence divergence.** The fork itself is indexed in
   * `../../../SHARED_UI.md`; the reason is here, because that index records
   * *what* diverged and never *why*.
   *
   * The editor's Toggle always carries a visible label, so the label WAS the
   * name. Sequence uses toggles in list rows where the name sits in its own
   * column — the column-visibility list is fifteen of them — and `label=""`
   * there leaves fifteen switches a screen reader announces only as "switch".
   */
  ariaLabel?: string;
  /**
   * Size to content instead of filling its parent.
   *
   * ⚠ **Sequence divergence.** The fork itself is indexed in
   * `../../../SHARED_UI.md`; the reason is here, because that index records
   * *what* diverged and never *why*.
   *
   * `.ui-toggle` is `width: 100%` because the editor only ever puts these in
   * stacked settings rows. In a horizontal toolbar that makes the switch swallow
   * every pixel of free space — it took 641 of 935 and collapsed the flex spacer
   * that holds the zoom controls to the right. Toolbars pass `inline`.
   */
  inline?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      title={title}
      className={`ui-toggle${checked ? " on" : ""}${disabled ? " disabled" : ""}`}
      style={inline ? { width: "auto", flex: "0 0 auto" } : undefined}
      onClick={() => !disabled && onChange(!checked)}
    >
      <span className="ui-toggle-track" aria-hidden="true">
        <span className="ui-toggle-thumb" />
      </span>
      <span className="ui-toggle-label">{label}</span>
      {note && <span className="ui-toggle-note">{note}</span>}
    </button>
  );
}
