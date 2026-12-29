/**
 * §19's global search, over the OPEN schedule — the index and the query.
 *
 * ⛔ Owner's ruling, 2026-09-24: rows (every column's DISPLAYED text, derived dates included),
 * comments, reports, dashboards, packs, snapshots by name, views, conditional-formatting rules and
 * settings; with type facets; jumping to what it finds; keyboard first; fast on a few thousand rows.
 *
 * ⚠ Pure. The conductor and the search box hand it the sheet, the schedule result, the formula
 * results and the comments; nothing here reads a store or a clock.
 *
 * ## ⚠⚠ Why a row's text is computed HERE rather than read from `row.cells`
 *
 * A search for "2026-10-14" must find the row the GRID shows finishing on the 14th, and a finish
 * date is never in a cell (A5): it lives in the schedule result. So is a formula's value, a
 * predecessor written as a row number, a resource name and a cost. `rowTexts` follows the grid's
 * `cellText` branch for branch — sheet-backed first, then predecessors, then formulas, then the
 * formatted cell — and the engine columns through `derivedCellText`, the one definition the
 * grid, the detail panel and the page already share. A date column is ALSO indexed by its stored
 * ISO form, so "2026-10-14" finds it whatever the date format setting shows.
 *
 * ## ⚠ Index once, update cheaply
 *
 * `SearchIndex.update` rebuilds only what changed. The sources are split into groups — rows,
 * comments, the sheet's named objects, settings — and a group whose inputs are the same objects
 * as last time is not touched. Inside the row group a row is reused when it is the same object
 * with the same schedule result and formula values; an edit to one cell rebuilds one row. A
 * query then walks prepared, lower-cased text and does no formatting at all.
 */

import type { Sheet, Row, Column } from "../model";
import type { Comment } from "../model/comment";
import type { HistoryEntry } from "../model/history";
import type { Baseline } from "../model/baseline";
import type { DisplayFormat } from "../model/displayFormat";
import type { SheetBackedReader } from "../model/sheetBacked";
import type { TaskResult } from "./schedule/types";
import { formatCell } from "../model/coerce";
import { derivedCellText } from "../model/derived";
import { isDerivedColumn } from "../model/column";
import { formatPredecessorCell, readLinks } from "../model/predecessorCell";
import { scenarioThreadOf } from "../model/scenarioShare";
import { rowLabel } from "../model/rowLabel";
import { SETTINGS_TREE } from "../model/settingsTree";
import { SEARCH_KINDS, SEARCH_KIND_LABELS, type SearchKind } from "../model/savedSearch";
import { formulaError, formulaValue, type EvaluationResult } from "./formula/evaluate";
import { formulaSource } from "./formula/parse";

export { SEARCH_KINDS, SEARCH_KIND_LABELS, type SearchKind };

/** One searchable piece of text, and what to call it in a result. */
export interface SearchField {
  label: string;
  text: string;
  /** For a row: the column it came from, so a jump can select that cell. */
  columnId?: string;
}

/** One thing search can find. */
export interface SearchDoc {
  kind: SearchKind;
  /** The thing's own id — a row id, a report id, a setting's path. */
  id: string;
  title: string;
  /** Where it lives, for a person: "Row 12", "Comment on Excavate", "Settings ▸ General". */
  where: string;
  fields: SearchField[];
  /** A comment's row, so the jump can select it. `null` for the sheet's own conversation. */
  rowId?: string | null;
  /** Present when the hit comes from a sibling sheet in a multi-sheet project. */
  sheetId?: string;
  sheetName?: string;
}

export interface SiblingSearchSource {
  sheet: Sheet;
  derived?: { tasks: Map<string, TaskResult> } | null;
  formulas?: EvaluationResult | null;
}

