/**
 * §12.6's necking — "a collapsed summary bar may render as a single span, or as
 * a necked bar showing the gaps where no child is active. The second is honest
 * and is the default; the first is prettier and is a setting."
 *
 * ⚠⚠ **Why the honest one is the default.** A collapsed summary drawn as one
 * unbroken span says "this phase runs from March to September". If its children
 * are two three-week bursts either end of that window, the bar is claiming five
 * months of work that nobody is doing — and it is claiming it on the one view
 * where the children are hidden and cannot contradict it. A client reading a
 * collapsed programme has no other source.
 *
 * ⚠ **Pure, and it computes SPANS rather than drawing them**, for
 * `render/gantt/progressLine.ts`'s reason: the Gantt does not neck today, and
 * when it does it must ask this module rather than derive the intervals again.
 * Two derivations would disagree about which weeks a phase is idle, on screen
 * and on paper, which is the failure `output/` exists to prevent.
 */

/** A closed interval of day indices. `from` and `to` are both inclusive. */
export interface DaySpan {
  from: number;
  to: number;
}

export interface NeckSegment extends DaySpan {
  /** `true` where at least one child is running, `false` across a neck. */
  active: boolean;
}

/**
 * Sorted, non-overlapping spans covering the same days as the input.
 *
 * ⚠ **Spans that merely TOUCH are merged.** Two children where one finishes on
 * the 9th and the next starts on the 10th leave no idle day between them, and a
 * neck drawn there would be a gap in the picture with no gap in the programme —
 * necking's own failure mode, and the reason it is a setting people distrust in
 * other tools.
 */
export function mergeSpans(spans: DaySpan[]): DaySpan[] {
  const sorted = [...spans].filter((s) => s.to >= s.from).sort((a, b) => a.from - b.from);
  const out: DaySpan[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    // `+ 1` is the touching case: [1,5] and [6,9] are one run, not two.
    if (last && s.from <= last.to + 1) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out;
}

/**
 * A summary's span cut into the stretches where children run and the stretches
 * where none does.
 *
 * ⚠ Returns a SINGLE active segment when there is nothing to neck — no children
 * with dates, or children that cover the whole span. The caller then draws what
 * it always drew, so a programme with no idle phases is byte-for-byte what it
 * was before necking existed.
 */
export function neckSegments(
  whole: DaySpan,
  childSpans: DaySpan[],
  /**
   * ⚠⚠ **A gap made ENTIRELY of non-working days is the calendar, not
   * idleness.** Two children either side of a weekend leave a two-day hole that
   * nobody was ever going to work, and necking it says "this phase pauses here"
   * about a Saturday. On a year-long programme that combs every summary at every
   * weekend, and it duplicates the non-working shading already drawn underneath.
   *
   * ⚠ Omit it and every gap necks, which is the literal reading of §12.6 and the
   * right default for a caller with no calendar — the pure core cannot invent one.
   *
   * ⚠ The reader in `engine/allocation.ts` only knows days inside some task's
   * span. That is sufficient here and not by luck: a gap between children always
   * falls inside the PARENT summary's own span, and the parent is a task in the
   * result with its own non-working days listed.
   */
  isWorkingDay?: (day: number) => boolean,
): NeckSegment[] {
  if (whole.to < whole.from) return [];
  const active = mergeSpans(childSpans)
    // Clip to the summary: a child reaching past its parent is a scheduling
    // question, not a drawing one, and the bar is the parent's.
    .map((s) => ({ from: Math.max(s.from, whole.from), to: Math.min(s.to, whole.to) }))
    .filter((s) => s.to >= s.from);

  if (active.length === 0) return [{ ...whole, active: true }];

  const out: NeckSegment[] = [];
  let at = whole.from;
  for (const s of active) {
    if (s.from > at) out.push({ from: at, to: s.from - 1, active: false });
    out.push({ from: s.from, to: s.to, active: true });
    at = s.to + 1;
  }
  if (at <= whole.to) out.push({ from: at, to: whole.to, active: false });
  if (!isWorkingDay) return out;

  // A gap with no working day in it is not a gap. Promote it, then coalesce so
  // the neighbours either side become one run rather than three touching rects.
  const kept = out.map((seg) => {
    if (seg.active) return seg;
    for (let d = seg.from; d <= seg.to; d++) if (isWorkingDay(d)) return seg;
    return { ...seg, active: true };
  });
  const coalesced: NeckSegment[] = [];
  for (const seg of kept) {
    const last = coalesced[coalesced.length - 1];
    if (last && last.active === seg.active) last.to = seg.to;
    else coalesced.push({ ...seg });
  }
  return coalesced;
}

/** Whether a summary has any idle stretch at all — nothing to draw differently if not. */
export function hasNeck(segments: NeckSegment[]): boolean {
  return segments.some((s) => !s.active);
}
