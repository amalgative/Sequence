/**
 * Premade report pack presets (§12.10) combining narrative, programme, look-ahead,
 * milestones, quality scorecard, S-curve, and any already-saved reports/dashboards.
 *
 * Pure module (`model/`): imports ONLY sibling `model/*` modules.
 */

import { uniqueDashboardName } from "./dashboard";
import type { PackPageSize } from "./pack";

export interface PackPresetSheetHint {
  name: string;
  scheduleEnabled?: boolean;
  reports?: readonly { id: string; name: string }[];
  dashboards?: readonly { id: string; name: string }[];
}

export interface PackPresetDraft {
  name: string;
  title: string;
  subtitle: string;
  organisation: string;
  logo: null;
  accent: string;
  size: PackPageSize;
  cover: boolean;
  contents: boolean;
  parts: Record<string, unknown>[];
}

export interface PackPresetOption {
  id: string;
  title: string;
  description: string;
  build: (sheet: PackPresetSheetHint, existingPackNames: readonly string[]) => PackPresetDraft;
}

export const PACK_PRESETS: readonly PackPresetOption[] = [
  {
    id: "weekly-progress",
    title: "Weekly Progress & Lookahead",
    description: "Cover, progress narrative, 3-week lookahead, programme, and quality scorecard.",
    build: (sheet, names) => {
      const firstReport = sheet.reports?.[0];
      return {
        name: uniqueDashboardName("Weekly Progress & Lookahead Pack", names),
        title: `${sheet.name || "Project"} — Weekly Progress Report`,
        subtitle: "3-Week Lookahead, Programme Status & Quality Review",
        organisation: "",
        logo: null,
        accent: "#157a3a",
        size: "A3 landscape",
        cover: true,
        contents: true,
        parts: [
          { kind: "narrative", title: "Weekly Summary & Key Actions", appendix: false, text: "Summary of progress achieved this week, critical path movements, and upcoming constraints." },
          { kind: "lookahead", title: "3-Week Lookahead", appendix: false, weeks: 3 },
          { kind: "programme", title: "Master Programme", appendix: false, templateId: null },
          ...(firstReport ? [{ kind: "report", title: firstReport.name, appendix: false, reportId: firstReport.id }] : []),
          { kind: "quality", title: "Schedule Quality Scorecard", appendix: true },
        ],
      };
    },
  },
  {
    id: "executive-monthly",
    title: "Executive Monthly Review",
    description: "Cover, executive summary, dashboard, cost S-curve, milestones, and change register.",
    build: (sheet, names) => {
      const firstDashboard = sheet.dashboards?.[0];
      const firstReport = sheet.reports?.[0];
      return {
        name: uniqueDashboardName("Executive Monthly Review Pack", names),
        title: `${sheet.name || "Project"} — Monthly Executive Pack`,
        subtitle: "Milestones, Cost S-Curve & Period Changes",
        organisation: "",
        logo: null,
        accent: "#1f4e79",
        size: "A3 landscape",
        cover: true,
        contents: true,
        parts: [
          { kind: "narrative", title: "Executive Briefing", appendix: false, text: "Overall programme health, key milestone performance, and forecast completion." },
          ...(firstDashboard ? [{ kind: "dashboard", title: firstDashboard.name, appendix: false, dashboardId: firstDashboard.id }] : []),
          { kind: "milestones", title: "Key Milestones", appendix: false, templateId: null },
          { kind: "sCurve", title: "Cumulative Cost S-Curve", appendix: false, unit: "month" },
          { kind: "changes", title: "Schedule Changes Since Last Issue", appendix: false },
          ...(firstReport ? [{ kind: "report", title: firstReport.name, appendix: true, reportId: firstReport.id }] : []),
        ],
      };
    },
  },
  {
    id: "field-trade",
    title: "Field & Trade Coordination",
    description: "4-week lookahead, field coordination notes, and full working programme.",
    build: (sheet, names) => ({
      name: uniqueDashboardName("Field & Trade Coordination Pack", names),
      title: `${sheet.name || "Project"} — Field Coordination`,
      subtitle: "4-Week Trade Lookahead & Site Logistics",
      organisation: "",
      logo: null,
      accent: "#0891b2",
      size: "A3 landscape",
      cover: true,
      contents: true,
      parts: [
        { kind: "narrative", title: "Coordination Notes & Make-Ready Constraints", appendix: false, text: "Open RFIs, material lead times, access handoffs, and weekly safety/quality checkpoints." },
        { kind: "lookahead", title: "4-Week Field Lookahead", appendix: false, weeks: 4 },
        { kind: "programme", title: "Trade Programme", appendix: false, templateId: null },
      ],
    }),
  },
  {
    id: "design-gate",
    title: "Design Phase Gate Submittal",
    description: "30% SD / 60% DD / 90% CD / 100% IFC gate review notes, milestones, dashboard & programme.",
    build: (sheet, names) => {
      const firstDashboard = sheet.dashboards?.[0];
      return {
        name: uniqueDashboardName("Design Phase Gate Submittal Pack", names),
        title: `${sheet.name || "Design"} — Phase Gate Submission`,
        subtitle: "Deliverables, Gate Milestones & Review Schedule",
        organisation: "",
        logo: null,
        accent: "#7c3aed",
        size: "A4 landscape",
        cover: true,
        contents: true,
        parts: [
          { kind: "narrative", title: "Phase Gate Basis & Review Notes", appendix: false, text: "Scope status for current design phase milestone (30% SD · 60% DD · 90% CD · 100% IFC)." },
          { kind: "milestones", title: "Phase Gate Milestones", appendix: false, templateId: null },
          ...(firstDashboard ? [{ kind: "dashboard", title: firstDashboard.name, appendix: false, dashboardId: firstDashboard.id }] : []),
          { kind: "programme", title: "Design & Permit Programme", appendix: true, templateId: null },
        ],
      };
    },
  },
  {
    id: "client-design-review",
    title: "Client Design Review Package",
    description: "Studio cover, Design Board pin-up, Finish / FF&E schedule, key milestones, and schedule appendix.",
    build: (sheet, names) => ({
      name: uniqueDashboardName("Client Design Review Package", names),
      title: `${sheet.name || "Project"} — Client Design Review`,
      subtitle: "Design Board, Finish / FF&E Schedule & Executive Milestones",
      organisation: "",
      logo: null,
      accent: "#2e7d32",
      size: "A3 landscape",
      cover: true,
      contents: true,
      parts: [
        {
          kind: "narrative",
          title: "Design Intent & Review Summary",
          appendix: false,
          text: "Curated design options, finish specifications, client approval status, and upcoming milestone dates.",
        },
        { kind: "moodboard", title: "Design Board Pin-Up", appendix: false },
        { kind: "finishSchedule", title: "Finish / FF&E Schedule", appendix: false },
        { kind: "milestones", title: "Executive Milestone Gates", appendix: false, templateId: null },
        { kind: "programme", title: "Project Schedule", appendix: true, templateId: null },
      ],
    }),
  },
  {
    id: "audit-health",
    title: "Schedule Health & Audit Pack",
    description: "Quality scorecard, period change register, and baseline/programme appendix.",
    build: (sheet, names) => ({
      name: uniqueDashboardName("Schedule Health & Audit Pack", names),
      title: `${sheet.name || "Schedule"} — Quality & Audit Report`,
      subtitle: "CPM Integrity Checks & Change Log",
      organisation: "",
      logo: null,
      accent: "#d97706",
      size: "A4 portrait",
      cover: true,
      contents: true,
      parts: [
        { kind: "narrative", title: "Audit Findings Summary", appendix: false, text: "Logic completeness, open ends, constraints, negative float, and baseline variance checks." },
        { kind: "quality", title: "Schedule Quality Scorecard", appendix: false },
        { kind: "changes", title: "Period Change Register", appendix: false },
        { kind: "programme", title: "Programme Backup", appendix: true, templateId: null },
      ],
    }),
  },
];
