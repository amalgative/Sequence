/**
 * Comments store ↔ room — §13.1, `plan.md` D18. ROADMAP 4.4.
 *
 * `bridge.ts`'s sibling, and deliberately much smaller. The dependency points the
 * same way for the same reason (`plan.md` §5): this module reaches *into* the store,
 * and the store knows nothing about it.
 *
 * ## ⚠ Why there is no echo guard here, when `bridge.ts` calls one load-bearing
 *
 * The sheet bridge diffs the store on every commit, so applying a remote op changes
 * the store, the subscription fires, and the op goes straight back out — a flag is
 * the only thing stopping the round trip. Comments emit from the mutations instead,
 * and `applyRemote` is not one of them: it writes the op and emits nothing. **The
 * echo is impossible by construction rather than suppressed by a flag**, which is the
 * better version of the same property and is most of why the emitter design was
 * chosen over a diff.
 *
 * ⚠ That also means there is no `isApplyingRemote` to hand §13.4's recorder: nothing
 * a remote comment op does reaches the local history, because `applyRemote` does not
 * call `note`. A colleague's comment is recorded by the SERVER's history, which is
 * the half D16 makes authoritative.
 */

import type { CommentIntent, CommentOp } from "../model/commentWire";
import type { SheetTransport } from "./transport";

/** The slice of the comments store this bridge needs. Kept small so a fake is honest. */
export interface CommentStoreLike {
  getState: () => {
    setEmitter: (emit: ((op: CommentIntent) => void) | null) => void;
    applyRemote: (op: CommentOp) => void;
  };
}

export interface CommentBridge {
  /**
   * The `applyComment` a `SheetTransport` is constructed with.
   *
   * ⚠ Needed at CONSTRUCTION time, before `attach` can run — the transport takes its
   * appliers in its options, and the first frame must have somewhere to land.
   */
  apply: (op: CommentOp) => void;
  /** Start emitting local comment mutations to this transport. Returns a teardown. */
  attach: (transport: SheetTransport) => () => void;
}

export function createCommentBridge(
  store: CommentStoreLike,
  /**
   * Is the sheet store still holding the programme this session is connected to?
   *
   * ⚠⚠ **Without it a colleague's comment lands in whatever file the user has since
   * opened, and is saved into it.** `sheetStore.open()` replaces the sheet and
   * `commentsStore.load()` replaces the threads, neither knowing about collaboration
   * — and a comment op carries no sheet id (a room holds one sheet), so this bridge
   * cannot work it out alone. It asks the SHEET bridge, which is the one place that
   * knows. The same asymmetry the sheet bridge had: the outbound path was safe here
   * because `load` emits nothing, and the inbound path was not.
   */
  holdsOurSheet: () => boolean,
): CommentBridge {
  return {
    apply: (op) => {
      if (!holdsOurSheet()) return;
      store.getState().applyRemote(op);
    },

    attach: (transport) => {
      store.getState().setEmitter((intent) => transport.comments.local(intent));
      // ⚠ The teardown clears the emitter rather than leaving the last transport
      // wired. A disconnected session whose emitter still pointed at a dead
      // transport would push every subsequent local comment into a pending queue
      // nothing will ever drain — `collabStore.teardown` already warns about the
      // same shape for the sheet diff.
      return () => store.getState().setEmitter(null);
    },
  };
}