/** Everything the index reads. The caller gathers it; nothing here fetches. */
export interface SearchSources {
  sheet: Sheet;
  derived?: { tasks: Map<string, TaskResult> } | null;
  formulas?: EvaluationResult | null;
  comments?: readonly Comment[];
  history?: readonly HistoryEntry[];
  displayFormat?: DisplayFormat;
  baseline?: Baseline;
  /** §8.2's cost per row. ⚠ Pass it or the Cost column is searched blank. */
  costOf?: (rowId: string) => number | null | undefined;
  /** Sheet-backed columns — quantities and assignments. */
  backed?: SheetBackedReader;
  /**
   * Anything `costOf` and `backed` depend on that the sheet does not carry — the resource pool.
   * ⚠ Compared by identity: pass the same object while it is unchanged, or every update rebuilds
   * every row.
   */
  context?: unknown;
  /** Include §18.2's settings. Default true. */
  settings?: boolean;
  /** Sibling sheets in a multi-sheet project. */
  siblingSheets?: readonly SiblingSearchSource[];
  /** Discovered workspace rooms (cached from GET /workspace/sheets or live collab connection). */
  workspaceRooms?: readonly { roomId: string; projectId?: string; sheetIds?: readonly string[]; updatedAt?: number }[];
}

// ── folding ─────────────────────────────────────────────────────────────────────────────────

/**
 * Lower-case and drop accents, keeping ONE code unit per code unit — so a match found in the
 * folded text is at the same offsets in the original, which is what highlighting needs.
 * ⚠ ASCII takes the fast path; only a string with anything else in it goes character by character.
 */
export function fold(s: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7f]*$/.test(s)) return s.toLowerCase();
  let out = "";
  for (const c of s) {
    const f = c.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (f.length === c.length) out += f;
    else {
      const l = c.toLowerCase();
      out += l.length === c.length ? l : c;
    }
  }
  return out;
}

/** The query's terms: words, with "quoted phrases" kept whole. Every term must match. */
export function parseQuery(q: string): string[] {
  const terms: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(q))) {
    const t = fold((m[1] ?? m[2] ?? "").trim());
    if (t) terms.push(t);
  }
  return terms;
}

// ── documents ───────────────────────────────────────────────────────────────────────────────

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Every column's text for one row, as the grid shows it.
 * ⚠ Mirrors `Grid.tsx`'s `cellText` and its engine branch — see the header.
 */
export function rowTexts(
  row: Row,
  columns: readonly Column[],
  src: Pick<SearchSources, "derived" | "formulas" | "displayFormat" | "baseline" | "costOf" | "backed">,
  rowIds: string[],
): SearchField[] {
  const out: SearchField[] = [];
  const result = src.derived?.tasks.get(String(row.id));
  for (const col of columns) {
    let text: string;
    const backed = src.backed?.(String(row.id), String(col.id)) ?? null;
    if (backed !== null) text = backed;
    else if (isDerivedColumn(col)) {
      text =
        derivedCellText(
          col,
          result,
          String(row.id),
          src.baseline,
          src.costOf?.(String(row.id)),
          src.displayFormat?.dateFormat,
        ) ?? "";
    } else if (col.type === "predecessors") {
      text = formatPredecessorCell(readLinks(row.cells[col.id]), rowIds);
    } else {
      const raw = row.cells[col.id];
      const source = formulaSource(col.formula, raw);
      if ((source === "cell" || source === "column") && src.formulas) {
        text = formulaError(src.formulas, String(row.id), String(col.id))
          ? ""
          : formatCell(formulaValue(src.formulas, String(row.id), String(col.id)), col, src.displayFormat);
      } else {
        text = formatCell(raw ?? null, col, src.displayFormat);
        // ⚠ The stored ISO form too, so a typed "2026-10-14" finds a date shown as "14 Oct 2026".
        if (col.type === "date" && typeof raw === "string" && ISO_DATE.test(raw) && raw !== text) text = `${text} ${raw}`;
      }
    }
    if (text) out.push({ label: col.name, text, columnId: String(col.id) });
  }
  return out;
}

function commentDoc(c: Comment, sheet: Sheet, rowsById: Map<string, Row>): SearchDoc | null {
  if (c.deletedAt !== null || !c.body.trim()) return null; // a tombstone has nothing left to find
  const row = c.rowId ? rowsById.get(c.rowId) : undefined;
  // A shared scenario's conversation (0.6.6) is not a row — "a deleted row" would send the reader looking.
  const thread = scenarioThreadOf(c.rowId);
  const named = thread ? sheet.scenarios.find((s) => s.id === thread.scenarioId)?.name : undefined;
  const on = thread
    ? named
      ? `scenario “${named}”`
      : "a shared scenario"
    : c.rowId
      ? row
        ? rowLabel([row], sheet.columns, String(row.id))
        : "a deleted row"
      : null;
  const body = c.body.replace(/\s+/g, " ").trim();
  return {
    kind: "comment",
    id: String(c.id),
    title: body.length > 80 ? `${body.slice(0, 79)}…` : body,
    where: on ? `Comment on ${on}` : "The schedule's conversation",
    fields: [
      { label: "Comment", text: c.body },
      { label: "By", text: c.author },
    ],
    rowId: c.rowId,
  };
}

