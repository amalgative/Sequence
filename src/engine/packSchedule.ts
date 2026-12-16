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

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * Validate a scheduled report pack webhook endpoint.
 * Permits `https://` everywhere and loopback `http://` for local server / integration harnesses.
 */
export function validateWebhookUrl(raw: string): { ok: true; url: string } | { ok: false; reason: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "Webhook URL is empty." };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "Webhook URL is not a valid URL." };
  }
  if (parsed.protocol === "https:") return { ok: true, url: parsed.toString() };
  if (parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return { ok: true, url: parsed.toString() };
  }
  return { ok: false, reason: "Webhook URL must use https:// (or http:// on localhost / 127.0.0.1)." };
}

export interface PackDeliveryPayload {
  readonly kind: "sequence.reportPack.v1";
  readonly sheetId: string;
  readonly sheetTitle: string;
  readonly packId: string;
  readonly packName: string;
  readonly cadence: PackSchedule["cadence"];
  readonly recipients: readonly string[];
  readonly producedAt: string;
  readonly snapshotId: string;
  readonly snapshotName: string;
  readonly pages: number;
  readonly dataDate: string | null;
  readonly problems: readonly string[];
}

export function buildPackDeliveryPayload(input: {
  sheetId: string;
  sheetTitle: string;
  pack: Pack;
  producedAt: string;
  snapshotId: string;
  snapshotName: string;
  pages: number;
  dataDate: string | null;
  problems?: readonly string[];
}): PackDeliveryPayload {
  return {
    kind: "sequence.reportPack.v1",
    sheetId: input.sheetId,
    sheetTitle: input.sheetTitle,
    packId: input.pack.id,
    packName: input.pack.name,
    cadence: input.pack.schedule?.cadence ?? "weekly",
    recipients: input.pack.schedule?.recipients ?? [],
    producedAt: input.producedAt,
    snapshotId: input.snapshotId,
    snapshotName: input.snapshotName,
    pages: input.pages,
    dataDate: input.dataDate,
    problems: input.problems ?? [],
  };
}

export type WebhookFetcher = (url: string, init: RequestInit) => Promise<Response>;

export async function deliverPackWebhook(
  url: string,
  payload: PackDeliveryPayload,
  fetcher: WebhookFetcher = fetch,
): Promise<{ ok: true; status: number } | { ok: false; status?: number; error: string }> {
  const checked = validateWebhookUrl(url);
  if (!checked.ok) return { ok: false, error: checked.reason };
  try {
    const res = await fetcher(checked.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { ok: false, status: res.status, error: `Webhook returned HTTP ${res.status}` };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
