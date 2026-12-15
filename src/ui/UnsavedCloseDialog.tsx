import { useEffect, useId, useRef, useState } from "react";
import { useSheetStore } from "../store/sheetStore";
import { isTopModalNow, useModalFocus } from "../common/modalFocus";
import { useCollabStore } from "../state/collabStore";
import { closeShouldMentionUnsent } from "../state/offlineChanges";
import { rescueFocusSoon } from "./focusRescue";

/**
 * Closing a window with unsaved changes — **Save**, **Don't save**, **Cancel**.
 *
 * ## ⛔⛔ THE TWO-WAY QUESTION WAS THE DEFECT, NOT A SIMPLIFICATION
 *
 * This used to be `ask("Close without saving?")` — yes or no. Decided 2026-09-15: answering yes
 * brings up the save dialog. A two-way prompt offers **no way to keep the work**: the
 * person who wants to save has to cancel, find Save themselves, and close again, and the one who
 * misreads it loses their schedule. Tauri's `ask()` cannot express three answers, which is why this
 * is the app's own dialog rather than the platform's.
 *
 * ## ⚠⚠ "SAVED" IS `dirty`, NOT A RETURN VALUE
 *
 * `save()` resolves whether or not anything was written: a cancelled Save-As is **not an error**
 * and deliberately leaves `dirty` true (`sheetStore`: *"telling someone their work is saved when
 * they cancelled is the worst possible lie for a file to tell"*). So this asks the store afterwards
 * instead of trusting the call to have worked. That one check covers three different endings —
 * saved, cancelled at the file dialog, and failed to write — without this file having to tell them
 * apart, and it is the difference between closing on a cancelled save and not.
 *
 * ⚠ A schedule with no path routes through Save-As inside `save()`, so **Save** reaches the file
 * dialog by itself. There is no second path here that could disagree with the File menu's.
 */
/**
 * §15.4 — the schedule is saved, but changes have not reached the room yet.
 *
 * ⚠ Two answers, not three, and neither is destructive: there is nothing to save and nothing is lost
 * by closing (the outbox is on disk). So Close is the affirming button and focus starts on it; Cancel
 * and Escape keep the window open, for somebody who would rather wait for the connection.
 */
function UnsentOnlyDialog({ line, onClose, onStay }: { line: string; onClose: () => void; onStay: () => void }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const lineId = useId();
  useModalFocus(frameRef, { initial: closeRef });
  useEffect(() => closeRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isTopModalNow(frameRef.current)) return;
      if (e.key === "Escape") onStay();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onStay]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onStay()}>
      {/* ⚠ DESCRIBED by its sentence (0.6.6 accessibility walk): focus lands on the button, so a
          screen reader read the title and "Close — send next time" and never how many were waiting. */}
      <div ref={frameRef} className="modal" role="dialog" aria-modal="true" aria-label="Changes not yet sent" aria-describedby={lineId} data-unsent-close>
        <div className="modal-head">
          <strong>Changes not yet sent</strong>
        </div>
        <div className="modal-body">
          <p id={lineId} style={{ margin: 0 }} data-unsent-changes>{line}</p>
        </div>
        <div className="modal-foot" style={{ whiteSpace: "nowrap" }}>
          <span className="spacer" style={{ flex: 1 }} />
          <button className="tool" onClick={onStay}>
            Cancel
          </button>
          <button ref={closeRef} className="btn" onClick={() => onClose()}>
            Close — send next time
          </button>
        </div>
      </div>
    </div>
  );
}

