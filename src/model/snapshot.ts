import { z } from "zod";
import { idSchema } from "./ids";

/**
 * §12.3 — a **snapshot**: a report or dashboard FROZEN as a dated, named, immutable record.
 *
 * > §12.3: *"Monthly reporting is contractual; a report that silently restates last month's
 * > numbers when you reopen it is worse than useless."*
 *
 * ⛔ So a snapshot stores the COMPUTED RESULT — the rows and numbers as they were — never the
 * query. Re-running the report later would restate it against today's schedule, which is the exact
 * failure the clause names. Nothing edits a snapshot; it can be deleted (a mistake), and that is
 * one undo step like every other deletion.
 *
 * ⚠ `content` is this product's own output (`ReportResult` / `DashboardData`, and for a
 * dashboard the Gantt pages it drew), stored as-is so the frozen view and its export draw exactly
 * what was frozen. It is not re-validated field by field: a future build adding a field to a
 * result must still open last month's snapshot.
 *
 * ⚠ Saved on the sheet, like reports and dashboards (file schema 7, no release has written it).
 */
/** What a snapshot can freeze: a §12.1 report, a §12.2 dashboard, or a §12.10 pack (its finished pages). */
export const SNAPSHOT_KINDS = ["report", "dashboard", "pack"] as const;

export const SnapshotSchema = z
  .object({
    id: idSchema("snapshot"),
    kind: z.enum(SNAPSHOT_KINDS),
    /** The report or dashboard it froze — kept even if that is later deleted. */
    sourceId: z.string(),
    sourceName: z.string(),
    /** §12.3's "#14": 1, 2, 3 … per source, never reused. */
    number: z.number().int().min(1),
    name: z.string().min(1),
    /** The schedule's data date when it was taken — `null` when none was set, and said so. */
    dataDate: z.string().nullable(),
    takenAt: z.string(),
    takenBy: z.string().optional(),
    content: z.unknown(),
  })
  .strict();
export type Snapshot = z.infer<typeof SnapshotSchema>;
