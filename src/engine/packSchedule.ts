import type { Pack, PackSchedule } from "../model/pack";

/**
 * Pure Report Pack delivery schedule calculation (`§12.10` / `§12.4`).
 */

function parseTimeUtc(timeUtc: string): { hour: number; minute: number } {
  const m = /^(\d{2}):(\d{2})$/.exec(timeUtc);
  if (!m) return { hour: 8, minute: 0 };
  return {
    hour: Math.max(0, Math.min(23, Number(m[1]))),
    minute: Math.max(0, Math.min(59, Number(m[2]))),
  };
}

export function computeNextPackDue(
  schedule: Pick<PackSchedule, "enabled" | "cadence" | "dayOfWeek" | "dayOfMonth" | "timeUtc">,
  fromIso: string,
): string | null {
  if (!schedule.enabled) return null;
  const from = new Date(fromIso);
  if (Number.isNaN(from.getTime())) return null;
  const { hour, minute } = parseTimeUtc(schedule.timeUtc);

  if (schedule.cadence === "daily") {
    const candidate = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), hour, minute, 0));
    if (candidate.getTime() <= from.getTime()) {
      candidate.setUTCDate(candidate.getUTCDate() + 1);
    }
    return candidate.toISOString();
  }

  if (schedule.cadence === "weekly" || schedule.cadence === "fortnightly") {
    const stepDays = schedule.cadence === "fortnightly" ? 14 : 7;
    const candidate = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), hour, minute, 0));
    const currentDow = candidate.getUTCDay();
    let delta = (schedule.dayOfWeek - currentDow + 7) % 7;
    candidate.setUTCDate(candidate.getUTCDate() + delta);
    if (candidate.getTime() <= from.getTime()) {
      candidate.setUTCDate(candidate.getUTCDate() + stepDays);
    }
    return candidate.toISOString();
  }

  // Monthly
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth();
  const maxDayThisMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = Math.min(schedule.dayOfMonth, maxDayThisMonth);
  let candidate = new Date(Date.UTC(y, m, day, hour, minute, 0));
  if (candidate.getTime() <= from.getTime()) {
    const nextMonthMax = new Date(Date.UTC(y, m + 2, 0)).getUTCDate();
    candidate = new Date(Date.UTC(y, m + 1, Math.min(schedule.dayOfMonth, nextMonthMax), hour, minute, 0));
  }
  return candidate.toISOString();
}

export function dueScheduledPacks(packs: readonly Pack[], nowIso: string): Pack[] {
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(nowMs)) return [];
  return packs.filter((p) => {
    const sched = p.schedule;
    if (!sched?.enabled) return false;
    const dueIso = sched.nextDueAt ?? computeNextPackDue(sched, sched.lastDeliveredAt ?? "1970-01-01T00:00:00.000Z");
    if (!dueIso) return false;
    const dueMs = Date.parse(dueIso);
    return Number.isFinite(dueMs) && dueMs <= nowMs;
  });
}
