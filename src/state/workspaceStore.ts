import { create } from "zustand";
import {
  defaultWorkspace,
  parseWorkspace,
  RAIL_MAX_WIDTH,
  RAIL_MIN_WIDTH,
  type DockLayout,
  type Workspace,
} from "../model/workspace";

/**
 * The LIVE workspace layout — `plan.md` D11.
 *
 * D11 made the PM view and the Scheduling view workspace profiles, and named
 * what was missing: a profile captured `UserSettings` only, so two profiles
 * could differ in theme and units but never in panels, rail or menus. This store
 * holds the part `UserSettings` does not.
 *
 * ⚠ **Why a store and not another field on `UserSettings`.** The settings schema
 * is forked from the editor and still speaks its vocabulary — drawers for Pages,
 * Bookmarks and Layers, a tool chest, a markups list. Sequence's shell reads
 * almost none of it (`layout.activityPanels` is referenced by exactly one
 * comment, saying it does not exist here). Adding Sequence's panels to a schema
 * whose neighbours describe a different product is how a fork rots in place;
 * this is Sequence's own vocabulary, in Sequence's own module.
 *
 * ⚠ **The DOCK half is not held here.** dockview owns which panels are open and
 * how big they are, and a second copy of that in a store is how the dock and the
 * app start disagreeing about what is open — the exact reasoning `viewSurfaces`
 * already records. The dock is read from the live dock at capture time and
 * pushed to it on apply; only the rail and menu vocabulary lives in state.
 */
interface WorkspaceStore {
  workspace: Workspace;
  /** Replace the whole layout — what applying a profile does. */
  setWorkspace: (w: Workspace) => void;
  /** Hide or show a rail panel by id. Hiding is what gets recorded. */
  setRailPanelHidden: (id: string, hidden: boolean) => void;
  /** Hide or show a top-level menu by id. */
  setMenuHidden: (id: string, hidden: boolean) => void;
  /** Reorder the rail. Ids not listed keep their natural order after these. */
  setRailOrder: (ids: string[]) => void;
  /** Record which rail drawer is open, so a profile can restore it. */
  setRailOpen: (id: string | null) => void;
  /**
   * The drawer's dragged width, in px. Clamped to the schema's bounds.
   *
   * ⚠ Called on pointer UP, not on every move. A drag is hundreds of events and
   * every one of them would re-render every subscriber of this store — the
   * drawer itself renders at a local width while the pointer is down.
   */
  setRailWidth: (width: number) => void;
  /** Fold the live dock geometry in, just before a profile is saved. */
  setDock: (dock: DockLayout) => void;
  /** Back to the shipped layout — the way out of a profile that hid too much. */
  reset: () => void;
}

export const useWorkspaceStore = create<WorkspaceStore>((set) => ({
  workspace: defaultWorkspace(),
  // ⚠ Parsed on the way in, never trusted: this arrives from a profile on disk,
  // which is data (invariant 5) and may be hand-edited or written by a newer
  // build. `parseWorkspace` falls back rather than throwing.
  setWorkspace: (w) => set({ workspace: parseWorkspace(w) }),
  setRailPanelHidden: (id, hidden) =>
    set((s) => ({
      workspace: {
        ...s.workspace,
        rail: {
          ...s.workspace.rail,
          hidden: hidden
            ? [...new Set([...s.workspace.rail.hidden, id])]
            : s.workspace.rail.hidden.filter((x) => x !== id),
        },
      },
    })),
  setMenuHidden: (id, hidden) =>
    set((s) => ({
      workspace: {
        ...s.workspace,
        menus: {
          ...s.workspace.menus,
          hidden: hidden
            ? [...new Set([...s.workspace.menus.hidden, id])]
            : s.workspace.menus.hidden.filter((x) => x !== id),
        },
      },
    })),
  setRailOrder: (ids) =>
    set((s) => ({ workspace: { ...s.workspace, rail: { ...s.workspace.rail, order: ids } } })),
  setRailOpen: (id) =>
    set((s) => ({ workspace: { ...s.workspace, rail: { ...s.workspace.rail, open: id } } })),
  setRailWidth: (width) =>
    set((s) => ({
      workspace: {
        ...s.workspace,
        rail: {
          ...s.workspace.rail,
          // Clamped here as well as in the schema: this arrives from a pointer,
          // and a drag that ran off the edge of the window must not store a
          // width the schema would then have to correct on the way back in.
          width: Math.min(RAIL_MAX_WIDTH, Math.max(RAIL_MIN_WIDTH, Math.round(width))),
        },
      },
    })),
  setDock: (dock) => set((s) => ({ workspace: { ...s.workspace, dock } })),
  reset: () => set({ workspace: defaultWorkspace() }),
}));

// Exposed for the same reason `sheetStore` is, and with the same guard: a
// module-level singleton the app itself assigns is the ONE probe that cannot be
// a second instance. `import()` in the page gets a different copy after HMR —
// see HANDOFF — and a probe that reports a store the app is not rendering is
// worse than no probe.
//
// ⚠ `import.meta.env` is Vite's and does not exist in Node, so it is PROBED.
// The conductor imports this store, and `docs/hosting.md` §2.11 has the server
// dispatching the same actions headlessly.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqWorkspace?: unknown }).__sqWorkspace = useWorkspaceStore;
}
