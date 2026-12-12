/**
 * §16.2's phase colouring — the schedule-status document. `plan.md` D19.
 *
 * ## ⚠⚠ This coupling runs MANAGE → BUILD, and it is the first that does
 *
 * `quantityLink.ts` is vendored INTO this repo because Build authors it. This one is the
 * mirror: **Sequence authors the shape and Build vendors it**, on the same rule — *the product
 * that AUTHORS a shape owns it* — settled by the clause both specs carry. §16.2, and Build's
 * §18.3: **"Build owns the quantity, because it is derived from geometry; Sequence owns the
 * duration and the cost."** A status is made of dates, so it starts here.
 *
 * ⚠ **Do not add a field here to suit Build.** That produces a writer emitting documents
 * nobody reads, which is `quantityLink.ts`'s warning pointing the other way.
 *
 * ## ⚠⚠ It carries DATES, and the status is a CONVENIENCE — `plan.md` §10.4
 *
 * A status is computed **at** a date; the 4D scrub is a date **slider**. A document carrying
 * only "this phase is in progress" could colour the one date Sequence picked and no other, so
 * the scrub would need a round trip per frame — and phase colouring built that way would be
 * thrown away the day the scrub is un-parked.
 *
 * So every entry carries its dates, `statusAt` derives the status at any date, and `status` is
 * that same function evaluated at `dataDate`. ⚠⚠ **`status` is therefore true BY
 * CONSTRUCTION, not by a second opinion** — the one thing a redundant field must never be.
 * `scheduleStatus.test.ts` pins it. **When they could differ, the dates win**: a scrub sliding
 * onto the data date must not jump to a different colour than the colouring already shows.
 *
 * ## ⚠ `percentComplete` does NOT feed the status, and that is not an oversight
 *
 * A percentage has **no date attached**. "40% complete" is a fact about the data date and
 * answers nothing about any other date, so feeding it into `statusAt` would make the scrub
 * report the same partial progress at every point on the slider. It travels because §4.7
 * authors it and Build can shade or label with it — never to decide what colour a thing is.
 *
 * ⚠ **Consequence worth knowing:** a row reporting percent with no actual dates is `notStarted`
 * here until its planned start passes, while Sequence's own grid may call it in progress on
 * §4.7's rule. That is the deliberate cost of one rule applied at every date, and the document
 * says which it means rather than carrying both answers.
 *
 * ## ⚠ Two keys, because one leaves work uncoloured with no way to say why
 *
 * `ExportedLink` carries `elementCount` but **no element ids**, so Sequence cannot address a Build
 * element at all. The only keys Build can resolve back to its own elements are:
 *
 * - the **phase NAME** — `quantityLink.ts`'s rule in the other direction, *"what crosses is the
 *   NAME, and nothing else"*, because a phase id is client-prefixed and means nothing across
 *   the boundary; and
 * - the **link id**, which is finer.
 *
 * ⚠ A phase covers elements no Sequence row is bound to; a link covers a row that sits in no
 * phase. Dropping either key leaves one of those silently uncoloured.
 */

import { z } from "zod";

/**
 * ⚠ **The engine's own `TaskStatus`, deliberately the same three words.** A document that
 * invented a fourth state, or renamed one, would be Sequence disagreeing with itself across its
 * own boundary. "Unknown" is **not** here: it is what BUILD produces for an element this
 * document never mentions, and an entry that exists always has a status.
 */
export const SCHEDULE_STATUSES = ["notStarted", "inProgress", "complete"] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

/** What an entry's `key` names. ⚠ See the header: both, and for different gaps. */
export const STATUS_ENTRY_KINDS = ["phase", "link"] as const;
export type StatusEntryKind = (typeof STATUS_ENTRY_KINDS)[number];

/**
 * ⚠ Bumped only when a change would make Sequence and Build disagree about what a status MEANS,
 * never for a field a consumer can ignore — `QUANTITY_LINK_SCHEMA_VERSION`'s rule, and
 * `SHEET_SCHEMA_VERSION`'s before it.
 */
export const SCHEDULE_STATUS_SCHEMA_VERSION = 1;

export const ScheduleStatusEntrySchema = z
  .object({
    kind: z.enum(STATUS_ENTRY_KINDS),
    /** A §15.1 phase NAME, or a Build link id. ⚠ Opaque here either way. */
    key: z.string().min(1),
    /** Planned, `YYYY-MM-DD`. ⚠ From the engine, never from `row.cells` (A5). */
    start: z.string().min(1),
    finish: z.string().min(1),
    /** §4.7's actuals. ⚠ Both OPTIONAL in the sheet, so both nullable here. */
    actualStart: z.string().nullable(),
    actualFinish: z.string().nullable(),
    /** §4.7, duration-based, 0–100. ⚠ A fact about the data date only — see the header. */
    percentComplete: z.number().min(0).max(100),
    /** ⚠ `statusAt(entry, dataDate)`, carried for a reader that never slides. */
    status: z.enum(SCHEDULE_STATUSES),
  })
  .strict();

export type ScheduleStatusEntry = z.infer<typeof ScheduleStatusEntrySchema>;

export const ScheduleStatusDocumentSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    project: z.object({ name: z.string(), number: z.string() }).strict(),
    /**
     * ⚠ **Nullable, and a reader must handle it.** A sheet with no data date has recorded no
     * progress, so every `status` is the plan's answer. Build may not substitute today's date:
     * that would present an assumption as the schedule's own claim.
     */
    dataDate: z.string().nullable(),
    entries: z.array(ScheduleStatusEntrySchema),
  })
  .strict();

