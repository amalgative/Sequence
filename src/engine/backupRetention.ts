/**
 * §19's automatic backups — WHICH copies to keep, and what a backup is called.
 *
 * ⛔ Owner's ruling, 2026-09-24: keep the last 5, plus 7 daily and 4 weekly, pruned automatically.
 * This module decides; `store/backups.ts` takes and deletes. It is pure — the clock and the time
 * zone are PARAMETERS, never `Date.now()` — so the rule can be tested with fixed clocks.
 *
 * ⚠ "7 daily" means the newest backup of each of the seven most recent DAYS THAT HAVE A BACKUP,
 * not of the last seven calendar days. A schedule nobody touched over a fortnight's holiday keeps
 * its pre-holiday dailies rather than losing them to empty days — the same reading restic and
 * borg give `--keep-daily`. Weekly is the same over weeks, which start on Monday.
 * ⚠ The three sets are a UNION: one backup can be "the last", "Tuesday's" and "this week's" at
 * once, so the total kept is at most `last + daily + weekly` and usually fewer.
 */

export interface RetentionPolicy {
  /** The newest this many, whatever their age. */
  keepLast: number;
  /** The newest of each of this many most recent days that have one. */
  keepDaily: number;
  /** The newest of each of this many most recent weeks (Monday-start) that have one. */
  keepWeekly: number;
}

export const DEFAULT_RETENTION: RetentionPolicy = { keepLast: 5, keepDaily: 7, keepWeekly: 4 };

export interface Dated {
  id: string;
  /** Epoch milliseconds. */
  at: number;
}

const DAY_MS = 86_400_000;

/**
 * The local calendar day an instant falls on, as a day number.
 * ⚠ `offsetMinutes` is east of UTC (London summer +60, Los Angeles −420) — the NEGATION of
 * `Date.prototype.getTimezoneOffset()`. A day boundary at UTC midnight would put a 5 pm save in
 * California into tomorrow.
 */
export function dayOf(at: number, offsetMinutes = 0): number {
  return Math.floor((at + offsetMinutes * 60_000) / DAY_MS);
}

/**
 * The Monday-start week a day falls in. Day 0 (1970-01-01) was a Thursday, the fourth day of its
 * week, so shifting by three puts every Monday on a multiple of seven.
 */
export function weekOf(at: number, offsetMinutes = 0): number {
  return Math.floor((dayOf(at, offsetMinutes) + 3) / 7);
}

/**
 * Split a schedule's backups into those to keep and those to delete.
 *
 * ⚠ Newest first by `at`, ties broken by id so the answer does not depend on the order the
 * storage listed them in. A negative or fractional count is read as its floor, never below zero.
 */
export function selectRetained<T extends Dated>(
  backups: readonly T[],
  policy: RetentionPolicy,
  offsetMinutes = 0,
): { keep: T[]; drop: T[] } {
  const sorted = [...backups].sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  const count = (n: number) => Math.max(0, Math.floor(Number.isFinite(n) ? n : 0));
  const kept = new Set<string>();

  for (const b of sorted.slice(0, count(policy.keepLast))) kept.add(b.id);

  const newestPer = (bucket: (at: number) => number, n: number) => {
    const seen = new Set<number>();
    for (const b of sorted) {
      if (seen.size >= n) break;
      const k = bucket(b.at);
      if (seen.has(k)) continue;
      seen.add(k);
      kept.add(b.id); // the first of each bucket in newest-first order IS its newest
    }
  };
  newestPer((at) => dayOf(at, offsetMinutes), count(policy.keepDaily));
  newestPer((at) => weekOf(at, offsetMinutes), count(policy.keepWeekly));

  return {
    keep: sorted.filter((b) => kept.has(b.id)),
    drop: sorted.filter((b) => !kept.has(b.id)),
  };
}

/**
 * A backup's id: its UTC instant, sortable as text — `20260924T141503123Z`.
 * ⚠ The id IS the file name on the desktop, so it must stay inside the characters the Rust side
 * accepts (letters, digits, `-`, `_`). `n` separates two backups taken in the same millisecond.
 */
export function backupIdFor(at: number, n = 0): string {
  const iso = new Date(at).toISOString(); // 2026-09-24T14:15:03.123Z
  const stamp = iso.replace(/[-:.]/g, "");
  return n > 0 ? `${stamp}-${n}` : stamp;
}

/** The instant an id was taken at, or `null` for a name this build did not write. */
export function atOfBackupId(id: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z(?:-\d+)?$/.exec(id);
  if (!m) return null;
  const at = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]);
  return Number.isFinite(at) ? at : null;
}

/** An id not already taken — the same instant twice gains a counter rather than overwriting. */
export function freshBackupId(at: number, taken: ReadonlySet<string>): string {
  let n = 0;
  while (taken.has(backupIdFor(at, n))) n++;
  return backupIdFor(at, n);
}

/**
 * What a schedule's backups are filed under.
 *
 * ⚠⚠ **The schedule's own id, which is written INSIDE the file** — not its path or its name. A
 * file renamed or moved keeps its backups because the id travels with it; a copy made in a file
 * manager is the same schedule and shares the list. Save As keeps the id (it is the same schedule
 * saved somewhere new); File ▸ New and every import mint a new one.
 * ⚠ Refused rather than sanitised when it could escape a folder: the desktop turns it into a
 * directory name, and silently filing under a DIFFERENT name would split one schedule's history.
 */
export function backupKeyFor(sheetId: string): string | null {
  return /^[A-Za-z0-9_-]{1,64}$/.test(sheetId) ? sheetId : null;
}

/** "3.4 MB" — the size column of the restore list. */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