const f = (label: string, text: string | undefined | null): SearchField[] => (text && text.trim() ? [{ label, text }] : []);

function historyValueText(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (Array.isArray(v)) return v.join(", ");
  return String(v);
}

function historyDoc(entry: HistoryEntry, sheet: Sheet, byId: Map<string, Row>): SearchDoc | null {
  const row = entry.rowId ? byId.get(entry.rowId) : undefined;
  const rLabel = entry.rowId ? (row ? rowLabel([row], sheet.columns, entry.rowId) : entry.rowId) : null;
  const col = entry.columnId ? sheet.columns.find((c) => String(c.id) === entry.columnId) : undefined;
  const before = historyValueText(entry.before);
  const after = historyValueText(entry.after);
  const author = entry.author ?? "on this machine";
  let title = entry.summary?.trim() || "";
  if (!title) {
    if (entry.kind === "cell") {
      const colLabel = col?.name ?? "Cell";
      title = `${colLabel}: ${before || "—"} → ${after || "—"}`;
    } else if (entry.kind === "row") {
      title = rLabel ? `Added row ${rLabel}` : "Added row";
    } else if (entry.kind === "rowDelete") {
      title = rLabel ? `Deleted row ${rLabel}` : "Deleted row";
    } else {
      title = "Schedule edit";
    }
  }
  const fields: SearchField[] = [
    ...f("Change", title),
    ...f("Author", author),
    ...f("Column", col?.name),
    ...f("Before", before),
    ...f("After", after),
    ...f("Row", rLabel),
  ];
  return {
    kind: "history",
    id: entry.id,
    title: title.length > 80 ? `${title.slice(0, 79)}…` : title,
    where: rLabel ? `History · ${rLabel}` : "History · Sheet",
    fields,
    rowId: entry.rowId ?? null,
  };
}

