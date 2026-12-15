/**
 * The accept/reject list — `plan.md` invariant 4's shape, rendered once.
 *
 * > invariant 4: *"**Bulk date movement always proposes a diff.** Levelling,
 * > scenario merge and progress-from-actuals share one accept/reject mechanism."*
 *
 * ⚠⚠ **"Share one mechanism" was true of the ENGINE and false of the screen.**
 * `engine/proposal.ts` has been the single computation since Phase 0, and
 * levelling, scenario merge and `setDataDate` all return its shape — but the
 * Scenarios panel grew the only renderer, so the next feature to need one would
 * have copied it. That is exactly how `model/derived.ts`'s header describes the
 * grid and the plotter coming to disagree about a baseline.
 *
 * ⚠ Extracted with THREE real consumers rather than speculatively: scenario merge
 * uses it today, levelling is wired in this commit, and `setDataDate` returns the
 * same shape. Generalising for a consumer that does not exist is its own smell;
 * three is not that. ⚠ **`setDataDate`'s surface landed later the same day** —
 * the clause here used to end "and has no surface yet", which was the accurate
 * half of a sentence whose other half was that its menu item could not apply
 * anything at all. See `dataDateProposalModel.ts`.
 *
 * ⚠ This component owns no state and makes no decision. It renders items with
 * checkboxes, reports which are ticked, and shows whatever caveat the caller
 * hands it — the proposals themselves stay pure and testable.
 *
 * ⚠⚠ **The third consumer arrived and it does not select** (2026-08-12).
 * `setDataDate` got its surface, and its diff is not a menu: the handler sets one
 * field and the row movements are a CONSEQUENCE, so "accept these four rows" has
 * no meaning. Omitting `onToggle` renders the list as a preview instead. That is
 * a mode rather than a second component deliberately — a read-only copy of this
 * file is exactly the divergence the header above is about, and the checkbox was
 * the only part that differed.
 */

import type { ReactNode } from "react";

export interface ProposalItem {
  /** Stable across re-renders; also what `accepted` holds. */
  id: string;
  label: string;
  /** One line per fact — dates, cost, whatever the proposal is about. */
  detail: ReactNode[];
  /** Rendered dim at the right — "added", "+7d", a resource name. */
  trailing?: string;
  /** ⚠ Marks an item the caller wants read differently — critical, over budget. */
  emphasis?: boolean;
}

export function ProposalReview({
  items,
  accepted,
  onToggle,
  summary,
  caveat,
  action,
  emptyLabel = "Nothing to propose.",
  idPrefix,
}: {
  items: ProposalItem[];
  /**
   * ⚠ Omit BOTH to render a PREVIEW — no checkboxes, nothing to tick. That is
   * for a proposal accepted whole (`setDataDate`), not one whose items are
   * independently applicable (levelling, scenario merge).
   */
  accepted?: Set<string>;
  onToggle?: (id: string) => void;
  /** A line above the list — counts, totals, the knock-on to the finish. */
  summary?: ReactNode;
  /**
   * ⚠⚠ Shown BENEATH the list, always, when given. Every proposal in this
   * product carries something the reader must not miss — that a slip list is not
   * blame, that a crash cost is not computed, that merging is desktop-only — and
   * a caveat living in a source comment reaches nobody.
   */
  caveat?: ReactNode;
  /** The apply control, or the reason there is not one. */
  action?: ReactNode;
  emptyLabel?: string;
  /**
   * ⚠ Given, each checkbox is DESCRIBED by its detail lines (`aria-describedby`), so a screen reader
   * hears the dates and the cost with the name rather than a bare list of task names (0.6.6's
   * levelling review). Must be unique on the page.
   */
  idPrefix?: string;
}) {
  if (items.length === 0) {
    return <Note>{emptyLabel}</Note>;
  }

  const selectable = typeof onToggle === "function";

  return (
    <>
      {summary && (
        <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 4 }}>{summary}</div>
      )}

      {items.map((item) => {
        const line = (
          <>
            {selectable && (
              <input
                type="checkbox"
                checked={accepted?.has(item.id) ?? false}
                onChange={() => onToggle?.(item.id)}
                aria-describedby={idPrefix && item.detail.length > 0 ? `${idPrefix}-${item.id}-detail` : undefined}
              />
            )}
            <span
              style={{
                color: item.emphasis ? "var(--danger)" : "var(--text)",
                wordBreak: "break-word",
              }}
            >
              {item.label}
            </span>
            <span style={{ flex: 1 }} />
            {item.trailing && (
              <span style={{ color: "var(--text-dim)", fontSize: 10 }}>{item.trailing}</span>
            )}
          </>
        );

        return (
          <div key={item.id} style={{ padding: "4px 0", borderBottom: "1px solid var(--border)" }}>
            {/* ⚠ A <label> only when there is something to toggle. Wrapping a
                preview row in one gives a pointer cursor and a click target that
                do nothing — the greyed-promise failure at row scale. */}
            {selectable ? (
              <label style={{ display: "flex", gap: 6, alignItems: "baseline", cursor: "pointer" }}>
                {line}
              </label>
            ) : (
              <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}>{line}</div>
            )}
            {item.detail.length > 0 && (
              <div
                id={idPrefix ? `${idPrefix}-${item.id}-detail` : undefined}
                style={{
                  // Indented under the checkbox when there is one, flush when not.
                  paddingLeft: selectable ? 20 : 0,
                  color: "var(--text-dim)",
                  fontSize: 10,
                  lineHeight: 1.5,
                }}
              >
                {item.detail.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {action && <div style={{ marginTop: 6 }}>{action}</div>}

      {caveat && (
        <div style={{ marginTop: 6, color: "var(--text-dim)", fontSize: 10, lineHeight: 1.5 }}>
          ⚠ {caveat}
        </div>
      )}
    </>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div style={{ padding: "8px 12px", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}
