/**
 * Insert ▸ Recurring task… and Insert ▸ Change how it repeats… — what the dialog's choices send
 * (`RecurrenceDialog.tsx` only draws them). The same actions an agent calls, `recurrence.create` and
 * `recurrence.edit`, with the same parameters, so a person's recurring task and an agent's are one.
 *
 * ⚠ Pure apart from the open/close store, so the form's rules are testable without mounting React.
 */

import { create } from "zustand";
import { WEEKDAY_NAMES } from "../model/dates";
import {
  describePattern,
  MAX_OCCURRENCES,
  NTHS,
  occurrenceDates,
  patternProblem,
  RecurrencePatternSchema,
  type RecurrencePattern,
  type WorkingDay,
} from "../model/recurrence";

export type RecurrenceDialogMode = { kind: "create" } | { kind: "edit"; summaryId: string };

interface RecurrenceDialogState {
  mode: RecurrenceDialogMode | null;
  show: (mode: RecurrenceDialogMode) => void;
  close: () => void;
}

/** Mounted once in `App`; the Insert menu opens it through here. */
export const useRecurrenceDialogStore = create<RecurrenceDialogState>((set) => ({
  mode: null,
  show: (mode) => set({ mode }),
  close: () => set({ mode: null }),
}));

export const NTH_CHOICES = [
  { value: "first", label: "first" },
  { value: "second", label: "second" },
  { value: "third", label: "third" },
  { value: "fourth", label: "fourth" },
  { value: "last", label: "last" },
] as const;

export const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const WEEKDAY_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export interface RecurrenceForm {
  name: string;
  every: "day" | "week" | "month";
  interval: string;
  /** 0 Sunday … 6 Saturday. */
  weekdays: number[];
  monthBy: "day" | "weekday";
  dayOfMonth: string;
  nth: (typeof NTH_CHOICES)[number]["value"];
  weekday: number;
  start: string;
  endBy: "count" | "date";
  count: string;
  until: string;
  duration: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** A new recurring task's form: weekly on the start's weekday, ten times, a day each. */
export function newForm(start: string): RecurrenceForm {
  const wd = ISO.test(start) ? weekdayOf(start) : 1;
  return {
    name: "",
    every: "week",
    interval: "1",
    weekdays: [wd],
    monthBy: "day",
    dayOfMonth: ISO.test(start) ? String(Number(start.slice(8))) : "1",
    nth: "first",
    weekday: wd,
    start,
    endBy: "count",
    count: "10",
    until: "",
    duration: "1d",
  };
}

/** The form for a pattern that already exists — Change how it repeats…. */
export function formOf(name: string, p: RecurrencePattern): RecurrenceForm {
  return {
    name,
    every: p.every,
    interval: String(p.interval),
    weekdays: [...new Set(p.weekdays)].sort((a, b) => a - b),
    monthBy: p.monthBy,
    dayOfMonth: String(p.dayOfMonth),
    nth: NTH_CHOICES[NTHS.indexOf(p.nth)]!.value,
    weekday: p.weekday,
    start: p.start,
    endBy: p.endBy,
    count: String(p.count),
    until: p.until ?? "",
    duration: p.duration,
  };
}

/**
 * The action's parameters for this form (without the name), or the sentence that says what is wrong.
 * ⚠ Only the fields the chosen rhythm uses are sent, so an edit never quietly re-sends a weekday list
 * the person cannot see on a monthly pattern.
 */
export function formParams(f: RecurrenceForm): { params: Record<string, unknown> } | { error: string } {
  const interval = Number(f.interval);
  if (!Number.isInteger(interval) || interval < 1 || interval > 52) return { error: "Repeat every 1 to 52 — a whole number." };
  if (!ISO.test(f.start)) return { error: "Choose the date it starts." };
  const params: Record<string, unknown> = { every: f.every, interval, start: f.start, duration: f.duration.trim() || "1d" };
  if (f.every === "week") {
    if (f.weekdays.length === 0) return { error: "Tick at least one day of the week." };
    params.weekdays = [...new Set(f.weekdays)].sort((a, b) => a - b).map((d) => WEEKDAY_NAMES[d]!);
  }
  if (f.every === "month") {
    params.monthBy = f.monthBy;
    if (f.monthBy === "day") {
      const dom = Number(f.dayOfMonth);
      if (!Number.isInteger(dom) || dom < 1 || dom > 31) return { error: "Choose a day of the month from 1 to 31." };
      params.dayOfMonth = dom;
    } else {
      params.nth = f.nth;
      params.weekday = WEEKDAY_NAMES[f.weekday]!;
    }
  }
  if (f.endBy === "count") {
    const count = Number(f.count);
    if (!Number.isInteger(count) || count < 1 || count > MAX_OCCURRENCES) return { error: `End after 1 to ${MAX_OCCURRENCES} times — a whole number.` };
    params.count = count;
  } else {
    if (!ISO.test(f.until)) return { error: "Choose the date it ends by." };
    params.until = f.until;
  }
  return { params };
}

/** The form as a stored pattern — for the preview, computed here exactly as the action will. */
export function formPattern(f: RecurrenceForm): RecurrencePattern | { error: string } {
  const checked = formParams(f);
  if ("error" in checked) return checked;
  const p = checked.params;
  const parsed = RecurrencePatternSchema.safeParse({
    every: p.every,
    interval: p.interval,
    ...(p.weekdays ? { weekdays: (p.weekdays as string[]).map((w) => WEEKDAY_NAMES.indexOf(w as never)) } : {}),
    ...(p.monthBy ? { monthBy: p.monthBy } : {}),
    ...(p.dayOfMonth ? { dayOfMonth: p.dayOfMonth } : {}),
    ...(p.nth ? { nth: NTHS[NTH_CHOICES.findIndex((c) => c.value === p.nth)] } : {}),
    ...(p.weekday ? { weekday: WEEKDAY_NAMES.indexOf(p.weekday as never) } : {}),
    start: p.start,
    ...(p.count !== undefined ? { endBy: "count", count: p.count } : { endBy: "date", until: p.until }),
    duration: p.duration,
  });
  if (!parsed.success) return { error: "That pattern cannot be used." };
  return parsed.data;
}

/** What the dialog shows under the choices: the pattern in words and its first dates, or what is wrong. */
export function formPreview(f: RecurrenceForm, isWorking: WorkingDay, shown = 6): { text: string; dates: string[]; error: string | null } {
  const p = formPattern(f);
  if ("error" in p) return { text: "", dates: [], error: p.error };
  const problem = patternProblem(p, isWorking);
  if (problem) return { text: "", dates: [], error: problem };
  const dates = occurrenceDates(p, isWorking);
  const more = dates.length > shown ? `, … ${dates[dates.length - 1]}` : "";
  return {
    text: `${describePattern(p)} — ${dates.length} occurrence${dates.length === 1 ? "" : "s"}: ${dates.slice(0, shown).join(", ")}${more}`,
    dates,
    error: null,
  };
}
