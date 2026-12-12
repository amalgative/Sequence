/**
 * The look-ahead's remembered settings, and the window they open — `spec.md` §5.5.
 *
 * Decided 2026-10-03: the look-ahead was rough; it gets more choices of length in weeks, and can be
 * viewed in the Gantt or the Calendar. The rulings, which this module carries:
 *
 * - **Presets 1, 2, 3, 4, 6, 8 and 12 weeks**, plus a custom length in weeks OR days.
 * - **Remembered with the schedule, saved in the file**: length, where it starts, grouping, and
 *   whether the unstarted predecessors come too. ⚠ On the SHEET (`Sheet.lookAhead`), not in
 *   settings: a look-ahead is a document about THIS job — "the 3-week look-ahead from Monday,
 *   grouped by trade" is what the site team agreed to read — and a second project opened on the
 *   same machine must not inherit it.
 * - **Where the window starts**: the data date (the default — §5.5's "rolling window from the data
 *   date"), today, or next Monday; and it can be stepped a week at a time either way.
 *
 * ⚠⚠ **The step is NOT saved, deliberately.** It is where somebody is looking right now ("what
 * about the week after?"), and a file that reopened two weeks ahead of its own data date would
 * show a window nobody remembers choosing. The header always says what the window is anchored to
 * and how far it has been stepped, so a stepped window can never pass for the plain one.
 *
 * ⚠ Pure: no clock. "Today" is an input (`LookaheadWindowInput.today`), like the data date —
 * the engine's invariant 1, kept here so the same window can be rebuilt in a test or a claim.
 *
 * ⚠ In `model/` rather than `engine/` because the SHEET schema needs the settings schema, and
 * `model` may not reach `engine` at runtime (`architecture.test.ts`). `engine/lookahead.ts`
 * re-exports the presets so the engine's own vocabulary still reads whole.
 */

import { z } from "zod";
import { dayOfWeek, fromDayIndex, toDayIndex, type DateStr } from "./dates";

/** The presets, decided 2026-10-03. Any other length is the labelled custom field. */
export const LOOKAHEAD_PRESETS = [1, 2, 3, 4, 6, 8, 12] as const;

/** The default window — §5.5's first preset, and what the panel always opened on. */
export const DEFAULT_LOOKAHEAD_WEEKS = 3;

export const LOOKAHEAD_UNITS = ["weeks", "days"] as const;
export type LookaheadUnit = (typeof LOOKAHEAD_UNITS)[number];

/** Where a window opens. ⚠ The ORDER is the panel's order, data date first because it is §5.5's. */
export const LOOKAHEAD_STARTS = ["dataDate", "today", "nextMonday"] as const;
export type LookaheadStart = (typeof LOOKAHEAD_STARTS)[number];

/**
 * The main surfaces that can SHOW the look-ahead (decided 2026-10-03: the look-ahead can be viewed in the Gantt
 * or the Calendar). ⚠ A deliberate subset of the view types: the Board groups by a column and would say
 * nothing about a window, and the grid is not separate — it follows the Gantt.
 */
export const LOOKAHEAD_TARGETS = ["gantt", "calendar"] as const;
export type LookaheadTarget = (typeof LOOKAHEAD_TARGETS)[number];

/** How each start reads in a control and in the header. */
export const LOOKAHEAD_START_LABELS: Readonly<Record<LookaheadStart, string>> = {
  dataDate: "The data date",
  today: "Today",
  nextMonday: "Next Monday",
};

/**
 * The longest window, in days. A year: past that a "look-ahead" is the programme, and the panel
 * would be listing every row while calling it next week's work.
 */
export const LOOKAHEAD_MAX_DAYS = 366;

/** The page sizes the wall print offers — large format first, because that is what it is for. */
export const LOOKAHEAD_PRINT_SIZES = ["a1", "a0", "a2", "a3", "arch-d", "arch-e", "ansi-d"] as const;
export type LookaheadPrintSize = (typeof LOOKAHEAD_PRINT_SIZES)[number];

/**
 * What a schedule remembers about its look-ahead.
 *
 * ⚠ `.strict()` like every schema in the file, and every field DEFAULTED, so a file written
 * before this existed opens on exactly the window the panel used to open on (3 weeks from the
 * data date, ungrouped, predecessors on). See `io/amsq.ts` on why adding the key is covered by
 * schema 8 rather than a bump of its own.
 */
export const LookaheadSettingsSchema = z
  .object({
    /** How long the window is, in `unit`s. */
    length: z.number().int().min(1).max(LOOKAHEAD_MAX_DAYS).default(DEFAULT_LOOKAHEAD_WEEKS),
    unit: z.enum(LOOKAHEAD_UNITS).default("weeks"),
    start: z.enum(LOOKAHEAD_STARTS).default("dataDate"),
    /** Column id to group by, or null for one list. A column since deleted reads as ungrouped. */
    groupBy: z.string().nullable().default(null),
    /** §5.5's second clause. Off makes it a date filter, and the panel says so. */
    includePredecessors: z.boolean().default(true),
    /** The wall print's page size. */
    printSize: z.enum(LOOKAHEAD_PRINT_SIZES).default("a1"),
  })
  .strict();

