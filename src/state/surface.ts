import { hasTauri } from "../ipc/commands";

/**
 * Which SURFACE this is — desktop shell or browser tab.
 *
 * ⚠⚠ **This exists because `render` may not import `ipc`.** `plan.md` §5's
 * dependency rule is enforced by `architecture.test.ts`, and it caught the first
 * attempt at `Mod+N` calling `hasTauri()` straight from `Grid.tsx` — inside the
 * minute, and correctly. `state` is allowed to reach `ipc`, and `render` is
 * allowed to reach `state`, so the question gets asked in the one layer that may
 * ask it.
 *
 * ⚠ It is a FUNCTION, not a constant. `hasTauri()` reads `window`, so a value
 * captured at module load would be evaluated before the shell has injected
 * `__TAURI_INTERNALS__` in some orders, and would then be wrong forever —
 * the same shape as a `when` context frozen at mount, which
 * `App.tsx` already records as a guard that goes inert invisibly.
 *
 * ⚠ `conductor/actions.ts`'s `app.info` reports the same fact as
 * `surface: "desktop" | "web"`. Both call `hasTauri()`; neither is a second
 * source of truth.
 */
export function isDesktopSurface(): boolean {
  return hasTauri();
}
