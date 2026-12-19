import { defaultMoodboardLayout } from "../model/moodboard";
import type { Sheet } from "../model/sheet";

export interface PhaseTaskProposal {
  readonly phase: "SD" | "DD" | "CD" | "CA";
  readonly title: string;
  readonly durationDays: number;
  readonly isMilestone: boolean;
  readonly gate?: string;
}

export interface PhaseScheduleProposal {
  readonly projectTitle: string;
  readonly startDate: string;
  readonly estimatedWeeks: number;
  readonly summary: string;
  readonly tasks: readonly PhaseTaskProposal[];
  readonly markdown: string;
}

function extractBriefTitle(brief: string): string {
  const clean = brief.trim().replace(/\s+/g, " ");
  if (!clean) return "Studio Project Schedule";
  const firstClause = clean.split(/[.;\n]/)[0]?.trim() || clean;
  return firstClause.length > 48 ? `${firstClause.slice(0, 45).trim()}…` : firstClause;
}

function extractBriefWeeks(brief: string): number {
  const m = /(\d{1,3})\s*(?:weeks?|wks?)\b/i.exec(brief);
  if (m) return Math.max(8, Math.min(104, Number(m[1])));
  const mo = /(\d{1,2})\s*(?:months?|mos?)\b/i.exec(brief);
  if (mo) return Math.max(8, Math.min(104, Number(mo[1]) * 4));
  return 24;
}

/**
 * Generate a structured SD → DD → CD → CA architectural/studio phase schedule
 * proposal directly from a natural-language project brief.
 */
export function generateDesignPhaseScheduleProposal(
  brief: string,
  startDate?: string,
): PhaseScheduleProposal {
  const projectTitle = extractBriefTitle(brief);
  const estimatedWeeks = extractBriefWeeks(brief);
  const start = startDate?.trim() || new Date().toISOString().slice(0, 10);
  const scale = estimatedWeeks / 24;
  const d = (base: number) => Math.max(2, Math.round(base * scale));

  const tasks: PhaseTaskProposal[] = [
    { phase: "SD", title: "SD — Site Analysis, Program & Precedents", durationDays: d(8), isMilestone: false },
    { phase: "SD", title: "SD — Concept Massing & Material Direction Board", durationDays: d(10), isMilestone: false },
    { phase: "SD", title: "30% SD Client Review Gate", durationDays: 0, isMilestone: true, gate: "30% SD" },
    { phase: "DD", title: "DD — Plans, Elevations & Facade Screen Studies", durationDays: d(14), isMilestone: false },
    { phase: "DD", title: "DD — Interior Finishes, Lighting & MEP Coordination", durationDays: d(12), isMilestone: false },
    { phase: "DD", title: "60% DD Design Approval Gate", durationDays: 0, isMilestone: true, gate: "60% DD" },
    { phase: "CD", title: "CD — Architectural Details & Wall Sections", durationDays: d(18), isMilestone: false },
    { phase: "CD", title: "CD — Finish Schedule, Specs & Consultant QA", durationDays: d(12), isMilestone: false },
    { phase: "CD", title: "90% CD Pre-Permit Review Gate", durationDays: 0, isMilestone: true, gate: "90% CD" },
    { phase: "CD", title: "Permit Submittal", durationDays: 0, isMilestone: true, gate: "Permit" },
    { phase: "CA", title: "IFC Issue for Construction Set", durationDays: 0, isMilestone: true, gate: "IFC" },
    { phase: "CA", title: "CA — Submittals, Shop Drawings & Site Walks", durationDays: d(24), isMilestone: false },
    { phase: "CA", title: "Substantial Completion", durationDays: 0, isMilestone: true, gate: "SC" },
  ];

  const markdown = [
    `## Proposed SD → DD → CD → CA Schedule: ${projectTitle}`,
    "",
    `- **Start Date:** ${start}`,
    `- **Target Span:** ~${estimatedWeeks} weeks (${tasks.length} tasks & gates)`,
    "",
    "| Phase | Deliverable / Gate | Duration |",
    "| --- | --- | ---: |",
    ...tasks.map((t) => `| ${t.phase} | ${t.isMilestone ? `◆ **${t.title}**` : t.title} | ${t.isMilestone ? "0d" : `${t.durationDays}d`} |`),
  ].join("\n");

  return {
    projectTitle,
    startDate: start,
    estimatedWeeks,
    summary: `Proposed ${tasks.length} SD→DD→CD→CA tasks and milestone gates over ~${estimatedWeeks} weeks starting ${start}.`,
    tasks,
    markdown,
  };
}

