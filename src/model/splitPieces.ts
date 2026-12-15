/**
 * A SPLIT task's bar as PIECES — the one geometry rule the screen Gantt and the plotter share
 * (§4.2's pause and resume; the page learned it 2026-10-19).
 *
 * A task whose work stops and restarts is drawn as its pieces, with a thin SOLID line through each
 * gap at the bar's mid-height joining them, so it still reads as one activity. The screen
 * (`render/gantt/splitBar.ts`) and the page (`output/plot.ts`) each map a day span to x in their own
 * units, so this takes that mapping as an argument and owns everything after it: which segments
 * become pieces, where the gaps are, and where the joining line runs.
 *
 * ⚠⚠ **The printed Gantt drew a split task as ONE WHOLE BAR until this was shared.** It never read
 * the segments, so the page showed work running straight through every pause the screen showed.
 *
 * ⚠ The joining line is SOLID, never dotted: §6.2 reserves dash on the Gantt for a dependency whose
 * other end you cannot see, and a dotted joint would read as a hidden link.
 *
 * Pure, and in `model/` because both `render/` and `output/` may import it and neither may import
 * the other's — no engine types: a segment is anything with an optional `splitIndex`.
 */

/** One piece of a split bar, in the caller's units, with the pause before it (none on the first). */
export interface PieceRect {
  x: number;
  width: number;
  splitIndex?: number;
}

/** A gap between two pieces — where the joining line is drawn. */
export interface GapRect {
  x: number;
  width: number;
  splitIndex: number;
}

/**
 * The pieces of a split task's bar, or null when its work is not interrupted (draw it whole).
 * `span` maps one segment to its x and width — the caller's own day-to-x rule.
 */
export function splitPieces<S extends { splitIndex?: number }>(
  segments: readonly S[] | undefined,
  span: (s: S) => { x: number; width: number },
): PieceRect[] | null {
  if (!segments || segments.length < 2) return null;
  return segments.map((s) => {
    const { x, width } = span(s);
    return { x, width, ...(s.splitIndex !== undefined ? { splitIndex: s.splitIndex } : {}) };
  });
}

/** The gaps between pieces — where the joining line runs, and where *Remove split* is offered. */
export function splitGaps(pieces: readonly PieceRect[]): GapRect[] {
  const out: GapRect[] = [];
  for (let i = 1; i < pieces.length; i++) {
    const prev = pieces[i - 1]!;
    const here = pieces[i]!;
    const x = prev.x + prev.width;
    out.push({ x, width: Math.max(0, here.x - x), splitIndex: here.splitIndex! });
  }
  return out;
}

/** Where the joining line runs: through the middle of the bar. */
export function splitJoinY(barTop: number, barHeight: number): number {
  return barTop + barHeight / 2;
}
