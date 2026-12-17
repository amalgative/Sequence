/**
 * Locale-aware month names, weekday names, numbers, currency, and date-time helpers.
 *
 * Uses cached `Intl.DateTimeFormat` and `Intl.NumberFormat` instances keyed by BCP-47 tag
 * and gracefully falls back to English defaults when `Intl` omits data in restricted builds.
 */

import { isEnglishTag, shortMonths } from "../model/locales";

export { isEnglishTag, shortMonths };

const EN_LONG_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;
const EN_SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const EN_NARROW_WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"] as const;

const longMonthCache = new Map<string, readonly string[]>();
const shortWeekdayCache = new Map<string, readonly string[]>();
const narrowWeekdayCache = new Map<string, readonly string[]>();

export function longMonths(bcp47 = "en-US"): readonly string[] {
  if (isEnglishTag(bcp47)) return EN_LONG_MONTHS;
  const cached = longMonthCache.get(bcp47);
  if (cached) return cached;
  try {
    const fmt = new Intl.DateTimeFormat(bcp47, { month: "long", timeZone: "UTC" });
    const out = Array.from({ length: 12 }, (_, m) => fmt.format(new Date(Date.UTC(2026, m, 15))));
    longMonthCache.set(bcp47, out);
    return out;
  } catch {
    return EN_LONG_MONTHS;
  }
}

export function shortWeekdays(bcp47 = "en-US"): readonly string[] {
  if (isEnglishTag(bcp47)) return EN_SHORT_WEEKDAYS;
  const cached = shortWeekdayCache.get(bcp47);
  if (cached) return cached;
  try {
    const fmt = new Intl.DateTimeFormat(bcp47, { weekday: "short", timeZone: "UTC" });
    // 2026-01-04 is Sunday (day 0)
    const out = Array.from({ length: 7 }, (_, d) => fmt.format(new Date(Date.UTC(2026, 0, 4 + d))));
    shortWeekdayCache.set(bcp47, out);
    return out;
  } catch {
    return EN_SHORT_WEEKDAYS;
  }
}

export function narrowWeekdays(bcp47 = "en-US"): readonly string[] {
  if (isEnglishTag(bcp47)) return EN_NARROW_WEEKDAYS;
  const cached = narrowWeekdayCache.get(bcp47);
  if (cached) return cached;
  try {
    const fmt = new Intl.DateTimeFormat(bcp47, { weekday: "narrow", timeZone: "UTC" });
    const out = Array.from({ length: 7 }, (_, d) => fmt.format(new Date(Date.UTC(2026, 0, 4 + d))));
    narrowWeekdayCache.set(bcp47, out);
    return out;
  } catch {
    return EN_NARROW_WEEKDAYS;
  }
}

export function formatLocaleNumber(
  value: number,
  bcp47 = "en-US",
  options?: Intl.NumberFormatOptions,
): string {
  try {
    return new Intl.NumberFormat(bcp47, options).format(value);
  } catch {
    return value.toLocaleString("en-US", options);
  }
}

export function formatLocaleCurrency(
  value: number,
  currency: string,
  bcp47 = "en-US",
  options?: Intl.NumberFormatOptions,
): string {
  try {
    return new Intl.NumberFormat(bcp47, {
      style: "currency",
      currency,
      ...options,
    }).format(value);
  } catch {
    return `${currency} ${Math.round(value).toLocaleString("en-US")}`;
  }
}

export function formatLocaleDateTime(
  value: Date | number | string,
  bcp47 = "en-US",
  options?: Intl.DateTimeFormatOptions,
): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  try {
    return new Intl.DateTimeFormat(bcp47, options).format(d);
  } catch {
    return d.toISOString();
  }
}
