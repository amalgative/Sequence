import { z } from "zod";
import { localToday, NO_ARGS, register, store } from "./context";
import type { RowId } from "../../model";
import { buildMyWorkUpdateCells, evaluateMyWork, MY_WORK_ROLES } from "../../engine/myWork";
import { computePortfolioSummary } from "../../engine/portfolioSummary";
import { bytesToBase64 } from "../../sync/publish";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { useMyWorkViewStore } from "../../state/myWorkViewStore";

register({
  name: "work.myWork",
  title: "My Work summary",
  summary: "List rows a person owns or is assigned to across all project sheets, grouped by due window",
  description:
    "Collect leaf rows across every sheet in the open project where a person is named as Owner or assigned as a Resource, classify them into overdue, due this week, due next week, upcoming, unscheduled, or completed buckets relative to `asOf`, and compute per-person cross-sheet workload totals.",
  kind: "read",
  params: z.object({
    person: z.string().optional().describe("Person name or email to filter by; omit to show everyone with owned or assigned work"),
    role: z.enum(MY_WORK_ROLES).default("all").describe("Include owned rows, assigned rows, or both"),
    asOf: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Reference date (YYYY-MM-DD); defaults to the project data date or today"),
    includeCompleted: z.boolean().default(false).describe("Include completed items in the returned list"),
  }),
  handler: ({ person, role, asOf, includeCompleted }) => {
    const s = store();
    const effectiveAsOf = asOf ?? s.sheet.schedule.dataDate ?? localToday();
    return evaluateMyWork({
      activeSheet: s.sheet,
      sheets: s.sheets,
      pool: useResourcePoolStore.getState().pool,
      activeDerived: s.derived,
      person: person ?? null,
      role,
      asOf: effectiveAsOf,
      includeCompleted,
    });
  },
});

register({
  name: "work.openMyWork",
  title: "Open My Work…",
  summary: "Open the My Work view showing owned and assigned tasks across project sheets",
  description:
    "Open the interactive My Work overlay listing owned and assigned work across all sheets in the project, grouped by due window with inline progress updates.",
  kind: "mutate",
  params: z.object({
    person: z.string().optional().describe("Optional person name to pre-filter the view"),
  }),
  handler: ({ person }) => {
    useMyWorkViewStore.getState().openView(person);
    return { opened: "myWork", ...(person ? { person } : {}) };
  },
});

register({
  name: "work.updateItem",
  title: "Update My Work item",
  summary: "Update physical percent complete or status on an item from My Work",
  description:
    "Apply an inline progress, status, or completion update to a task row on either the active sheet or a sibling project sheet.",
  kind: "mutate",
  params: z.object({
    sheetId: z.string().optional().describe("Target sheet id; defaults to the active sheet"),
    rowId: z.string().min(1).describe("Row id to update"),
    percentPhysical: z.number().min(0).max(100).optional().describe("Physical percent complete (0-100)"),
    status: z.string().optional().describe("Optional Status cell text"),
    markComplete: z.boolean().optional().describe("Mark item complete (100% physical, 0d remaining, actual finish date)"),
    asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Completion date used when markComplete is true"),
  }),
  handler: ({ sheetId, rowId, percentPhysical, status, markComplete, asOf }) => {
    const s = store();
    const target = sheetId ? s.sheets.find((sh) => String(sh.id) === sheetId) : s.sheet;
    if (!target) {
      return { error: `Sheet "${sheetId ?? ""}" was not found in this project.` };
    }
    const row = target.rows.find((r) => String(r.id) === rowId);
    if (!row) {
      return { error: `Row "${rowId}" was not found on "${target.name}".` };
    }
    if ((target.lockedRows ?? []).includes(row.id)) {
      return { error: `Row "${rowId}" on "${target.name}" is locked.` };
    }

    const effectiveAsOf = asOf ?? s.sheet.schedule.dataDate ?? localToday();
    const updates = buildMyWorkUpdateCells(target, rowId, {
      percentPhysical,
      status,
      markComplete,
      asOf: effectiveAsOf,
    });
    if (updates.length === 0) {
      return { error: `No matching progress or status columns were found on "${target.name}".` };
    }

    for (const u of updates) {
      s.setCellOnSheet(target.id, row.id as RowId, u.colId, u.value);
    }

    return {
      updated: updates.length,
      sheetId: target.id,
      sheetName: target.name,
      rowId: row.id,
      markComplete: Boolean(markComplete),
      ...(percentPhysical !== undefined ? { percentPhysical } : {}),
    };
  },
});