export interface DesignBoardAuditFinding {
  readonly severity: "high" | "medium" | "low";
  readonly category: "unstamped" | "unkeyed" | "missingCaption" | "unspecSwatch" | "unlabelledPin" | "document";
  readonly sheetName: string;
  readonly item: string;
  readonly message: string;
}

export interface DesignBoardAuditReport {
  readonly readinessScore: number;
  readonly totalCards: number;
  readonly totalSwatches: number;
  readonly totalPins: number;
  readonly findingCount: number;
  readonly findings: readonly DesignBoardAuditFinding[];
  readonly markdown: string;
}

function isBoardSheet(s: Sheet): boolean {
  return Boolean(
    s.moodboard &&
      (s.moodboard.swatches.length > 0 ||
        s.moodboard.frames.length > 0 ||
        Object.keys(s.moodboard.cards).length > 0 ||
        !s.scheduleEnabled),
  );
}

/**
 * Audit Design Board sheets for unstamped cards, missing Spec Keys, missing finish specs,
 * unlabelled callout pins, and missing captions before a client presentation or submittal.
 */
export function auditDesignBoardReadiness(
  sheets: readonly Sheet[],
  activeSheet: Sheet,
): DesignBoardAuditReport {
  const boardSheets = sheets.filter(isBoardSheet);
  const targets = boardSheets.length > 0 ? boardSheets : [activeSheet];
  const findings: DesignBoardAuditFinding[] = [];

  let totalCards = 0;
  let totalSwatches = 0;
  let totalPins = 0;

  for (const sh of targets) {
    const mb = sh.moodboard ?? defaultMoodboardLayout();
    const titleCol = sh.columns[0];

    for (const row of sh.rows) {
      const rid = String(row.id);
      const box = mb.cards[rid];
      if (!box || box.hidden) continue;
      totalCards++;
      const label = (titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "") || "Untitled Card";
      if (!box.approval) {
        findings.push({
          severity: "high",
          category: "unstamped",
          sheetName: sh.name || "Design Board",
          item: label,
          message: "Missing approval stamp (Approved / Revise / Hold).",
        });
      }
      if (!box.specKey?.trim()) {
        findings.push({
          severity: "medium",
          category: "unkeyed",
          sheetName: sh.name || "Design Board",
          item: label,
          message: "Missing Spec Key bubble (run Spec Keys 01…).",
        });
      }
      if (!box.caption?.trim()) {
        findings.push({
          severity: "low",
          category: "missingCaption",
          sheetName: sh.name || "Design Board",
          item: label,
          message: "No client-facing caption recorded.",
        });
      }
    }

    for (const sw of mb.swatches) {
      totalSwatches++;
      if (!sw.spec?.trim() || !sw.specKey?.trim()) {
        findings.push({
          severity: "medium",
          category: "unspecSwatch",
          sheetName: sh.name || "Design Board",
          item: sw.label || sw.hex,
          message: !sw.specKey?.trim() ? "Swatch is missing a material Spec Key (e.g. M-01)." : "Swatch is missing a finish specification.",
        });
      }
    }

    for (const pin of mb.pins ?? []) {
      totalPins++;
      if (!pin.label.trim()) {
        findings.push({
          severity: "low",
          category: "unlabelledPin",
          sheetName: sh.name || "Design Board",
          item: `Pin #${pin.code || "?"}`,
          message: "Callout pin has no description.",
        });
      }
    }

    for (const links of Object.values(sh.documentLinks ?? {})) {
      for (const lnk of links) {
        if (!lnk.issuedDate && lnk.requiredByDate) {
          findings.push({
            severity: "high",
            category: "document",
            sheetName: sh.name || "Design Board",
            item: lnk.title || lnk.url,
            message: `Unissued linked document (required by ${lnk.requiredByDate}).`,
          });
        }
      }
    }
  }

  const penalty = findings.reduce(
    (sum, f) => sum + (f.severity === "high" ? 10 : f.severity === "medium" ? 5 : 2),
    0,
  );
  const readinessScore = Math.max(0, Math.min(100, 100 - penalty));

  const lines = [
    `## Design Board Readiness Audit — ${readinessScore}/100`,
    "",
    `- **Checked:** ${totalCards} cards · ${totalSwatches} swatches · ${totalPins} pins across ${targets.length} board${targets.length === 1 ? "" : "s"}`,
    `- **Findings:** ${findings.length} (${findings.filter((f) => f.severity === "high").length} high, ${findings.filter((f) => f.severity === "medium").length} medium, ${findings.filter((f) => f.severity === "low").length} low)`,
    "",
  ];
  if (findings.length === 0) {
    lines.push("All visible Design Board items are stamped, keyed, and ready for client issue.");
  } else {
    for (const f of findings.slice(0, 30)) {
      lines.push(`- **[${f.severity.toUpperCase()}] ${f.item}** (${f.sheetName}): ${f.message}`);
    }
  }

  return {
    readinessScore,
    totalCards,
    totalSwatches,
    totalPins,
    findingCount: findings.length,
    findings,
    markdown: lines.join("\n").trimEnd() + "\n",
  };
}

