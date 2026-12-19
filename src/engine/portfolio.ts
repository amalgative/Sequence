import { defaultMoodboardLayout } from "../model/moodboard";
import type { Sheet } from "../model/sheet";

export interface PortfolioProjectInput {
  readonly fileName: string;
  readonly sheets: readonly Sheet[];
}

export interface PortfolioMilestone {
  readonly projectName: string;
  readonly sheetName: string;
  readonly title: string;
  readonly date: string;
  readonly status: string;
  readonly percentComplete: number | null;
}

export interface PortfolioApprovalRollup {
  readonly approved: number;
  readonly revise: number;
  readonly hold: number;
  readonly pending: number;
  readonly totalCards: number;
  readonly totalSwatches: number;
}

export interface PortfolioResourceBucket {
  readonly resource: string;
  readonly projectCount: number;
  readonly projects: readonly string[];
  readonly taskCount: number;
  readonly overloaded: boolean;
}

export interface PortfolioProjectSummary {
  readonly fileName: string;
  readonly projectName: string;
  readonly sheetCount: number;
  readonly totalRows: number;
  readonly averagePercentComplete: number | null;
  readonly milestones: readonly PortfolioMilestone[];
  readonly approvals: PortfolioApprovalRollup;
}

export interface StudioPortfolioSummary {
  readonly projectCount: number;
  readonly totalRows: number;
  readonly totalMilestones: number;
  readonly approvals: PortfolioApprovalRollup;
  readonly approvalRatePct: number;
  readonly projects: readonly PortfolioProjectSummary[];
  readonly milestones: readonly PortfolioMilestone[];
  readonly resources: readonly PortfolioResourceBucket[];
}

function parsePct(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw <= 1 && raw >= 0 ? Math.round(raw * 100) : Math.max(0, Math.min(100, Math.round(raw)));
  }
  if (typeof raw === "string") {
    const cleaned = raw.replace(/%/g, "").trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return null;
    return n <= 1 && n >= 0 && !raw.includes("%") ? Math.round(n * 100) : Math.max(0, Math.min(100, Math.round(n)));
  }
  return null;
}

function isDateString(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
  return m ? m[1]! : "";
}

/**
 * Aggregate multiple `.amsq` / `.amseq` projects into a unified executive studio
 * portfolio covering milestones, Design Board approval readiness, and cross-project resource load.
 */
export function summarizePortfolioProjects(
  projects: readonly PortfolioProjectInput[],
): StudioPortfolioSummary {
  const projectSummaries: PortfolioProjectSummary[] = [];
  const allMilestones: PortfolioMilestone[] = [];
  const resMap = new Map<string, { taskCount: number; projects: Set<string> }>();

  let totalRows = 0;
  let totalApproved = 0;
  let totalRevise = 0;
  let totalHold = 0;
  let totalPending = 0;
  let totalCards = 0;
  let totalSwatches = 0;

  for (const proj of projects) {
    const projectName = proj.sheets[0]?.name?.trim() || proj.fileName.replace(/\.(amsq|amseq|json)$/i, "") || "Project";
    let pRows = 0;
    const pcts: number[] = [];
    const pMilestones: PortfolioMilestone[] = [];
    let pApp = 0;
    let pRev = 0;
    let pHold = 0;
    let pPend = 0;
    let pCards = 0;
    let pSwatches = 0;

    for (const sh of proj.sheets) {
      const titleCol = sh.columns[0];
      const statusCol = sh.columns.find((c) => c.type === "dropdown" && /^status$/i.test(c.name.trim()));
      const pctCol = sh.columns.find(
        (c) =>
          c.system === "percentCompleteDuration" ||
          c.system === "percentCompletePhysical" ||
          /%?\s*complete|progress/i.test(c.name.trim()),
      );
      const dueCol = sh.columns.find(
        (c) => c.system === "finish" || c.type === "date" || /due|finish|target|milestone/i.test(c.name.trim()),
      );
      const durCol = sh.columns.find((c) => c.system === "duration" || /^duration$/i.test(c.name.trim()));
      const ownerCols = sh.columns.filter(
        (c) =>
          c.type === "contact" ||
          c.system === "owner" ||
          c.system === "resourceAssignment" ||
          /^(owner|assigned|assignee|lead|resource|architect)$/i.test(c.name.trim()),
      );

      const mb = sh.moodboard ?? defaultMoodboardLayout();
      pSwatches += mb.swatches.length;

      for (const row of sh.rows) {
        pRows++;
        const rid = String(row.id);
        const title = (titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "") || "Untitled";
        const status = statusCol ? String(row.cells[statusCol.id] ?? "").trim() : "";
        const pct = pctCol ? parsePct(row.cells[pctCol.id]) : null;
        if (pct !== null) pcts.push(pct);

        // Milestone detection: explicit 0 duration, "milestone" in title/type, or dated gate rows.
        const rawDur = durCol ? row.cells[durCol.id] : undefined;
        const zeroDur = rawDur === 0 || String(rawDur ?? "").trim() === "0" || /^0\s*d$/i.test(String(rawDur ?? "").trim());
        const looksMilestone = zeroDur || /\b(milestone|gate|permit|submittal|sd|dd|cd|ifc|substantial completion|30%|60%|90%|100%)\b/i.test(title);
        const dateStr = dueCol ? isDateString(row.cells[dueCol.id]) : "";
        if (looksMilestone) {
          pMilestones.push({
            projectName,
            sheetName: sh.name || "Schedule",
            title,
            date: dateStr,
            status: status || (pct === 100 ? "Done" : "Open"),
            percentComplete: pct,
          });
        }

        // Cross-project resource load
        for (const oc of ownerCols) {
          const rawOwner = String(row.cells[oc.id] ?? "").trim();
          if (!rawOwner) continue;
          const names = rawOwner
            .split(/[,;]/)
            .map((n) => n.replace(/<[^>]+>/g, "").trim())
            .filter(Boolean);
          for (const person of names) {
            let bucket = resMap.get(person);
            if (!bucket) {
              bucket = { taskCount: 0, projects: new Set<string>() };
              resMap.set(person, bucket);
            }
            bucket.taskCount++;
            bucket.projects.add(projectName);
          }
        }

        // Design Board approvals
        const box = mb.cards[rid];
        if (box && !box.hidden) {
          pCards++;
          if (box.approval === "approved") pApp++;
          else if (box.approval === "revise") pRev++;
          else if (box.approval === "hold") pHold++;
          else pPend++;
        }
      }
    }

    const avgPct = pcts.length > 0 ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
    projectSummaries.push({
      fileName: proj.fileName,
      projectName,
      sheetCount: proj.sheets.length,
      totalRows: pRows,
      averagePercentComplete: avgPct,
      milestones: pMilestones,
      approvals: {
        approved: pApp,
        revise: pRev,
        hold: pHold,
        pending: pPend,
        totalCards: pCards,
        totalSwatches: pSwatches,
      },
    });
    allMilestones.push(...pMilestones);
    totalRows += pRows;
    totalApproved += pApp;
    totalRevise += pRev;
    totalHold += pHold;
    totalPending += pPend;
    totalCards += pCards;
    totalSwatches += pSwatches;
  }

  allMilestones.sort((a, b) => {
    if (a.date && b.date) return a.date.localeCompare(b.date);
    if (a.date && !b.date) return -1;
    if (!a.date && b.date) return 1;
    return a.projectName.localeCompare(b.projectName);
  });

  const resources: PortfolioResourceBucket[] = [...resMap.entries()]
    .map(([resource, data]) => ({
      resource,
      projectCount: data.projects.size,
      projects: [...data.projects].sort(),
      taskCount: data.taskCount,
      overloaded: data.projects.size >= 2 && data.taskCount >= 5 || data.taskCount >= 12,
    }))
    .sort((a, b) => b.taskCount - a.taskCount || a.resource.localeCompare(b.resource));

  const approvalRatePct = totalCards > 0 ? Math.round((totalApproved / totalCards) * 100) : 0;

  return {
    projectCount: projectSummaries.length,
    totalRows,
    totalMilestones: allMilestones.length,
    approvals: {
      approved: totalApproved,
      revise: totalRevise,
      hold: totalHold,
      pending: totalPending,
      totalCards,
      totalSwatches,
    },
    approvalRatePct,
    projects: projectSummaries,
    milestones: allMilestones,
    resources,
  };
}

