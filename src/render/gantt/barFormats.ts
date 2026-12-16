/**
 * The Gantt's §3.5 bar formats — resolved only where a frame needs them, and kept across changes.
 *
 * Until 2026-10-07 the Gantt resolved EVERY row's full format (`resolveFormat`, every rule, every
 * property) on the first frame after any change, because the label-edge pass asked each row for its
 * `barLabel` and the draw asked each row for its `barHeight`. ~14 ms at 10,000 rows, for formats
 * whose bar properties were mostly empty and whose cell properties the Gantt never reads. Now:
 *
 *   - the rule list is COMPILED once per change of the rules (or of a condition column's type):
 *     the enabled rules that set a bar property, cut to their bar properties. A rule that sets only
 *     text colour cannot change a bar, and conditions are pure reads, so skipping it changes nothing;
 *   - `labelOf` / `heightOf` — the two properties every row is asked for — go through
 *     `rowPropertyResolver`: only the rules that set THAT property are evaluated, and when none does
 *     the answer is the row's override and nothing is read;
 *   - `formatOf` — the full bar format — is asked only for the rows the draw PAINTS (the visible
 *     ones), and memoised per row on everything it is a function of: the compiled rules, the row's
 *     override (by identity — overrides are replaced, never mutated), and the values the compiled
 *     conditions read for that row. So a one-cell edit re-resolves the row whose read values moved,
 *     not 10,000.
 *
 * ⚠⚠ Keyed on the VALUES READ, not on the row's cells. A rule can read a DERIVED column — §3.5's own
 * example is `Total Float < 5d AND Critical = false` — and a duration edit moves the float of rows
 * whose cells did not change. A key of "row cells version" would keep those rows' old colour.
 *
 * ⚠ The answer is the BAR properties of `resolveFormat(rules, rowId, read, undefined, override)` —
 * all the Gantt reads. `barFormats.test.ts` holds it to that, row for row, on the 10,000-row
 * programme and the worked example, with bar rules, overrides and split rows; and counts the work.
 */

import {
  FORMAT_PROPERTIES,
  isBarProperty,
  resolveFormat,
  rowPropertyResolver,
  ruleAppliesToView,
  type FormatRule,
  type RowFormat,
  type ValueReader,
} from "../../model/formatting";

/** The properties a bar has — the only ones the Gantt reads from a format. */
export const BAR_PROPERTIES = FORMAT_PROPERTIES.filter(isBarProperty);

const EMPTY: RowFormat = Object.freeze({}) as RowFormat;

type Overrides = Readonly<Record<string, RowFormat | undefined>>;

/** The rule list, compiled for bars. One per change of `rules` or of a condition column's type. */
interface Compiled {
  rules: readonly FormatRule[];
  activeViewId: string | null;
  todayIso: string | undefined;
  /** Enabled rules that set a bar property, each cut to its bar properties — in list order. */
  barRules: FormatRule[];
  /** Every column a bar rule's condition reads — a row's memo key is its values here. */
  columns: string[];
  /** Each column's type as `compare` reads a threshold — a percent threshold depends on it. */
  types: (string | undefined)[];
}

/** One row's memo, in the map of the compiled list it was resolved under. */
interface Entry {
  override: RowFormat | undefined;
  values: unknown[];
  format: RowFormat;
  /** The frame that last checked this entry — a second ask in the same frame reads nothing. */
  frame: BarFormatFrame;
}

/** One change's view of the bar formats: what the label pass and the draw ask. */
export interface BarFormatFrame {
  /** The row's full bar format. Memoised across frames on (compiled rules, override, values read). */
  formatOf: (rowId: string) => RowFormat;
  /** `formatOf(rowId).barLabel`, evaluating only the rules that set a label. */
  labelOf: (rowId: string) => string | undefined;
  /** `formatOf(rowId).barHeight`, evaluating only the rules that set a height. */
  heightOf: (rowId: string) => number | undefined;
}

function barOnly(format: RowFormat): RowFormat | null {
  let out: RowFormat | null = null;
  for (const p of BAR_PROPERTIES) {
    if (format[p] === undefined) continue;
    (out ??= {} as RowFormat);
    (out as Record<string, unknown>)[p] = format[p];
  }
  return out;
}

