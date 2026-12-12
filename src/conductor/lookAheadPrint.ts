/**
 * §5.5's wall print — "printable at a size that survives a site office wall" (decided 2026-10-03:
 * a PDF beside the spreadsheet, WITH bars).
 *
 * Built from the two printers the product already has, rather than a third:
 *
 * 1. **The wall sheet** — the plotter (`output/plot.ts`), the same one Print / plot and a pack's
 *    programme use, handed a schedule NARROWED to the look-ahead's rows, a timescale fitted to its
 *    window, and the foreman's fields as printed columns: why it is there, start, finish, crew,
 *    owner, constraints. One page wide, large format (A1 unless the settings say otherwise).
 * 2. **The constraints list** — the pack's own look-ahead table (`lookaheadTable`), one flag per
 *    line, because a plotted cell is one line and a row with three constraints needs three.
 *
 * ⚠⚠ **Nothing here edits the schedule.** The narrowed sheet is a throwaway copy made for the
 * plotter, exactly as a pack's milestone part hands the plotter its milestones-only copy
 * (`conductor/pack.ts`); the real sheet, its rows and its views are not touched.
 *
 * ⚠ Pure: the template, the result and the look-ahead arrive as arguments, so a test can read the
 * plotted page without a store, a face loader or a file dialog.
 */

import type { Column, Row, RowId, Sheet } from "../model";
import { ColumnSchema } from "../model/column";
import type { ScheduleResult } from "../engine/schedule/types";
import type { Lookahead } from "../engine/lookahead";
import { toDayIndex } from "../model/dates";
import { pageSize, type OutputTemplate } from "../output/template";
import type { PlottedPage } from "../output/draw";
import { LOOKAHEAD_WHY } from "../io/export/lookaheadXlsx";
import { lengthLabel, anchorLabel, type LookaheadSettings, type LookaheadWindow } from "../model/lookAheadSettings";

/** The printed columns the narrowed sheet adds, by id. Fixed ids: this sheet never leaves this module. */
export const PRINT_COLUMN_IDS = {
  why: "col_lookaheadwhy",
  crew: "col_lookaheadcrew",
  owner: "col_lookaheadowner",
  constraints: "col_lookaheadflags",
} as const;

const GROUP_ROW_PREFIX = "row_lookaheadgroup";

export interface LookAheadPrintInput {
  sheet: Sheet;
  result: ScheduleResult;
  la: Lookahead;
  settings: LookaheadSettings;
  window: LookaheadWindow;
  dataDate: string;
  dataDateIsFallback: boolean;
  /** The template the printout is styled from — its palette, typeface and bars. Page and columns are replaced. */
  template: OutputTemplate;
}

/**
 * The schedule as the wall sheet plots it: the look-ahead's rows only, in its order, under one
 * heading row per group when it is grouped, with the foreman's fields as cells.
 */
export function lookAheadPrintSheet(input: Pick<LookAheadPrintInput, "sheet" | "la" | "settings">): Sheet {
  const { sheet, la, settings } = input;
  const text = (id: string, name: string, width: number): Column =>
    ColumnSchema.parse({ id, name, type: "text", options: {}, width });
  const extra: Column[] = [
    text(PRINT_COLUMN_IDS.why, "Why", 120),
    text(PRINT_COLUMN_IDS.crew, "Crew", 140),
    text(PRINT_COLUMN_IDS.owner, "Owner", 120),
    text(PRINT_COLUMN_IDS.constraints, "Constraints", 320),
  ];
  const byId = new Map(sheet.rows.map((r) => [r.id as string, r]));
  const nameCol = sheet.columns[0]?.id ?? "";
  const groupCol = settings.groupBy ? sheet.columns.find((c) => c.id === settings.groupBy) : undefined;
  const nameOf = (id: string) => la.rows.find((x) => x.rowId === id)?.name ?? id;

  const rows: Row[] = [];
  la.groups.forEach((g, gi) => {
    let parentId: RowId | null = null;
    if (groupCol) {
      // ⚠ A heading row has no schedule entry, so the plotter draws its name and no bar — which is
      // what a group heading is. Never a summary: it spans nothing and must not look as if it did.
      const id = `${GROUP_ROW_PREFIX}${gi}` as RowId;
      const first = byId.get(g.rows[0]?.rowId ?? "");
      rows.push({ ...(first ?? sheet.rows[0]), id, parentId: null, cells: { [nameCol]: `${groupCol.name}: ${g.key} (${g.rows.length})` } } as Row);
      parentId = id;
    }
    for (const r of g.rows) {
      const row = byId.get(r.rowId);
      if (!row) continue;
      const blocking = r.blocking.length ? ` — holding up ${r.blocking.map(nameOf).join(", ")}` : "";
      rows.push({
        ...row,
        parentId,
        cells: {
          ...row.cells,
          [PRINT_COLUMN_IDS.why]: `${LOOKAHEAD_WHY[r.reason]}${r.reason === "predecessor" ? blocking : ""}`,
          [PRINT_COLUMN_IDS.crew]: r.crew ?? "",
          [PRINT_COLUMN_IDS.owner]: r.owner ?? "",
          // ⚠ Joined here because a plotted cell is ONE line; the constraints list that follows
          // the wall sheet prints each flag on its own line, in full.
          [PRINT_COLUMN_IDS.constraints]: r.flags.map((f) => f.text).join("; "),
        },
      } as Row);
    }
  });
  return { ...sheet, columns: [...sheet.columns, ...extra], rows };
}