export type LookaheadSettings = z.infer<typeof LookaheadSettingsSchema>;

/** A fresh schedule's settings — the schema's defaults, in one place. */
export function defaultLookaheadSettings(): LookaheadSettings {
  return LookaheadSettingsSchema.parse({});
}

/** How many calendar days a window of this length covers. Clamped to 1..{@link LOOKAHEAD_MAX_DAYS}. */
export function windowDays(s: Pick<LookaheadSettings, "length" | "unit">): number {
  const raw = s.unit === "weeks" ? s.length * 7 : s.length;
  if (!Number.isFinite(raw)) return DEFAULT_LOOKAHEAD_WEEKS * 7;
  return Math.max(1, Math.min(LOOKAHEAD_MAX_DAYS, Math.round(raw)));
}

/**
 * A length a person typed, refused rather than coerced when it is not one.
 *
 * ⚠ `Number("")` is 0 and a zero-length look-ahead is an empty page, not a choice — the old panel's
 * own rule, kept. Returns null for anything that is not a whole number from 1 to the unit's limit.
 */
export function parseLength(text: string, unit: LookaheadUnit): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  const max = unit === "weeks" ? Math.floor(LOOKAHEAD_MAX_DAYS / 7) : LOOKAHEAD_MAX_DAYS;
  return n >= 1 && n <= max ? n : null;
}

export interface LookaheadWindowInput {
  /** The sheet's data date — or, with none set, the project start. Never today. */
  dataDate: DateStr;
  /** Today's LOCAL date. Injected; this module has no clock. */
  today: DateStr;
  /** Whole weeks the window has been stepped from its anchor; negative is earlier. */
  offsetWeeks?: number;
}

export interface LookaheadWindow {
  from: DateStr;
  /** INCLUSIVE — a 3-week window is 21 days, the last of which is in it. */
  to: DateStr;
  days: number;
  start: LookaheadStart;
  /** The date the start choice resolved to, before any step. */
  anchor: DateStr;
  offsetWeeks: number;
}

/**
 * The Monday strictly AFTER `day`.
 *
 * ⚠ Strictly: on a Monday, "next Monday" is a week away. Somebody on Monday morning wanting this
 * week's window picks Today; "next Monday" is the Friday-afternoon question — what does the site
 * do from the start of next week.
 */
export function nextMonday(day: DateStr): DateStr {
  const d = toDayIndex(day);
  const dow = dayOfWeek(d); // 0 = Sunday … 6 = Saturday
  const ahead = ((1 - dow + 7) % 7) || 7;
  return fromDayIndex(d + ahead);
}

/** Resolve a start choice to a date. */
export function anchorOf(start: LookaheadStart, input: Pick<LookaheadWindowInput, "dataDate" | "today">): DateStr {
  if (start === "today") return input.today;
  if (start === "nextMonday") return nextMonday(input.today);
  return input.dataDate;
}

/** The window the settings open, from their anchor and any steps. */
export function lookaheadWindow(s: LookaheadSettings, input: LookaheadWindowInput): LookaheadWindow {
  const anchor = anchorOf(s.start, input);
  const offsetWeeks = Math.trunc(input.offsetWeeks ?? 0);
  const days = windowDays(s);
  const from = toDayIndex(anchor) + offsetWeeks * 7;
  return { from: fromDayIndex(from), to: fromDayIndex(from + days - 1), days, start: s.start, anchor, offsetWeeks };
}

/** "3 weeks", "1 week", "10 days" — a length as the header and the banner say it. */
export function lengthLabel(s: Pick<LookaheadSettings, "length" | "unit">): string {
  const one = s.length === 1;
  return `${s.length} ${s.unit === "weeks" ? (one ? "week" : "weeks") : one ? "day" : "days"}`;
}

/**
 * What a window is anchored to, in words — "the data date (2026-10-05)", "next Monday
 * (2026-10-05), stepped 1 week later". ⚠ Always names the anchor AND any step, so a stepped
 * window cannot be mistaken for the plain one (the module note).
 */
export function anchorLabel(w: Pick<LookaheadWindow, "start" | "anchor" | "offsetWeeks">, opts: { dataDateIsFallback?: boolean } = {}): string {
  const base =
    w.start === "dataDate"
      ? opts.dataDateIsFallback
        ? `the project start (${w.anchor}) — no data date is set`
        : `the data date (${w.anchor})`
      : w.start === "today"
        ? `today (${w.anchor})`
        : `next Monday (${w.anchor})`;
  if (!w.offsetWeeks) return base;
  const n = Math.abs(w.offsetWeeks);
  return `${base}, stepped ${n} ${n === 1 ? "week" : "weeks"} ${w.offsetWeeks > 0 ? "later" : "earlier"}`;
}

/** The banner's sentence: "Look-ahead · 3 weeks from 2026-10-05". */
export function bannerLabel(s: Pick<LookaheadSettings, "length" | "unit">, w: Pick<LookaheadWindow, "from">): string {
  return `Look-ahead · ${lengthLabel(s)} from ${w.from}`;
}
