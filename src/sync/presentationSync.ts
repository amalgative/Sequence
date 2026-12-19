/**
 * Live multi-user presentation presence & Pin-Up vote sync helpers.
 *
 * Pure module (`sync/`): encodes/decodes presenter state inside the reserved
 * `PRESENTATION_SYNC_RESOURCE_ID` slot on wire 1.4.0 `resourceCalendar` ops so
 * no wire-protocol version bump is required.
 */

export const PRESENTATION_SYNC_RESOURCE_ID = "__presentation__";

export interface PresentationPresenceState {
  readonly presenterId: string;
  readonly presenterName: string;
  readonly slideIndex: number;
  readonly slideId: string;
  readonly updatedAt: number;
  readonly active?: boolean;
  readonly votes?: Readonly<Record<string, "A" | "B">>;
}

/**
 * Pack presenter state into a compact `resourceCalendar`-compatible object
 * (`{ base, exceptions }`) carried on the existing wire 1.4.0 channel.
 */
export function encodePresentationSync(state: PresentationPresenceState): {
  base: null;
  exceptions: readonly { date: string; name: string; working: boolean }[];
} {
  return {
    base: null,
    exceptions: [
      {
        date: "2000-01-01",
        name: JSON.stringify(state),
        working: state.active !== false,
      },
    ],
  };
}

/** Decode presenter state from a `resourceCalendar`-compatible payload. */
export function decodePresentationSync(
  raw: { exceptions?: readonly { name?: string; working?: boolean }[] } | null | undefined,
): PresentationPresenceState | null {
  const payload = raw?.exceptions?.[0]?.name;
  if (!payload || typeof payload !== "string") return null;
  try {
    const parsed = JSON.parse(payload) as Partial<PresentationPresenceState>;
    if (
      !parsed ||
      typeof parsed.presenterId !== "string" ||
      typeof parsed.slideIndex !== "number" ||
      !Number.isFinite(parsed.slideIndex) ||
      typeof parsed.slideId !== "string"
    ) {
      return null;
    }
    const cleanVotes: Record<string, "A" | "B"> = {};
    if (parsed.votes && typeof parsed.votes === "object") {
      for (const [k, v] of Object.entries(parsed.votes)) {
        if (v === "A" || v === "B") cleanVotes[k] = v;
      }
    }
    return {
      presenterId: parsed.presenterId,
      presenterName: typeof parsed.presenterName === "string" && parsed.presenterName.trim() ? parsed.presenterName.trim() : "Presenter",
      slideIndex: Math.max(0, Math.trunc(parsed.slideIndex)),
      slideId: parsed.slideId,
      updatedAt: typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : 0,
      active: parsed.active !== false,
      ...(Object.keys(cleanVotes).length > 0 ? { votes: cleanVotes } : {}),
    };
  } catch {
    return null;
  }
}

/** Tally live Pin-Up Option A / Option B votes across collaborators. */
export function tallyCompareVotes(
  votesByUser: Readonly<Record<string, "A" | "B">>,
): { optionA: number; optionB: number; total: number } {
  let optionA = 0;
  let optionB = 0;
  for (const v of Object.values(votesByUser)) {
    if (v === "A") optionA += 1;
    else if (v === "B") optionB += 1;
  }
  return { optionA, optionB, total: optionA + optionB };
}