/** The sheet's named objects — everything that is not a row, a comment or a setting. */
export function objectDocs(sheet: Sheet): SearchDoc[] {
  const docs: SearchDoc[] = [];
  const colName = new Map(sheet.columns.map((c) => [String(c.id), c.name]));
  for (const r of sheet.reports ?? []) {
    docs.push({ kind: "report", id: r.id, title: r.name, where: "Report", fields: [...f("Name", r.name), ...f("Description", r.description)] });
  }
  for (const d of sheet.dashboards ?? []) {
    const widgets = d.widgets.flatMap((w) => [
      ...f("Widget", w.title),
      ...("text" in w && typeof w.text === "string" ? f("Text", w.text) : []),
    ]);
    docs.push({ kind: "dashboard", id: d.id, title: d.name, where: "Dashboard", fields: [...f("Name", d.name), ...f("Description", d.description), ...widgets] });
  }
  for (const p of sheet.packs ?? []) {
    const parts = p.parts.flatMap((part) => [...f("Part", part.title), ...(part.kind === "narrative" ? f("Narrative", part.text) : [])]);
    docs.push({
      kind: "pack",
      id: p.id,
      title: p.name,
      where: "Report pack",
      fields: [...f("Name", p.name), ...f("Title", p.title), ...f("Subtitle", p.subtitle), ...f("Organisation", p.organisation), ...parts],
    });
  }
  for (const s of sheet.snapshots ?? []) {
    docs.push({
      kind: "snapshot",
      id: s.id,
      title: s.name,
      where: `Snapshot of ${s.sourceName}, taken ${s.takenAt.slice(0, 10)}`,
      fields: [...f("Name", s.name), ...f("Of", s.sourceName)],
    });
  }
  for (const v of sheet.views ?? []) {
    docs.push({ kind: "view", id: v.id, title: v.name, where: "View", fields: [...f("Name", v.name), ...f("Description", v.description)] });
  }
  (sheet.formatRules ?? []).forEach((rule, i) => {
    const conditions = rule.condition.conditions
      .map((c) => [colName.get(String(c.columnId)) ?? "", c.value === undefined || c.value === null ? "" : Array.isArray(c.value) ? c.value.join(" ") : String(c.value)].filter(Boolean).join(" "))
      .filter(Boolean)
      .join("; ");
    const name = rule.name.trim() || `Rule ${i + 1}`;
    docs.push({ kind: "rule", id: rule.id, title: name, where: rule.enabled ? "Conditional formatting" : "Conditional formatting (off)", fields: [...f("Name", name), ...f("When", conditions)] });
  });
  for (const m of sheet.milestoneMaps ?? []) {
    const connectorFields = m.connectors.flatMap((c) => f("Connector", c.label));
    const annFields = m.annotations.flatMap((a) => [
      ...f("Annotation", a.text),
      ...f("QR label", a.qrLabel),
      ...f("QR link", a.qrUrl),
    ]);
    const mediaFields = (sheet.media ?? []).flatMap((med) => [...f("Media", med.name), ...f("Caption", med.caption)]);
    docs.push({
      kind: "map",
      id: m.id,
      title: m.name,
      where: "Milestone map",
      fields: [...f("Name", m.name), ...f("Description", m.description), ...connectorFields, ...annFields, ...mediaFields],
    });
  }
  const rowsById = new Map(sheet.rows.map((r) => [String(r.id), r]));
  if (sheet.moodboard) {
    for (const [rowId, card] of Object.entries(sheet.moodboard.cards ?? {})) {
      const row = rowsById.get(rowId);
      const rTitle = row ? rowLabel([row], sheet.columns, rowId) : "";
      const cardFields = [
        ...f("Caption", card.caption),
        ...f("Spec key", card.specKey),
        ...f("Card", rTitle),
      ];
      if (cardFields.length === 0) continue;
      docs.push({
        kind: "board",
        id: `card:${rowId}`,
        rowId,
        title: card.caption?.trim() || rTitle || "Design Board card",
        where: "Design Board · Card",
        fields: cardFields,
      });
    }
    for (const shape of sheet.moodboard.shapes ?? []) {
      const text = shape.text?.trim();
      if (!text) continue;
      docs.push({
        kind: "board",
        id: `shape:${shape.id}`,
        title: text.length > 80 ? `${text.slice(0, 79)}…` : text,
        where: `Design Board · ${shape.kind}`,
        fields: [...f("Text", text)],
      });
    }
    for (const sec of sheet.moodboard.frames ?? []) {
      const title = sec.title?.trim();
      if (!title) continue;
      docs.push({
        kind: "board",
        id: `section:${sec.id}`,
        title,
        where: "Design Board · Section",
        fields: [...f("Section", title)],
      });
    }
    for (const conn of sheet.moodboard.connectors ?? []) {
      const label = conn.label?.trim();
      if (!label) continue;
      docs.push({
        kind: "board",
        id: `conn:${conn.id}`,
        rowId: conn.fromRowId,
        title: label,
        where: "Design Board · Connector",
        fields: [...f("Connector", label)],
      });
    }
  }
  for (const [rowId, links] of Object.entries(sheet.documentLinks ?? {})) {
    const row = rowsById.get(rowId);
    const label = row ? rowLabel([row], sheet.columns, rowId) : rowId;
    for (const link of links) {
      docs.push({
        kind: "document",
        id: link.id,
        rowId,
        title: link.title,
        where: `Linked document · ${label}`,
        fields: [
          ...f("Title", link.title),
          ...f("Revision", link.revision),
          ...f("Register ID", link.recordDocumentId),
          ...f("URL", link.url),
          ...f("Row", label),
        ],
      });
    }
  }
  return docs;
}

/** §18.2's settings — each setting row, and each section that manages records rather than values. */
export function settingDocs(): SearchDoc[] {
  const docs: SearchDoc[] = [];
  for (const group of SETTINGS_TREE) {
    for (const section of group.sections) {
      const where = `Settings ▸ ${group.label} ▸ ${section.label}`;
      if (section.surface) {
        docs.push({ kind: "setting", id: `section:${group.id}/${section.id}`, title: section.label, where, fields: [...f("Section", section.label), ...f("Group", group.label)] });
      }
      for (const s of section.settings) {
        docs.push({ kind: "setting", id: s.path, title: s.label, where, fields: [...f("Setting", s.label), ...f("What it does", s.hint), ...f("Section", section.label)] });
      }
    }
  }
  return docs;
}

// ── the index ───────────────────────────────────────────────────────────────────────────────

