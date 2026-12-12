/**
 * §18.1's scope ladder — which authored value actually applies, and why.
 *
 * §18.1 names five scopes and one rule: "the **more specific scope wins** — the
 * same precedence rule §14.1 uses for roles, deliberately, so this product has
 * one answer to 'which one applies' rather than two."
 *
 * ## ⚠⚠ USER IS NOT A RUNG ON THIS LADDER, and that is the whole reason this
 * module covers four scopes rather than five
 *
 * §18.1 does not place `user` by specificity. It splits it by CONTEXT:
 *
 * > if it can appear on a deliverable, the workspace may set a standard for it,
 * > and the user's preference applies only to their own screen.
 *
 * A five-element linear ladder would make `user` either always win or always
 * lose, when the clause says it depends on whether the value reaches a page. And
 * `spec.md` §21 records the boundary as **[OPEN]** — "where the personal/standard
 * line falls for units, number formatting and week numbering".
 *
 * ⚠ So this resolves **workspace → project → sheet → view** and says nothing
 * about `user`. Every setting that exists today is screen-or-behaviour (theme,
 * ai, collab, notifications) and none of the three boundary cases is a setting
 * yet, so nothing is decided prematurely by leaving it out. **Do not add `user`
 * to `LADDER` to make something typecheck** — that would answer §21 by accident.
 *
 * ## ⚠ Policy versus default, which §18.1 requires to be VISIBLE
 *
 * > A setting declares whether narrower scopes may override it. A workspace
 * > standard that cannot be overridden is a *policy*; one that can is a
 * > *default*. Both are legitimate and the difference must be visible — **a
 * > person changing a value that will be ignored is being lied to.**
 *
 * That last sentence is why `resolve` returns `ignored` and `lockedBy` rather
 * than only a value: a surface that cannot tell the two apart cannot avoid the
 * lie. Reporting the losers is not diagnostics, it is the clause.
 */

import type { SettingScope } from "./settingsTree";

/**
 * Broadest first. ⚠ `user` is deliberately absent — see the header.
 *
 * ⚠ The ORDER is the semantics, as it is for §3.5's rules: `resolve` walks this
 * array and a later entry outranks an earlier one. Reordering it changes what
 * the product does, so it is data in one place rather than comparisons spread
 * across call sites.
 */
export const LADDER = ["workspace", "project", "sheet", "view"] as const;
export type LadderScope = (typeof LADDER)[number];

/** True when `scope` is one of the ordered scopes this module resolves. */
export function isLadderScope(scope: SettingScope): scope is LadderScope {
  return (LADDER as readonly string[]).includes(scope);
}

export interface ScopedValue {
  value: unknown;
  /**
   * §18.1's policy flag: narrower scopes may not override this.
   *
   * ⚠ Declared by the scope that SETS the value, not by the setting definition —
   * the same firm may lock its branding and leave its date format open, and both
   * are the same `SettingDef`.
   */
  locked?: boolean;
}

/**
 * What each scope has to say. ⚠ **A missing key means "no opinion", which is not
 * the same as a key holding `null`** — a scope may legitimately set a value to
 * null, and collapsing the two would make "unset" unexpressible.
 */
export type ScopedValues = Partial<Record<LadderScope, ScopedValue>>;

export interface Resolution {
  /** The value that applies, or `undefined` when no scope has an opinion. */
  value: unknown;
  /** Which scope supplied it, or `null` when none did. */
  scope: LadderScope | null;
  /**
   * Values that were authored and lost, **narrowest first** — so a surface can
   * say "you set this and it is not what applies", which §18.1 requires.
   */
  overridden: { scope: LadderScope; value: unknown }[];
  /**
   * True when a BROADER scope locked the setting and a narrower scope had
   * authored a value that is therefore being ignored.
   *
   * ⚠ Distinct from `overridden` being non-empty: losing to a *more specific*
   * scope is the ladder working as designed and is not worth warning about.
   * Losing to a *less* specific one is the lie §18.1 names.
   */
  ignored: boolean;
  /** The scope whose lock is in force, or `null` when nothing is locked. */
  lockedBy: LadderScope | null;
}