function compile(rules: readonly FormatRule[], read: ValueReader, activeViewId: string | null = null): Compiled {
  const barRules: FormatRule[] = [];
  const columns: string[] = [];
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (!ruleAppliesToView(rule, activeViewId)) continue;
    const format = barOnly(rule.format);
    if (!format) continue;
    barRules.push({ ...rule, format });
    for (const c of rule.condition.conditions) if (!columns.includes(c.columnId)) columns.push(c.columnId);
  }
  return { rules, activeViewId, todayIso: read.todayIso, barRules, columns, types: columns.map((c) => read.typeOf?.(c)) };
}

/**
 * Held for the Gantt's lifetime (a ref); `frame` once per change of the rules, overrides or reader.
 *
 * ⚠ A frame always answers for ITS OWN rules, overrides and reader, even after a newer frame exists.
 * The RULES key is the map itself: each compile starts a new one and a frame keeps the map of its
 * own compile, so a stale closure answers from its rules' entries. The override and the values read
 * are checked per entry, against the asking frame's — a stale frame can cost a re-resolve, never
 * hand back another frame's answer.
 */
export class BarFormatMemo {
  private compiled: Compiled | null = null;
  private entries = new Map<string, Entry>();
  /** WORK counters — `resolveFormat` calls made, and values read to check a memo key. */
  resolved = 0;
  keyReads = 0;

  frame(
    rules: readonly FormatRule[],
    overrides: Overrides,
    read: ValueReader,
    activeViewId: string | null = null,
  ): BarFormatFrame {
    let compiled = this.compiled;
    if (
      !compiled ||
      compiled.rules !== rules ||
      compiled.activeViewId !== activeViewId ||
      compiled.todayIso !== read.todayIso ||
      compiled.columns.some((c, i) => read.typeOf?.(c) !== compiled!.types[i])
    ) {
      compiled = this.compiled = compile(rules, read, activeViewId);
      // ⚠ The rules key: a new compile, a new map. Never cleared in place — an older frame keeps its own.
      this.entries = new Map();
    }
    const c = compiled;
    const entries = this.entries;

    const frame: BarFormatFrame = {
      formatOf: (rowId) => {
        const override = overrides[rowId];
        if (c.barRules.length === 0 && override === undefined) return EMPTY;
        const hit = entries.get(rowId);
        if (hit && hit.frame === frame) return hit.format;
        const values = new Array<unknown>(c.columns.length);
        for (let i = 0; i < c.columns.length; i++) values[i] = read(rowId, c.columns[i]!);
        this.keyReads += c.columns.length;
        if (hit && hit.override === override && sameValues(hit.values, values)) {
          hit.frame = frame;
          return hit.format;
        }
        this.resolved++;
        const format = resolveFormat(
          c.barRules as FormatRule[],
          rowId,
          read,
          undefined,
          override && (barOnly(override) ?? undefined),
          c.activeViewId,
        ).format;
        entries.set(rowId, { override, values, format, frame });
        return format;
      },
      labelOf: property(c, overrides, read, "barLabel"),
      heightOf: property(c, overrides, read, "barHeight"),
    };
    return frame;
  }
}

function sameValues(a: unknown[], b: unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

/**
 * One bar property for every row, as cheaply as the rules allow: the row's override when no rule
 * sets it (no read at all); otherwise `rowPropertyResolver` over the compiled rules, kept for this frame (the draw
 * asks every row on every scroll frame).
 */
function property<P extends "barLabel" | "barHeight">(
  c: Compiled,
  overrides: Overrides,
  read: ValueReader,
  prop: P,
): (rowId: string) => RowFormat[P] | undefined {
  const resolve = rowPropertyResolver(c.barRules, overrides, read, prop, c.activeViewId);
  // No rule sets it: the answer is the row's override — a Map lookup, or a constant when none does.
  if (!c.barRules.some((r) => r.format[prop] !== undefined)) return resolve;
  const kept = new Map<string, RowFormat[P] | undefined>();
  return (rowId) => {
    if (kept.has(rowId)) return kept.get(rowId);
    const value = resolve(rowId);
    kept.set(rowId, value);
    return value;
  };
}
