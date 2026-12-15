/**
 * What the timeline SAYS about the selected row — `keymap.md` open item 4's
 * remainder, ruled and built 2026-08-28.
 *
 * ## ⚠⚠ The ruling: NOTABLE-ONLY, and rationing IS the design here
 *
 * The timeline was focusable, navigable and spoke ONE sentence — the row's name
 * and the dates the engine derived. The links between bars, the progress line and
 * the baseline comparison were announced by nothing at all, so a reader could
 * hear *when* a task runs and never that it is four days late, blocked by two
 * others, or behind the data date.
 *
 * ⚠⚠ **THE OBVIOUS FIX IS THE WRONG ONE.** Everything that applies to a row,
 * spoken on every arrow press, reads:
 *
 *     "Acme design, 2026-01-05 to 2026-01-09, 2 predecessors, 1 successor,
 *      3 days behind the data date, 4 days late against baseline."
 *
 * That is complete and it is unusable — a reader stepping twenty rows hears
 * several hundred words to find the one that matters. **A surface that says
 * everything says nothing**, which is the same failure as saying nothing, wearing
 * the opposite costume.
 *
 * So: **links are always stated, because a count is two words and a dependency is
 * never noise. Progress and baseline are stated only when they DEVIATE.** On an
 * on-plan programme every row reads exactly as it does today, and every kink in
 * the chart has a sentence — which is the same rule §4.7 draws the progress line
 * by, said out loud.
 *
 * ## ⚠⚠ THE COST OF THE RULING, WRITTEN DOWN RATHER THAN DISCOVERED LATER
 *
 * **Silence is ambiguous.** A row that says nothing about its baseline is either
 * ON PLAN or NOT BASELINED, and a listener cannot tell which. That is a real loss
 * and it was accepted deliberately: the alternative is *"on plan, unbaselined"*
 * on every row of a programme where neither is ever news. ⚠ **The fix is not more
 * words in this sentence** — it is a detail chord that speaks the full
 * description on demand. ✅ **RULED AND BUILT the same day: `Alt`+`Shift`+`D`,
 * `describeSelection` at the bottom of this file.** ⚠⚠ **This paragraph read
 * *"filed, not built"* for one commit, while the function implementing it sat a
 * hundred lines below in the same file** — a reader of this docblock would have
 * concluded it did not exist. **Do not close this gap by making the short
 * sentence longer.**
 *
 * ⚠ A pure function in its own module, tested, rather than a template inside the
 * component — the same reason `barLabels.ts` and `linkVisibility.ts` are not
 * inside `Gantt.tsx`. What a surface SAYS is behaviour, and behaviour that only
 * exists inside a render tree can only be checked by rendering.
 *
 * ## ✅ Driven 2026-08-28, and one control is the whole reason to trust it
 *
 * Arrowing the real timeline gave, in the accessible NAME and the live region
 * alike: *"Excavate, 2026-01-05 to 2026-01-28, 1 successor, 8 days behind the
 * data date, 19 days late against baseline"* — while the rows around it, on plan
 * against the data date, said only their links and their baseline slip. **The
 * rationing is visible in the output, not just in this comment.**
 *
 * ⚠⚠ **THE CONTROL THAT MATTERS: the same row measured WITHOUT the shared
 * calendar answered −11, not −8.** Three days — the weekends. Had this passed
 * `undefined` for the calendar, the timeline would have SAID eleven beside a
 * chart DRAWING eight, and no test could have caught it: a canvas and a sentence
 * share no assertion. That is why `progressCalendar.ts` exists as one module with
 * two callers, and the number is measured rather than argued.
 *
 * ⚠ Every keystroke was proved to ARRIVE before any output was read. A dead
 * chord and an undelivered event are the same observation, and this repo has
 * paid for that confusion four times in one day.
 *
 * ✅ **`describeSelection` driven the same day, and the pair behaved as pinned.**
 * On a bare row: short *"Excavate, 2026-01-05 to 2026-01-09, 1 successor"*, chord
 * *"…no predecessors, 1 successor, progress not measured, not baselined"*. On a
 * row loud in all four subjects the two were **IDENTICAL** — the property the
 * tests assert, observed in the product rather than only in a unit.
 */