/**
 * Draft an executive Report Pack cover narrative grounded in the active project sheets.
 */
export function draftPackCoverNarrative(
  sheets: readonly Sheet[],
  activeSheet: Sheet,
  opts?: { firmName?: string; date?: string },
): { headline: string; markdown: string; bullets: readonly string[] } {
  const projectName = sheets[0]?.name || activeSheet.name || "Project";
  const firm = opts?.firmName?.trim() || "Design Studio";
  const date = opts?.date?.trim() || new Date().toISOString().slice(0, 10);
  const audit = auditDesignBoardReadiness(sheets, activeSheet);

  let totalTasks = 0;
  let approvedCards = 0;
  let reviseCards = 0;
  let holdCards = 0;

  for (const sh of sheets) {
    totalTasks += sh.rows.length;
    const cards = sh.moodboard?.cards ?? {};
    for (const box of Object.values(cards)) {
      if (box.hidden) continue;
      if (box.approval === "approved") approvedCards++;
      else if (box.approval === "revise") reviseCards++;
      else if (box.approval === "hold") holdCards++;
    }
  }

  const headline = `${projectName} — Client Review & Progress Summary`;
  const bullets = [
    `Issued by ${firm} on ${date} covering ${sheets.length} project sheet${sheets.length === 1 ? "" : "s"} and ${totalTasks} active deliverables.`,
    `Design Board readiness score: ${audit.readinessScore}/100 (${approvedCards} Approved, ${reviseCards} Revise, ${holdCards} Hold across ${audit.totalCards} cards).`,
    audit.findings.length > 0
      ? `Open review focus: resolve ${audit.findings.length} audit item${audit.findings.length === 1 ? "" : "s"} prior to final issue.`
      : "All Design Board items are stamped and specification-keyed for client sign-off.",
  ];

  const markdown = [
    `# ${headline}`,
    "",
    `Prepared by **${firm}** · **${date}**`,
    "",
    `This package summarizes the current schedule, material finish selections, and design approval status for **${projectName}**.`,
    "",
    ...bullets.map((b) => `- ${b}`),
  ].join("\n").trimEnd() + "\n";

  return { headline, markdown, bullets };
}
