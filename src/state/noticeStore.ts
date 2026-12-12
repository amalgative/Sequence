import { create } from "zustand";

/**
 * The transient notice — one line at the foot of the window saying what a gesture just did, with
 * **Undo** beside it when the gesture wrote something (2026-10-03).
 *
 * ⚠⚠ **Why it exists: a bar drag commits WITHOUT asking.** It used to stop on a `window.confirm`
 * before writing a constraint; the ruling replaced the question with a statement after the fact.
 * A statement nobody can act on would be the silent constraint the question was guarding against,
 * so the notice carries the way back.
 *
 * ⚠ **Undo is offered only while it would undo THIS gesture.** `undoAfter` is the sheet object the
 * gesture's commit produced; `ui/TransientNotice` shows the button only while the store still
 * holds that exact object. Anything committed since — a keystroke, a remote edit — and Undo would
 * reverse that instead, so the button goes rather than lying. Identity, not equality: the store
 * makes a new sheet object on every commit.
 *
 * ⚠ Not undoable itself, never saved, one at a time: a new notice replaces the old.
 */
export interface Notice {
  /** Increments per notice, so a timer set for an old one cannot dismiss a new one. */
  id: number;
  text: string;
  /** "refusal" for a gesture that was stopped or refused — drawn in the danger colour. */
  tone: "info" | "refusal";
  /** The sheet the gesture's commit produced — Undo is offered while it is still current. */
  undoAfter: object | null;
}

interface NoticeState {
  notice: Notice | null;
  show: (text: string, opts?: { tone?: Notice["tone"]; undoAfter?: object | null }) => number;
  dismiss: (id?: number) => void;
}

let next = 1;

export const useNoticeStore = create<NoticeState>((set, get) => ({
  notice: null,
  show: (text, opts) => {
    const id = next++;
    set({ notice: { id, text, tone: opts?.tone ?? "info", undoAfter: opts?.undoAfter ?? null } });
    return id;
  },
  // ⚠ With an id, only THAT notice — a timer firing late must not close the one that replaced it.
  dismiss: (id) => {
    const n = get().notice;
    if (!n || (id !== undefined && n.id !== id)) return;
    set({ notice: null });
  },
}));

/** How long a notice stays, in ms, unless the pointer is over it. */
export const NOTICE_MS = 8000;

// ⚠ A probe handle, dev builds only, like `__sqDashboardView`: importing this module from a page
//   gives a SECOND instance, whose writes go nowhere.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqNotice?: typeof useNoticeStore }).__sqNotice = useNoticeStore;
}
