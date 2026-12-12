/**
 * §7.3's **optional date sub-range** on an assignment — the pure half.
 *
 * > §7.3: *"each assignment carrying its own units, rate selection, and optional
 * > date sub-range"*.
 *
 * ⚠ `from`/`to` have been on `AssignmentSchema` since §7.3 landed and were
 * always `null`, because nothing could author them. `ResourcesPanel` said so on
 * screen: "assignment date sub-ranges are in the model with no editor yet."
 *
 * ## ⚠⚠ Authoring these exposed a live overcharge in `engine/cost.ts`
 *
 * Every assignment was costed over the ROW's working days whatever its
 * sub-range said, so a resource on two days of a ten-day task was charged for
 * ten. That was invisible while `from`/`to` were always null and became real the
 * moment this editor existed. Fixed in the same commit — see `rowCosts` — and
 * it is the same shape as the weekend defect that file already records.
 *
 * ⚠ **`allocation.ts` was already correct**: `spanOf` has honoured the
 * sub-range since it was written, so the over-allocation list and levelling
 * never had this bug. One consumer read the field and the other assumed it away,
 * which is why authoring a "purely additive" field is worth an audit first.
 */

/** What the two date boxes hold, as typed. */
export interface SubRangeDraft {
  from: string;
  to: string;
}

export type SubRangeParse =
  | { ok: true; from: string | null; to: string | null }
  | { ok: false; reason: string };

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * ⚠ Blank is `null`, meaning "the whole row" — §7.3's own default and the common
 * case. It is not "today" and not the row's start: storing the row's dates would
 * freeze them, so an assignment would stop following a row whose dates moved.
 */
export function parseSubRange(draft: SubRangeDraft): SubRangeParse {
  const from = draft.from.trim();
  const to = draft.to.trim();

  if (from !== "" && !ISO.test(from)) return { ok: false, reason: "From must be YYYY-MM-DD." };
  if (to !== "" && !ISO.test(to)) return { ok: false, reason: "To must be YYYY-MM-DD." };

  // ⚠ ISO dates compare correctly as strings, which is why the format is checked
  // first rather than being a nicety.
  if (from !== "" && to !== "" && to < from) {
    return { ok: false, reason: "The sub-range ends before it starts." };
  }

  return { ok: true, from: from === "" ? null : from, to: to === "" ? null : to };
}

/**
 * A warning to show beside a stored sub-range, or `null`.
 *
 * ⚠⚠ **A warning, never a refusal.** A sub-range outside the row's dates is not
 * corrupt: rows move, and §7.3 nowhere forbids it. `spanOf` clamps to the row
 * and `rowCosts` charges nothing when the two do not meet, so the data is
 * handled correctly — what is missing is the reader knowing. Refusing the edit
 * would instead make an assignment un-authorable whenever a row happens to be
 * scheduled elsewhere that week.
 */
export function subRangeWarning(
  range: { from: string | null; to: string | null },
  row: { start: string | null; finish: string | null },
): string | null {
  if (!range.from && !range.to) return null;
  if (!row.start || !row.finish) return null;

  const from = range.from ?? row.start;
  const to = range.to ?? row.finish;

  if (to < row.start || from > row.finish) {
    return "This sub-range falls entirely outside the row's dates, so it carries no load and no cost.";
  }
  if (from < row.start || to > row.finish) {
    return "Part of this sub-range falls outside the row's dates and is ignored — load and cost are clamped to the row.";
  }
  return null;
}

/** "2026-03-02 → 2026-03-06", "from 2026-03-04", "the whole row". */
export function describeSubRange(range: { from: string | null; to: string | null }): string {
  if (range.from && range.to) return `${range.from} → ${range.to}`;
  if (range.from) return `from ${range.from}`;
  if (range.to) return `until ${range.to}`;
  return "the whole row";
}
