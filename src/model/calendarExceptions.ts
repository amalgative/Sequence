/**
 * Parsing and formatting calendar exception entries (`YYYY-MM-DD` or `YYYY-MM-DD: Label`).
 */

export interface CalendarExceptionEntry {
  date: string;
  working: boolean;
  note?: string;
}

function isValidIsoDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

/** Parse comma- or newline-separated `YYYY-MM-DD[: Label]` calendar exceptions. */
export function parseCalendarExceptions(
  raw: string,
  working: boolean,
): { exceptions: CalendarExceptionEntry[]; bad: string[] } {
  const exceptions: CalendarExceptionEntry[] = [];
  const bad: string[] = [];
  for (const part of raw.split(/[,\n]/).map((p) => p.trim()).filter(Boolean)) {
    const m = /^(\d{4}-\d{2}-\d{2})(?:\s*[:\u2014\u2013-]\s*(.+))?$/.exec(part);
    if (!m || !isValidIsoDate(m[1]!)) {
      bad.push(part);
      continue;
    }
    const note = m[2]?.trim();
    exceptions.push({
      date: m[1]!,
      working,
      ...(note ? { note } : {}),
    });
  }
  return { exceptions, bad };
}

/** Format calendar exceptions back into `YYYY-MM-DD: Label` text for dialog editing. */
export function formatCalendarExceptions(
  exceptions: readonly CalendarExceptionEntry[],
  working: boolean,
): string {
  return exceptions
    .filter((e) => e.working === working)
    .map((e) => (e.note?.trim() ? `${e.date}: ${e.note.trim()}` : e.date))
    .join(", ");
}
