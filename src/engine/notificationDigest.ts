import {
  inQuietHours,
  pendingDigest,
  type DigestCadence,
  type HeldReason,
  type Notification,
  type QuietHours,
} from "../model/notification";

export interface HeldDigestInput {
  readonly notifications: readonly Notification[];
  readonly recipient: string;
  readonly cadence: DigestCadence;
  readonly quietHours: QuietHours;
  readonly hourlyCap: number;
  readonly now?: number;
}

export interface HeldDigestSummary {
  readonly heldCount: number;
  readonly byReason: Readonly<Record<HeldReason, number>>;
  readonly quietActiveNow: boolean;
  readonly quietHoursText: string;
  readonly cadence: DigestCadence;
  readonly hourlyCap: number;
  readonly items: readonly Notification[];
  readonly plainText: string;
}

function formatMinute(m: number): string {
  const clamped = ((Math.round(m) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Pure summary of held notifications and quiet-hours / digest state (`§13.5`) for
 * previewing and copying the waiting digest without mutating notification state.
 */
export function summarizeHeldDigest(input: HeldDigestInput): HeldDigestSummary {
  const now = input.now ?? Date.now();
  const items = input.recipient
    ? pendingDigest([...input.notifications], input.recipient)
    : [];
  const byReason: Record<HeldReason, number> = {
    cap: 0,
    quietHours: 0,
    cadence: 0,
  };
  for (const n of items) {
    if (n.heldFor) byReason[n.heldFor] += 1;
  }

  const quietActiveNow = inQuietHours(now, input.quietHours);
  const quietHoursText = input.quietHours.enabled
    ? `${formatMinute(input.quietHours.startMinute)}–${formatMinute(input.quietHours.endMinute)} local${quietActiveNow ? " (active now)" : ""}`
    : "Off";

  const lines = [
    `Amalgative Sequence Digest (${input.recipient || "unidentified"})`,
    `Cadence: ${input.cadence} · Cap: ${input.hourlyCap}/hr · Quiet hours: ${quietHoursText}`,
    `Held notifications: ${items.length} (cadence: ${byReason.cadence}, quiet hours: ${byReason.quietHours}, cap: ${byReason.cap})`,
  ];
  for (const item of items) {
    lines.push(`- [${item.heldFor ?? "held"}] ${item.cause}`);
  }

  return {
    heldCount: items.length,
    byReason,
    quietActiveNow,
    quietHoursText,
    cadence: input.cadence,
    hourlyCap: input.hourlyCap,
    items,
    plainText: lines.join("\n"),
  };
}