const workExportParams = z.object({
  person: z.string().optional(),
  role: z.enum(MY_WORK_ROLES).default("all"),
  includeCompleted: z.boolean().default(false),
  sheetId: z.string().optional(),
  search: z.string().optional(),
});

function buildWorkExportData(p: z.infer<typeof workExportParams>) {
  const s = store();
  const effectiveAsOf = s.sheet.schedule.dataDate ?? localToday();
  const data = evaluateMyWork({
    activeSheet: s.sheet,
    sheets: s.sheets,
    pool: useResourcePoolStore.getState().pool,
    activeDerived: s.derived,
    person: p.person ?? null,
    role: p.role,
    asOf: effectiveAsOf,
    includeCompleted: p.includeCompleted,
  });
  const q = p.search?.trim().toLowerCase() ?? "";
  const items = data.items.filter((it) => {
    if (p.sheetId && it.sheetId !== p.sheetId) return false;
    if (q && !it.name.toLowerCase().includes(q) && !it.sheetName.toLowerCase().includes(q)) return false;
    return true;
  });
  return { name: s.sheet.name || "my-work", data, items };
}

register({
  name: "work.exportCsv",
  title: "Export My Work as CSV…",
  summary: "Export filtered cross-sheet My Work tasks as RFC 4180 CSV",
  description: "Evaluates owned and assigned tasks across project sheets and exports them as RFC 4180 CSV.",
  kind: "read",
  params: workExportParams,
  handler: async (p) => {
    const { name, data, items } = buildWorkExportData(p);
    const { myWorkToCsv } = await import("../../io/export/workExport");
    return { name, count: items.length, csv: myWorkToCsv(data, items) };
  },
});

register({
  name: "work.exportXlsx",
  title: "Export My Work as XLSX…",
  summary: "Export filtered cross-sheet My Work tasks as a spreadsheet workbook (.xlsx)",
  description: "Evaluates owned and assigned tasks across project sheets and exports them as an `.xlsx` spreadsheet workbook (base64-encoded).",
  kind: "read",
  params: workExportParams,
  handler: async (p) => {
    const { name, data, items } = buildWorkExportData(p);
    const { myWorkToXlsx } = await import("../../io/export/workExport");
    const bytes = myWorkToXlsx(data, items, Date.now());
    return { name, count: items.length, bytes: bytes.length, base64: bytesToBase64(bytes) };
  },
});

register({
  name: "portfolio.exportCsv",
  title: "Export Portfolio Rollup as CSV…",
  summary: "Export multi-sheet Portfolio Rollup metrics as RFC 4180 CSV",
  description: "Computes cross-sheet portfolio metrics (tasks, milestones, completion, overdue, critical, span) and exports them as RFC 4180 CSV.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const s = store();
    const rollup = computePortfolioSummary(
      s.sheets.length > 0 ? s.sheets : [s.sheet],
      String(s.sheet.id),
      s.derived,
      localToday(),
    );
    const { portfolioRollupToCsv } = await import("../../io/export/workExport");
    return { name: s.sheet.name || "portfolio", sheets: rollup.sheetCount, csv: portfolioRollupToCsv(rollup) };
  },
});

register({
  name: "portfolio.exportXlsx",
  title: "Export Portfolio Rollup as XLSX…",
  summary: "Export multi-sheet Portfolio Rollup metrics as a spreadsheet workbook (.xlsx)",
  description: "Computes cross-sheet portfolio metrics and exports them as an `.xlsx` spreadsheet workbook (base64-encoded).",
  kind: "read",
  params: NO_ARGS,
  handler: async () => {
    const s = store();
    const rollup = computePortfolioSummary(
      s.sheets.length > 0 ? s.sheets : [s.sheet],
      String(s.sheet.id),
      s.derived,
      localToday(),
    );
    const { portfolioRollupToXlsx } = await import("../../io/export/workExport");
    const bytes = portfolioRollupToXlsx(rollup, Date.now());
    return { name: s.sheet.name || "portfolio", sheets: rollup.sheetCount, bytes: bytes.length, base64: bytesToBase64(bytes) };
  },
});