export function UnsavedCloseDialog({ onDiscard, onStay }: { onDiscard: () => void; onStay: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const bodyId = useId();

  /*
   * ⚠ CAPTURE phase, the same hazard the update panel records: a bubble-phase listener never saw a
   * real Escape here, because something earlier in the order consumes key events. ⚠ Escape means
   * CANCEL — the safe answer. A dialog about losing work must never treat the dismiss key as
   * consent to lose it.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ⚠ Only while it is the modal on top — `isTopModalNow`; else the key is left for the one that is.
      if (!isTopModalNow(frameRef.current)) return;
      if (e.key === "Escape" && !busy) onStay();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onStay]);

  // ⚠ Focus lands on Save, not on the destructive button. The Enter-presser keeps their work.
  // ⚠ Kept in by Tab and given back on close — `modalFocus.ts`. Declared first so it remembers the
  // opener before the line below moves focus.
  const frameRef = useRef<HTMLDivElement>(null);
  useModalFocus(frameRef, { initial: saveRef });
  useEffect(() => saveRef.current?.focus(), []);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await useSheetStore.getState().save();
      const { dirty, ioError } = useSheetStore.getState();
      if (!dirty) {
        onDiscard();
        return;
      }
      /*
       * ⚠⚠ STILL DIRTY, SO STILL OPEN. Two ways to arrive here and they read differently: a write
       * that FAILED has an `ioError` worth showing, and a CANCELLED Save-As has none — that person
       * pressed Cancel a moment ago and does not need to be told what they just did.
       */
      setError(ioError);
    } finally {
      setBusy(false);
      // ⚠ Save disabled itself while it worked, and a disabled button drops focus to <body>: back on
      // Save, still open, so Enter tries again (0.6.6 accessibility walk). Not when it closed.
      rescueFocusSoon(() => [saveRef.current]);
    }
  };

  const name = useSheetStore.getState().path?.split(/[\\/]/).pop();
  /*
   * ## ⛔⛔ AN OPEN EDITOR IS WORK A SAVE WILL NOT WRITE, AND SAYING SO IS THE WHOLE POINT
   *
   * `pendingEdit` means a cell is being typed into and nothing has committed it. The guard now sees
   * it — that is why this dialog is on screen at all — but **`save()` still writes only the
   * document**, so pressing Save here keeps the sheet and drops the half-typed cell.
   *
   * ⚠⚠ The honest move is to TELL them rather than to guess. Committing the draft on their behalf
   * writes a value they never confirmed — in a schedule that is a date or a duration somebody was
   * mid-thought about — and discarding it silently is the loss this whole guard exists to stop.
   * ▶ So it names the situation and the one action that keeps it: Cancel, then Enter.
   */
  const pendingEdit = useSheetStore((s) => s.pendingEdit);
  /*
   * §15.4 — changes the room has not received yet. ⚠ They are NOT lost by closing: the outbox is on
   * disk and goes the next time this person connects to the room. So this is a sentence, never a
   * reason to make Close look dangerous — but closing while offline must say it, with the number.
   */
  const unsent = useCollabStore((s) => (closeShouldMentionUnsent(s) ? s.pendingCount : 0));
  const unsentLine =
    unsent > 0
      ? `${unsent} ${unsent === 1 ? "change has" : "changes have"} not reached the room yet. ${unsent === 1 ? "It is" : "They are"} kept on this computer and will be sent the next time you connect to this schedule's room — closing does not lose ${unsent === 1 ? "it" : "them"}.`
      : null;

  if (unsentLine && !useSheetStore.getState().dirty && !pendingEdit) {
    return <UnsentOnlyDialog line={unsentLine} onClose={onDiscard} onStay={onStay} />;
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onStay()}>
      {/* ⚠ DESCRIBED by its body — what is unsaved, the open cell, the changes waiting for the room —
          since focus lands on Save and nothing else would read them (0.6.6 accessibility walk). */}
      <div ref={frameRef} className="modal" role="dialog" aria-modal="true" aria-label="Unsaved changes" aria-describedby={bodyId} data-unsaved-close>
        <div className="modal-head">
          <strong>Unsaved changes</strong>
        </div>
        <div className="modal-body" id={bodyId}>
          {/* ⚠ Name the FILE when there is one. "This schedule" is ambiguous the moment somebody has
              two windows open, and this is the message where being sure matters most. */}
          {/* ⚠ A sheet that is clean apart from an open editor must not be told it "has changes you
              have not saved" — it has none; it has a cell somebody is typing into. The dialog is
              open for a real reason either way, and the reason has to be the true one. */}
          <p style={{ margin: 0 }}>
            {useSheetStore.getState().dirty
              ? name
                ? `“${name}” has changes you have not saved.`
                : "This schedule has changes you have not saved."
              : "A cell is still being edited."}
          </p>
          {pendingEdit && (
            <p style={{ margin: "8px 0 0" }}>
              A cell is still being edited. <strong>Saving will not include it</strong> — press
              Cancel, then Enter, to keep what you have typed.
            </p>
          )}
          {unsentLine && <p style={{ margin: "8px 0 0" }} data-unsent-changes>{unsentLine}</p>}
          {/* ⚠ An always-mounted alert: a refusal that arrives holding its words may go unread. */}
          <p role="alert" data-unsaved-error style={{ margin: error ? "8px 0 0" : 0, color: "var(--danger)" }}>
            {error ? `It could not be saved: ${error}` : ""}
          </p>
        </div>
        {/* ⚠ nowrap: Draft saw "Install and restart" break inside its button, and these are longer. */}
        <div className="modal-foot" style={{ whiteSpace: "nowrap" }}>
          <span className="hint" style={{ whiteSpace: "normal" }}>
            Nothing is discarded unless you say so.
          </span>
          <span className="spacer" style={{ flex: 1 }} />
          <button className="tool" onClick={onStay} disabled={busy}>
            Cancel
          </button>
          {/*
            ⚠⚠ `tool`, the RECEDING class — never the accent. This is the one button in the product
            that throws work away, and the update panel's own note records what happens when the two
            look alike: a footer that reads as two equal choices when one of them is destructive.
          */}
          <button className="tool" onClick={onDiscard} disabled={busy}>
            Don&apos;t save
          </button>
          <button ref={saveRef} className="btn" onClick={() => void save()} disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
