import type { MyWorkItem, MyWorkResult } from "../../engine/myWork";
import type { PortfolioSummary } from "../../engine/portfolioSummary";
import { cellRef, numberCell, textCell, writeWorkbook } from "./xlsx";

function csvCell(v: string): string {
  return /[,"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Export My Work items as RFC 4180 CSV across all project sheets. */
export function myWorkToCsv(data: MyWorkResult, items: readonly MyWorkItem[] = data.items): string {
  const lines: string[] = [];
  lines.push(["My Work", `As of ${data.asOf}`, `${items.length} item${items.length === 1 ? "" : "s"}`].map(csvCell).join(","));
  lines.push(
    ["Bucket", "Task", "Sheet", "Owner", "Assigned", "Start", "Finish", "Float (d)", "Critical", "Physical %", "Status"]
      .map(csvCell)
      .join(","),
  );
  for (const item of items) {
    lines.push(
      [
        item.bucket,
        item.name,
        item.sheetName,
        item.owner ?? "",
        item.assignees.join("; "),
        item.start ?? "",
        item.finish ?? "",
        item.totalFloat === null ? "" : String(item.totalFloat),
        item.critical ? "Yes" : "",
        item.percentPhysical === null ? "" : String(Math.round(item.percentPhysical)),
        item.status ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\r\n");
}

/** Export My Work items as a styled `.xlsx` spreadsheet workbook. */
export function myWorkToXlsx(
  data: MyWorkResult,
  items: readonly MyWorkItem[] = data.items,
  now = 0,
): Uint8Array {
  const headers = [
    "Bucket",
    "Task",
    "Sheet",
    "Owner",
    "Assigned",
    "Start",
    "Finish",
    "Float (d)",
    "Critical",
    "Physical %",
    "Status",
  ];
  const title = `My Work — As of ${data.asOf} · ${items.length} item${items.length === 1 ? "" : "s"}`;
  const rowsXml: string[] = [
    `<row r="1">${textCell(0, 1, title, 1)}</row>`,
    `<row r="2">${headers.map((h, ci) => textCell(ci, 2, h, 1)).join("")}</row>`,
  ];
  let rNum = 3;
  for (const item of items) {
    const cells = [
      textCell(0, rNum, item.bucket),
      textCell(1, rNum, item.name),
      textCell(2, rNum, item.sheetName),
      textCell(3, rNum, item.owner ?? ""),
      textCell(4, rNum, item.assignees.join("; ")),
      textCell(5, rNum, item.start ?? ""),
      textCell(6, rNum, item.finish ?? ""),
      item.totalFloat !== null ? numberCell(7, rNum, item.totalFloat) : textCell(7, rNum, ""),
      textCell(8, rNum, item.critical ? "Yes" : ""),
      item.percentPhysical !== null ? numberCell(9, rNum, Math.round(item.percentPhysical)) : textCell(9, rNum, ""),
      textCell(10, rNum, item.status ?? ""),
    ];
    rowsXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
    rNum++;
  }
  return writeWorkbook(
    {
      tabName: "My Work",
      fallbackName: "My Work",
      rowsXml,
      lastRef: cellRef(headers.length - 1, Math.max(2, rNum - 1)),
      frozenRows: 2,
      widths: [14, 34, 22, 18, 22, 13, 13, 11, 10, 12, 16],
    },
    now,
  );
}

/** Export multi-sheet Portfolio Rollup summary as RFC 4180 CSV. */
export function portfolioRollupToCsv(rollup: PortfolioSummary): string {
  const lines: string[] = [];
  lines.push(
    [
      "Portfolio Rollup",
      `${rollup.sheetCount} sheet${rollup.sheetCount === 1 ? "" : "s"}`,
      `${rollup.averagePercentComplete}% avg`,
      rollup.earliestStart && rollup.latestFinish ? `${rollup.earliestStart} -> ${rollup.latestFinish}` : "",
    ]
      .map(csvCell)
      .join(","),
  );
  lines.push(
    ["Sheet", "Scheduled Tasks", "Milestones", "Completed", "Overdue", "Critical", "Avg %", "Earliest Start", "Latest Finish"]
      .map(csvCell)
      .join(","),
  );
  for (const s of rollup.sheets) {
    lines.push(
      [
        s.name,
        String(s.scheduledTasks),
        String(s.milestones),
        String(s.completedTasks),
        String(s.overdueTasks),
        String(s.criticalTasks),
        String(s.averagePercentComplete),
        s.earliestStart ?? "",
        s.latestFinish ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  lines.push(
    [
      "Total",
      String(rollup.scheduledTasks),
      String(rollup.milestones),
      String(rollup.completedTasks),
      String(rollup.overdueTasks),
      String(rollup.criticalTasks),
      String(rollup.averagePercentComplete),
      rollup.earliestStart ?? "",
      rollup.latestFinish ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return lines.join("\r\n");
}

/** Export multi-sheet Portfolio Rollup summary as a styled `.xlsx` spreadsheet workbook. */
export function portfolioRollupToXlsx(rollup: PortfolioSummary, now = 0): Uint8Array {
  const headers = [
    "Sheet",
    "Scheduled Tasks",
    "Milestones",
    "Completed",
    "Overdue",
    "Critical",
    "Avg %",
    "Earliest Start",
    "Latest Finish",
  ];
  const title = `Portfolio Rollup — ${rollup.sheetCount} sheet${rollup.sheetCount === 1 ? "" : "s"} · ${rollup.averagePercentComplete}% avg`;
  const rowsXml: string[] = [
    `<row r="1">${textCell(0, 1, title, 1)}</row>`,
    `<row r="2">${headers.map((h, ci) => textCell(ci, 2, h, 1)).join("")}</row>`,
  ];
  let rNum = 3;
  for (const s of rollup.sheets) {
    rowsXml.push(
      `<row r="${rNum}">${[
        textCell(0, rNum, s.name),
        numberCell(1, rNum, s.scheduledTasks),
        numberCell(2, rNum, s.milestones),
        numberCell(3, rNum, s.completedTasks),
        numberCell(4, rNum, s.overdueTasks),
        numberCell(5, rNum, s.criticalTasks),
        numberCell(6, rNum, s.averagePercentComplete),
        textCell(7, rNum, s.earliestStart ?? ""),
        textCell(8, rNum, s.latestFinish ?? ""),
      ].join("")}</row>`,
    );
    rNum++;
  }
  rowsXml.push(
    `<row r="${rNum}">${[
      textCell(0, rNum, "Total", 1),
      numberCell(1, rNum, rollup.scheduledTasks, 1),
      numberCell(2, rNum, rollup.milestones, 1),
      numberCell(3, rNum, rollup.completedTasks, 1),
      numberCell(4, rNum, rollup.overdueTasks, 1),
      numberCell(5, rNum, rollup.criticalTasks, 1),
      numberCell(6, rNum, rollup.averagePercentComplete, 1),
      textCell(7, rNum, rollup.earliestStart ?? "", 1),
      textCell(8, rNum, rollup.latestFinish ?? "", 1),
    ].join("")}</row>`,
  );
  return writeWorkbook(
    {
      tabName: "Portfolio",
      fallbackName: "Portfolio",
      rowsXml,
      lastRef: cellRef(headers.length - 1, Math.max(2, rNum)),
      frozenRows: 2,
      widths: [28, 16, 12, 12, 12, 12, 10, 14, 14],
    },
    now,
  );
}
