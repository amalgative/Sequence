import { create } from "zustand";
import type { BoardDensity, BoardSortBy } from "../render/board/layout";
import type { BoardMode } from "../model/view";

/**
 * The board's two axes (§6.3) — which column makes the lanes, and what makes the swimlanes: nothing,
 * a column, or the PEOPLE on each task (0.6.6).
 *
 * ⚠ Here rather than in `BoardView`'s own state so the conductor's `board.setLanes`,
 * `board.setSwimlanes` and `board.moveCard` read and set the same choice the screen shows — an
 * agent's "swimlanes by person" and the menu's must be one setting, not two.
 *
 * ⚠⚠ **Saved with a view** (§6.8: a view carries its type-specific settings). `saveView` records
 * them and `applyView` restores them through `state/savedViewSettings.ts`, which translates these
 * strings to the file's `board` shape (`model/view.ts`). That key was taught to 0.6.5 before it
 * shipped (ruled 2026-10-21), so it rides under schema 9 with no number of its own and a 0.6.5 user
 * saving a 0.6.6 file keeps it. ⚠ `PEOPLE_SWIMLANES` never reaches the file — it becomes
 * `{ by: "people" }` there, so no column id can be mistaken for it.
 */

/** The swimlane choice that means "the people on each task", not a column. */
export const PEOPLE_SWIMLANES = "@people";

export const BOARD_CARD_WIDTH_MIN = 180;
export const BOARD_CARD_WIDTH_MAX = 520;
export const BOARD_CARD_HEIGHT_MIN = 64;
export const BOARD_CARD_HEIGHT_MAX = 600;

const BOARD_LAYOUT_STORAGE_PREFIX = "sequence.boardCardLayout.v1:";

export interface PersistedBoardCardLayout {
  cardWidth: number | null;
  cardHeights: Record<string, number>;
  showCovers: boolean;
  collapsedLanes?: Record<string, boolean>;
  collapsedSwimlanes?: Record<string, boolean>;
}

function sanitizeBoolMap(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (v === true) out[k] = true;
    }
  }
  return out;
}

