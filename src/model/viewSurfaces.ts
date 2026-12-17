import type { DockLayout } from "./workspace";

/**
 * Surfaces the conductor can open — `plan.md` invariant 9, A13.
 *
 * A view is a capability, so it must be a registered action rather than a click
 * handler. But an action cannot reach into React's dock, and React must not
 * reach into the registry either. This is the one seam between them: `App`
 * publishes a function once the dock exists, and the action calls it.
 *
 * Deliberately tiny and deliberately not a store — a second global state
 * container for "which panels are open" is how the dock and the app start
 * disagreeing about what is open.
 */

/**
 * What a surface toggle did, or `null` if the dock is not mounted yet.
 *
 * ⚠ It reports open vs closed rather than returning a bare boolean. These
 * TOGGLE — a single-panel group has no tab header and so no ✕, and an action
 * that could only open would leave a lone calendar with no way out. An action
 * that says "opened" when it closed something is worse than no answer, for a
 * person and for an agent.
 */
export type SurfaceResult = "opened" | "closed" | null;

type Opener = () => SurfaceResult;

let openCalendarImpl: Opener | null = null;
let openBoardImpl: Opener | null = null;
let openNetworkImpl: Opener | null = null;
let toggleDetailImpl: Opener | null = null;

export function setOpenCalendar(fn: Opener | null): void {
  openCalendarImpl = fn;
}

export function setOpenBoard(fn: Opener | null): void {
  openBoardImpl = fn;
}

export function setOpenNetwork(fn: Opener | null): void {
  openNetworkImpl = fn;
}

export function setToggleDetail(fn: Opener | null): void {
  toggleDetailImpl = fn;
}

export function toggleDetail(): SurfaceResult {
  return toggleDetailImpl ? toggleDetailImpl() : null;
}

export function openCalendar(): SurfaceResult {
  return openCalendarImpl ? openCalendarImpl() : null;
}

/**
 * §5.5 — bring the calendar FORWARD without ever closing it: the look-ahead's "Show in Calendar".
 * ⚠ The map's `show` reason: a button named *show* that closed an already-open calendar would be
 * the toggle's surprise in a place nobody expects a toggle.
 */
let showCalendarImpl: (() => SurfaceResult) | null = null;
let showBoardImpl: (() => SurfaceResult) | null = null;
let showNetworkImpl: (() => SurfaceResult) | null = null;
let showGridImpl: (() => SurfaceResult) | null = null;

export function setShowCalendar(fn: (() => SurfaceResult) | null): void {
  showCalendarImpl = fn;
}

export type InitialDockView = "grid" | "board" | "network" | "calendar";
let pendingInitialView: InitialDockView | null = null;

export function setPendingInitialView(view: InitialDockView | null): void {
  pendingInitialView = view;
}

export function consumePendingInitialView(): InitialDockView | null {
  const v = pendingInitialView;
  pendingInitialView = null;
  return v;
}

export function showCalendar(): SurfaceResult {
  const res = showCalendarImpl ? showCalendarImpl() : null;
  if (res === null) pendingInitialView = "calendar";
  return res;
}

export function setShowBoard(fn: (() => SurfaceResult) | null): void {
  showBoardImpl = fn;
}

export function showBoard(): SurfaceResult {
  const res = showBoardImpl ? showBoardImpl() : null;
  if (res === null) pendingInitialView = "board";
  return res;
}

export function setShowNetwork(fn: (() => SurfaceResult) | null): void {
  showNetworkImpl = fn;
}

export function showNetwork(): SurfaceResult {
  const res = showNetworkImpl ? showNetworkImpl() : null;
  if (res === null) pendingInitialView = "network";
  return res;
}

export function setShowGrid(fn: (() => SurfaceResult) | null): void {
  showGridImpl = fn;
}

export function showGrid(): SurfaceResult {
  const res = showGridImpl ? showGridImpl() : null;
  if (res === null) pendingInitialView = "grid";
  return res;
}

export function openBoard(): SurfaceResult {
  return openBoardImpl ? openBoardImpl() : null;
}

export function openNetwork(): SurfaceResult {
  return openNetworkImpl ? openNetworkImpl() : null;
}

/**
 * §6.5's Milestone Map — a dock panel like Board and Calendar, toggled the same way.
 * ⚠ `show` is the non-toggling half, for `map.open`: an action named *open* must not close.
 */
let openMilestoneMapImpl: ((mode: "toggle" | "show") => SurfaceResult) | null = null;

export function setOpenMilestoneMap(fn: ((mode: "toggle" | "show") => SurfaceResult) | null): void {
  openMilestoneMapImpl = fn;
}

export function openMilestoneMap(mode: "toggle" | "show" = "toggle"): SurfaceResult {
  return openMilestoneMapImpl ? openMilestoneMapImpl(mode) : null;
}

/**
 * Open a RAIL panel by id — the activity-bar drawer, not a dock panel.
 *
 * ⚠ Registered the same way as the two above rather than imported from `App`:
 * `render/` may not reach into `ui/`'s component state, and a module-level
 * singleton the shell fills in is the seam that already exists for this.
 */
let openPanelImpl: ((id: string) => void) | null = null;

export function setOpenPanel(fn: ((id: string) => void) | null): void {
  openPanelImpl = fn;
}

export function openPanel(id: string): void {
  openPanelImpl?.(id);
}

/**
 * The DOCK half of a workspace profile — `plan.md` D11.
 *
 * ⚠ dockview owns which panels are open and how big they are, and `App` owns
 * the dock. A store holding a second copy is how the dock and the app start
 * disagreeing about what is open, which is the reasoning this module already
 * records. So the shell publishes a reader and a writer, exactly as it does for
 * the two surfaces above, and `profilesStore` calls them.
 *
 * ⚠ Both return/accept a value rather than being fire-and-forget: capturing
 * before the dock is mounted must be distinguishable from capturing an empty
 * dock, or a profile saved a moment too early would silently record "no panels"
 * and restore a blank shell.
 */
let captureDockImpl: (() => DockLayout) | null = null;
let applyDockImpl: ((dock: DockLayout) => void) | null = null;

export function setDockBridge(
  bridge: { capture: () => DockLayout; apply: (dock: DockLayout) => void } | null,
): void {
  captureDockImpl = bridge?.capture ?? null;
  applyDockImpl = bridge?.apply ?? null;
}

/** The live dock layout, or `null` when the dock is not mounted yet. */
export function captureDock(): DockLayout | null {
  return captureDockImpl ? captureDockImpl() : null;
}

/** Push a layout to the dock. Returns false when there is no dock to push to. */
export function applyDock(dock: DockLayout): boolean {
  if (!applyDockImpl) return false;
  applyDockImpl(dock);
  return true;
}