export type ScheduleStatusDocument = z.infer<typeof ScheduleStatusDocumentSchema>;

/**
 * The status of one entry at one date — **the whole of the 4D scrub, and of the colouring**.
 *
 * ⚠⚠ **This function is part of the coupling and must stay byte-identical across the seam**,
 * the discipline `plan.md` D18 records for `commentEntityKey`. If Build derived the status its
 * own way, a scrub and a colouring over the same document would disagree about the same wall,
 * and §16.2's *"otherwise the colouring is a confident lie"* would have arrived by the one
 * route nobody was watching.
 *
 * ## ⚠⚠ Up to the data date the schedule REPORTS; past it, it PROJECTS
 *
 * This is the rule the whole function turns on, and getting it wrong is not subtle: a phase
 * planned to begin on the data date, with 0% and no actual start, read as **in progress** — the
 * plan being treated as evidence that work had begun. Sequence's own engine called the same row
 * `notStarted`, so the document contradicted the thing that produced its dates.
 *
 * ⚠ **The plan is intent, not evidence.** At or before the data date the only evidence anything
 * happened is §4.7's actuals; after it there is nothing *but* the plan, and projecting from it is
 * exactly what a scrub sliding into the future is for. So the same slider shows **what happened**
 * behind the data date and **what is meant to happen** ahead of it, which is what a 4D scrub is.
 *
 * ⚠ **An ACTUAL beats the plan, and its absence does not** — in the future half. A row with an
 * actual start has begun whatever the plan said; a row with none may simply be on a sheet that
 * does not track actuals, which §4.7 permits, so ahead of the data date the plan still answers.
 *
 * ⚠ **A recorded actual in the FUTURE of `date` means `notStarted` at `date`** — the row began
 * later than the date being asked about. Reading the planned start instead would colour work as
 * under way before it started, which is the lie in the direction nobody notices.
 *
 * ⚠ **Dates are `YYYY-MM-DD` and compared as STRINGS.** That ordering is correct for this
 * format and needs no parsing; comparing `Date` objects here would introduce a timezone into a
 * question that has none.
 */
export function statusAt(
  entry: Pick<ScheduleStatusEntry, "start" | "finish" | "actualStart" | "actualFinish">,
  date: string,
  dataDate: string | null,
): ScheduleStatus {
  if (entry.actualFinish !== null && date >= entry.actualFinish) return "complete";
  // ⚠ Both arms, so a started row never falls through to the plan: a row whose actual start is
  // after `date` had NOT started then, and the planned start must not answer for it.
  if (entry.actualStart !== null) return date >= entry.actualStart ? "inProgress" : "notStarted";
  // ⚠⚠ **Nothing is reported, and `date` is not in the future — so nothing has STARTED.** Up to
  // the data date the schedule reports; past it, it projects. Letting the plan answer here is
  // what made a row with 0% and no actual start read as under way on the very day it was
  // supposed to begin, contradicting the engine that produced its dates.
  if (dataDate === null || date <= dataDate) return "notStarted";
  if (date < entry.start) return "notStarted";
  // ⚠ `>=` on the finish, not `>`: a task is done at the end of its finish date, and `>` leaves
  // a one-day band where a finished task colours as in progress on the day it finished.
  if (date >= entry.finish) return "complete";
  return "inProgress";
}

/** What reading a document produced. ⚠ Mirrors `quantityLink.ts`'s `ReadResult`. */
export type ScheduleStatusReadResult =
  | { readonly document: ScheduleStatusDocument; readonly warning: string | null }
  | { readonly refused: string };

/**
 * Read a schedule-status document.
 *
 * ⚠ **Carried on the AUTHORING side so Build vendors a whole answer**, and so the drift test
 * has something to compare. Sequence does not read these itself — it writes them.
 *
 * ⚠ A version mismatch is reported and the document is still read; a document that does not
 * parse is refused outright. `readQuantityLinkDocument`'s rule, and for its reason: half a
 * status document would colour whatever survived the misreading, and a model confidently
 * coloured from a partial schedule is worse than an uncoloured one.
 */
export function readScheduleStatusDocument(text: string): ScheduleStatusReadResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { refused: "That file is not a schedule-status document (it is not JSON)." };
  }
  const parsed = ScheduleStatusDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      refused:
        "That file is not a schedule-status document — " +
        `${parsed.error.issues[0]?.path.join(".") || "(root)"}: ${parsed.error.issues[0]?.message}`,
    };
  }
  const doc = parsed.data;
  const warning =
    doc.schemaVersion === SCHEDULE_STATUS_SCHEMA_VERSION
      ? null
      : `This file was written for schedule-status schema ${doc.schemaVersion}; this build reads ` +
        `${SCHEDULE_STATUS_SCHEMA_VERSION}. It was read anyway — the shape matched — but a newer ` +
        "Sequence may mean something by a field this version ignores.";
  return { document: doc, warning };
}

/**
 * Serialize for writing.
 *
 * ⚠ **Deterministic and UNTIMESTAMPED**, which is Build's own discipline for the quantity
 * document and worth copying rather than reinventing: two exports of an unchanged schedule are
 * byte-identical, so `diff` over them means something, and no reader is given a timestamp to
 * mistake for evidence that the schedule is current.
 */
export function serializeScheduleStatus(document: ScheduleStatusDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}