/**
 * The engine's result with its span set to the window, so the plotter — which fits the programme's
 * span to the page — fits the WINDOW instead. ⚠ The tasks are untouched: a bar that starts before
 * the window or a predecessor finishing after it is drawn where it really is and clipped at the
 * timeline's edge, as any plot clips.
 */
export function windowedResult(result: ScheduleResult, window: Pick<LookaheadWindow, "from" | "to">): ScheduleResult {
  return {
    ...result,
    projectStart: window.from,
    projectFinish: window.to,
    projectStartDay: toDayIndex(window.from),
    projectFinishDay: toDayIndex(window.to),
  };
}

/** The plotter's match-line caption: "Page 3 of 11", alone or followed by " · rows … · dates". */
const PAGE_CAPTION = /^Page (\d+ of \d+)( · .*)?$/;

/**
 * The PDF's pages: the wall sheets, then the constraints list.
 *
 * ⚠ The plotter's match-line caption counts the WALL SHEETS, so the first page of a two-page PDF
 * said "Page 1 of 1" (found driving the 0.6.4 sweep, 2026-10-06). It is renamed "Sheet 1 of 1" —
 * what it counts, and what a pack calls the same caption (`asSheets`, `conductor/pack.ts`) — rather
 * than dropped, because a wall print many rows long is several sheets and the count lays them out.
 *
 * ⚠ ONE wall sheet carries no caption at all (2026-10-06): "Sheet 1 of 1" lays nothing out —
 * there is nothing to put it beside — and reads as clutter on the one sheet meant for the wall. With
 * two or more it stays, because then it is what tells a person which sheet goes where.
 */
export function wallPrintPages(wall: readonly PlottedPage[], constraints: readonly PlottedPage[]): PlottedPage[] {
  const alone = wall.length === 1;
  const named = wall.map((page) => ({
    ...page,
    ops: page.ops.flatMap((o) => {
      const m = o.op === "text" ? PAGE_CAPTION.exec(o.text) : null;
      if (!m || o.op !== "text") return [o];
      return alone ? [] : [{ ...o, text: `Sheet ${m[1]}${m[2] ?? ""}` }];
    }),
  }));
  return [...named, ...constraints];
}

/**
 * How much bigger the type is on the wall sheet than on an A3 — the page's short side over A3's.
 *
 * ⚠ Found by LOOKING at the first A1 this produced: the house style's 9pt cells, set for an A3 read
 * at a desk, came out as a thin strip of small print across the top of a sheet meant to be read
 * from across a site office. Scaling the type with the sheet keeps the A3's proportions — an A1 is
 * an A3 twice the size, read from twice as far — and the rows grow with it, because the plotter
 * sizes a row from its cell type. Never below 1: a smaller sheet keeps the house style as it is.
 */
export function wallScale(sizeId: string): number {
  const short = pageSize(sizeId)?.width ?? A3_SHORT_SIDE_MM;
  return Math.max(1, Math.round((short / A3_SHORT_SIDE_MM) * 100) / 100);
}
const A3_SHORT_SIDE_MM = 297;

/** The wall sheet's template: the house style, a large page, the foreman's columns, days on the scale. */
export function lookAheadPrintTemplate(input: Pick<LookAheadPrintInput, "template" | "settings" | "window" | "la" | "sheet" | "dataDate" | "dataDateIsFallback">): OutputTemplate {
  const { template, settings, window, la, sheet } = input;
  const start = sheet.columns.find((c) => c.system === "start")?.id;
  const finish = sheet.columns.find((c) => c.system === "finish")?.id;
  const columnIds = [
    "__name",
    PRINT_COLUMN_IDS.why,
    ...(start ? [start] : []),
    ...(finish ? [finish] : []),
    PRINT_COLUMN_IDS.crew,
    PRINT_COLUMN_IDS.owner,
    PRINT_COLUMN_IDS.constraints,
  ];
  const k = wallScale(settings.printSize);
  const t = template.type;
  return {
    ...template,
    type: {
      ...t,
      title: t.title * k,
      subtitle: t.subtitle * k,
      columnHeader: t.columnHeader * k,
      cell: t.cell * k,
      summaryRow: t.summaryRow * k,
      barLabel: t.barLabel * k,
      milestoneLabel: t.milestoneLabel * k,
      timescale: t.timescale * k,
      legend: t.legend * k,
      footnote: t.footnote * k,
      gridLineWidth: t.gridLineWidth * k,
    },
    id: `${template.id}_lookahead`,
    name: `${template.name} — look-ahead`,
    page: {
      ...template.page,
      sizeId: settings.printSize,
      orientation: "landscape",
      // ONE page wide — a wall sheet, not a tiled set to tape together.
      fitToPages: 1,
      // Half the sheet to the foreman's columns: on a look-ahead they are the point.
      splitRatio: 0.5,
      collapseToLevel: null,
    },
    timescale: {
      ...template.timescale,
      // Weeks over days: a look-ahead is read a day at a time.
      tiers: [
        { unit: "month", align: "start" },
        { unit: "week", align: "start" },
        { unit: "day", align: "start" },
      ],
      bands: [],
    },
    columnIds,
    search: "",
    title: `${sheet.name || "Schedule"} — look-ahead`,
    subtitle: `${lengthLabel(settings)}, ${window.from} to ${window.to}, anchored to ${anchorLabel(window, { dataDateIsFallback: input.dataDateIsFallback })} · ${la.counts.starting} starting, ${la.counts.active} under way, ${la.counts.predecessor} holding work up`,
    curtain: null,
    showDataDate: true,
    showToday: false,
    showIndexSheet: false,
    annotations: [],
  };
}
