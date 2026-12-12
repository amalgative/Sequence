/**
 * Find and replace — the TEXT half: what a search for "formwork" matches inside one cell's text, and
 * what that text reads after the replacement.
 *
 * ⚠ Pure string work, and in `model/` because both doors need it: the dialog counts and highlights
 * with it on every keystroke, and `edit.replace` (the conductor's door, `conductor/findReplace.ts`)
 * writes with it. Which CELLS are searched, and what a replaced value must survive before it is
 * written (the column's type, its validation, a locked row), is the conductor half — it needs the
 * store and the engine, which this layer may not reach.
 *
 * ## The three options
 *
 * - **Match case** off (the default) folds case, so "Formwork" matches "formwork".
 * - **Whole word** keeps only a match with no letter, digit or underscore immediately before or after
 *   it — "form" does not match inside "formwork". ⚠ Checked on the neighbours rather than with `\b`,
 *   so it means the same thing for a literal that begins or ends in punctuation ("-x"), where `\b`
 *   would demand a word character on the far side of the boundary.
 * - **Regular expression** reads the find text as a JavaScript pattern, and the replacement may use
 *   `$1`, `$<name>`, `$&` and `$$`. ⚠ Off, the replacement is LITERAL — a "$" typed into "Replace
 *   with" is a dollar sign, not a group reference somebody did not mean.
 *
 * ⚠ A match of no characters (`a*`, `^`) is skipped, never replaced: "replace the empty string
 * between every letter" is a pattern bug, and treating it as one match per position would rewrite
 * every cell in scope.
 */

export interface FindSpec {
  find: string;
  matchCase?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
}

export type CompiledFind =
  | { ok: true; re: RegExp; wholeWord: boolean; regex: boolean }
  | { ok: false; error: string };

/** A literal, escaped so every character means itself inside a pattern. */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Turn what was typed into a pattern, or say in plain words why it cannot be one.
 *
 * ⚠ The engine's own message for a bad pattern is kept — it is the most specific thing available —
 * with its "Invalid regular expression: /…/:" preamble removed, because that repeats the pattern the
 * person is looking at.
 */
export function compileFind(spec: FindSpec): CompiledFind {
  if (spec.find === "") return { ok: false, error: "Type something to find." };
  const source = spec.regex ? spec.find : escapeRegExp(spec.find);
  const flags = spec.matchCase ? "g" : "gi";
  try {
    return { ok: true, re: new RegExp(source, flags), wholeWord: !!spec.wholeWord, regex: !!spec.regex };
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    const why = raw.replace(/^Invalid regular expression:\s*\/.*\/[a-z]*:\s*/i, "").trim();
    return { ok: false, error: `That regular expression is not valid: ${why || raw}.` };
  }
}

const WORD = /[\p{L}\p{N}_]/u;

/** Is the match at [start, end) a whole word — no word character touching either side? */
export function isWholeWord(text: string, start: number, end: number): boolean {
  const before = start > 0 ? text[start - 1] : "";
  const after = end < text.length ? text[end] : "";
  return !(before && WORD.test(before)) && !(after && WORD.test(after));
}

/** Every match in `text`, left to right, never overlapping, never empty. */
export function matchesIn(text: string, find: Extract<CompiledFind, { ok: true }>): RegExpExecArray[] {
  const re = new RegExp(find.re.source, find.re.flags);
  const out: RegExpExecArray[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex = m.index + 1;
      continue;
    }
    if (find.wholeWord && !isWholeWord(text, m.index, m.index + m[0].length)) {
      // ⚠ One character on, not past the whole candidate — "aa" in "aaa aa" must still find the second.
      re.lastIndex = m.index + 1;
      continue;
    }
    out.push(m);
  }
  return out;
}

/**
 * A regular-expression replacement for one match: `$$`, `$&`, `$<name>`, `$1`…`$99`.
 *
 * ⚠ Two digits are read as a group number only when that group EXISTS, else one digit and a literal
 * — what `String.prototype.replace` does, so a pattern copied from elsewhere behaves the same here.
 */
export function expandReplacement(replacement: string, m: RegExpExecArray): string {
  return replacement.replace(/\$(\$|&|<([^>]*)>|(\d)(\d)?)/g, (token, kind: string, name?: string, d1?: string, d2?: string) => {
    if (kind === "$") return "$";
    if (kind === "&") return m[0];
    if (name !== undefined) return m.groups?.[name] ?? "";
    if (d1 !== undefined) {
      const two = d2 !== undefined ? Number(d1 + d2) : NaN;
      if (!Number.isNaN(two) && two > 0 && two < m.length) return m[two] ?? "";
      const one = Number(d1);
      if (one > 0 && one < m.length) return (m[one] ?? "") + (d2 ?? "");
    }
    return token;
  });
}

/** `text` with every match replaced, and how many there were. */
export function replaceIn(
  text: string,
  find: Extract<CompiledFind, { ok: true }>,
  replacement: string,
): { text: string; count: number } {
  const ms = matchesIn(text, find);
  if (ms.length === 0) return { text, count: 0 };
  let out = "";
  let at = 0;
  for (const m of ms) {
    out += text.slice(at, m.index) + (find.regex ? expandReplacement(replacement, m) : replacement);
    at = m.index + m[0].length;
  }
  return { text: out + text.slice(at), count: ms.length };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The dialog's live line — "12 matches in 9 rows". */
export function countSentence(c: { matches: number; rows: number; lockedRows?: number }): string {
  if (c.matches === 0) return "No matches";
  const base = `${plural(c.matches, "match", "matches")} in ${plural(c.rows, "row")}`;
  return c.lockedRows ? `${base} (${plural(c.lockedRows, "locked row")}, which will be skipped)` : base;
}

/** What `edit.replace` reports, in the shape the sentence reads. */
export interface ReplaceOutcome {
  matches: number;
  replaced: number;
  replacedRows: number;
  lockedRows: number;
  refused: readonly { column: string; count: number }[];
  formulas: number;
  unchanged: number;
}

/**
 * Replace all's result line — "Replaced 12 in 9 rows; 2 locked rows skipped; 1 value refused by the
 * Duration column."
 *
 * ⚠ Every clause is a count the result CARRIES, and a zero clause is left out rather than said: "0
 * locked rows skipped" on every replace trains a reader to stop reading the clause that matters.
 */
export function replaceSentence(r: ReplaceOutcome): string {
  if (r.matches === 0) return "Nothing matched, so nothing was replaced.";
  const parts = [r.replaced > 0 ? `Replaced ${r.replaced} in ${plural(r.replacedRows, "row")}` : "Replaced nothing"];
  if (r.lockedRows > 0) parts.push(`${plural(r.lockedRows, "locked row")} skipped`);
  for (const x of r.refused) parts.push(`${plural(x.count, "value")} refused by the ${x.column} column`);
  if (r.formulas > 0) parts.push(`${plural(r.formulas, "formula")} left alone`);
  if (r.unchanged > 0) parts.push(`${plural(r.unchanged, "value")} already read that way`);
  return `${parts.join("; ")}.`;
}
