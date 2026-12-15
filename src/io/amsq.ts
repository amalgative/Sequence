/**
 * The `.ammg` document — `plan.md` A15.
 *
 * A programme is the one artefact a scheduler will not risk, so the on-disk form
 * is a real database file rather than a re-serialised blob, on Draft's `.amdr`
 * pattern: **Rust owns the schema, TypeScript owns the cell content.** Rows and
 * columns are real tables so a partial load stays possible later; nothing in
 * Rust ever parses a cell.
 *
 * This module is the pure half — `Sheet` ⇄ document JSON, plus versioning. It has
 * no I/O, so the round trip can be tested without a filesystem.
 *
 * **What is written is what a person authored.** Dates, float and criticality are
 * recomputed on load and never stored (A5) — a file carrying stale computed dates
 * would show one answer on open and a different one the moment anything changed.
 */

import { SheetSchema, type Sheet } from "../model";
import { CommentSchema, type Comment } from "../model/comment";
import type { HistoryEntry } from "../model/history";
import { initialOrders } from "../model/order";
import { compactOrders } from "../model/rowOrder";
import { reconcileSystemColumns } from "../model/factory";
import type { ScopedValue } from "../model/settingScope";

/**
 * Bumped only when the *shape* changes in a way an older build cannot read.
 * Adding an optional field is not a bump; removing or re-meaning one is.
 *
 * ⚠ **9 — 0.6.5's resource calendars** (2026-10-18). The sheet carries `resourceCalendars` —
 * each person's own working week, hours and dated leave, by resource id (`model/resourceCalendar.ts`).
 * **A bump, not a fit into 8, and the reason is that 8 is RELEASED**: 0.6.4 ships at 8 with a
 * `.strict()` `SheetSchema`, so a 0.6.5 file carrying the key under 8 would be refused by 0.6.4 with
 * an unrecognised-key error naming nothing a person can act on — the exact failure the version
 * exists to turn into "written by a newer version". No existing optional field could hold it either:
 * the only place a calendar lives today is `schedule.calendars`, and a person's calendar put there
 * would be offered to 0.6.4's Calendar cells as an ordinary named calendar and its owner lost.
 * **The migration from 8 is the default**: an 8 opens with `resourceCalendars: {}`, which means
 * "nobody has a calendar of their own", so every older file schedules exactly as it did
 * (`resourceCalendarBaseline.test.ts`). Rust's `AMSQ_SCHEMA` moves to 9 beside this.
 * ⚠ **Also under 9, still unreleased: recurring tasks' `recurrences`** (2026-10-19) — each recurring
 * task's pattern and the occurrence rows it generated, keyed by the summary's row id
 * (`model/recurrence.ts`). **No bump of its own**: no released build ever wrote 9. `.default({})`, so a
 * 9 written before it still opens, and `{}` means nothing repeats. The occurrences themselves are
 * ordinary rows; Rust stores the pattern as sheet metadata, verbatim, like the calendars beside it.
 * ⚠ **And a SCENARIO's `recurrences`** (2026-10-19, editing a scenario's tasks): a fork carries its
 * recurring tasks' patterns, so they can be changed inside the scenario and come back when it is
 * adopted. Same rule — no released build wrote 9, and `.default({})` opens a 9 scenario written
 * before it with nothing repeating, which is what it held. `ScenarioSchema` is `.strict()`, so 0.6.4
 * would refuse the key — which 9 already turns into "written by a newer version".
 * ⚠ **And a saved VIEW's optional `board` and `calendar` settings** (2026-10-21, ruled: teach 0.6.5
 * now) — §6.3's lanes and swimlanes, §6.4's person filter (`model/view.ts`'s
 * `BoardViewSettingsSchema`). **0.6.6 writes them; 0.6.5 only READS them**, and keeps them through a
 * save untouched, so a 0.6.6 file opens in 0.6.5 and comes back with its views whole. **No bump**:
 * no released build ever wrote 9, and 0.6.5 learned the keys before it shipped. No default, so a view
 * without them is written without them; a value that does not parse is DROPPED, never a refusal
 * (`viewSettingsFile.test.ts`). Rust stores views inside the sheet metadata, verbatim — no change.
 *
 * ⚠ **8 — 0.6.4's dashboard widgets `costSummary` and `earnedValue`** (decided 2026-10-02: bump
 * to 8). The widget list is a strict discriminated union, so 0.6.3 refused a file holding one
 * with "Invalid discriminator value" while both builds wrote 7 and the gate let it through. Every
 * 0.6.4 file now says it needs 0.6.4, so an older build answers "written by a newer version".
 * ⚠ **Also under 8, still unreleased: §5.5's `lookAhead` settings** (2026-10-03 — length, start,
 * grouping, predecessors, print size; decided: remembered with the schedule). `SheetSchema` is
 * `.strict()`, so a build that predates the key refuses the file — which is exactly what 8 already
 * makes 0.6.3 do, with the right words. **No bump of its own**: the rule is that a version changes
 * when a RELEASED build could misread the file, and no released build ever wrote 8 — 0.6.4 is not
 * out, so every 0.6.4 build reads the key (`.default({})`, so an 8 written before it still opens).
 *
 * ⚠ **Also under 8, still unreleased: the dashboard widget `resourceLoad`** (2026-10-03 — §7.5's
 * heatmap for this schedule). Same mechanism as the cost widgets: the widget list is a strict
 * discriminated union, so 0.6.3 would refuse it with "Invalid discriminator value" — which 8 already
 * turns into "written by a newer version". **No bump of its own**, for the look-ahead settings'
 * reason: no released build ever wrote 8.
 *
 * ⚠ **Also under 8, still unreleased: §4.2's split task** (2026-10-07). A task's pauses live in a
 * new hidden SYSTEM COLUMN, `splits` (`model/splitCell.ts`, `2d after 3d`), so the row shape is
 * unchanged — `RowSchema` gains nothing, Rust stores the cell as the opaque JSON it stores every cell
 * as, and the sync wire carries it as an ordinary authored cell. What an older build would trip on
 * is the column's `system` value: `ColumnSchema.system` is a strict enum, so 0.6.3 refuses the file
 * — which 8 already turns into "written by a newer version". **No bump of its own**, for the
 * look-ahead settings' reason; Rust's `AMSQ_SCHEMA` stays 8 beside this. A file written before it
 * gains the column on open (`reconcileSystemColumns`) and schedules exactly as it did.
 *
 * ⚠ **Also under 8, still unreleased: SHORT row order keys** (2026-10-06 — `model/order.ts`'s
 * header). Appends step and bulk runs are balanced, so a 10,000-row programme's keys are a few
 * characters where they reached ~2,000 (the perf fixture's file: 13,346,708 → 3,373,160 bytes;
 * `largeScheduleTime.test.ts` pins it). **Not a shape change, so no
 * bump — and it would not need one even in a released build**: a key is still a non-empty string
 * of `a`–`z` not ending in `a`, `RowSchema` never bounded its length, Rust stores it verbatim
 * (`order_key TEXT`), and any build sorts any such strings correctly — an older build reads a
 * short key exactly as it reads a long one. ⚠ **On OPEN, a sheet with no `roomId` has any sibling
 * group holding a key past 32 characters re-keyed** (`compactOnOpen` below), deterministically
 * and with its order intact; the next save writes the short keys. A sheet WITH a room keeps every
 * key, because rewriting them would send one row op per row into the room.
 *
 * ⚠ **7 — the sheet carries §12.1's `reports`, §12.2's `dashboards` and §12.3's `snapshots`**
 * (all 0.6.2, one bump: no release wrote 7 before they joined it). §12.10's `packs`, and §11's
 * `automations`, `automationRuns` and §2.2's `lockedRows` joined 7 the same way (2026-09-24, still
 * unreleased). Same mechanism as 6: `SheetSchema` is
 * `.strict()`, so a build that predates the key refuses the whole file, and the gate turns that
 * into "written by a newer version of Sequence".
 * ⚠ §19's `savedSearches` joined 7 too (2026-09-24, still unreleased) — `.default([])`, no bump.
 * ⚠ **Also under 7, still unreleased: §6.5's `milestoneMaps` and §6.6's `media`**, both defaulting
 * to `[]`. `media` holds pictures EMBEDDED in the file (owner's ruling, 2026-09-23), each capped at
 * `MAX_MEDIA_BYTES` — downscaled to fit, never refused for size (`model/milestoneMap.ts`). A picture
 * made from a PDF records its `original.page`; the PDF's own bytes are not kept. And a saved VIEW
 * carries §6.6's Gantt `underlays` (default `[]`) — a view property, embedded like media.
 *
 * ⚠ **6 — the sheet carries §8.5's `cost` settings**, holding the EAC formula the
 * programme forecasts with. Same mechanism as 2 and 3, not as 4 and 5: `SheetSchema`
 * is `.strict()`, so a build that predates the key does not ignore it — it **refuses
 * the whole file** with an unrecognised-key error naming nothing a person can act on.
 * The gate turns that into "written by a newer version of Sequence".
 *
 * ⚠ It is a bump even though the field has a DEFAULT. A default decides what happens
 * when the key is ABSENT, which is the old-file-into-new-build direction and needs no
 * version at all; the direction that needs one is new file into old build, where the
 * default never runs because the parse fails first.
 *
 * ⚠ **5 — the file carries §13.1's COMMENTS.** Like history at 4, this is a bump for
 * a different reason from 2 and 3, and the difference is worth keeping straight. A
 * top-level key is not inside `SheetSchema`, so an older build does not refuse the
 * file — it opens it happily, **ignores the comments, and drops every one of them on
 * the next save**. The bump is what converts silent destruction of a conversation
 * into "written by a newer version of Sequence". The rule above excuses adding an
 * optional field; it does not excuse a field an older build will quietly discard.
 *
 * ⚠ **4 — the file carries §13.4's history**, for exactly that reason.
 *
 * ⚠ **3 — the sheet carries `roomId`** (`plan.md` A16). Same reason as 2 below: an
 * older build does not ignore the new key, it refuses the whole file.
 *
 * ⚠ **9 — §4.11's `hammock` system column.** Because `0.6.4` shipped with schema 8 and
 * `ColumnSchema.system` is a strict enum, an older 0.6.4 build cannot parse a column carrying
 * `system: "hammock"`. Bumping to 9 ensures 0.6.4 answers "written by a newer version" cleanly.
 *
 * ⚠ **10 — merged schema combining multi-sheet/hammock (schema 9 in `0.7.0`–`0.8.2`)
 * with `0.6.5`/`0.6.6` sheet metadata** (`resourceCalendars`, `recurrences`,
 * `scenario.recurrences`, and saved-view `board`/`calendar` settings). Bumped from `9` to
 * `10` because `0.7.0`–`0.8.2` already shipped at schema 9 with `.strict()` schemas that would
 * refuse those keys unnamed; schema 10 ensures older `0.7.x`–`0.8.x` builds answer "written by a
 * newer version of Sequence", while schema 1–9 files migrate via defaults.
 */
