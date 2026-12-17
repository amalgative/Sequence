/**
 * The dialog primitive — a small modal shell with a title, a body and OK/Cancel.
 *
 * ⚠⚠ **Its absence was named as the blocker in four places in this source
 * tree**, and it cost real capability rather than polish: §2.2's `min`, `max`
 * and `pattern` and §12.7's header angle were reachable through the conductor
 * and nowhere else — authorable by an agent and not by the person whose column
 * it is. `common/` was ContextMenu, Select, Toggle, Tooltip and the file
 * chooser, and a `ContextMenu` takes no typed value.
 *
 * ⚠ **The styling already existed and was orphaned.** `theme/tokens.css` has
 * carried `.modal-backdrop`, `.modal`, `.modal-head`, `.modal-body` and
 * `.modal-foot` throughout, with `FileChooser` the only user. What was missing
 * was a component, so this adds one and invents no vocabulary.
 *
 * ⚠ **A modal and not a rail panel**, though the product leans on panels for
 * most surfaces. Three reasons: this is bound to the column that was
 * right-clicked and a panel would have to track that selection; a panel is in
 * `PANELS`, which is in the public surface census `npm run release` diffs, and a
 * component is not; and §2.2 calls its own conversion surface *"the dialog"*.
 */

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useModalFocus } from "./modalFocus";

export interface DialogProps {
  title: string;
  children: ReactNode;
  className?: string;
  /** Called when the confirm button is pressed, or Enter in a single-line field. */
  onConfirm: () => void;
  onCancel: () => void;
  confirmLabel?: string;
  /**
   * Shown in the footer, in the error colour, and BLOCKS confirming while set.
   *
   * ⚠ A message rather than a disabled button. A greyed OK with no reason is a
   * dialog that will not say what is wrong with it — the author is left toggling
   * fields to find out which one the product objects to.
   */
  error?: string | null;
}

export function Dialog({
  title,
  children,
  className,
  onConfirm,
  onCancel,
  confirmLabel = "OK",
  error,
}: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  /**
   * ⚠⚠ **The trap is here because the app behind is still live.** Tabbing out
   * of a modal in this product lands in the grid, which then takes arrow keys
   * and Enter — so the author is editing cells through a backdrop that looks
   * like it is blocking them. This dialog had its own copy of the trap until
   * 2026-10-06; it is shared now (`modalFocus.ts`) with every other modal, and
   * it gives focus BACK on close, which this one never did.
   * ⚠ Declared before the effect below so it remembers the opener first.
   */
  useModalFocus(ref, { noInitialFocus: true });

  /**
   * ⚠ Focus moves INTO the dialog on open, to the first field if there is one.
   *
   * Without it the keyboard is still on the grid behind: Escape would go to the
   * grid's own handler, typing would edit a cell under the backdrop, and a
   * keyboard-only author could not reach the box they opened this to fill in.
   */
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const first = el.querySelector<HTMLElement>(
      "input:not([type=hidden]), select, textarea, button",
    );
    first?.focus();
    if (first instanceof HTMLInputElement && first.type === "text") first.select();
  }, []);

  return createPortal(
    /**
     * ⚠ The backdrop cancels on click, and the dialog stops the event getting
     * to it — `FileChooser` does the same. A click that lands on a field must
     * not close the thing the field is in.
     */
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div
        ref={ref}
        className={className ? `modal ${className}` : "modal"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onCancel();
            return;
          }
          /**
           * ⚠ Enter confirms, but NOT from a textarea or a button — a textarea
           * needs its own newlines, and a button pressed with Enter would fire
           * its own handler and then this one too.
           */
          const t = e.target as HTMLElement;
          if (e.key === "Enter" && t.tagName !== "TEXTAREA" && t.tagName !== "BUTTON") {
            e.preventDefault();
            if (!error) onConfirm();
          }
        }}
      >
        <div className="modal-head">
          <strong id={titleId}>{title}</strong>
        </div>
        <div className="modal-body">{children}</div>
        <div className="modal-foot">
          {/*
            ⚠ ONE element, there whether or not there is an error, and a polite live region
            (0.6.5 accessibility re-walk). It was an error span swapped in for an empty one, so
            the reason OK would not work was shown and never said: a live region speaks when its
            text CHANGES, and a region that arrives already holding its text says nothing.
            Polite, not an alert — some of these errors come and go as the person types (the
            recurring task's preview), and an alert would talk over every keystroke.
          */}
          <span data-dialog-error aria-live="polite" aria-atomic="true" style={{ flex: "1 1 auto", color: "var(--danger)", fontSize: 11 }}>
            {error ?? ""}
          </span>
          {/*
            ⚠⚠ **`tool` for the dismissing action, `btn` for the affirming one —
            and they were BOTH `btn` until 2026-08-30.** Sequence's `.btn` is the
            accent-filled affirming button, so Cancel and Confirm rendered as two
            equally loud choices, one of which discards what the person typed.
            **Nothing was unstyled; they were indistinguishable**, which is worse,
            because a visibly wrong button gets noticed and two identical ones do
            not.
            ⚠ Found sideways: the vendored updater module made the same
            assumption about its host's `.btn`, and diagnosing that sent me
            looking here. `neutralButtonClass`/`affirmingButtonClass` is the
            vocabulary that module now takes as props; `tool`/`btn` is Sequence's
            mapping of it, so this footer and the updater's agree by name.
          */}
          <button className="tool" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn" onClick={onConfirm} disabled={!!error}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A labelled row inside a dialog body. Keeps the two forms below consistent. */
export function DialogField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", fontSize: 11 }}>
      <span style={{ flex: "0 0 120px", color: "var(--text-dim)" }}>{label}</span>
      {children}
      {hint && <span style={{ color: "var(--text-dim)", fontSize: 10 }}>{hint}</span>}
    </label>
  );
}
