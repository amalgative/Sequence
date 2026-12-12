/**
 * Asking a person for §3.1's consent — one implementation, not one per surface.
 *
 * ⚠ **Every surface that dispatches has to ask, and there are three.** The
 * command palette asked; the menu bar did NOT, and dispatched with no context
 * at all. That was invisible while no action carried a guard — the moment one
 * did, the menu item would have come back refused, which is a dead menu item
 * rather than a safe one. Two copies of this prompt is two chances for the next
 * surface to forget, so it lives here and both call it.
 *
 * ⚠ The MCP bridge deliberately does NOT call this. An agent cannot consent on a
 * person's behalf — that is the entire point of the guard — so it dispatches
 * without consent and receives the refusal, which is the correct outcome.
 */

import type { ActionGuard } from "../conductor/conductor";

/**
 * `undefined` — nothing to ask, dispatch as-is.
 * `null` — the person declined; do not dispatch at all.
 * otherwise — the consent to pass through.
 */
export function askConsent(guard: ActionGuard, title: string): ActionGuard | null | undefined {
  if (guard === "none") return undefined;
  const message =
    guard === "confirm"
      ? `“${title}” sends something outside this project. Continue?`
      : /**
         * ⚠⚠ **This said "moves many dates", and on 2026-08-14 that became a
         * lie.** It was written when `schedule.setDataDate` was the only guarded
         * action and it described THAT action rather than the guard. Driving
         * §2.2's new `column.convertType` produced, verbatim: *"'Text' moves many
         * dates."* Converting a column moves no date at all.
         *
         * ⚠ The fix is to say what the GUARD promises — a proposal you can
         * accept or reject — and leave what the action does to the action's own
         * title and to the proposal itself. **A shared prompt must not describe
         * one caller**, which is the same failure as a shared helper named for
         * its first use.
         */
        `“${title}” will come back as a proposal to accept or reject — nothing is applied until you accept. Continue?`;
  return window.confirm(message) ? guard : null;
}