/** Signed working days: NEGATIVE is behind the data date, POSITIVE is ahead. */
export type DeviationDays = number;

export interface SpokenSelection {
  /** The row's display name, already resolved. Never empty — callers pass "(unnamed)". */
  name: string;
  /**
   * The dates the ENGINE derived, or `null` for a row it could not schedule.
   *
   * ⚠ Derived, never read from cells. A row the engine could not place says so
   * rather than reading an empty range — the original reason this surface
   * announced anything at all.
   */
  dates: { start: string; finish: string } | null;
  /** How many rows this one waits on. */
  predecessors: number;
  /** How many rows wait on this one. */
  successors: number;
  /**
   * The row's progress-line deviation, or `null` when there is nothing to say —
   * no data date, or a summary, which §4.7 excludes because its percentage is a
   * rollup of children that each already have a point.
   */
  progressDeviationDays: DeviationDays | null;
  /**
   * Finish variance against the primary baseline, or `null` when this row is not
   * in one. ⚠ FINISH, not start: a task that slipped its start and recovered is
   * not late, and the timeline's own bar colouring makes the same choice.
   */
  baselineFinishDays: number | null;
  /**
   * WHAT `baselineFinishDays` is measured against, as the thin bars under the row are drawn from —
   * absent for the baseline, `scenario “Fast track”` while Compare scenarios has one on the Gantt.
   *
   * ⚠⚠ **The 0.6.5 accessibility re-walk found the timeline SAYING the baseline while the canvas
   * DREW a scenario.** Show on the Gantt replaces the baseline's thin bars with the scenario's, and
   * this sentence went on reading "4 days late against baseline" — a number for bars that were no
   * longer on screen, about a comparison the person had not asked for. Same rule as the calendar
   * above: what the surface says and what it draws come from one source.
   */
  comparedTo?: string;
  /**
   * The repeat pattern in words (`describePattern`) for a recurring task's own row, else absent.
   *
   * ⚠ The canvas draws a recurring task as a hairline with a mark on each occurrence, not as a bar
   * (0.6.5), and nothing said so: a reader heard a long span and could not tell a weekly meeting
   * from a ten-week activity. Stated, not rationed — like the links, it is what the row IS, and
   * only a recurring row ever says it.
   */
  repeats?: string | null;
  /**
   * Present ONLY while a levelling proposal is being reviewed (0.6.6) — its ghost bars are then what
   * the Gantt draws under the rows (`comparisonBars`), so the sentence speaks of the move instead of
   * a variance: how many days later the proposal would finish this row, `null` (or 0) when it leaves
   * the row where it is. ⚠ Read as a variance it would say "5 days early against the levelling
   * proposal" about a row the proposal delays — true arithmetic, backwards meaning.
   */
  levellingFinishDays?: number | null;
}

/** `1 day` / `2 days`, and the same for any other unit. */
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** What the variance is against: "baseline" unless `comparedTo` says otherwise. */
const against = (s: SpokenSelection) => s.comparedTo ?? "baseline";

/** The repeat clause, or nothing — "repeats weekly on Monday, from …". */
const repeatClause = (s: SpokenSelection): string[] =>
  s.repeats ? [`repeats ${s.repeats.charAt(0).toLowerCase()}${s.repeats.slice(1)}`] : [];

/**
 * The sentence, as a screen reader will read it.
 *
 * ⚠ Comma-joined rather than sentence-punctuated: a comma is the pause a reader
 * expects inside one utterance, and full stops make each clause its own sentence
 * with the prosody to match — which sounds like five separate announcements.
 */