export const AMSQ_SCHEMA_VERSION = 10;

export interface AmsqDocument {
  schemaVersion: number;
  /** Which build wrote it — useful when a file behaves oddly two years from now. */
  writtenBy: string;
  sheet: Sheet;
  /**
   * §13.4's history — schema 4, `plan.md` D16's local half.
   *
   * ⚠ **Beside the sheet, not inside it.** History is about the sheet rather than
   * part of it: `SheetSchema` is what every store, renderer and diff consumes, and
   * a log growing inside it would be re-parsed, re-diffed and re-rendered on every
   * commit for the benefit of one panel.
   *
   * ⚠ **APPENDED by the writer, never replaced.** The store's log is bounded, so a
   * save that rewrote the file's history from memory would silently destroy the
   * older half of a long-lived programme's record. The desktop writer uses
   * `INSERT OR IGNORE` on the entry id; the web writer has no store to append to
   * and says so below.
   */
  history?: HistoryEntry[];
  /** How many entries the file holds, which may exceed what was handed back. */
  historyTotal?: number;
  /**
   * §13.1's comments — schema 5.
   *
   * ⚠ **Beside the sheet, for history's reason**: a conversation is *about* the
   * sheet rather than part of it, and `SheetSchema` is what every store, renderer
   * and diff consumes. A thread growing inside it would be re-parsed and re-diffed
   * on every keystroke for the benefit of one panel and one badge.
   *
   * ⚠ **REPLACED by the writer, not appended — the opposite of history**, and the
   * difference is the whole reason these two are not one mechanism. A history entry
   * is an immutable fact, so the desktop writer uses `INSERT OR IGNORE` and an entry
   * can never be revised. A comment is *mutable*: §13.1 has edit, resolve/unresolve,
   * reactions, and a delete that tombstones. `INSERT OR IGNORE` on a comment id would
   * make the first version of every comment permanent — an edit would appear to work
   * until the file was reopened, and a resolved thread would come back unresolved.
   *
   * ⚠ **A deleted comment is still written.** It is a tombstone, not an absence
   * (`model/comment.ts`): dropping it on save would let somebody remove their own
   * words from an audit by deleting and saving, which is the one thing §13.4's log
   * exists to prevent.
   */
  comments?: Comment[];
  /** Multi-sheet project sibling sheets (§1.1, D20); omitted on single-sheet documents. */
  sheets?: Sheet[];
  /** Per-project settings overrides (§18.1); omitted when empty. */
  projectSettings?: Record<string, ScopedValue>;
}

