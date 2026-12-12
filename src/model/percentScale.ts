/**
 * §2.1's percent scale — the one conversion between a stored cell and a
 * reported percentage.
 *
 * ⚠⚠ **TWO SCALES BEHIND ONE COLUMN TYPE, AND THEY RENDER IDENTICALLY.** The
 * AUTHORED cell is 0–1 and the ENGINE's result is 0–100. That has already cost
 * this product two defects, in opposite directions: a conditional rule reading
 * `> 50` never fired on a cell showing 60%, and grouping by *% Complete*
 * rendered "4000%" beside a cell reading 40%. `model/percentScale.test.ts` was
 * written to pin them and named this module before it existed.
 *
 * ⚠ It lived in `engine/bridge.ts` until 2026-09-01 and moved here because
 * `model/headlinePercent.ts` needs it and `model` may depend on nothing.
 * `bridge` re-exports it, so no caller changed.
 */

/**
 * A stored percent cell (0–1) as a reported percentage (0–100).
 *
 * Values above 1 are passed through unscaled rather than multiplied into
 * nonsense: `parsePercent` never produces one, but an imported or hand-edited
 * sheet can, and reading a stored `50` as 5000% would be a worse failure than
 * the one this function exists to fix.
 */
export function percentToEngine(cell: unknown): number | undefined {
  if (typeof cell !== "number" || !Number.isFinite(cell)) return undefined;
  return cell <= 1 ? cell * 100 : cell;
}
