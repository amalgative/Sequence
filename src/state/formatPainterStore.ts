import { create } from "zustand";
import type { HeldFormat } from "../model/formatPainter";

/**
 * Copy formatting's ARMED state — what the painter is holding, and whether it stays after a paste.
 *
 * ⚠ Not undoable, never saved: picking formatting up changes nothing on the sheet. Only a paste
 * writes, and that is one commit (`format.paste`).
 *
 * ⚠ **Single-use by default, sticky on request** — the office suites' convention: one click on the brush paints
 * once, a double-click keeps painting until `Esc` (or the brush, or *Stop copying formatting*).
 * `format.paste` is what spends a single-use hold, so a person, a key and an agent spend it alike.
 */
interface FormatPainterState {
  held: HeldFormat | null;
  sticky: boolean;
  arm: (held: HeldFormat, sticky: boolean) => void;
  stop: () => void;
}

export const useFormatPainterStore = create<FormatPainterState>((set) => ({
  held: null,
  sticky: false,
  arm: (held, sticky) => set({ held, sticky }),
  stop: () => set({ held: null, sticky: false }),
}));

/** The armed-state notice, word for word — the banner shows it and the probe and tests read it. */
export const PAINTER_NOTICE = "Click cells or rows to apply the formatting · Esc to stop";

// ⚠ A probe handle, dev builds only, like `__sqNotice`: importing this module from a page gives a
//   SECOND instance, whose state goes nowhere.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqFormatPainter?: typeof useFormatPainterStore }).__sqFormatPainter = useFormatPainterStore;
}