export class AmsqError extends Error {}

export function serialize(
  sheet: Sheet,
  writtenBy = "amalgative-sequence 0.1.0",
  history: HistoryEntry[] = [],
  comments: Comment[] = [],
  project?: { sheets?: Sheet[]; projectSettings?: Record<string, ScopedValue> },
): string {
  const sheets = project?.sheets && project.sheets.length > 1 ? project.sheets : undefined;
  const projectSettings =
    project?.projectSettings && Object.keys(project.projectSettings).length > 0
      ? project.projectSettings
      : undefined;
  const doc: AmsqDocument = {
    schemaVersion: AMSQ_SCHEMA_VERSION,
    writtenBy,
    sheet,
    history,
    comments,
    ...(sheets ? { sheets } : {}),
    ...(projectSettings ? { projectSettings } : {}),
  };
  return JSON.stringify(doc);
}

/**
 * The comments a file carries.
 *
 * ⚠ **A bad comment is SKIPPED and the rest still load** — `historyOf`'s discipline,
 * and for a stronger version of its reason. A programme's value is the schedule;
 * refusing to open one because a single thread is malformed trades something
 * irreplaceable for something merely useful.
 *
 * ⚠ **Parsed through `CommentSchema`, not trusted as-shaped.** History gets a
 * hand-rolled field check because Rust hands its entries back verbatim; comments go
 * through the real schema because the defaults matter — `parentId`, `reactions`,
 * `resolvedAt` and the rest all have them, and a comment that reached the store
 * without `reactions` would throw the first time somebody clicked an emoji.
 */
