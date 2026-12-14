/**
 * §7.1's resource pool — person, crew, equipment, material.
 *
 * ⚠⚠ **WORKSPACE-level, not sheet-level.** §7.1 opens "A workspace-level pool",
 * §18.1's scope table lists "resource pool, rate tables" beside billing and
 * members, and §7.1 adds that resources "may be shared across projects in the
 * workspace". So this model is stored the way `ruleSetsStore` and `outputStore`
 * store theirs — `configLoad` / `configSave` — and **never** in the `.ammg`.
 *
 * ⚠ The consequence to design for: a sheet can hold an assignment naming a
 * resource this workspace has never seen (someone sent you their programme).
 * That is an ordinary state, not corruption — see `resolveResource`.
 *
 * ## ⚠⚠ What this deliberately does NOT do
 *
 * It changes no dates. §7.4 makes **Fixed Duration, non-effort-driven** the
 * default — "a 10-day wall is 10 days whether two or three people are on it" —
 * so a pool and its assignments can exist without the CPM passes knowing.
 *
 * ⚠ **Still true of this file, and no longer true of §7 as a whole** (2026-08-12):
 * the triangle is the piece that touches the engine, it is now built in
 * `engine/triangle.ts`, and it acts from `sheetStore.assign` rather than from
 * here. A row set to Fixed Work re-plans when its units change; the pool itself
 * still moves nothing.
 *
 * ⚠ It also does not resource anything on its own. A pool with no assignments is
 * the declared-but-never-wired artefact this codebase keeps finding, which is why
 * §7.3's assignments follow immediately rather than eventually. **DCMA 10 stays
 * `notApplicable` until they land** — this file does not move it.
 */

import { z } from "zod";
import { idSchema } from "./ids";

/** §7.1's table, in its own order. */
export const RESOURCE_KINDS = ["person", "crew", "equipment", "material"] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

/**
 * What a rate is quoted per. §8.2 computes "units × rate × duration", and a rate
 * cannot be multiplied by a duration without knowing which.
 *
 * ⚠ `unit` is for §7.1's materials, which are consumable: a material's cost is
 * per unit of measure and has nothing to do with how long anything takes.
 */
export const RATE_UNITS = ["hour", "day", "unit"] as const;
export type RateUnit = (typeof RATE_UNITS)[number];

/**
 * One named rate, in force from a date.
 *
 * ⚠⚠ **`effectiveFrom` is the whole reason this is a list rather than a number.**
 * §7.1: "A rate change on 1 July does not retroactively restate last quarter's
 * costs." Resolving a rate therefore means asking for it *at a date*, and the
 * answer is the latest one in force on that date — never simply the newest.
 * `rateAt` is that question and the only supported way to ask it.
 *
 * ⚠ `null` means "from the beginning of time", so a pool nobody has dated still
 * resolves. A resource whose only rate is undated is the common first case and
 * must not read as unrated.
 */
export const RateSchema = z
  .object({
    id: idSchema("rate"),
    /** §7.1's "standard, overtime, weekend" — free text, not an enum. */
    name: z.string().min(1),
    amount: z.number(),
    unit: z.enum(RATE_UNITS).default("day"),
    effectiveFrom: z.string().nullable().default(null),
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  })
  .strict();
export type Rate = z.infer<typeof RateSchema>;

/**
 * A step in an availability profile — §7.1's "a crew that grows from 4 to 12 in
 * July".
 *
 * ⚠ A STEP, not a span: it states what capacity becomes on `from` and stays
 * until the next step. Spans would let two overlap and disagree, and there is no
 * sensible answer to "how available is this crew" when they do.
 */
export const CapacityStepSchema = z
  .object({
    from: z.string().nullable().default(null),
    /** §7.1's "hours/day or %". Hours where stated; percent otherwise. */
    hoursPerDay: z.number().nonnegative().nullable().default(null),
    percent: z.number().nonnegative().nullable().default(null),
    /** §7.1's crew headcount and equipment "quantity available". */
    count: z.number().nonnegative().nullable().default(null),
  })
  .strict();
export type CapacityStep = z.infer<typeof CapacityStepSchema>;

