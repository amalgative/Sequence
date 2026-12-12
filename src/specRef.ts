/**
 * A spec clause reference, shown to the audience that can act on one.
 *
 * ⚠⚠ **THIS IS A CONVENTION BEING GATED, NOT A DEFECT BEING REMOVED — and the
 * difference is why this module exists rather than a sweep that deleted them.**
 * 93 clause references render across 22 components, and they are consistent:
 * `PermissionsPanel` uses the `· §N` title suffix seven times in one file,
 * `DetailSectionTitle` twice more, and `ActivityBar` puts `· {p.spec}` in the
 * rail tooltip under a comment saying so deliberately. **A pattern repeated that
 * many times is a decision.** Treating it as the same defect as
 * `PLANNED_SECTIONS.waitingOn` — which was one developer's notes, retractions
 * and all — would have thrown away something somebody chose.
 *
 * ⚠⚠ **What the product had never done was apply its own ruling to them.**
 * `licensing/core/stage.ts` already says it, about panels: *"A dev build still
 * shows every panel, disabled, with its spec reference. A beta tester is not
 * that audience."* It built `VERSION.channel` to act on that judgment — and
 * **every one of the 93 references rendered ungated to everybody.** The
 * mechanism and the reasoning both existed; nothing had joined them.
 *
 * So: **a dev build sees the references; beta, rc and release do not** (ruled
 * 2026-10-02 — it was dev AND beta until then; see `showSpecRefs`). The
 * convention survives for the people who develop against the spec, and nobody
 * else is quoted a document they have never been given.
 *
 * ⚠ The reference is passed SEPARATELY from the sentence rather than stripped
 * out of it by a regex. A sentence that reads correctly only when a
 * parenthetical survives is one double space away from looking broken, and a
 * runtime regex over prose cannot tell `§8.4's Budget column` — where the
 * reference is the SUBJECT — from `(§8.4)`, where it is an aside. Those had to
 * be rewritten by hand, and this signature makes you notice which kind you have.
 *
 * ⚠⚠ **TOP-LEVEL AND REACT-FREE ON PURPOSE.** It first lived in `ui/`, and
 * `architecture.test.ts` refused it: `Grid` and `BoardView` carry seven of these
 * in tooltips, and `render → ui` was removed on 2026-08-24. The INTERSECTION of
 * what `render` and `ui` may import cannot reach `version` either, so the
 * predicate sits beside `version.ts` as its own leaf. **The guard was right and
 * the first placement was wrong** — see `ui/specRef.tsx` for the React half.
 */

import { VERSION, type Channel } from "./version";

/**
 * Does this build show clause references?
 *
 * ⛔ **`dev` ONLY — ruled 2026-10-02: dev builds only.** Until then this was
 * `dev || beta`, on the argument that a beta tester filing feedback could cite
 * the clause. The owner ruled the other way the same day he had every internal
 * reference taken out of product copy: a beta tester has no spec either, and the
 * next release IS a beta. ⚠⚠ **`rc` was already on the
 * hidden side**: `stage.ts` says a release candidate *"must look like the
 * release it is testing, or the thing being tested is not the thing that
 * ships"*, and a clause reference visible in the rc and absent from the release
 * is exactly the difference that clause forbids.
 *
 * ⚠⚠ **THE CHANNEL IS A PARAMETER, and that is not a convenience.** It read
 * `VERSION.channel` directly, and the mutation test could not kill it: this
 * build IS `beta`, so `return true` and the real predicate are
 * indistinguishable from inside it — **a test that passed against the bug it
 * was written to catch.** The repo has this exact lesson written down about
 * `configLoad` and `localStorage`, and injecting the input is the same fix.
 */
export function showSpecRefs(channel: Channel = VERSION.channel): boolean {
  return channel === "dev";
}

/**
 * A clause reference, as a string. Composes into a template literal:
 *
 *   `Recalculate on every change${specRef("§4.3")}. The shipped default.`
 *
 * and into JSX directly, because a string child renders as text:
 *
 *   groups by a dropdown, contact, symbol or checkbox column{specRef("§6.3")}
 *
 * ⚠ **The separator is INSIDE the return value.** A caller writing
 * `" " + specRef(...)` would leave a trailing space on a shipped build, which is
 * the failure this signature exists to make impossible.
 */
export function specRef(ref: string, style: "paren" | "dot" = "paren"): string {
  if (!showSpecRefs()) return "";
  return style === "dot" ? ` · ${ref}` : ` (${ref})`;
}