export function commentsOf(json: string): Comment[] {
  try {
    const doc = JSON.parse(json) as Partial<AmsqDocument>;
    const out: Comment[] = [];
    for (const raw of doc.comments ?? []) {
      const parsed = CommentSchema.safeParse(raw);
      if (parsed.success) out.push(parsed.data);
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * The history a file carries, ignoring anything that will not parse.
 *
 * ⚠ **A bad entry is SKIPPED and the rest still load**, on the same discipline the
 * permission model and the output templates follow. A history is the last thing
 * that should be able to make a programme unopenable — the file's value is the
 * schedule, and refusing the whole document because one log line is malformed
 * trades something irreplaceable for something that is merely useful.
 */
export function historyOf(json: string): { entries: HistoryEntry[]; total: number } {
  try {
    const doc = JSON.parse(json) as Partial<AmsqDocument>;
    const entries = (doc.history ?? []).filter(
      (e): e is HistoryEntry =>
        !!e && typeof e.id === "string" && typeof e.at === "number" && typeof e.rowId === "string",
    );
    return { entries, total: typeof doc.historyTotal === "number" ? doc.historyTotal : entries.length };
  } catch {
    return { entries: [], total: 0 };
  }
}

export function deserialize(json: string): Sheet {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new AmsqError("This file is not a readable Amalgative Sequence document.");
  }
  const doc = raw as Partial<AmsqDocument>;
  if (typeof doc?.schemaVersion !== "number") {
    throw new AmsqError("This file is missing its schema version — it may not be an Amalgative Sequence document.");
  }
  if (doc.schemaVersion > AMSQ_SCHEMA_VERSION) {
    // Refuse rather than half-read it. Opening a newer file with an older build
    // and silently dropping the fields it did not understand is how a programme
    // loses its constraints and nobody notices until the dates move.
    throw new AmsqError(
      `This file was written by a newer version of Sequence (schema ${doc.schemaVersion}; ` +
        `this build reads ${AMSQ_SCHEMA_VERSION}). Update Sequence to open it.`,
    );
  }
  const parsed = SheetSchema.safeParse(migrateRowOrder(doc.sheet));
  if (!parsed.success) {
    throw new AmsqError(`This file's contents could not be read: ${parsed.error.issues[0]?.message}`);
  }
  // ⚠ §2.3's system columns are reconciled on OPEN. A file written before a
  // system column existed must gain it, or a capability added in one release
  // never reaches a programme written by the previous one. Additive only — the
  // file's own order, widths and visibility are untouched.
  return compactOnOpen(reconcileSystemColumns(parsed.data));
}

/**
 * Deserialize a full multi-sheet project document (backwards-compatible with
 * single-sheet `.amsq` / `.ammg` files).
 */
export function deserializeProject(json: string): {
  sheet: Sheet;
  sheets: Sheet[];
  projectSettings: Record<string, ScopedValue>;
} {
  const primary = deserialize(json);
  const doc = JSON.parse(json) as Partial<AmsqDocument>;

  const sheets: Sheet[] = [];
  if (Array.isArray(doc.sheets)) {
    for (const rawSheet of doc.sheets) {
      const parsed = SheetSchema.safeParse(migrateRowOrder(rawSheet));
      if (parsed.success) {
        sheets.push(compactOnOpen(reconcileSystemColumns(parsed.data)));
      }
    }
  }
  const idx = sheets.findIndex((s) => s.id === primary.id);
  if (idx >= 0) sheets[idx] = primary;
  else sheets.unshift(primary);

  const projectSettings: Record<string, ScopedValue> = {};
  if (doc.projectSettings && typeof doc.projectSettings === "object" && !Array.isArray(doc.projectSettings)) {
    for (const [k, v] of Object.entries(doc.projectSettings)) {
      if (v && typeof v === "object" && "value" in v) {
        projectSettings[k] = {
          value: (v as { value: unknown }).value,
          ...((v as { locked?: unknown }).locked === true ? { locked: true } : {}),
        };
      }
    }
  }

  return { sheet: primary, sheets, projectSettings };
}

/**
 * Shorten the sibling keys of a file written before 2026-10-06 — ONLY when the sheet has no room.
 *
 * ⚠ See `rowOrder.ts`'s `compactOrders` for the rules, and schema 8's note above for why this is
 * not a format change. In short: a group with a key past `ORDER_KEY_COMPACT_LENGTH` is re-keyed
 * deterministically with its order intact; a sheet with a `roomId` keeps every key, because
 * there each rewritten key is a row op and the room would be flooded with a renumber.
 * ⚠ Returns the sheet itself when nothing was long, so an ordinary open allocates nothing.
 */
function compactOnOpen(sheet: Sheet): Sheet {
  if (sheet.roomId !== "") return sheet;
  const rows = compactOrders(sheet.rows);
  return rows === sheet.rows ? sheet : { ...sheet, rows };
}

/**
 * Give a pre-D14 sheet its sibling keys — the schema-1 → schema-2 migration.
 *
 * Before D14 a row's position among its siblings *was* its index in `sheet.rows`.
 * The keys are therefore assigned by that index, through `initialOrders`, which is
 * deterministic: **the same file yields the same keys on every client, without them
 * having spoken.** That is the whole property this migration has to deliver. Two
 * schedulers who open the same emailed `.ammg` and then connect to the same room
 * must already agree about the order; if the keys were minted from a clock, a
 * counter or a random source, they would not, and the first structural op either
 * sent would reorder the other's programme.
 *
 * Assigning across the WHOLE array rather than per parent is deliberate — see
 * `rowOrder.ts`'s `withInitialOrders`. A file written depth-first (which is the only
 * kind this product writes) has every sibling group in increasing array order, so
 * flat keys increase within each group too.
 *
 * ⚠ **A file with keys on SOME rows is refused rather than patched.** No build
 * produces one: schema 1 writes none and schema 2 writes all, and a row that arrives
 * from a room always carries one. So a mixture means the file has been altered by
 * something that did not understand it, and guessing the missing keys would silently
 * assert an order nobody authored. `plan.md` invariant 8 — no silent anything.
 */
function migrateRowOrder(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const sheet = raw as { rows?: unknown };
  if (!Array.isArray(sheet.rows)) return raw;

  const rows = sheet.rows as unknown[];
  const hasOrder = (r: unknown): boolean =>
    typeof r === "object" && r !== null && typeof (r as { order?: unknown }).order === "string";
  const keyed = rows.filter(hasOrder).length;
  if (keyed === rows.length) return raw;
  if (keyed > 0) {
    throw new AmsqError(
      `This file's rows are inconsistent: ${keyed} of ${rows.length} carry a sort key. ` +
        `It was not written by any version of Sequence.`,
    );
  }

  const orders = initialOrders(rows.length);
  return {
    ...sheet,
    rows: rows.map((r, i) =>
      typeof r === "object" && r !== null ? { ...(r as object), order: orders[i] } : r,
    ),
  };
}

/** A default filename from the sheet's own name — never "Untitled" if avoidable. */
export function suggestedFilename(sheet: Sheet): string {
  const base = sheet.name.trim().replace(/[^\w\- ]+/g, "").replace(/\s+/g, "-") || "schedule";
  return `${base}.amsq`;
}