interface Prepared {
  doc: SearchDoc;
  /** Folded title, then each folded field, in the doc's order. */
  title: string;
  folded: string[];
  /** Everything at once, for the cheap first test. */
  all: string;
  seq: number;
}

function prepare(doc: SearchDoc): Omit<Prepared, "seq"> {
  const title = fold(doc.title);
  const folded = doc.fields.map((x) => fold(x.text));
  return { doc, title, folded, all: `${title}\u0001${folded.join("\u0001")}` };
}

interface RowEntry {
  sig: string;
  prepared: Omit<Prepared, "seq">;
}

const same = (a: readonly unknown[] | null, b: readonly unknown[]) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);

/** A schedule result's displayed fields, as one string — two results with the same one render the same. */
function resultSig(r: TaskResult | undefined): string {
  return r ? `${r.start}|${r.finish}|${r.totalFloat}|${r.freeFloat}|${r.critical}|${r.percentCompleteDuration}` : "";
}

export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  where: string;
  /** The field the match was shown from, and a stretch of it around the match. */
  field: string;
  snippet: string;
  /** Where each term falls in `snippet`, for highlighting. */
  marks: [number, number][];
  /** For a row: the column matched. For a comment: its row. */
  columnId?: string;
  rowId?: string | null;
  /** Set for hits belonging to a sibling sheet in a multi-sheet project. */
  sheetId?: string;
  sheetName?: string;
  score: number;
}

export interface SearchResult {
  query: string;
  terms: string[];
  /** Matches of every kind, before the facet filter. */
  total: number;
  /** How many matches of each kind — the facet strip's counts. */
  facets: Record<SearchKind, number>;
  /** The matches of the chosen kinds, best first, up to the limit. */
  hits: SearchHit[];
  /** Matches of the chosen kinds that the limit left out. */
  more: number;
}

const SNIPPET = 90;