export function portfolioToMarkdown(summary: StudioPortfolioSummary): string {
  const lines: string[] = [
    "# Studio Portfolio Executive Summary",
    "",
    `- **Projects:** ${summary.projectCount}`,
    `- **Total Tasks / Cards:** ${summary.totalRows}`,
    `- **Key Milestones:** ${summary.totalMilestones}`,
    `- **Design Approvals:** ${summary.approvals.approved}/${summary.approvals.totalCards} approved (${summary.approvalRatePct}%) · ${summary.approvals.revise} revise · ${summary.approvals.hold} hold`,
    "",
    "## Projects",
    "| Project | Sheets | Tasks | Avg % | Approved | Revise | Hold | Pending |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...summary.projects.map(
      (p) =>
        `| ${p.projectName} | ${p.sheetCount} | ${p.totalRows} | ${p.averagePercentComplete !== null ? `${p.averagePercentComplete}%` : "—"} | ${p.approvals.approved} | ${p.approvals.revise} | ${p.approvals.hold} | ${p.approvals.pending} |`,
    ),
    "",
  ];
  if (summary.milestones.length > 0) {
    lines.push("## Executive Milestones", "| Date | Project | Milestone | Status |", "| --- | --- | --- | --- |");
    for (const m of summary.milestones.slice(0, 40)) {
      lines.push(`| ${m.date || "—"} | ${m.projectName} | ${m.title} | ${m.status} |`);
    }
    lines.push("");
  }
  if (summary.resources.length > 0) {
    lines.push("## Cross-Project Resource Load", "| Resource | Projects | Tasks | Load |", "| --- | ---: | ---: | --- |");
    for (const r of summary.resources.slice(0, 30)) {
      lines.push(`| ${r.resource} | ${r.projectCount} | ${r.taskCount} | ${r.overloaded ? "High" : "Normal"} |`);
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[,"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function portfolioToCsv(summary: StudioPortfolioSummary): string {
  const lines: string[] = [
    ["Project", "File", "Sheets", "Rows", "Avg %", "Milestones", "Approved", "Revise", "Hold", "Pending"]
      .map(csvCell)
      .join(","),
  ];
  for (const p of summary.projects) {
    lines.push(
      [
        p.projectName,
        p.fileName,
        p.sheetCount,
        p.totalRows,
        p.averagePercentComplete ?? "",
        p.milestones.length,
        p.approvals.approved,
        p.approvals.revise,
        p.approvals.hold,
        p.approvals.pending,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\r\n");
}
