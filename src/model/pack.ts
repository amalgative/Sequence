import { z } from "zod";
import { idSchema } from "./ids";
import { PERIOD_UNITS } from "./dashboard";

/**
 * §12.10 — a **pack**: an ordered set of outputs produced in one action as one document.
 *
 * > §12.10: *"cover page, contents, narrative, the programme, the look-ahead, the S-curve, the
 * > quality-check scorecard, the change register, the milestone map, appendices."*
 *
 * ⛔ Owner's rulings, 2026-09-24: every component including a milestone map; producing a pack
 * **freezes the finished pages** as a §12.3 snapshot, so reprinting last month's is byte-for-byte
 * the same after a template or app update (§12.10: "reproducing last month's identically should
 * also be one click"); "one file per component" is **a ZIP of PDFs**; §12.4's scheduled delivery
 * waits for the servers repo.
 *
 * ⚠ The pack carries the BRANDING (cover, accent, logo, page size of its own pages) and each part
 * carries its own template or source — §12.10: "Each component carries its own template; the pack
 * carries the branding." A programme part plots at ITS template's page size; the pack's own pages
 * (cover, contents, narrative, tables) use the pack's.
 *
 * ⚠ Cover and contents are switches, not parts: there is one of each, and they are always first.
 * Appendices are parts flagged `appendix`: they follow the numbered sections, lettered A, B, …
 *
 * ⚠ Saved on the sheet like reports and dashboards, in file schema 7 (no release has written 7).
 */

export const PACK_PAGE_SIZES = ["A4 portrait", "A4 landscape", "A3 landscape", "11x17 landscape", "ARCH D landscape"] as const;
export type PackPageSize = (typeof PACK_PAGE_SIZES)[number];

const base = {
  id: idSchema("packPart"),
  /** Empty means the part's own default title ("Programme", the report's name, …). */
  title: z.string().default(""),
  /** An appendix follows the numbered sections and is lettered, not numbered. */
  appendix: z.boolean().default(false),
};

export const PackPartSchema = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("narrative"), text: z.string().default("") }).strict(),
  /** The programme through an output template (§12.5) — the template owns page setup and filter. */
  z.object({ ...base, kind: z.literal("programme"), templateId: z.string().nullable().default(null) }).strict(),
  /** Milestones only, on the template's timescale. */
  z.object({ ...base, kind: z.literal("milestones"), templateId: z.string().nullable().default(null) }).strict(),
  /** The look-ahead (`schedule.lookAhead`) from the data date, as a table. */
  z.object({ ...base, kind: z.literal("lookahead"), weeks: z.number().int().min(1).max(12).default(3) }).strict(),
  z.object({ ...base, kind: z.literal("report"), reportId: z.string() }).strict(),
  z.object({ ...base, kind: z.literal("dashboard"), dashboardId: z.string() }).strict(),
  z.object({ ...base, kind: z.literal("sCurve"), unit: z.enum(PERIOD_UNITS).default("month") }).strict(),
  /** §5.7's quality checks as a scorecard. */
  z.object({ ...base, kind: z.literal("quality") }).strict(),
  /** What moved since the pack was last produced — its previous snapshot's schedule against now. */
  z.object({ ...base, kind: z.literal("changes") }).strict(),
  /**
   * §6.5's Milestone Map VIEW, printed as it looks — its layout, pictures and underlays. `null` means
   * the first map on the schedule. ⚠ Distinct from `milestones`, which is the Gantt's milestone rows
   * through an output template; this is the presentation view a person laid out.
   */
  z.object({ ...base, kind: z.literal("milestoneMap"), mapId: z.string().nullable().default(null) }).strict(),
  /** §6.3 / Design Studio — the active Mood Board canvas plotted to scale. */
  z.object({ ...base, kind: z.literal("moodboard") }).strict(),
  /** §6.3 / Design Studio — Finish / FF&E specification schedule table compiled from Design Board. */
  z.object({ ...base, kind: z.literal("finishSchedule") }).strict(),
  /** §6.3 / Design Studio — Multi-page architectural sheet set (ID-01, ID-02…) from Sheet Composer. */
  z.object({ ...base, kind: z.literal("sheetComposer") }).strict(),
  /** PDM / PERT network diagram with configurable layout style and filters. */
  z.object({
    ...base,
    kind: z.literal("network"),
    layoutStyle: z.enum(["standard", "compact", "phase"]).default("standard"),
    criticalOnly: z.boolean().default(false),
    showSummaries: z.boolean().default(false),
  }).strict(),
]);
export type PackPart = z.infer<typeof PackPartSchema>;
export type PackPartKind = PackPart["kind"];
export const PACK_PART_KINDS = ["narrative", "programme", "milestones", "milestoneMap", "network", "moodboard", "finishSchedule", "sheetComposer", "lookahead", "report", "dashboard", "sCurve", "quality", "changes"] as const satisfies readonly PackPartKind[];