export function loadBoardCardLayout(sheetId: string): PersistedBoardCardLayout | null {
  try {
    if (!sheetId || typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(`${BOARD_LAYOUT_STORAGE_PREFIX}${sheetId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedBoardCardLayout>;
    const cardWidth =
      parsed.cardWidth === null
        ? null
        : typeof parsed.cardWidth === "number" && Number.isFinite(parsed.cardWidth)
          ? clampBoardCardWidth(parsed.cardWidth)
          : null;
    const cardHeights: Record<string, number> = {};
    if (parsed.cardHeights && typeof parsed.cardHeights === "object") {
      for (const [k, v] of Object.entries(parsed.cardHeights)) {
        if (typeof v === "number" && Number.isFinite(v)) {
          cardHeights[k] = clampBoardCardHeight(v);
        }
      }
    }
    const showCovers = typeof parsed.showCovers === "boolean" ? parsed.showCovers : true;
    const collapsedLanes = sanitizeBoolMap(parsed.collapsedLanes);
    const collapsedSwimlanes = sanitizeBoolMap(parsed.collapsedSwimlanes);
    return { cardWidth, cardHeights, showCovers, collapsedLanes, collapsedSwimlanes };
  } catch {
    return null;
  }
}

export function saveBoardCardLayout(sheetId: string, layout: PersistedBoardCardLayout): void {
  try {
    if (!sheetId || typeof localStorage === "undefined") return;
    localStorage.setItem(`${BOARD_LAYOUT_STORAGE_PREFIX}${sheetId}`, JSON.stringify(layout));
  } catch {
    // ignore storage quota errors
  }
}

export function clampBoardCardWidth(w: number): number {
  if (!Number.isFinite(w)) return BOARD_CARD_WIDTH_MIN;
  return Math.max(BOARD_CARD_WIDTH_MIN, Math.min(BOARD_CARD_WIDTH_MAX, Math.round(w)));
}

export function clampBoardCardHeight(h: number): number {
  if (!Number.isFinite(h)) return BOARD_CARD_HEIGHT_MIN;
  return Math.max(BOARD_CARD_HEIGHT_MIN, Math.min(BOARD_CARD_HEIGHT_MAX, Math.round(h)));
}

interface BoardViewState {
  /** Simple Kanban vs freeform visual Mood Board / Design Board. */
  mode: BoardMode;
  /** The lane column's id, or null for the first column that can be lanes. */
  lanesBy: string | null;
  /** "" for none, a column id, or `PEOPLE_SWIMLANES`. */
  swimlanesBy: string;
  /** Hide dates, overdue badges, critical badges, and date sorts on the Board ("Simple Kanban"). */
  hideDates: boolean;
  search: string;
  sortBy: BoardSortBy;
  density: BoardDensity;
  showCovers: boolean;
  /** Optional explicit width (in px) for Kanban lanes / cards; null uses equal flex lanes. */
  cardWidth: number | null;
  /** Optional per-card minimum height overrides (in px), keyed by row id. */
  cardHeights: Record<string, number>;
  collapsedLanes: Record<string, boolean>;
  collapsedSwimlanes: Record<string, boolean>;
  setMode: (mode: BoardMode) => void;
  setLanesBy: (columnId: string | null) => void;
  setSwimlanesBy: (by: string) => void;
  setHideDates: (hide: boolean) => void;
  setSearch: (search: string) => void;
  setSortBy: (sortBy: BoardSortBy) => void;
  setDensity: (density: BoardDensity) => void;
  setShowCovers: (show: boolean) => void;
  setCardWidth: (width: number | null) => void;
  setCardHeight: (rowId: string, height: number | null) => void;
  setAllCardHeights: (rowIds: readonly string[], height: number | null) => void;
  resetCardSizes: () => void;
  toggleCollapsedLane: (laneKey: string) => void;
  toggleCollapsedSwimlane: (swimKey: string) => void;
}

export const useBoardViewStore = create<BoardViewState>((set) => ({
  mode: "kanban",
  lanesBy: null,
  swimlanesBy: "",
  hideDates: false,
  search: "",
  sortBy: "sheet",
  density: "comfortable",
  showCovers: true,
  cardWidth: null,
  cardHeights: {},
  collapsedLanes: {},
  collapsedSwimlanes: {},
  setMode: (mode) => set({ mode }),
  setLanesBy: (lanesBy) => set((s) => ({ lanesBy, swimlanesBy: s.swimlanesBy === lanesBy ? "" : s.swimlanesBy })),
  setSwimlanesBy: (swimlanesBy) => set({ swimlanesBy }),
  setHideDates: (hideDates) =>
    set((s) => ({
      hideDates,
      sortBy: hideDates && (s.sortBy === "start" || s.sortBy === "finish") ? "sheet" : s.sortBy,
    })),
  setSearch: (search) => set({ search }),
  setSortBy: (sortBy) => set({ sortBy }),
  setDensity: (density) => set({ density }),
  setShowCovers: (showCovers) => set({ showCovers }),
  setCardWidth: (width) => set({ cardWidth: width === null ? null : clampBoardCardWidth(width) }),
  setCardHeight: (rowId, height) =>
    set((s) => {
      if (height === null) {
        if (!(rowId in s.cardHeights)) return s;
        const next = { ...s.cardHeights };
        delete next[rowId];
        return { cardHeights: next };
      }
      const clamped = clampBoardCardHeight(height);
      if (s.cardHeights[rowId] === clamped) return s;
      return { cardHeights: { ...s.cardHeights, [rowId]: clamped } };
    }),
  setAllCardHeights: (rowIds, height) =>
    set((s) => {
      if (height === null) {
        if (Object.keys(s.cardHeights).length === 0) return s;
        return { cardHeights: {} };
      }
      const clamped = clampBoardCardHeight(height);
      const next = { ...s.cardHeights };
      for (const id of rowIds) next[id] = clamped;
      return { cardHeights: next };
    }),
  resetCardSizes: () => set({ cardWidth: null, cardHeights: {} }),
  toggleCollapsedLane: (laneKey) =>
    set((s) => ({
      collapsedLanes: { ...s.collapsedLanes, [laneKey]: !s.collapsedLanes[laneKey] },
    })),
  toggleCollapsedSwimlane: (swimKey) =>
    set((s) => ({
      collapsedSwimlanes: { ...s.collapsedSwimlanes, [swimKey]: !s.collapsedSwimlanes[swimKey] },
    })),
}));

// ⚠ A probe handle, dev builds only, like `__sqResourceLoad`.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqBoardView?: unknown }).__sqBoardView = useBoardViewStore;
}