function snippetOf(text: string, folded: string, terms: string[]): { snippet: string; marks: [number, number][] } {
  const first = terms.map((t) => folded.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  let start = Math.max(0, first - 30);
  if (text.length - start < SNIPPET) start = Math.max(0, text.length - SNIPPET);
  const end = Math.min(text.length, start + SNIPPET);
  const pre = start > 0 ? "…" : "";
  const post = end < text.length ? "…" : "";
  const body = text.slice(start, end).replace(/\s/g, " ");
  const foldedBody = folded.slice(start, end);
  const marks: [number, number][] = [];
  for (const t of terms) {
    for (let i = foldedBody.indexOf(t); i >= 0; i = foldedBody.indexOf(t, i + t.length)) marks.push([pre.length + i, pre.length + i + t.length]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  return { snippet: `${pre}${body}${post}`, marks };
}

/** Is `t` found at the start of a word in `s`? A word start scores above a match mid-word. */
const atWordStart = (s: string, t: string): boolean => {
  for (let i = s.indexOf(t); i >= 0; i = s.indexOf(t, i + 1)) if (i === 0 || !/[\p{L}\p{N}]/u.test(s[i - 1])) return true;
  return false;
};

export class SearchIndex {
  private rows: { key: unknown[] | null; entries: WeakMap<Row, RowEntry>; list: Omit<Prepared, "seq">[] } = { key: null, entries: new WeakMap(), list: [] };
  private comments: { key: unknown[] | null; list: Omit<Prepared, "seq">[] } = { key: null, list: [] };
  private history: { key: unknown[] | null; list: Omit<Prepared, "seq">[] } = { key: null, list: [] };
  private objects: { key: unknown[] | null; list: Omit<Prepared, "seq">[] } = { key: null, list: [] };
  private siblings: { key: unknown[] | null; list: Omit<Prepared, "seq">[] } = { key: null, list: [] };
  private rooms: { key: unknown[] | null; list: Omit<Prepared, "seq">[] } = { key: null, list: [] };
  private settings: Omit<Prepared, "seq">[] | null = null;
  private all: Prepared[] = [];
  /** How many row documents the last `update` had to build — the incremental-update test reads it. */
  lastRowBuilds = 0;

  /** Bring the index up to date with `src`, rebuilding only what changed. */
  update(src: SearchSources): this {
    const { sheet } = src;
    const rows = sheet.rows;
    const rowIds = rows.map((r) => String(r.id));
    this.lastRowBuilds = 0;

    // ⚠ Anything a row's text depends on that is NOT the row itself. The row ORDER is in here
    //   because a predecessor is written as a row number, and numbers move when rows do.
    const rowKey = [sheet.columns, src.displayFormat, src.baseline, src.backed ? src.context : null, src.costOf ? src.context : null, sheet.assignments, sheet.quantityBindings, sheet.costAllocations, rowIds.join("\u0001")];
    if (!same(this.rows.key, rowKey)) this.rows = { key: rowKey, entries: new WeakMap(), list: [] };
    const list: Omit<Prepared, "seq">[] = [];
    const formulas = src.formulas && src.formulas.values.size > 0 ? src.formulas : null;
    rows.forEach((row, i) => {
      const id = String(row.id);
      // ⚠ What the row's text depends on beyond the row object: its position, its schedule
      //   result, and its formula values. The same row object with the same three is not rebuilt.
      let sig = `${i}|${resultSig(src.derived?.tasks.get(id))}`;
      if (formulas) {
        for (const c of sheet.columns) {
          const v = formulas.values.get(`${id}\u0000${c.id}`);
          if (v !== undefined) sig += `|${c.id}=${String(v)}`;
        }
      }
      const hit = this.rows.entries.get(row);
      if (hit && hit.sig === sig) return void list.push(hit.prepared);
      this.lastRowBuilds++;
      const fields = rowTexts(row, sheet.columns, src, rowIds);
      // ⚠ `rowLabel` falls back to the row's ID, which is no name for a person to read — or to match.
      const label = rowLabel([row], sheet.columns, id);
      const prepared = prepare({ kind: "row", id, title: label === id ? "Unnamed row" : label, where: `Row ${i + 1}`, fields });
      this.rows.entries.set(row, { sig, prepared });
      list.push(prepared);
    });
    this.rows.list = list;

    const comments = src.comments ?? [];
    const byId = new Map(rows.map((r) => [String(r.id), r]));
    const commentKey = [comments, rows, sheet.columns];
    if (!same(this.comments.key, commentKey)) {
      this.comments = { key: commentKey, list: comments.map((c) => commentDoc(c, sheet, byId)).filter((d): d is SearchDoc => d !== null).map(prepare) };
    }

    const history = src.history ?? [];
    const historyKey = [history, rows, sheet.columns];
    if (!same(this.history.key, historyKey)) {
      this.history = {
        key: historyKey,
        list: history.map((h) => historyDoc(h, sheet, byId)).filter((d): d is SearchDoc => d !== null).map(prepare),
      };
    }

    const objectKey = [sheet.reports, sheet.dashboards, sheet.packs, sheet.snapshots, sheet.views, sheet.formatRules, sheet.milestoneMaps, sheet.moodboard, sheet.documentLinks, sheet.media, sheet.columns];
    if (!same(this.objects.key, objectKey)) this.objects = { key: objectKey, list: objectDocs(sheet).map(prepare) };

    const roomsList = src.workspaceRooms ?? [];
    const roomKey = [roomsList];
    if (!same(this.rooms.key, roomKey)) {
      this.rooms = {
        key: roomKey,
        list: roomsList.map((r) =>
          prepare({
            kind: "room",
            id: r.roomId,
            title: r.roomId,
            where: r.projectId ? `Workspace room · ${r.projectId}` : "Workspace room",
            fields: [
              ...f("Room", r.roomId),
              ...f("Project", r.projectId),
              ...f("Sheets", r.sheetIds?.join(", ")),
            ],
          }),
        ),
      };
    }

    const sibs = src.siblingSheets ?? [];
    const sibKey = [src.displayFormat, ...sibs.flatMap((s) => [s.sheet, s.derived ?? null, s.formulas ?? null])];
    if (!same(this.siblings.key, sibKey)) {
      const sibPrepared: Omit<Prepared, "seq">[] = [];
      for (const sib of sibs) {
        const s = sib.sheet;
        const sibRowIds = s.rows.map((r) => String(r.id));
        const sibSrc: SearchSources = {
          sheet: s,
          derived: sib.derived ?? null,
          formulas: sib.formulas ?? null,
          displayFormat: src.displayFormat,
        };
        s.rows.forEach((row, i) => {
          const id = String(row.id);
          const fields = rowTexts(row, s.columns, sibSrc, sibRowIds);
          const label = rowLabel([row], s.columns, id);
          sibPrepared.push(
            prepare({
              kind: "row",
              id,
              title: label === id ? "Unnamed row" : label,
              where: `${s.name} · Row ${i + 1}`,
              fields,
              sheetId: String(s.id),
              sheetName: s.name,
            }),
          );
        });
        for (const doc of objectDocs(s)) {
          sibPrepared.push(
            prepare({
              ...doc,
              where: `${s.name} · ${doc.where}`,
              sheetId: String(s.id),
              sheetName: s.name,
            }),
          );
        }
      }
      this.siblings = { key: sibKey, list: sibPrepared };
    }

    if (src.settings === false) this.settings = [];
    else if (!this.settings || this.settings.length === 0) this.settings = settingDocs().map(prepare);

    this.all = [...this.rows.list, ...this.comments.list, ...this.history.list, ...this.objects.list, ...this.siblings.list, ...this.rooms.list, ...this.settings].map((p, seq) => ({ ...p, seq }));
    return this;
  }

  /** How many documents of each kind are indexed. */
  size(): Record<SearchKind, number> {
    const out = Object.fromEntries(SEARCH_KINDS.map((k) => [k, 0])) as Record<SearchKind, number>;
    for (const p of this.all) out[p.doc.kind]++;
    return out;
  }

  query(q: string, opts: { kinds?: readonly SearchKind[]; limit?: number } = {}): SearchResult {
    const terms = parseQuery(q);
    const facets = Object.fromEntries(SEARCH_KINDS.map((k) => [k, 0])) as Record<SearchKind, number>;
    const empty: SearchResult = { query: q, terms, total: 0, facets, hits: [], more: 0 };
    if (terms.length === 0) return empty;
    const wanted = opts.kinds && opts.kinds.length ? new Set(opts.kinds) : null;
    const limit = Math.max(1, opts.limit ?? 50);

    const scored: { p: Prepared; score: number }[] = [];
    let total = 0;
    for (const p of this.all) {
      if (!terms.every((t) => p.all.includes(t))) continue;
      // ⚠ The cheap test above can pass across a field boundary for a term with a space in it;
      //   each term must be found inside ONE field, which is what a person means by a match.
      let score = 0;
      let ok = true;
      for (const t of terms) {
        let best = 0;
        if (p.title.includes(t)) best = p.title === t ? 6 : atWordStart(p.title, t) ? 5 : 3;
        else {
          for (const s of p.folded) {
            if (!s.includes(t)) continue;
            best = Math.max(best, atWordStart(s, t) ? 2 : 1);
            if (best === 2) break;
          }
        }
        if (best === 0) {
          ok = false;
          break;
        }
        score += best;
      }
      if (!ok) continue;
      total++;
      facets[p.doc.kind]++;
      if (!wanted || wanted.has(p.doc.kind)) scored.push({ p, score });
    }
    const order = new Map(SEARCH_KINDS.map((k, i) => [k, i]));
    scored.sort((a, b) => b.score - a.score || order.get(a.p.doc.kind)! - order.get(b.p.doc.kind)! || a.p.seq - b.p.seq);

    const hits = scored.slice(0, limit).map(({ p, score }) => {
      // Show the field that matched the most terms, the title's own field only when nothing else did.
      let at = -1;
      let most = 0;
      p.folded.forEach((s, i) => {
        const n = terms.filter((t) => s.includes(t)).length;
        if (n > most) {
          most = n;
          at = i;
        }
      });
      const field = at >= 0 ? p.doc.fields[at] : { label: "Name", text: p.doc.title };
      const folded = at >= 0 ? p.folded[at] : p.title;
      const { snippet, marks } = snippetOf(field.text, folded, terms);
      const hit: SearchHit = { kind: p.doc.kind, id: p.doc.id, title: p.doc.title, where: p.doc.where, field: field.label, snippet, marks, score };
      if (p.doc.kind === "row") hit.columnId = "columnId" in field ? field.columnId : undefined;
      if (p.doc.kind === "comment" || p.doc.kind === "document" || p.doc.kind === "history") hit.rowId = p.doc.rowId ?? null;
      if (p.doc.sheetId) hit.sheetId = p.doc.sheetId;
      if (p.doc.sheetName) hit.sheetName = p.doc.sheetName;
      return hit;
    });
    return { query: q, terms, total, facets, hits, more: Math.max(0, scored.length - hits.length) };
  }
}