export function speakSelection(s: SpokenSelection): string {
  const parts: string[] = [
    s.dates ? `${s.name}, ${s.dates.start} to ${s.dates.finish}` : `${s.name}, not scheduled`,
    ...repeatClause(s),
  ];

  // ⚠ Stated whenever non-zero, on an unscheduled row too: "blocked by two things"
  // is often WHY it could not be scheduled, so it is most worth hearing there.
  if (s.predecessors > 0) parts.push(plural(s.predecessors, "predecessor"));
  if (s.successors > 0) parts.push(plural(s.successors, "successor"));

  /**
   * ⚠⚠ **ZERO IS SILENCE, NOT "on plan".** `progressLine` returns the data date
   * itself for a row with nothing to say, so a deviation of 0 is the ordinary
   * case on a healthy programme and announcing it would put five words on every
   * row to report that nothing happened.
   */
  if (s.progressDeviationDays !== null && s.progressDeviationDays !== 0) {
    const d = s.progressDeviationDays;
    parts.push(`${plural(Math.abs(d), "day")} ${d < 0 ? "behind" : "ahead of"} the data date`);
  }

  if (s.levellingFinishDays !== undefined) {
    // Silent when the proposal leaves the row be — zero is silence here, as everywhere above.
    if (s.levellingFinishDays) parts.push(levellingClause(s.levellingFinishDays));
  } else if (s.baselineFinishDays !== null && s.baselineFinishDays !== 0) {
    const d = s.baselineFinishDays;
    parts.push(`${plural(Math.abs(d), "day")} ${d > 0 ? "late" : "early"} against ${against(s)}`);
  }

  return parts.join(", ");
}

/** "levelling would finish it 5 days later" — the move, said as the move. */
function levellingClause(days: number): string {
  return `levelling would finish it ${plural(Math.abs(days), "day")} ${days > 0 ? "later" : "earlier"}`;
}

/**
 * The FULL description — `Alt`+`Shift`+`D`, ruled 2026-08-28.
 *
 * ⚠⚠ **THIS EXISTS TO RESOLVE THE SILENCES ABOVE, AND THAT IS ITS WHOLE
 * DEFINITION.** `speakSelection` rations by staying quiet, and quiet is
 * ambiguous: a row saying nothing about its baseline is either ON PLAN or NOT
 * BASELINED, and a listener cannot tell which. **Every clause `speakSelection`
 * omits, this one states** — including the zeroes, including the absences.
 * `selectionSpeech.test.ts` asserts exactly that correspondence field by field,
 * so the two can never drift into being two different descriptions of a row.
 *
 * ⚠ Same input, one function apart. The alternative — a second gatherer in the
 * component — is how a stored form and its reader stop agreeing, and this
 * module's whole argument is that what a surface SAYS is behaviour.
 *
 * ⚠ **`progressDeviationDays: null` reads as "progress not measured"** rather
 * than naming a cause, because two different absences produce it: no data date
 * on the project, and a summary row, which §4.7 excludes deliberately. Naming
 * one of them would be wrong half the time. **The baseline pair IS
 * distinguished** — `null` is *not baselined*, `0` is *on plan* — and that is the
 * ambiguity the ruling actually flagged.
 */
export function describeSelection(s: SpokenSelection): string {
  const parts: string[] = [
    s.dates ? `${s.name}, ${s.dates.start} to ${s.dates.finish}` : `${s.name}, not scheduled`,
    ...repeatClause(s),
  ];

  // ⚠ Zero is SPOKEN here. "no predecessors" is the answer to a question the
  // short form cannot be asked, and answering it is the point of the chord.
  parts.push(s.predecessors > 0 ? plural(s.predecessors, "predecessor") : "no predecessors");
  parts.push(s.successors > 0 ? plural(s.successors, "successor") : "no successors");

  if (s.progressDeviationDays === null) parts.push("progress not measured");
  else if (s.progressDeviationDays === 0) parts.push("on plan against the data date");
  else {
    const d = s.progressDeviationDays;
    parts.push(`${plural(Math.abs(d), "day")} ${d < 0 ? "behind" : "ahead of"} the data date`);
  }

  // 0.6.6 — a levelling proposal on the Gantt: the move, stated even when there is none.
  if (s.levellingFinishDays !== undefined) {
    parts.push(s.levellingFinishDays ? levellingClause(s.levellingFinishDays) : "levelling leaves it where it is");
    return parts.join(", ");
  }
  // ⚠ Against a scenario, absent is "not in" it — a task the scenario does not have — not "not baselined".
  if (s.baselineFinishDays === null) parts.push(s.comparedTo ? `not in ${s.comparedTo}` : "not baselined");
  else if (s.baselineFinishDays === 0) parts.push(`on plan against ${against(s)}`);
  else {
    const d = s.baselineFinishDays;
    parts.push(`${plural(Math.abs(d), "day")} ${d > 0 ? "late" : "early"} against ${against(s)}`);
  }

  return parts.join(", ");
}
