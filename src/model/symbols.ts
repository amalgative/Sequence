/**
 * §2.1's SYMBOL column — "Icon sets — RYG traffic light, RYGB, stars, effort bars,
 * flags, priority arrows".
 *
 * ⚠⚠ **No vocabulary existed until 2026-10-02.** `column.ts` named a "symbol set"
 * in the comment on `options` and nothing ever stored or read one, so a symbol
 * cell was a TEXT box: it accepted "banana", rendered "banana", and the board
 * grouped by it. The six sets below are §2.1's list, in its order.
 *
 * ⚠ **The stored value is the symbol's NAME — "Red", "High", "3 stars" — never
 * its glyph.** A name survives every surface that draws text: CSV and XLSX
 * exports, a formula reading the cell, a report, a board lane, a filter typed by
 * hand. A glyph would be ambiguous (the traffic light is one dot in three
 * colours) and would read as noise to a screen reader. The glyph is DRAWN from
 * the name, by `symbolFor`, wherever a symbol is shown.
 *
 * ⚠ **One set per column**, chosen when the column is added and kept in
 * `options.symbolSet`. A column with none — every symbol column written before
 * this file existed, and one converted from another type — reads as the traffic
 * light, the first set on §2.1's list.
 *
 * ⚠ No imports, on `dropdownValues.ts`'s reasoning: this is vocabulary, and the
 * readers (`coerce`, `valuesFor`, the grid, the picker, the conductor) all reach
 * for it, so it must not reach for any of them.
 */

/** One symbol: what is stored, what is drawn, and in what colour. */
export interface SymbolDef {
  /** The stored value, and what a person types. */
  readonly name: string;
  readonly glyph: string;
  /** A CSS colour. Fixed rather than themed — red means red in every theme. */
  readonly color: string;
}

export interface SymbolSet {
  /** How the set is named where somebody chooses one. */
  readonly label: string;
  readonly symbols: readonly SymbolDef[];
}

const RED = "#e5484d";
const YELLOW = "#d9a400";
const GREEN = "#30a46c";
const BLUE = "#3e7bfa";
const DIM = "#8a8f98";

const dot = (name: string, color: string): SymbolDef => ({ name, glyph: "●", color });

/** §2.1's six sets, in §2.1's order. */
export const SYMBOL_SETS = {
  ryg: {
    label: "Traffic light — red, yellow, green",
    symbols: [dot("Red", RED), dot("Yellow", YELLOW), dot("Green", GREEN)],
  },
  rygb: {
    label: "Traffic light and blue — red, yellow, green, blue",
    symbols: [dot("Red", RED), dot("Yellow", YELLOW), dot("Green", GREEN), dot("Blue", BLUE)],
  },
  stars: {
    label: "Stars — one to five",
    symbols: [1, 2, 3, 4, 5].map((n) => ({
      name: n === 1 ? "1 star" : `${n} stars`,
      glyph: "★".repeat(n) + "☆".repeat(5 - n),
      color: YELLOW,
    })),
  },
  effort: {
    label: "Effort bars — empty to full",
    symbols: (["Empty", "Quarter", "Half", "Three quarters", "Full"] as const).map((name, n) => ({
      name,
      glyph: "▰".repeat(n) + "▱".repeat(4 - n),
      color: BLUE,
    })),
  },
  flags: {
    label: "Flags — flagged or not",
    symbols: [
      { name: "Flagged", glyph: "⚑", color: RED },
      { name: "Not flagged", glyph: "⚐", color: DIM },
    ],
  },
  priority: {
    label: "Priority arrows — high, medium, low",
    symbols: [
      { name: "High", glyph: "↑", color: RED },
      { name: "Medium", glyph: "→", color: YELLOW },
      { name: "Low", glyph: "↓", color: BLUE },
    ],
  },
} as const satisfies Record<string, SymbolSet>;

export type SymbolSetId = keyof typeof SYMBOL_SETS;

/** The ids, in §2.1's order — for a zod enum and for a chooser. */
export const SYMBOL_SET_IDS = Object.keys(SYMBOL_SETS) as [SymbolSetId, ...SymbolSetId[]];

/** What a symbol column with no `options.symbolSet` uses — the first set on §2.1's list. */
export const DEFAULT_SYMBOL_SET: SymbolSetId = "ryg";

export function isSymbolSetId(v: unknown): v is SymbolSetId {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(SYMBOL_SETS, v);
}

/**
 * The set a column draws from.
 *
 * ⚠ An unknown id falls back to the default rather than to nothing. A file from a
 * later version may name a set this one does not have; offering no symbols at all
 * would make every cell in the column refuse every value.
 */
export function symbolSetOf(column: { options?: Record<string, unknown> }): SymbolSet {
  const id = column.options?.symbolSet;
  return SYMBOL_SETS[isSymbolSetId(id) ? id : DEFAULT_SYMBOL_SET];
}

/** The symbol a stored value names in this column, or `null` when it names none. */
export function symbolFor(
  column: { options?: Record<string, unknown> },
  value: unknown,
): SymbolDef | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return symbolSetOf(column).symbols.find((s) => s.name.toLowerCase() === v) ?? null;
}

export type SymbolMatch =
  | { ok: true; value: string | null; note?: string }
  | { ok: false; reason: string };

/**
 * Read typed text as one of the column's symbols.
 *
 * Accepted, in order: the NAME, any case; the GLYPH, when only one symbol in the
 * set draws it; a PREFIX that only one name starts with — so "g" is Green and
 * "3" is 3 stars, which is what makes the palette quick from the keyboard.
 *
 * ⚠⚠ **Anything else is REFUSED, whatever the column's validation says.** A
 * dropdown's list SUGGESTS until `restrictToListValues` makes it refuse, because a
 * dropdown's author may want free values. A symbol column has no such reading: a
 * value outside the set draws nothing, so storing it would be a cell that looks
 * empty and is not. §2.2 rejects at commit with an inline message, and so does
 * this. ⚠ Values ALREADY stored are never rewritten (§2.2's "flagged, never
 * silently rewritten") — this runs only on a commit.
 */
export function matchSymbol(
  raw: string,
  column: { options?: Record<string, unknown> },
): SymbolMatch {
  return matchSymbolIn(raw, symbolSetOf(column).symbols);
}

/**
 * `matchSymbol` against any list of symbols.
 *
 * ⚠ Separate so the AMBIGUOUS case can be tested: none of §2.1's six sets has two
 * names sharing a first letter today, so "refused when two names share the
 * prefix" would be a rule no shipped set exercises — and a rule nothing exercises
 * is one a later set breaks silently.
 */
export function matchSymbolIn(raw: string, set: readonly SymbolDef[]): SymbolMatch {
  const s = raw.trim();
  if (s === "") return { ok: true, value: null };
  const lower = s.toLowerCase();

  const named = set.find((d) => d.name.toLowerCase() === lower);
  if (named) return { ok: true, value: named.name, note: named.name === s ? undefined : `matched "${named.name}"` };

  const drawn = set.filter((d) => d.glyph === s);
  if (drawn.length === 1) return { ok: true, value: drawn[0].name, note: `matched "${drawn[0].name}"` };

  const started = set.filter((d) => d.name.toLowerCase().startsWith(lower));
  if (started.length === 1) return { ok: true, value: started[0].name, note: `matched "${started[0].name}"` };

  return { ok: false, reason: `"${raw}" is not one of: ${set.map((d) => d.name).join(", ")}` };
}