export const PACK_CADENCES = ["daily", "weekly", "fortnightly", "monthly"] as const;
export type PackCadence = (typeof PACK_CADENCES)[number];

export const PACK_DELIVERY_MODES = ["local", "webhook"] as const;
export type PackDeliveryMode = (typeof PACK_DELIVERY_MODES)[number];

export const PackScheduleSchema = z
  .object({
    enabled: z.boolean().default(false),
    cadence: z.enum(PACK_CADENCES).default("weekly"),
    /** 0 = Sunday .. 6 = Saturday (for weekly / fortnightly). */
    dayOfWeek: z.number().int().min(0).max(6).default(1),
    /** 1..28 (clamped for short months). */
    dayOfMonth: z.number().int().min(1).max(28).default(1),
    /** UTC HH:MM. */
    timeUtc: z.string().regex(/^\d{2}:\d{2}$/).default("08:00"),
    recipients: z.array(z.string().min(1)).default([]),
    deliveryMode: z.enum(PACK_DELIVERY_MODES).default("local"),
    webhookUrl: z.string().optional(),
    lastDeliveredAt: z.string().optional(),
    nextDueAt: z.string().optional(),
  })
  .strict();
export type PackSchedule = z.infer<typeof PackScheduleSchema>;

export const PackSchema = z
  .object({
    id: idSchema("pack"),
    name: z.string().min(1),
    /** The cover's title — empty means the pack's name. */
    title: z.string().default(""),
    subtitle: z.string().default(""),
    organisation: z.string().default(""),
    /** A data URL, or null. */
    logo: z.string().nullable().default(null),
    /** The branding colour: rules, headings and table headers on the pack's own pages. */
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#1f4e79"),
    size: z.enum(PACK_PAGE_SIZES).default("A3 landscape"),
    cover: z.boolean().default(true),
    contents: z.boolean().default(true),
    parts: z.array(PackPartSchema).default([]),
    schedule: PackScheduleSchema.optional(),
  })
  .strict();
export type Pack = z.infer<typeof PackSchema>;

/** A part's title as printed — its own, or the default for its kind. */
export function partTitle(part: PackPart, names: { report: (id: string) => string | undefined; dashboard: (id: string) => string | undefined; map?: (id: string | null) => string | undefined }): string {
  if (part.title.trim()) return part.title.trim();
  switch (part.kind) {
    case "narrative":
      return "Narrative";
    case "programme":
      return "Programme";
    case "milestones":
      return "Milestone map";
    case "lookahead":
      return `${part.weeks}-week look-ahead`;
    case "report":
      return names.report(part.reportId) ?? "Report";
    case "dashboard":
      return names.dashboard(part.dashboardId) ?? "Dashboard";
    case "sCurve":
      return "S-curve";
    case "quality":
      return "Schedule quality";
    case "changes":
      return "Change register";
    case "milestoneMap":
      return names.map?.(part.mapId) ?? "Milestone map";
    case "moodboard":
      return "Design board";
    case "finishSchedule":
      return "Finish / FF&E schedule";
    case "sheetComposer":
      return "Architectural sheet set";
    case "network":
      return "Network diagram";
  }
}

/**
 * §12.10's numbering: the numbered sections in order, then the appendices lettered — "1", "2", "A".
 * ⚠ In the order the parts will PRINT, which puts appendices last whatever order they were added in.
 */
export function numberParts(parts: readonly PackPart[]): { part: PackPart; number: string }[] {
  const main = parts.filter((p) => !p.appendix);
  const appendices = parts.filter((p) => p.appendix);
  return [
    ...main.map((part, i) => ({ part, number: String(i + 1) })),
    ...appendices.map((part, i) => ({ part, number: i < 26 ? String.fromCharCode(65 + i) : `A${i + 1}` })),
  ];
}
