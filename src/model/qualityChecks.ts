/**
 * The seventeen quality checks, by ref — `spec.md` §5.4 and §18.2.1.
 *
 * ⚠⚠ **VOCABULARY, and it lives in `model/` for the reason `architecture.test.ts`
 * spells out**: `model` depends on nothing, so the settings tree — which is
 * `model` — cannot import the engine to find out what a check is called. That
 * exemption list was emptied by moving misfiled CONSTANTS down here rather than
 * by letting `model` reach up, and this is the same move made in advance.
 *
 * ⚠⚠ **ONE LIST, because §18.2.1's "which DCMA checks run" needs the refs in two
 * places at once** — the control a person ticks (`model/settingsTree.ts`) and the
 * report the engine produces (`engine/schedule/quality.ts`). Two literal lists
 * kept in step is this repo's signature defect: they agree the day they are
 * written and disagree the day somebody adds a check to one of them.
 * `quality.test.ts` asserts this list against what `checkQuality` actually
 * returns, ref for ref and in order, so a check added to the engine and not to
 * here fails rather than becoming a point nobody can switch off.
 *
 * ⚠ **The NAMES here are the stable part of the engine's.** Six and eight name
 * their own cut-off — "High float (> 44d)" — because the cut-off is a setting
 * and a report should say what it graded against. A tick-box on the settings
 * page must not, since the number it would quote is the row directly above it,
 * so this list carries the stem and the test asserts the engine's name STARTS
 * with it.
 *
 * ⚠ Fourteen DCMA points and three of Sequence's own (M1–M3), which is what
 * §5.4's closing paragraph adds. All seventeen are selectable: an M check is
 * still a check, and a person who does not want to be told about manual rows has
 * the same claim on that as one who does not want DCMA 3.
 */

export interface QualityCheck {
  /** DCMA number, or `M#` for Sequence's own additions. */
  ref: string;
  /** The check's name, without the parameters the engine appends. */
  name: string;
}

export const QUALITY_CHECKS: readonly QualityCheck[] = [
  { ref: "1", name: "Logic (open ends)" },
  { ref: "2", name: "Leads (negative lag)" },
  { ref: "3", name: "Lags" },
  { ref: "4", name: "Relationship types (FS share)" },
  { ref: "5", name: "Hard constraints" },
  { ref: "6", name: "High float" },
  { ref: "7", name: "Negative float" },
  { ref: "8", name: "High duration" },
  { ref: "9", name: "Invalid dates" },
  { ref: "10", name: "Resources assigned" },
  { ref: "11", name: "Missed tasks vs baseline" },
  { ref: "12", name: "Critical path test" },
  { ref: "13", name: "Critical Path Length Index (CPLI)" },
  { ref: "14", name: "Baseline Execution Index (BEI)" },
  { ref: "M1", name: "Manually scheduled rows" },
  { ref: "M2", name: "Manual rows contradicting their logic" },
  { ref: "M3", name: "Rows with no owner" },
];