/**
 * Resolve §18.1's ladder for one setting.
 *
 * ⚠ **The lock is applied by the BROADEST locking scope**, and everything
 * narrower than it loses — including other locks. A project cannot unlock what
 * the workspace locked, or a policy would be advisory, which is the one thing
 * §18.1 says a policy is not.
 */
export function resolveScope(values: ScopedValues): Resolution {
  // The broadest scope that has locked the setting stops the walk there.
  const lockedAt = LADDER.findIndex((s) => values[s]?.locked === true);
  const ceiling = lockedAt === -1 ? LADDER.length - 1 : lockedAt;

  let winner: LadderScope | null = null;
  for (let i = 0; i <= ceiling; i++) {
    if (values[LADDER[i]] !== undefined) winner = LADDER[i];
  }

  const overridden: { scope: LadderScope; value: unknown }[] = [];
  for (let i = LADDER.length - 1; i >= 0; i--) {
    const s = LADDER[i];
    if (s === winner) continue;
    const v = values[s];
    if (v !== undefined) overridden.push({ scope: s, value: v.value });
  }

  // ⚠ Only a value SUPPRESSED BY A LOCK counts as ignored. A narrower scope
  // simply winning is the ladder doing its job.
  const ignored =
    lockedAt !== -1 && LADDER.slice(lockedAt + 1).some((s) => values[s] !== undefined);

  return {
    value: winner === null ? undefined : values[winner]?.value,
    scope: winner,
    overridden,
    ignored,
    lockedBy: lockedAt === -1 ? null : LADDER[lockedAt],
  };
}

/**
 * One line a settings row can show beneath a control — §18.1's "the difference
 * must be visible", in words rather than in a flag a surface might not render.
 *
 * ⚠ It names the LOCKING scope when a value is being ignored, because "this is
 * locked" without saying by whom leaves nobody to ask.
 */
export function explainScope(r: Resolution): string {
  if (r.scope === null) return "not set at any scope";
  if (r.ignored && r.lockedBy) {
    return `locked by the ${r.lockedBy} — your value here is not being applied`;
  }
  if (r.lockedBy === r.scope) return `set by the ${r.scope}, and locked`;
  if (r.overridden.length > 0) {
    return `${r.scope} value applies, overriding the ${r.overridden.map((o) => o.scope).join(" and ")}`;
  }
  return `set by the ${r.scope}`;
}

/**
 * The value that actually applies to one setting, given the user's own value and
 * the workspace's.
 *
 * ⚠⚠ **This does NOT answer §21's open question, and the reason is worth keeping.**
 * The boundary §18.1 leaves open is whether a *user preference* or a *workspace
 * standard* wins for things that can reach a deliverable. This function never
 * asks: it uses §18.1's own definition of the two words it already gives us.
 *
 * > A workspace standard that cannot be overridden is a **policy**; one that can
 * > is a **default**.
 *
 * So:
 * - a **locked** workspace value is a policy → it wins, including over the user;
 * - an **unlocked** one is a default → it replaces the SHIPPED default, and a
 *   user who has explicitly changed the setting still wins.
 *
 * ⚠ That is safe while every setting in the product is screen-or-behaviour
 * (theme, ai, collab, notifications), because deferring to the user is the right
 * answer for all of them. **The first setting that can appear on a deliverable
 * makes §21's question real**, and this function is where it will have to be
 * answered — not by adding `user` to `LADDER`.
 *
 * @param userIsSet whether the user has CHANGED this setting, as opposed to
 *   sitting on the shipped default. An unlocked workspace value beats the
 *   shipped default and loses to a deliberate user choice, and those two are
 *   indistinguishable from the value alone.
 */
export function effectiveValue(
  userValue: unknown,
  userIsSet: boolean,
  workspace: ScopedValue | undefined,
): { value: unknown; from: "policy" | "user" | "workspace" | "default" } {
  if (workspace?.locked === true) return { value: workspace.value, from: "policy" };
  if (userIsSet) return { value: userValue, from: "user" };
  if (workspace !== undefined) return { value: workspace.value, from: "workspace" };
  return { value: userValue, from: "default" };
}
