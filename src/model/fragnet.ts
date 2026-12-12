/**
 * §5.6's fragnets and impact records.
 *
 * > §5.6: *"**Fragnet insertion** — model a delay event as a small set of rows
 * > with logic, insert it into a scenario (§4.10), recalculate, and record the
 * > effect on the project finish. The before/after and the inserted rows are
 * > captured together as a **named impact record**."*
 *
 * ## ⚠⚠ A fragnet is a TEMPLATE, and §8.6 is what settles that
 *
 * §5.6 alone reads as though a fragnet might be a one-off edit — rows typed
 * straight into a scenario. §8.6 decides it: *"A change with a time impact may
 * **carry** a fragnet (§5.6) that is **inserted on approval**, in a scenario
 * first."* A thing that can be carried by a change record and inserted later
 * exists before, and independently of, any insertion.
 *
 * So its rows hold **local ids**, not row ids, and take real ones when inserted.
 * The same fragnet can be inserted twice — into two scenarios, or twice into one
 * to model a delay recurring — and neither insertion knows about the other.
 *
 * ⚠ **It is inserted into a SCENARIO, never into the live programme.** §5.6 says
 * so, §8.6 repeats it ("in a scenario first"), and it is the point: a delay event
 * is a hypothesis until somebody accepts it. §4.10's merge is how it stops being
 * one.
 */

import { z } from "zod";
import { idSchema } from "./ids";
import type { Row } from "./row";

/**
 * One row of a fragnet.
 *
 * ⚠ `localId` is unique WITHIN the fragnet and means nothing outside it. Storing
 * real row ids here would make a fragnet insertable exactly once, and would tie a
 * reusable delay pattern to the programme it was first drawn on.
 */
export const FragnetRowSchema = z
  .object({
    localId: z.string().min(1),
    name: z.string().min(1),
    /** Working days, in `spec.md` §4.2's notation — "5d", "3ed". */
    duration: z.string().default("1d"),
    /**
     * Other rows of THIS fragnet that must finish first, by `localId`.
     *
     * ⚠ A row with none attaches to the insertion point — see `insertFragnet`.
     * That is what makes a fragnet hang off the programme rather than float.
     */
    after: z.array(z.string()).default([]),
  })
  .strict();
export type FragnetRow = z.infer<typeof FragnetRowSchema>;

export const FragnetSchema = z
  .object({
    id: idSchema("fragnet"),
    /** `Late steel delivery`, not "Fragnet 2" — §5.1's naming rule. */
    name: z.string().min(1),
    note: z.string().default(""),
    rows: z.array(FragnetRowSchema).default([]),
  })
  .strict();
export type Fragnet = z.infer<typeof FragnetSchema>;

/**
 * §5.6's "named impact record" — the before/after and the inserted rows,
 * captured together.
 *
 * ⚠ "Captured **together**" is the clause. A project finish that moved and a set
 * of rows that appeared are two facts; the record is the claim that one caused
 * the other, and it is worthless if either half can be read without the other.
 */
export const ImpactRecordSchema = z
  .object({
    id: idSchema("impact"),
    name: z.string().min(1),
    /** ISO instant, supplied by the caller — the model never reads a clock. */
    createdAt: z.string(),
    fragnetId: z.string().min(1),
    scenarioId: z.string().min(1),
    /** The real row ids the insertion minted. */
    insertedRowIds: z.array(z.string()).default([]),
    /** ⚠ Empty where the scenario would not schedule — see `blocked`. */
    projectFinishBefore: z.string().default(""),
    projectFinishAfter: z.string().default(""),
    /** Calendar days the finish moved. Positive is later. */
    deltaDays: z.number().default(0),
    /**
     * ⚠ Why no effect could be measured, when that is the case. An impact record
     * whose delta is 0 because the engine refused is not the same as one whose
     * delta is 0 because the delay absorbed into float — and the second is a
     * genuinely interesting finding a reader must not confuse with the first.
     */
    blocked: z.string().default(""),
  })
  .strict();
export type ImpactRecord = z.infer<typeof ImpactRecordSchema>;