export const ResourceSchema = z
  .object({
    id: idSchema("resource"),
    kind: z.enum(RESOURCE_KINDS),
    name: z.string().min(1),

    // ── person ──────────────────────────────────────────────────────────────
    /**
     * §7.1's contact. ⚠ A declared string, worth what `collab.identity` is worth
     * — and the same kind of value §7.7's Owner cell holds, deliberately, so a
     * person can be a row's owner and a resource without the two being a join
     * nobody authored.
     */
    contact: z.string().default(""),
    role: z.string().default(""),

    // ── shared ──────────────────────────────────────────────────────────────
    /** §4.1's named calendar. `null` falls back to the project's. */
    calendarId: z.string().nullable().default(null),
    /** §8.3's cost code. Carried now, consumed by §8 later. */
    costCode: z.string().default(""),
    /** §7.1's "skills/tags", and what §7.5's filters will read. */
    tags: z.array(z.string()).default([]),
    rates: z.array(RateSchema).default([]),
    /**
     * §7.1's availability.
     *
     * ⚠⚠ **Empty for a material, and that is a rule rather than an omission.**
     * §7.1: "Consumable — no capacity curve." A material with an availability
     * profile would be levelled against in §7.6 as though pouring concrete twice
     * as fast needed twice as many bags at once, which is not what a consumable
     * is. Enforced below.
     */
    capacity: z.array(CapacityStepSchema).default([]),

    // ── equipment and material ──────────────────────────────────────────────
    /** §7.1's "mobilization lead time" and a material's "lead time". */
    leadTimeDays: z.number().nonnegative().default(0),
    /** §7.1's material "unit of measure". */
    unitOfMeasure: z.string().default(""),
    supplier: z.string().default(""),

    /**
     * §7.1's "External resources — a subcontractor's crew — exist in the pool
     * without those people holding accounts."
     *
     * ⚠ A flag, not an absence of `contact`: a subcontractor's foreman may well
     * have an email you send things to while having no seat on the licence, and
     * conflating "no account" with "no contact" would lose the address.
     */
    external: z.boolean().default(false),
  })
  .strict()
  .superRefine((r, ctx) => {
    if (r.kind === "material" && r.capacity.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["capacity"],
        message:
          "A material is consumable and has no capacity curve. Use lead time and unit cost instead.",
      });
    }
  });
export type Resource = z.infer<typeof ResourceSchema>;

/**
 * The rate named `name` in force on `date`, or `null`.
 *
 * ⚠⚠ **In force ON that date — not the newest.** §7.1's whole reason for dating
 * rates is that a change on 1 July must not restate June, so a June cost asks
 * for the June rate and gets it even though a July one exists. Returning the
 * latest would make every historical cost in the product wrong in the same
 * direction, and it would look right on any programme nobody had re-rated.
 *
 * ⚠ Undated rates (`effectiveFrom: null`) are in force from the beginning, so a
 * pool nobody has dated still resolves.
 *
 * ⚠ Ties go to the LAST one declared. Two rates of one name starting the same
 * day is an authoring mistake with no correct answer; picking deterministically
 * beats picking by array luck, and the pool panel is where it should be refused.
 */
export function rateAt(resource: Resource, name: string, date: string): Rate | null {
  let best: Rate | null = null;
  for (const rate of resource.rates) {
    if (rate.name !== name) continue;
    if (rate.effectiveFrom !== null && rate.effectiveFrom > date) continue;
    if (
      best === null ||
      (best.effectiveFrom ?? "") <= (rate.effectiveFrom ?? "")
    ) {
      best = rate;
    }
  }
  return best;
}

/** Every distinct rate name on a resource, for a rate picker (§7.3). */
export function rateNames(resource: Resource): string[] {
  return [...new Set(resource.rates.map((r) => r.name))];
}

/**
 * Capacity in force on `date`, or `null` where the resource states none.
 *
 * ⚠ Same rule as `rateAt`, for the same reason: §7.1's crew that grows in July
 * was not that size in May.
 */
export function capacityAt(resource: Resource, date: string): CapacityStep | null {
  let best: CapacityStep | null = null;
  for (const step of resource.capacity) {
    if (step.from !== null && step.from > date) continue;
    if (best === null || (best.from ?? "") <= (step.from ?? "")) best = step;
  }
  return best;
}

/**
 * Find a resource by id.
 *
 * ⚠⚠ **A miss is ORDINARY, not corruption.** The pool is workspace-level and a
 * sheet travels between workspaces, so opening a programme somebody sent you
 * means every assignment in it names a resource you do not have. Callers must
 * render that as "unknown resource", never drop the assignment — dropping it
 * would silently delete the sender's resourcing the first time the file was
 * saved, which is A16's file-as-truth failure in miniature.
 */
export function resolveResource(pool: Resource[], id: string): Resource | null {
  return pool.find((r) => r.id === id) ?? null;
}

/**
 * Parse a stored pool, discarding entries that no longer validate.
 *
 * ⚠ Takes the raw JSON **string**, matching `parseRuleSets` — `configLoad`
 * returns `string | null`, so a parser taking an already-decoded array would be
 * handed a string by its only caller and return an empty pool on every load.
 */
export function parseResources(json: string | null): Resource[] {
  if (!json) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: Resource[] = [];
  for (const entry of raw) {
    const parsed = ResourceSchema.safeParse(entry);
    // ⚠ Skipped rather than thrown: one unreadable resource must not cost a
    // person their whole pool, which is the rule `parseStoredCentres` follows.
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}