/**
 * Turn a fragnet into real rows, hung off `attachToRowId`.
 *
 * ⚠ `mintRowId` is injected — this module is pure and the caller owns identity,
 * the same arrangement `forkScenario` uses for a scenario's own id.
 *
 * ⚠ A fragnet row with no `after` becomes a successor of the insertion point; one
 * with `after` becomes a successor of those rows instead. So a two-row fragnet
 * attached to "Erect steel" reads: Erect steel → row 1 → row 2, which is what
 * modelling a delay event actually means.
 *
 * ⚠⚠ **An unknown `after` is DROPPED, not silently retargeted at the insertion
 * point.** Retargeting would quietly change the fragnet's logic into something
 * the author did not draw — and a delay event whose network is wrong produces an
 * impact figure that is wrong in the direction nobody checks. The dropped links
 * are returned so a caller can say so.
 */
export function insertFragnet(
  fragnet: Fragnet,
  attachToRowId: string,
  /**
   * The rows the fragnet is being inserted among — needed to SPLICE it into the
   * logic rather than hang it beside. See `rewiredRowIds`.
   */
  existingRows: Row[],
  columns: { id: string; system?: string | null }[],
  mintRowId: () => string,
  order: (index: number) => string,
): { rows: Row[]; inserted: string[]; droppedLinks: string[]; rewiredRowIds: string[] } {
  const nameCol = columns[0]?.id;
  const durCol = columns.find((c) => c.system === "duration")?.id;
  const predCol = columns.find((c) => c.system === "predecessors")?.id;

  const realId = new Map<string, string>();
  for (const r of fragnet.rows) realId.set(r.localId, mintRowId());

  const droppedLinks: string[] = [];
  const rows: Row[] = fragnet.rows.map((r, i) => {
    const predecessors: string[] = [];
    if (r.after.length === 0) {
      predecessors.push(`${attachToRowId}:FS:0`);
    } else {
      for (const localId of r.after) {
        const target = realId.get(localId);
        if (!target) {
          droppedLinks.push(`${r.localId} → ${localId}`);
          continue;
        }
        predecessors.push(`${target}:FS:0`);
      }
      // ⚠ If every link was dropped the row would float free of the programme,
      // which is worse than the wrong parent: it would not delay anything and
      // the impact would read as zero. Attach it to the insertion point and let
      // `droppedLinks` say what happened.
      if (predecessors.length === 0) predecessors.push(`${attachToRowId}:FS:0`);
    }

    const cells: Record<string, unknown> = {};
    if (nameCol) cells[nameCol] = r.name;
    if (durCol) cells[durCol] = r.duration;
    if (predCol) cells[predCol] = predecessors;

    return {
      id: realId.get(r.localId)!,
      parentId: null,
      order: order(i),
      cells,
    } as Row;
  });

  /**
   * ⚠⚠ **SPLICE, do not append — found by driving, and the module's own comment
   * predicted it.** The first version only made the fragnet's head a successor of
   * the insertion point. Nothing depended on the fragnet, so it dangled beside
   * the chain and **a thirteen-day delay event reported an impact of 0d** —
   * precisely the "delays nothing, reads as a confident zero" failure the orphan
   * guard above was written to prevent, arriving at the level of the whole
   * fragnet instead of one row.
   *
   * "Insert it into a scenario" means into the LOGIC. Whatever followed the
   * insertion point now follows the fragnet's tail, which is what makes the delay
   * propagate — and what delay analysis means by inserting a fragnet at all.
   *
   * ⚠ The TAIL is every fragnet row nothing else in the fragnet waits on. A
   * fragnet that forks into two branches has two tails, and both must be
   * satisfied before the original successor runs.
   */
  const waitedOn = new Set(fragnet.rows.flatMap((r) => r.after));
  const tailIds = fragnet.rows
    .filter((r) => !waitedOn.has(r.localId))
    .map((r) => realId.get(r.localId)!);

  const rewiredRowIds: string[] = [];
  const spliced = existingRows.map((row) => {
    if (!predCol || tailIds.length === 0) return row;
    const links = row.cells[predCol];
    if (!Array.isArray(links)) return row;
    // ⚠ Matches the row id inside `<rowId>:<type>:<lag>`, so a link of any type
    // or lag is re-pointed rather than only plain FS ones.
    if (!links.some((l) => typeof l === "string" && l.startsWith(`${attachToRowId}:`))) return row;

    rewiredRowIds.push(String(row.id));
    const rest = links.filter((l) => !(typeof l === "string" && l.startsWith(`${attachToRowId}:`)));
    return {
      ...row,
      cells: { ...row.cells, [predCol]: [...rest, ...tailIds.map((id) => `${id}:FS:0`)] },
    };
  });

  return {
    rows: [...spliced, ...rows],
    inserted: rows.map((r) => String(r.id)),
    droppedLinks,
    rewiredRowIds,
  };
}
