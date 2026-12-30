/**
 * Multi-sheet project system & design-phase presets (§18.4+):
 * Architect / Pre-Design -> 30% SD -> 60% DD -> 90% CD -> 100% IFC -> Bidding -> CA -> Closeout.
 *
 * Pure module (`model/`): imports ONLY sibling `model/*` modules.
 */

import { applyChecklistTemplate } from "./checklist";
import type { ScheduleSystemColumn } from "./column";
import { DashboardSchema, designPhaseStarterDraft, executiveSummaryStarterDraft, milestoneDeadlinesStarterDraft, portfolioMultiSheetStarterDraft, type Dashboard } from "./dashboard";
import { appendRow, createColumn, createKanbanSheet, createScheduleSheet } from "./factory";
import { newId } from "./ids";
import { DocumentLinkSchema } from "./interop";
import { NetworkCanvasSchema, createFlowEdge, type FlowEdgeStyle, type NodeShape } from "./networkCanvas";
import { MoodboardLayoutSchema } from "./moodboard";
import { MediaSchema } from "./milestoneMap";
import type { Row } from "./row";
import { instantiateTemplate } from "./scheduleTemplate";
import type { ProjectCalendar } from "./scheduleSettings";
import { SheetSchema, type Sheet } from "./sheet";
import { STARTER_ANCHOR } from "./starterTemplates";
import { applyStudioThemeToSheet } from "./studioThemes";
import { AEC_WORKBOOK_PRESETS } from "./aecWorkbookPresets";

export type PresetCategory = "system" | "design" | "workbook" | "board" | "network" | "dashboard";
export type PresetInitialView = "grid" | "board" | "network" | "calendar" | "dashboard";

export interface ProjectPresetMeta {
  id: string;
  name: string;
  category: PresetCategory;
  tagline: string;
  description: string;
  defaultView: PresetInitialView;
  defaultBoardMode?: "kanban" | "moodboard";
  scheduleEnabled: boolean;
  sheetCount: number;
  badges: readonly string[];
}

export interface ProjectPreset extends ProjectPresetMeta {
  build: (opts: { start: string; name?: string }) => { sheets: Sheet[]; activeIndex: number };
}

const WORK_FIVE_DAY: ProjectCalendar = {
  id: "cal_design_work",
  name: "5-day (Mon–Fri)",
  workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
  hoursPerDay: 8,
};

const PERMIT_SEVEN_DAY: ProjectCalendar = {
  id: "cal_design_permit",
  name: "7-day (review / calendar days)",
  workdays: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
  hoursPerDay: 8,
};

interface ScheduleLine {
  key: string;
  name: string;
  duration?: string;
  parent?: string;
  after?: string[];
  owner?: string;
  phase?: string;
  discipline?: string;
  status?: string;
  progress?: number;
  calendar?: string;
  checklistTpl?: string;
}

function attachDashboard(sheet: Sheet, allProjectSheets: boolean): Sheet {
  const draft = designPhaseStarterDraft(sheet, [], { allProjectSheets });
  const dashboard: Dashboard = DashboardSchema.parse({
    id: newId("dashboard"),
    name: draft.name,
    columns: draft.columns,
    widgets: draft.widgets.map((w) => ({
      ...w,
      id: newId("widget"),
    })),
  });
  return {
    ...sheet,
    dashboards: [dashboard],
  };
}

function attachStarterDashboard(
  sheet: Sheet,
  kind: "executive" | "portfolio" | "milestones",
): Sheet {
  const draft =
    kind === "portfolio"
      ? portfolioMultiSheetStarterDraft(sheet, [])
      : kind === "milestones"
        ? milestoneDeadlinesStarterDraft(sheet, [])
        : executiveSummaryStarterDraft(sheet, []);
  const dashboard: Dashboard = DashboardSchema.parse({
    id: newId("dashboard"),
    name: draft.name,
    columns: draft.columns,
    widgets: draft.widgets.map((w) => ({ ...w, id: newId("widget") })),
  });
  return { ...sheet, dashboards: [dashboard] };
}

function buildDesignScheduleSheet(start: string, customName?: string, allProjectSheetsDashboard = false): Sheet {
  const base = createScheduleSheet(customName?.trim() || "Master Design & Build Schedule");
  const sys = (s: ScheduleSystemColumn) => base.columns.find((c) => c.system === s)!;

  const phases = ["Pre-Design", "SD 30%", "DD 60%", "CD 90%", "IFC 100%", "Bidding", "CA", "Closeout"];
  const disciplines = ["Architecture", "Structural", "MEP", "Civil", "Owner / AHJ", "Contractor"];
  const statuses = ["To Do", "In Progress", "In Review", "Approved"];

  const phaseCol = createColumn("Phase", "dropdown", {
    width: 120,
    options: {
      values: phases,
      colors: {
        "Pre-Design": "#64748b",
        "SD 30%": "#2563eb",
        "DD 60%": "#7c3aed",
        "CD 90%": "#d97706",
        "IFC 100%": "#16a34a",
        Bidding: "#0891b2",
        CA: "#0d9488",
        Closeout: "#15803d",
      },
    },
  });
  const disciplineCol = createColumn("Discipline", "dropdown", {
    width: 148,
    options: { values: disciplines },
  });
  const statusCol = createColumn("Status", "dropdown", {
    width: 118,
    options: {
      values: statuses,
      colors: {
        "To Do": "#475569",
        "In Progress": "#2563eb",
        "In Review": "#d97706",
        Approved: "#16a34a",
      },
    },
  });

  const ownerAt = base.columns.findIndex((c) => c.system === "owner");
  const columns = [
    ...base.columns.slice(0, ownerAt + 1),
    phaseCol,
    disciplineCol,
    statusCol,
    ...base.columns.slice(ownerAt + 1),
  ].map((c) => (c.system === "calendar" ? { ...c, hidden: false } : c));

  const lines: ScheduleLine[] = [
    { key: "kickoff", name: "Project kickoff", duration: "0", owner: "Project Architect", phase: "Pre-Design", discipline: "Architecture", status: "Approved", progress: 100 },

    { key: "pre", name: "Pre-Design & Programming", phase: "Pre-Design", discipline: "Architecture" },
    { key: "site", parent: "pre", name: "Site, zoning & code analysis", duration: "5d", after: ["kickoff"], owner: "Civil Engineer", phase: "Pre-Design", discipline: "Civil", status: "Approved", progress: 100 },
    { key: "prog", parent: "pre", name: "Space program & feasibility basis", duration: "8d", after: ["kickoff"], owner: "Project Architect", phase: "Pre-Design", discipline: "Architecture", status: "Approved", progress: 100 },

    { key: "sd", name: "Schematic Design (SD · 30%)", phase: "SD 30%", discipline: "Architecture" },
    { key: "sd_arch", parent: "sd", name: "Architectural concept & massing (30%)", duration: "12d", after: ["site", "prog"], owner: "Project Architect", phase: "SD 30%", discipline: "Architecture", status: "Approved", progress: 100 },
    { key: "sd_eng", parent: "sd", name: "Preliminary structural & MEP basis of design", duration: "10d", after: ["sd_arch:SS:4"], owner: "Lead MEP / Struct", phase: "SD 30%", discipline: "MEP", status: "Approved", progress: 100 },
    { key: "sd_gate", parent: "sd", name: "30% SD Submittal & Owner Sign-Off", duration: "0", after: ["sd_arch", "sd_eng"], owner: "Owner Rep", phase: "SD 30%", discipline: "Owner / AHJ", status: "Approved", progress: 100, checklistTpl: "gate-sd-30" },

    { key: "dd", name: "Design Development (DD · 60%)", phase: "DD 60%", discipline: "Architecture" },
    { key: "dd_arch", parent: "dd", name: "Architectural systems, plans & envelope (60%)", duration: "15d", after: ["sd_gate"], owner: "Project Architect", phase: "DD 60%", discipline: "Architecture", status: "In Progress", progress: 65 },
    { key: "dd_eng", parent: "dd", name: "Structural & MEP engineering coordination (60%)", duration: "15d", after: ["sd_gate"], owner: "Lead MEP / Struct", phase: "DD 60%", discipline: "Structural", status: "In Progress", progress: 55 },
    { key: "dd_cost", parent: "dd", name: "60% DD cost estimate reconciliation", duration: "5d", after: ["dd_arch:FF:0", "dd_eng:FF:0"], owner: "Estimator", phase: "DD 60%", discipline: "Owner / AHJ", status: "In Review", progress: 25 },
    { key: "dd_gate", parent: "dd", name: "60% DD Submittal & Approval", duration: "0", after: ["dd_arch", "dd_eng", "dd_cost"], owner: "Owner Rep", phase: "DD 60%", discipline: "Owner / AHJ", status: "To Do", checklistTpl: "gate-dd-60" },

    { key: "cd", name: "Construction Documents (CD · 90% & IFC)", phase: "CD 90%", discipline: "Architecture" },
    { key: "cd_set", parent: "cd", name: "90% permit & coordination drawing set", duration: "20d", after: ["dd_gate"], owner: "BIM Manager", phase: "CD 90%", discipline: "Architecture", status: "To Do" },
    { key: "cd_qc", parent: "cd", name: "Cross-discipline clash & redline QC sweep", duration: "6d", after: ["cd_set:FF:0"], owner: "QA/QC Lead", phase: "CD 90%", discipline: "Structural", status: "To Do" },
    { key: "cd_gate", parent: "cd", name: "90% CD Permit Submittal", duration: "0", after: ["cd_set", "cd_qc"], owner: "Project Architect", phase: "CD 90%", discipline: "Architecture", status: "To Do", checklistTpl: "gate-cd-90" },
    { key: "ahj", parent: "cd", name: "AHJ permit plan review period", duration: "28d", after: ["cd_gate"], owner: "Permit Expediter", phase: "CD 90%", discipline: "Owner / AHJ", status: "To Do", calendar: PERMIT_SEVEN_DAY.id },
    { key: "ifc_res", parent: "cd", name: "Permit comment resolution & final coordination", duration: "8d", after: ["ahj"], owner: "Project Architect", phase: "IFC 100%", discipline: "Architecture", status: "To Do" },
    { key: "ifc_gate", parent: "cd", name: "100% IFC Issue for Construction", duration: "0", after: ["ifc_res"], owner: "Project Architect", phase: "IFC 100%", discipline: "Architecture", status: "To Do", checklistTpl: "gate-ifc-100" },

    { key: "bid", name: "Bidding & Procurement", phase: "Bidding", discipline: "Contractor" },
    { key: "bid_pkg", parent: "bid", name: "Bid package issue & contractor walk", duration: "10d", after: ["cd_gate"], owner: "Procurement Lead", phase: "Bidding", discipline: "Contractor", status: "To Do" },
    { key: "bid_eval", parent: "bid", name: "RFIs, addenda & bid leveling", duration: "8d", after: ["bid_pkg", "ifc_gate"], owner: "Project Manager", phase: "Bidding", discipline: "Owner / AHJ", status: "To Do" },
    { key: "ntp", parent: "bid", name: "Contractor award & Notice to Proceed (NTP)", duration: "0", after: ["bid_eval"], owner: "Owner Rep", phase: "Bidding", discipline: "Owner / AHJ", status: "To Do" },

    { key: "ca", name: "Construction Administration (CA) & Closeout", phase: "CA", discipline: "Contractor" },
    { key: "ca_sub", parent: "ca", name: "Submittals & shop drawing review", duration: "20d", after: ["ntp"], owner: "Project Architect", phase: "CA", discipline: "Architecture", status: "To Do" },
    { key: "ca_obs", parent: "ca", name: "Field observations & construction execution", duration: "45d", after: ["ntp"], owner: "Superintendent", phase: "CA", discipline: "Contractor", status: "To Do" },
    { key: "sc", parent: "ca", name: "Substantial completion", duration: "0", after: ["ca_sub", "ca_obs"], owner: "Project Architect", phase: "Closeout", discipline: "Architecture", status: "To Do" },
    { key: "punch", parent: "ca", name: "Punch list walk & record drawings", duration: "10d", after: ["sc"], owner: "Superintendent", phase: "Closeout", discipline: "Contractor", status: "To Do", checklistTpl: "closeout-punch" },
    { key: "closeout", name: "Project closeout & handover", duration: "0", after: ["punch"], owner: "Owner Rep", phase: "Closeout", discipline: "Owner / AHJ", status: "To Do" },
  ];

  const nameCol = base.columns[0]!;
  const rows: Row[] = [];
  const byKey = new Map<string, Row>();
  const checklists: Sheet["checklists"] = {};

  for (const l of lines) {
    const parent = l.parent ? byKey.get(l.parent) : undefined;
    const cells: Row["cells"] = { [nameCol.id]: l.name };
    if (l.duration !== undefined) cells[sys("duration").id] = l.duration;
    if (l.owner) cells[sys("owner").id] = l.owner;
    if (l.phase) cells[phaseCol.id] = l.phase;
    if (l.discipline) cells[disciplineCol.id] = l.discipline;
    if (l.status) cells[statusCol.id] = l.status;
    if (l.progress !== undefined) {
      cells[sys("percentCompleteDuration").id] = Math.max(0, Math.min(1, l.progress / 100));
    }
    if (l.calendar) cells[sys("calendar").id] = l.calendar;
    if (l.after?.length) {
      cells[sys("predecessors").id] = l.after.map((ref) => {
        const [k, type = "FS", lag = "0"] = ref.split(":");
        const from = byKey.get(k);
        if (!from) throw new Error(`Design preset unknown predecessor ${k}`);
        return `${from.id}:${type}:${Number(lag)}`;
      });
    }
    const row = appendRow(rows, cells, parent?.id ?? null);
    rows.push(row);
    byKey.set(l.key, row);
    if (l.checklistTpl) {
      checklists[row.id] = applyChecklistTemplate([], l.checklistTpl);
    }
  }

  const seeded = SheetSchema.parse({
    ...base,
    columns,
    rows,
    checklists,
    schedule: {
      ...base.schedule,
      projectStart: STARTER_ANCHOR,
      projectCalendar: WORK_FIVE_DAY,
      calendars: [PERMIT_SEVEN_DAY],
    },
  });

  const withDash = attachDashboard(seeded, allProjectSheetsDashboard);
  return instantiateTemplate({ sheet: withDash, anchor: STARTER_ANCHOR }, { start, name: customName });
}

function buildDesignPhaseBoardSheet(name = "Design Phase Board"): Sheet {
  const titleCol = createColumn("Deliverable", "text", { width: 250 });
  const phaseCol = createColumn("Phase", "dropdown", {
    width: 130,
    options: {
      values: ["Pre-Design", "SD (30%)", "DD (60%)", "CD (90%)", "IFC (100%)", "CA / Field"],
      colors: {
        "Pre-Design": "#64748b",
        "SD (30%)": "#2563eb",
        "DD (60%)": "#7c3aed",
        "CD (90%)": "#d97706",
        "IFC (100%)": "#16a34a",
        "CA / Field": "#0d9488",
      },
    },
  });
  const disciplineCol = createColumn("Discipline", "dropdown", {
    width: 130,
    options: {
      values: ["Architecture", "Structural", "MEP", "Civil", "Interior", "Contractor"],
    },
  });
  const ownerCol = createColumn("Owner", "contact", { width: 140 });
  const priorityCol = createColumn("Priority", "dropdown", {
    width: 100,
    options: {
      values: ["High", "Medium", "Low"],
      colors: { High: "#dc2626", Medium: "#d97706", Low: "#2563eb" },
    },
  });
  const tagsCol = createColumn("Tags", "dropdown", {
    width: 190,
    options: {
      multiSelect: true,
      values: ["30% SD", "60% DD", "90% CD", "100% IFC", "Permit", "Owner Review", "Coordination"],
      colors: {
        "30% SD": "#2563eb",
        "60% DD": "#7c3aed",
        "90% CD": "#d97706",
        "100% IFC": "#16a34a",
        Permit: "#dc2626",
        "Owner Review": "#0891b2",
        Coordination: "#475569",
      },
    },
  });

  const rows: Row[] = [];
  const checklists: Sheet["checklists"] = {};
  const addCard = (
    title: string,
    phase: string,
    discipline: string,
    priority: string,
    tags: string,
    checklistTpl?: string,
  ) => {
    const r = appendRow(rows, {
      [titleCol.id]: title,
      [phaseCol.id]: phase,
      [disciplineCol.id]: discipline,
      [priorityCol.id]: priority,
      [tagsCol.id]: tags,
    });
    rows.push(r);
    if (checklistTpl) checklists[r.id] = applyChecklistTemplate([], checklistTpl);
  };

  addCard("Zoning envelope & code summary", "Pre-Design", "Civil", "High", "Permit, Owner Review");
  addCard("Schematic massing & floor plans (30% SD)", "SD (30%)", "Architecture", "High", "30% SD, Owner Review", "gate-sd-30");
  addCard("Structural framing & MEP load narrative", "DD (60%)", "Structural", "High", "60% DD, Coordination", "gate-dd-60");
  addCard("Permit sheet coordination & life-safety set", "CD (90%)", "Architecture", "High", "90% CD, Permit, Coordination", "gate-cd-90");
  addCard("Final signed IFC drawing & spec package", "IFC (100%)", "Architecture", "High", "100% IFC, Owner Review", "gate-ifc-100");
  addCard("Submittal log & field RFI tracker", "CA / Field", "Contractor", "Medium", "Coordination", "site-inspection");

  return SheetSchema.parse({
    id: newId("sheet"),
    name: name.trim() || "Design Phase Board",
    scheduleEnabled: false,
    columns: [titleCol, phaseCol, disciplineCol, ownerCol, priorityCol, tagsCol],
    rows,
    checklists,
  });
}

function buildDrawingRegisterSheet(name = "Drawing Set & Submittals"): Sheet {
  const titleCol = createColumn("Sheet Name", "text", { width: 220 });
  const numCol = createColumn("Sheet Number", "text", { width: 110 });
  const fileCol = createColumn("Drawing File", "text", { width: 180 });
  const phaseCol = createColumn("Phase", "dropdown", {
    width: 110,
    options: {
      values: ["30% SD", "60% DD", "90% CD", "100% IFC"],
      colors: { "30% SD": "#2563eb", "60% DD": "#7c3aed", "90% CD": "#d97706", "100% IFC": "#16a34a" },
    },
  });
  const disciplineCol = createColumn("Discipline", "dropdown", {
    width: 120,
    options: { values: ["Architecture", "Structural", "MEP", "Civil"] },
  });
  const statusCol = createColumn("Status", "dropdown", {
    width: 120,
    options: {
      values: ["Drafting", "Internal QC", "Redline Review", "Issued"],
      colors: { Drafting: "#64748b", "Internal QC": "#2563eb", "Redline Review": "#d97706", Issued: "#16a34a" },
    },
  });
  const ownerCol = createColumn("Owner", "contact", { width: 130 });

  const drawings = [
    { sheet: "Architectural Floor Plan", num: "A-101", file: "plans/A-101.amdr", phase: "60% DD", disc: "Architecture", status: "Redline Review" },
    { sheet: "Building Elevations & Sections", num: "A-201", file: "plans/A-201.amdr", phase: "60% DD", disc: "Architecture", status: "Internal QC" },
    { sheet: "Foundation & Framing Plan", num: "S-101", file: "plans/S-101.amdr", phase: "90% CD", disc: "Structural", status: "Drafting" },
    { sheet: "HVAC Ductwork & Equipment Plan", num: "M-101", file: "plans/M-101.amdr", phase: "90% CD", disc: "MEP", status: "Drafting" },
    { sheet: "Power & Lighting Plan", num: "E-101", file: "plans/E-101.amdr", phase: "90% CD", disc: "MEP", status: "Drafting" },
    { sheet: "Site & Grading Plan", num: "C-101", file: "plans/C-101.amdr", phase: "30% SD", disc: "Civil", status: "Issued" },
  ];

  const rows: Row[] = [];
  const documentLinks: Sheet["documentLinks"] = {};
  for (const d of drawings) {
    const r = appendRow(rows, {
      [titleCol.id]: d.sheet,
      [numCol.id]: d.num,
      [fileCol.id]: d.file,
      [phaseCol.id]: d.phase,
      [disciplineCol.id]: d.disc,
      [statusCol.id]: d.status,
    });
    rows.push(r);
    documentLinks[r.id] = [
      DocumentLinkSchema.parse({
        id: `doc_${newId("media")}`,
        title: `${d.num} ${d.sheet}`,
        url: d.file,
        revision: d.phase,
        issuedDate: null,
      }),
    ];
  }

  return SheetSchema.parse({
    id: newId("sheet"),
    name: name.trim() || "Drawing Set & Submittals",
    scheduleEnabled: false,
    columns: [titleCol, numCol, fileCol, phaseCol, disciplineCol, statusCol, ownerCol],
    rows,
    documentLinks,
  });
}

function buildPhaseGateNetworkSheet(name = "Phase-Gate Workflow"): Sheet {
  const titleCol = createColumn("Gate / Stage", "text", { width: 220 });
  const stageCol = createColumn("Phase", "dropdown", {
    width: 130,
    options: {
      values: ["Kickoff", "Pre-Design", "30% SD", "60% DD", "90% CD", "Permit / AHJ", "100% IFC", "Bidding", "CA", "Closeout"],
    },
  });
  const ownerCol = createColumn("Owner", "contact", { width: 140 });

  const defs = [
    { key: "kick", title: "Architect Kickoff", phase: "Kickoff", x: 40, y: 80, color: "#64748b" },
    { key: "pre", title: "Pre-Design & Code", phase: "Pre-Design", x: 300, y: 80, color: "#64748b" },
    { key: "sd", title: "30% Schematic Design (SD)", phase: "30% SD", x: 560, y: 80, color: "#2563eb", tpl: "gate-sd-30" },
    { key: "dd", title: "60% Design Development (DD)", phase: "60% DD", x: 820, y: 80, color: "#7c3aed", tpl: "gate-dd-60" },
    { key: "cd", title: "90% CD & Redline QC", phase: "90% CD", x: 1080, y: 80, color: "#d97706", tpl: "gate-cd-90" },
    { key: "ahj", title: "AHJ Permit Review", phase: "Permit / AHJ", x: 1080, y: 240, color: "#dc2626" },
    { key: "ifc", title: "100% IFC Release", phase: "100% IFC", x: 820, y: 240, color: "#16a34a", tpl: "gate-ifc-100" },
    { key: "bid", title: "Bidding & Award", phase: "Bidding", x: 560, y: 240, color: "#0891b2" },
    { key: "ca", title: "Construction Admin (CA)", phase: "CA", x: 300, y: 240, color: "#0d9488", tpl: "site-inspection" },
    { key: "close", title: "Closeout & Handover", phase: "Closeout", x: 40, y: 240, color: "#15803d", tpl: "closeout-punch" },
  ];

  const rows: Row[] = [];
  const rowByKey = new Map<string, Row>();
  const positions: Record<string, { x: number; y: number }> = {};
  const nodeColors: Record<string, string> = {};
  const checklists: Sheet["checklists"] = {};

  for (const d of defs) {
    const r = appendRow(rows, { [titleCol.id]: d.title, [stageCol.id]: d.phase });
    rows.push(r);
    rowByKey.set(d.key, r);
    positions[r.id] = { x: d.x, y: d.y };
    nodeColors[r.id] = d.color;
    if (d.tpl) checklists[r.id] = applyChecklistTemplate([], d.tpl);
  }

  const edge = (from: string, to: string, label = "", style: "solid" | "dashed" | "decision" = "solid") => ({
    id: `flw_${newId("row")}`,
    fromRowId: rowByKey.get(from)!.id,
    toRowId: rowByKey.get(to)!.id,
    style,
    label,
  });

  const networkLayout = NetworkCanvasSchema.parse({
    mode: "flow",
    routing: "orthogonal",
    snapToGrid: true,
    positions,
    nodeColors,
    flowEdges: [
      edge("kick", "pre", "Program"),
      edge("pre", "sd", "Concept"),
      edge("sd", "dd", "30% Approved", "decision"),
      edge("dd", "cd", "60% Approved", "decision"),
      edge("cd", "ahj", "Submit 90%"),
      edge("ahj", "cd", "Permit comments", "dashed"),
      edge("ahj", "ifc", "Approved", "decision"),
      edge("ifc", "bid", "Issue set"),
      edge("bid", "ca", "NTP"),
      edge("ca", "close", "Substantial", "decision"),
    ],
  });

  return SheetSchema.parse({
    id: newId("sheet"),
    name: name.trim() || "Phase-Gate Workflow",
    scheduleEnabled: false,
    columns: [titleCol, stageCol, ownerCol],
    rows,
    checklists,
    networkLayout,
  });
}

function buildBlankFlowNetworkSheet(name: string): Sheet {
  const base = createKanbanSheet(name.trim() || "Flowchart / Network");
  const titleCol = base.columns[0]!;
  const statusCol = base.columns.find((c) => c.type === "dropdown") ?? createColumn("Stage", "dropdown", { width: 110, options: { values: ["Start", "Step", "Done"] } });
  const rows: Row[] = [];
  const positions: Record<string, { x: number; y: number }> = {};
  const nodeShapes: Record<string, NodeShape> = {};
  const nodeColors: Record<string, string> = {};

  const defs: { key: string; title: string; status: string; shape: NodeShape; color: string; x: number; y: number }[] = [
    { key: "start", title: "Start", status: "Done", shape: "pill", color: "#16a34a", x: 60, y: 120 },
    { key: "step", title: "Step 1", status: "In Progress", shape: "rect", color: "#2563eb", x: 340, y: 120 },
    { key: "finish", title: "Finish", status: "To Do", shape: "pill", color: "#7c3aed", x: 620, y: 120 },
  ];
  const ids = new Map<string, string>();
  for (const d of defs) {
    const r = appendRow(rows, { [titleCol.id]: d.title, [statusCol.id]: d.status });
    rows.push(r);
    const id = String(r.id);
    ids.set(d.key, id);
    positions[id] = { x: d.x, y: d.y };
    nodeShapes[id] = d.shape;
    nodeColors[id] = d.color;
  }
  const networkLayout = NetworkCanvasSchema.parse({
    mode: "flow",
    routing: "curved",
    snapToGrid: true,
    positions,
    nodeColors,
    nodeShapes,
    flowEdges: [
      createFlowEdge(ids.get("start")!, ids.get("step")!, { id: "fedge_blank_1", style: "solid", label: "" }),
      createFlowEdge(ids.get("step")!, ids.get("finish")!, { id: "fedge_blank_2", style: "solid", label: "" }),
    ],
  });
  return SheetSchema.parse({
    ...base,
    name: name.trim() || "Flowchart / Network",
    scheduleEnabled: false,
    rows,
    networkLayout,
  });
}

function buildPlainProcessFlowSheet(name: string): Sheet {
  const titleCol = createColumn("Step Name", "text", { width: 220 });
  const stageCol = createColumn("Stage", "dropdown", {
    width: 120,
    options: { values: ["Start", "Process", "Decision", "Rework", "Complete"] },
  });
  const ownerCol = createColumn("Owner", "contact", { width: 130 });
  const rows: Row[] = [];
  const positions: Record<string, { x: number; y: number }> = {};
  const nodeShapes: Record<string, NodeShape> = {};
  const nodeColors: Record<string, string> = {};
  const ids = new Map<string, string>();

  const nodes: { key: string; title: string; stage: string; owner: string; shape: NodeShape; color: string; x: number; y: number }[] = [
    { key: "start", title: "Start / Trigger", stage: "Start", owner: "Lead", shape: "pill", color: "#16a34a", x: 40, y: 120 },
    { key: "intake", title: "Intake & Inputs", stage: "Process", owner: "Coordinator", shape: "parallelogram", color: "#2563eb", x: 320, y: 120 },
    { key: "review", title: "Execute & Review", stage: "Process", owner: "Team", shape: "rect", color: "#2563eb", x: 600, y: 120 },
    { key: "decide", title: "Approved?", stage: "Decision", owner: "Reviewer", shape: "diamond", color: "#d97706", x: 880, y: 120 },
    { key: "rework", title: "Revise & Update", stage: "Rework", owner: "Team", shape: "rounded", color: "#dc2626", x: 600, y: 280 },
    { key: "complete", title: "Complete & Archive", stage: "Complete", owner: "Lead", shape: "document", color: "#16a34a", x: 1160, y: 120 },
  ];
  for (const n of nodes) {
    const r = appendRow(rows, { [titleCol.id]: n.title, [stageCol.id]: n.stage, [ownerCol.id]: n.owner });
    rows.push(r);
    const id = String(r.id);
    ids.set(n.key, id);
    positions[id] = { x: n.x, y: n.y };
    nodeShapes[id] = n.shape;
    nodeColors[id] = n.color;
  }
  const edge = (from: string, to: string, label: string, style: FlowEdgeStyle = "solid") =>
    createFlowEdge(ids.get(from)!, ids.get(to)!, { style, label });
  const networkLayout = NetworkCanvasSchema.parse({
    mode: "flow",
    routing: "orthogonal",
    snapToGrid: true,
    positions,
    nodeColors,
    nodeShapes,
    flowEdges: [
      edge("start", "intake", ""),
      edge("intake", "review", ""),
      edge("review", "decide", "Check"),
      edge("decide", "complete", "Yes", "decision"),
      edge("decide", "rework", "No / Revise", "dashed"),
      edge("rework", "review", "Resubmit", "dashed"),
    ],
  });
  return SheetSchema.parse({
    id: newId("sheet"),
    name: name.trim() || "Process Flow Diagram",
    scheduleEnabled: false,
    columns: [titleCol, stageCol, ownerCol],
    rows,
    networkLayout,
  });
}

function buildPlainHierarchyNetworkSheet(name: string): Sheet {
  const titleCol = createColumn("Item", "text", { width: 220 });
  const levelCol = createColumn("Level", "dropdown", { width: 120, options: { values: ["Program", "Workstream", "Deliverable"] } });
  const rows: Row[] = [];
  const nodeShapes: Record<string, NodeShape> = {};
  const nodeColors: Record<string, string> = {};
  const byKey = new Map<string, Row>();
  const defs: { key: string; parent?: string; title: string; level: string; shape: NodeShape; color: string }[] = [
    { key: "root", title: "Program Overview", level: "Program", shape: "hexagon", color: "#7c3aed" },
    { key: "ws1", parent: "root", title: "Workstream 1 — Planning", level: "Workstream", shape: "rounded", color: "#2563eb" },
    { key: "ws2", parent: "root", title: "Workstream 2 — Execution", level: "Workstream", shape: "rounded", color: "#16a34a" },
    { key: "ws3", parent: "root", title: "Workstream 3 — Handover", level: "Workstream", shape: "rounded", color: "#d97706" },
    { key: "d1a", parent: "ws1", title: "Scope & Requirements", level: "Deliverable", shape: "rect", color: "#2563eb" },
    { key: "d1b", parent: "ws1", title: "Resource & Budget Plan", level: "Deliverable", shape: "rect", color: "#2563eb" },
    { key: "d2a", parent: "ws2", title: "Core Build / Delivery", level: "Deliverable", shape: "rect", color: "#16a34a" },
    { key: "d2b", parent: "ws2", title: "Quality & Testing", level: "Deliverable", shape: "rect", color: "#16a34a" },
    { key: "d3a", parent: "ws3", title: "Final Sign-Off", level: "Deliverable", shape: "pill", color: "#d97706" },
  ];
  for (const d of defs) {
    const parent = d.parent ? byKey.get(d.parent) : undefined;
    const r = appendRow(rows, { [titleCol.id]: d.title, [levelCol.id]: d.level }, parent?.id ?? null);
    rows.push(r);
    byKey.set(d.key, r);
    nodeShapes[r.id] = d.shape;
    nodeColors[r.id] = d.color;
  }
  const networkLayout = NetworkCanvasSchema.parse({
    mode: "hierarchy",
    routing: "orthogonal",
    snapToGrid: true,
    nodeShapes,
    nodeColors,
  });
  return SheetSchema.parse({
    id: newId("sheet"),
    name: name.trim() || "Hierarchy / WBS Map",
    scheduleEnabled: false,
    columns: [titleCol, levelCol],
    rows,
    networkLayout,
  });
}

function buildPlainScheduleSheet(start: string, customName: string, lines: ScheduleLine[], dashboardKind: "executive" | "portfolio" | "milestones" = "executive"): Sheet {
  const base = createScheduleSheet(customName);
  const sys = (s: ScheduleSystemColumn) => base.columns.find((c) => c.system === s)!;
  const statusCol = createColumn("Status", "dropdown", {
    width: 110,
    options: {
      values: ["To Do", "In Progress", "In Review", "Done"],
      colors: { "To Do": "#475569", "In Progress": "#2563eb", "In Review": "#d97706", Done: "#16a34a" },
    },
  });
  const ownerAt = base.columns.findIndex((c) => c.system === "owner");
  const columns = [
    ...base.columns.slice(0, ownerAt + 1),
    statusCol,
    ...base.columns.slice(ownerAt + 1),
  ];

  const nameCol = base.columns[0]!;
  const byKey = new Map<string, Row>();
  const rows: Row[] = [];
  for (const l of lines) {
    const parent = l.parent ? byKey.get(l.parent) : undefined;
    const cells: Row["cells"] = { [nameCol.id]: l.name };
    if (l.duration !== undefined) cells[sys("duration").id] = l.duration;
    if (l.owner) cells[sys("owner").id] = l.owner;
    if (l.status) cells[statusCol.id] = l.status;
    if (l.progress !== undefined) {
      cells[sys("percentCompleteDuration").id] = Math.max(0, Math.min(1, l.progress / 100));
    }
    if (l.after?.length) {
      cells[sys("predecessors").id] = l.after.map((ref) => {
        const [k, type = "FS", lag = "0"] = ref.split(":");
        const from = byKey.get(k!);
        if (!from) throw new Error(`Plain preset unknown predecessor ${k}`);
        return `${from.id}:${type}:${Number(lag)}`;
      });
    }
    const r = appendRow(rows, cells, parent?.id ?? null);
    rows.push(r);
    byKey.set(l.key, r);
  }

  const populated = SheetSchema.parse({
    ...base,
    columns,
    rows,
    schedule: { ...base.schedule, projectStart: STARTER_ANCHOR },
    networkLayout: { mode: "schedule", routing: "curved", snapToGrid: true },
  });
  const withDash = attachStarterDashboard(populated, dashboardKind);
  return instantiateTemplate({ sheet: withDash, anchor: STARTER_ANCHOR }, { start, name: customName });
}

function makeSvgDataUrl(svgBody: string): string {
  const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 220" width="360" height="220">${svgBody}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(full)}`;
}

function buildMoodboardColumns() {
  return [
    createColumn("Title", "text", { width: 220 }),
    createColumn("Category", "dropdown", {
      width: 130,
      options: {
        values: ["Concept", "Materials", "Drawings", "Specs & Review"],
        colors: {
          Concept: "#0ea5e9",
          Materials: "#2e7d32",
          Drawings: "#6366f1",
          "Specs & Review": "#d97706",
        },
      },
    }),
    createColumn("Owner", "contact", { width: 120 }),
    createColumn("Notes", "text", { width: 260 }),
  ];
}

function buildCanalBranchLibraryBoardSheet(customName?: string): Sheet {
  const columns = buildMoodboardColumns();
  const [titleCol, stageCol, , notesCol] = columns as [
    ReturnType<typeof createColumn>,
    ReturnType<typeof createColumn>,
    ReturnType<typeof createColumn>,
    ReturnType<typeof createColumn>,
  ];

  const cardsSpec: {
    title: string;
    stage: string;
    notes: string;
    x: number;
    y: number;
    w: number;
    h: number;
    frame: "card" | "polaroid" | "blueprint" | "frameless";
    svg: string;
    caption: string;
  }[] = [
    {
      title: "Perforated Metal Screen Study",
      stage: "Concept",
      notes: "0.125\" anodized aluminum screen · 38% open area · western sun control.",
      x: 48,
      y: 92,
      w: 264,
      h: 240,
      frame: "polaroid",
      caption: "Phoenix canal solar-shading screen aperture & glare study",
      svg: `<rect width="360" height="220" fill="#1e242b"/><rect x="24" y="34" width="312" height="148" fill="#525860" stroke="#94a3b8" stroke-width="2"/><g fill="#f59e0b" fill-opacity="0.35"><circle cx="54" cy="64" r="5"/><circle cx="78" cy="64" r="5"/><circle cx="102" cy="64" r="5"/><circle cx="126" cy="64" r="5"/><circle cx="150" cy="64" r="5"/><circle cx="66" cy="86" r="5"/><circle cx="90" cy="86" r="5"/><circle cx="114" cy="86" r="5"/><circle cx="138" cy="86" r="5"/><circle cx="162" cy="86" r="5"/><circle cx="54" cy="108" r="5"/><circle cx="78" cy="108" r="5"/><circle cx="102" cy="108" r="5"/><circle cx="126" cy="108" r="5"/><circle cx="150" cy="108" r="5"/></g><line x1="24" y1="154" x2="336" y2="154" stroke="#cbd5e1" stroke-width="2"/><text x="36" y="172" fill="#e2e8f0" font-family="sans-serif" font-size="11" font-weight="bold">PERF ALUM SCREEN · 38% OPEN · WEST FACADE</text>`,
    },
    {
      title: "West Canal Shading Facade",
      stage: "Materials",
      notes: "HSS 12x6 charcoal steel canopy over board-formed concrete canal plinth.",
      x: 332,
      y: 92,
      w: 264,
      h: 240,
      frame: "card",
      caption: "Canal frontage section — overhang depth & desert thermal mass",
      svg: `<rect width="360" height="220" fill="#f2ece1"/><rect x="0" y="164" width="360" height="56" fill="#6d8b99" fill-opacity="0.45"/><rect x="28" y="64" width="304" height="22" fill="#2a2e33"/><rect x="48" y="86" width="144" height="78" fill="#525860"/><rect x="192" y="86" width="120" height="78" fill="#9e988e"/><line x1="48" y1="112" x2="192" y2="112" stroke="#cbd5e1" stroke-dasharray="4 3"/><text x="180" y="44" text-anchor="middle" fill="#2a2e33" font-family="sans-serif" font-size="11" font-weight="bold">CANAL FRONTAGE · SUNNYSLOPE &amp; CENTRAL</text>`,
    },
    {
      title: "Daylight Reading Room",
      stage: "Materials",
      notes: "Rift white oak acoustic ceiling slats with north triple low-E glazing.",
      x: 48,
      y: 412,
      w: 256,
      h: 240,
      frame: "card",
      caption: "Interior acoustic baffle & daylighting material assembly",
      svg: `<rect width="360" height="220" fill="#ebe4d8"/><rect x="24" y="28" width="312" height="52" fill="#c8a878"/><g stroke="#8f7247" stroke-width="2"><line x1="24" y1="40" x2="336" y2="40"/><line x1="24" y1="52" x2="336" y2="52"/><line x1="24" y1="64" x2="336" y2="64"/></g><rect x="24" y="88" width="180" height="92" fill="#6d8b99" fill-opacity="0.4" stroke="#475569" stroke-width="2"/><rect x="216" y="88" width="120" height="92" fill="#9e988e"/><text x="24" y="202" fill="#334155" font-family="sans-serif" font-size="11" font-weight="bold">READING HALL · WHITE OAK &amp; LOW-E IGU</text>`,
    },
    {
      title: "Level 01 Core & Reading Plan (A-101)",
      stage: "Drawings",
      notes: "60% DD floor plate, shaded canal porch & structural column bay check.",
      x: 352,
      y: 412,
      w: 248,
      h: 240,
      frame: "blueprint",
      caption: "60% DD plan vignette linked to Draft & Redline markups",
      svg: `<rect width="360" height="220" fill="#0f2942"/><g stroke="#38bdf8" stroke-opacity="0.28" stroke-width="1"><line x1="0" y1="55" x2="360" y2="55"/><line x1="0" y1="110" x2="360" y2="110"/><line x1="0" y1="165" x2="360" y2="165"/><line x1="90" y1="0" x2="90" y2="220"/><line x1="180" y1="0" x2="180" y2="220"/><line x1="270" y1="0" x2="270" y2="220"/></g><rect x="44" y="42" width="272" height="136" fill="none" stroke="#e0f2fe" stroke-width="2.5"/><line x1="176" y1="42" x2="176" y2="178" stroke="#e0f2fe" stroke-width="2"/><line x1="44" y1="112" x2="316" y2="112" stroke="#7dd3fc" stroke-width="1.5" stroke-dasharray="6 4"/><text x="52" y="30" fill="#bae6fd" font-family="monospace" font-size="12">SHEET A-101 · CANAL READING HALL</text>`,
    },
  ];

  const rows: Row[] = [];
  const mediaList = [] as ReturnType<typeof MediaSchema.parse>[];
  const cardLayouts: Record<string, { x: number; y: number; w: number; h: number; z: number; frame: "card" | "polaroid" | "blueprint" | "frameless" }> = {};

  cardsSpec.forEach((c, idx) => {
    const r = appendRow(rows, {
      [titleCol.id]: c.title,
      [stageCol.id]: c.stage,
      [notesCol.id]: c.notes,
    });
    rows.push(r);
    const dataUrl = makeSvgDataUrl(c.svg);
    mediaList.push(
      MediaSchema.parse({
        id: newId("media"),
        rowId: r.id,
        name: `${c.title}.svg`,
        caption: c.caption,
        src: dataUrl,
        width: 360,
        height: 220,
        bytes: dataUrl.length,
        thumb: dataUrl,
        original: null,
        addedAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    cardLayouts[r.id] = {
      x: c.x,
      y: c.y,
      w: c.w,
      h: c.h,
      z: idx + 1,
      frame: c.frame,
    };
  });

  return SheetSchema.parse({
    id: newId("sheet"),
    name: customName?.trim() || "Canal Branch Library — 60% DD",
    scheduleEnabled: false,
    columns,
    rows,
    media: mediaList,
    moodboard: MoodboardLayoutSchema.parse({
      background: "paper",
      snapToGrid: true,
      exportHeader: {
        clientName: "Canal Branch Library",
        subtitle: "60% Design Development · Sunnyslope & Central, Phoenix",
      },
      cards: cardLayouts,
      frames: [
        { id: newId("mbFrame"), title: "Canal Facade & Shading", x: 32, y: 48, w: 584, h: 304, color: "#0ea5e9" },
        { id: newId("mbFrame"), title: "Reading Room & Materials", x: 32, y: 368, w: 288, h: 304, color: "#2e7d32" },
        { id: newId("mbFrame"), title: "60% DD Deliverables", x: 336, y: 368, w: 280, h: 304, color: "#6366f1" },
      ],
      swatches: [
        { id: newId("mbSwatch"), label: "Perforated Aluminum Screen", hex: "#525860", spec: "0.125\" AL · 38% Open · West/Canal", layout: "tall", width: 216, x: 644, y: 64 },
        { id: newId("mbSwatch"), label: "Board-Formed Concrete", hex: "#9E988E", spec: "Cast-in-Place · 6\" Douglas Fir Form", layout: "tall", width: 216, x: 876, y: 64 },
        { id: newId("mbSwatch"), label: "Exposed Structural Steel", hex: "#2A2E33", spec: "HSS 12x6 · Matte Charcoal Primer", layout: "tall", width: 216, x: 644, y: 268 },
        { id: newId("mbSwatch"), label: "Rift-Cut White Oak", hex: "#C8A878", spec: "Acoustic Slats · Clear Matte Seal", layout: "tall", width: 216, x: 876, y: 268 },
        { id: newId("mbSwatch"), label: "Solar-Control IGU", hex: "#6D8B99", spec: "SHGC 0.24 · Triple Low-E North", layout: "tall", width: 216, x: 644, y: 472 },
      ],
      shapes: [
        {
          id: newId("mbShape"),
          kind: "text",
          x: 32,
          y: 10,
          w: 560,
          h: 32,
          text: "CANAL BRANCH LIBRARY · MATERIAL DIRECTION",
          color: "#2a2e33",
          fill: null,
          fontSize: 15,
          fontFamily: "serif",
          letterSpacing: 1.4,
        },
      ],
    }),
  });
}

function buildDesignMoodboardSheet(customName?: string): Sheet {
  const columns = buildMoodboardColumns();
  const [titleCol, stageCol, , notesCol] = columns as [ReturnType<typeof createColumn>, ReturnType<typeof createColumn>, ReturnType<typeof createColumn>, ReturnType<typeof createColumn>];

  const cardsSpec: {
    title: string;
    stage: string;
    notes: string;
    x: number;
    y: number;
    w: number;
    h: number;
    frame: "card" | "polaroid" | "blueprint" | "frameless";
    svg: string;
    caption: string;
  }[] = [
    {
      title: "Daylight Atrium Precedent",
      stage: "Concept",
      notes: "Sawtooth skylight rhythm + acoustic timber soffit reference.",
      x: 56,
      y: 92,
      w: 250,
      h: 236,
      frame: "polaroid",
      caption: "Precedent massing & natural clerestory section study",
      svg: `<rect width="360" height="220" fill="#1e293b"/><polygon points="20,165 95,70 155,70 215,165" fill="#38bdf8" fill-opacity="0.22" stroke="#7dd3fc" stroke-width="2.5"/><polygon points="155,165 215,85 275,85 335,165" fill="#fbbf24" fill-opacity="0.22" stroke="#fcd34d" stroke-width="2.5"/><line x1="20" y1="165" x2="340" y2="165" stroke="#94a3b8" stroke-width="2"/><text x="24" y="34" fill="#e2e8f0" font-family="sans-serif" font-size="14" font-weight="bold">ATRIUM DAYLIGHT STUDY</text>`,
    },
    {
      title: "Exterior Cladding & Timber",
      stage: "Materials",
      notes: "Brushed anodized aluminum mullion paired with clear-sealed white oak.",
      x: 344,
      y: 92,
      w: 250,
      h: 236,
      frame: "card",
      caption: "Interior/exterior warm-cool material pairing board",
      svg: `<rect width="360" height="220" fill="#f5efe6"/><rect x="24" y="28" width="96" height="156" rx="8" fill="#c79b6b"/><rect x="132" y="28" width="96" height="156" rx="8" fill="#64748b"/><rect x="240" y="28" width="96" height="156" rx="8" fill="#2e7d32"/><text x="32" y="202" fill="#334155" font-family="sans-serif" font-size="12" font-weight="bold">OAK · SLATE · SEQUENCE MOSS</text>`,
    },
    {
      title: "Level 01 Core Plan (A-101)",
      stage: "Drawings",
      notes: "Preliminary circulation spine & glazing grid alignment check.",
      x: 56,
      y: 404,
      w: 266,
      h: 244,
      frame: "blueprint",
      caption: "CAD plan vignette ready for PDF/DWG underlay drop",
      svg: `<rect width="360" height="220" fill="#0f2942"/><g stroke="#38bdf8" stroke-opacity="0.28" stroke-width="1"><line x1="0" y1="55" x2="360" y2="55"/><line x1="0" y1="110" x2="360" y2="110"/><line x1="0" y1="165" x2="360" y2="165"/><line x1="90" y1="0" x2="90" y2="220"/><line x1="180" y1="0" x2="180" y2="220"/><line x1="270" y1="0" x2="270" y2="220"/></g><rect x="44" y="42" width="272" height="136" fill="none" stroke="#e0f2fe" stroke-width="2.5"/><line x1="160" y1="42" x2="160" y2="178" stroke="#e0f2fe" stroke-width="2"/><line x1="44" y1="112" x2="316" y2="112" stroke="#7dd3fc" stroke-width="1.5" stroke-dasharray="6 4"/><text x="52" y="30" fill="#bae6fd" font-family="monospace" font-size="12">SHEET A-101 · CORE &amp; ATRIUM</text>`,
    },
    {
      title: "Acoustic Baffle Cut Sheet",
      stage: "Specs & Review",
      notes: "NRC 0.85 suspended felt baffle spec — confirm sprinkler clearance.",
      x: 356,
      y: 404,
      w: 250,
      h: 236,
      frame: "card",
      caption: "Spec PDF / vendor cut sheet pin",
      svg: `<rect width="360" height="220" fill="#fafaf9"/><rect x="28" y="24" width="304" height="172" rx="6" fill="#ffffff" stroke="#d6d3d1" stroke-width="2"/><rect x="48" y="46" width="120" height="16" rx="3" fill="#0f766e"/><rect x="48" y="76" width="240" height="10" rx="2" fill="#cbd5e1"/><rect x="48" y="96" width="210" height="10" rx="2" fill="#e2e8f0"/><rect x="48" y="128" width="60" height="44" rx="4" fill="#99f6e4"/><rect x="120" y="128" width="60" height="44" rx="4" fill="#5eead4"/><rect x="192" y="128" width="60" height="44" rx="4" fill="#2dd4bf"/><text x="48" y="188" fill="#475569" font-family="sans-serif" font-size="11">SPEC 09 84 00 · ACOUSTIC PANELS</text>`,
    },
  ];

  const rows: Row[] = [];
  const mediaList = [] as ReturnType<typeof MediaSchema.parse>[];
  const cardLayouts: Record<string, { x: number; y: number; w: number; h: number; z: number; frame: "card" | "polaroid" | "blueprint" | "frameless" }> = {};

  cardsSpec.forEach((c, idx) => {
    const r = appendRow(rows, {
      [titleCol.id]: c.title,
      [stageCol.id]: c.stage,
      [notesCol.id]: c.notes,
    });
    rows.push(r);
    const dataUrl = makeSvgDataUrl(c.svg);
    mediaList.push(
      MediaSchema.parse({
        id: newId("media"),
        rowId: r.id,
        name: `${c.title}.svg`,
        caption: c.caption,
        src: dataUrl,
        width: 360,
        height: 220,
        bytes: dataUrl.length,
        thumb: dataUrl,
        original: null,
        addedAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    cardLayouts[r.id] = {
      x: c.x,
      y: c.y,
      w: c.w,
      h: c.h,
      z: idx + 1,
      frame: c.frame,
    };
  });

  return SheetSchema.parse({
    id: newId("sheet"),
    name: customName?.trim() || "Design Board",
    scheduleEnabled: false,
    columns,
    rows,
    media: mediaList,
    moodboard: MoodboardLayoutSchema.parse({
      background: "dots",
      snapToGrid: true,
      cards: cardLayouts,
      frames: [
        { id: newId("mbFrame"), title: "Concept & Precedents", x: 32, y: 40, w: 300, h: 312, color: "#0ea5e9" },
        { id: newId("mbFrame"), title: "Materials & Palette", x: 328, y: 40, w: 300, h: 312, color: "#2e7d32" },
        { id: newId("mbFrame"), title: "Drawings & Details", x: 32, y: 364, w: 304, h: 308, color: "#6366f1" },
        { id: newId("mbFrame"), title: "Specs & Cut Sheets", x: 342, y: 364, w: 288, h: 308, color: "#d97706" },
      ],
      swatches: [
        { id: newId("mbSwatch"), label: "White Oak", hex: "#C79B6B", x: 660, y: 92 },
        { id: newId("mbSwatch"), label: "Arch Slate", hex: "#64748B", x: 660, y: 176 },
        { id: newId("mbSwatch"), label: "Sequence Green", hex: "#2E7D32", x: 660, y: 260 },
        { id: newId("mbSwatch"), label: "Warm Limestone", hex: "#EDE6DC", x: 660, y: 344 },
        { id: newId("mbSwatch"), label: "Anodized Bronze", hex: "#4A3F35", x: 660, y: 428 },
      ],
    }),
  });
}

function buildBlankMoodboardSheet(customName?: string): Sheet {
  return SheetSchema.parse({
    id: newId("sheet"),
    name: customName?.trim() || "Design Board",
    scheduleEnabled: false,
    columns: buildMoodboardColumns(),
    rows: [],
    moodboard: MoodboardLayoutSchema.parse({
      background: "dots",
      snapToGrid: true,
      cards: {},
      frames: [],
      swatches: [],
    }),
  });
}

function buildPlainCpmNetworkSheet(start: string, name?: string): Sheet {
  return buildPlainScheduleSheet(
    start,
    name?.trim() || "Dependency Network (PERT)",
    [
      { key: "start", name: "Project Start", duration: "0", owner: "Lead", status: "Done" },
      { key: "a1", name: "Track A — Research & Spec", duration: "5d", after: ["start"], owner: "Team A", status: "In Progress" },
      { key: "b1", name: "Track B — Environment Setup", duration: "4d", after: ["start"], owner: "Team B", status: "In Progress" },
      { key: "a2", name: "Track A — Build Module", duration: "8d", after: ["a1"], owner: "Team A", status: "To Do" },
      { key: "b2", name: "Track B — Integration Prep", duration: "6d", after: ["b1"], owner: "Team B", status: "To Do" },
      { key: "int", name: "System Integration", duration: "4d", after: ["a2", "b2"], owner: "Lead", status: "To Do" },
      { key: "qa", name: "Verification & QA", duration: "3d", after: ["int"], owner: "QA", status: "To Do" },
      { key: "end", name: "Release / Sign-Off", duration: "0", after: ["qa"], owner: "Sponsor", status: "To Do" },
    ],
    "executive",
  );
}

export const PROJECT_PRESETS: readonly ProjectPreset[] = [
  {
    id: "preset-aec-full-system",
    name: "Design-to-Construction System (SD · DD · CD · CA)",
    category: "system",
    tagline: "Complete 4-sheet AEC delivery workspace",
    description:
      "Multi-sheet workspace linking Master Schedule (Pre-Design through 30% SD, 60% DD, 90% CD, 100% IFC & CA), Design Phase Kanban Board, Drawing Set register (.amdr / Draft ready), Phase-Gate Network diagram, and All-Sheet Portfolio Dashboard.",
    defaultView: "grid",
    scheduleEnabled: true,
    sheetCount: 4,
    badges: ["4 sheets", "30/60/90/IFC", "Schedule", "Board", "Network", "Dashboard"],
    build: ({ start, name }) => ({
      sheets: [
        buildDesignScheduleSheet(start, name?.trim() || "Master Design & Build Schedule", true),
        buildDesignPhaseBoardSheet("Design Phase Board"),
        buildDrawingRegisterSheet("Drawing Set & Submittals"),
        buildPhaseGateNetworkSheet("Phase-Gate Workflow"),
      ],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-design-schedule",
    name: "Design Phase Schedule (30% · 60% · 90% · IFC)",
    category: "design",
    tagline: "Critical-path architecture & engineering gate programme",
    description:
      "Scheduled WBS spanning Pre-Design, 30% SD, 60% DD, 90% CD, AHJ Permit review (7-day calendar), 100% IFC release, Bidding, CA, and Closeout with phase-gate checklists and dashboard.",
    defaultView: "grid",
    scheduleEnabled: true,
    sheetCount: 1,
    badges: ["Schedule", "30/60/90/IFC", "Checklists", "Dashboard"],
    build: ({ start, name }) => ({
      sheets: [buildDesignScheduleSheet(start, name?.trim() || "Design Phase Schedule", false)],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-design-board",
    name: "Design Phase Board (SD · DD · CD · IFC · CA)",
    category: "board",
    tagline: "Non-date Kanban board organized by design milestone",
    description:
      "Unscheduled phase-gate Kanban board with Pre-Design, SD (30%), DD (60%), CD (90%), IFC (100%), and CA lanes, discipline tags, and built-in QA gate checklists.",
    defaultView: "board",
    scheduleEnabled: false,
    sheetCount: 1,
    badges: ["Board", "30/60/90/IFC", "No dates"],
    build: ({ name }) => ({
      sheets: [buildDesignPhaseBoardSheet(name?.trim() || "Design Phase Board")],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-design-network",
    name: "Phase-Gate Flow Network (Architect → DD → CD → CA)",
    category: "network",
    tagline: "Interactive stage-gate flowchart with review loops",
    description:
      "Interactive orthogonal flowchart connecting Architect Kickoff through 30% SD, 60% DD, 90% CD, AHJ Permit Review (including dashed comment loop), 100% IFC, Bidding, CA, and Closeout.",
    defaultView: "network",
    scheduleEnabled: false,
    sheetCount: 1,
    badges: ["Network", "Flowchart", "30/60/90/IFC"],
    build: ({ name }) => ({
      sheets: [buildPhaseGateNetworkSheet(name?.trim() || "Phase-Gate Workflow")],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-design-dashboard",
    name: "Design Phase Portfolio & Dashboard",
    category: "dashboard",
    tagline: "3-sheet executive tracker opening directly in Portfolio Dashboard",
    description:
      "Combines Design Phase Schedule, Design Board, and Drawing Register with a pre-built All-Sheet Design Gate KPI & Chart Dashboard.",
    defaultView: "dashboard",
    scheduleEnabled: true,
    sheetCount: 3,
    badges: ["3 sheets", "Dashboard", "All-sheet KPIs", "30/60/90/IFC"],
    build: ({ start, name }) => ({
      sheets: [
        buildDesignScheduleSheet(start, name?.trim() || "Design Portfolio Schedule", true),
        buildDesignPhaseBoardSheet("Design Phase Board"),
        buildDrawingRegisterSheet("Drawing Set & Submittals"),
      ],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-blank-board",
    name: "Blank Kanban Board (No Dates)",
    category: "board",
    tagline: "Simple non-date lanes for tasks, punch items, or coordination",
    description:
      "Starts immediately in Board view without schedule dates or durations—To Do, In Progress, Review, and Done lanes with Owner, Priority, and Tags.",
    defaultView: "board",
    defaultBoardMode: "kanban",
    scheduleEnabled: false,
    sheetCount: 1,
    badges: ["Board", "No dates"],
    build: ({ name }) => ({
      sheets: [createKanbanSheet(name?.trim() || "Kanban Board")],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-mood-board-design",
    name: "Design Board & Studio",
    category: "board",
    tagline: "Visual pinboard for precedents, drawings, PDFs, swatches & material notes",
    description:
      "Opens directly in Design Board view with Concept, Materials, Drawings, and Specs frames, color swatches, and drag-and-drop support for images, drawings, and PDFs.",
    defaultView: "board",
    defaultBoardMode: "moodboard",
    scheduleEnabled: false,
    sheetCount: 1,
    badges: ["Design Board", "Images · PDFs", "No dates"],
    build: ({ name }) => ({
      sheets: [buildDesignMoodboardSheet(name)],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-mood-board-blank",
    name: "Blank Design Board / Pinboard",
    category: "board",
    tagline: "Clean freeform canvas to drag images, PDFs, drawings & swatches onto",
    description:
      "Starts with an empty Design Board canvas ready for drag-and-drop images, PDFs, CAD drawings, color swatches, and section frames without schedule dates.",
    defaultView: "board",
    defaultBoardMode: "moodboard",
    scheduleEnabled: false,
    sheetCount: 1,
    badges: ["Design Board", "Blank", "No dates"],
    build: ({ name }) => ({
      sheets: [buildBlankMoodboardSheet(name)],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-blank-network",
    name: "Blank Flowchart / Network (Plain)",
    category: "network",
    tagline: "Clean non-date starter canvas with Start, Step, and Finish cards",
    description:
      "Minimal non-date Network canvas ready to customize with shapes (rectangles, diamonds, pills), right-click card additions, and custom arrows.",
    defaultView: "network",
    scheduleEnabled: false,
    sheetCount: 1,
    badges: ["Network", "Plain", "No dates"],
    build: ({ name }) => ({
      sheets: [buildBlankFlowNetworkSheet(name?.trim() || "Flowchart / Network")],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-plain-process-flow",
    name: "Process Flow Diagram (Plain)",
    category: "network",
    tagline: "General workflow with decision diamond, rework loop, and document output",
    description:
      "Domain-neutral process flowchart demonstrating pills, parallelograms, decision diamonds, rework loop edges, and document terminal cards.",
    defaultView: "network",
    scheduleEnabled: false,
    sheetCount: 1,
    badges: ["Network", "Process", "Shapes"],
    build: ({ name }) => ({
      sheets: [buildPlainProcessFlowSheet(name?.trim() || "Process Flow Diagram")],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-plain-hierarchy",
    name: "Hierarchy / WBS Tree Network (Plain)",
    category: "network",
    tagline: "Org & workstream hierarchy diagram without schedule constraints",
    description:
      "Top-down hierarchy network organized into Program, Workstreams, and Deliverables with multi-level parent/child connectors.",
    defaultView: "network",
    scheduleEnabled: false,
    sheetCount: 1,
    badges: ["Network", "Hierarchy", "WBS"],
    build: ({ name }) => ({
      sheets: [buildPlainHierarchyNetworkSheet(name?.trim() || "Hierarchy / WBS Map")],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-plain-cpm-network",
    name: "Dependency Network / PERT (Plain)",
    category: "network",
    tagline: "Scheduled parallel tracks converging to Integration, QA & Sign-Off",
    description:
      "Clean general-purpose CPM dependency graph with critical-path float calculation across parallel Track A and Track B workstreams.",
    defaultView: "network",
    scheduleEnabled: true,
    sheetCount: 1,
    badges: ["Network", "CPM", "Scheduled"],
    build: ({ start, name }) => ({
      sheets: [buildPlainCpmNetworkSheet(start, name)],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-plain-workspace",
    name: "Multi-View Project Workspace (Plain)",
    category: "system",
    tagline: "3 linked plain sheets: Schedule, Kanban Board, and Flow Network",
    description:
      "General-purpose 3-sheet project starter pairing a clean Master Schedule with Executive Dashboard, a non-date Task Board, and a Workflow Network.",
    defaultView: "grid",
    scheduleEnabled: true,
    sheetCount: 3,
    badges: ["3 sheets", "Plain", "Schedule", "Board", "Network"],
    build: ({ start, name }) => ({
      sheets: [
        buildPlainScheduleSheet(
          start,
          name?.trim() || "Project Schedule",
          [
            { key: "k0", name: "Kickoff", duration: "0", owner: "Lead", status: "Done" },
            { key: "p1", name: "Phase 1 — Initiation", owner: "Lead" },
            { key: "p1a", parent: "p1", name: "Define objectives & scope", duration: "4d", after: ["k0"], owner: "Lead", status: "In Progress" },
            { key: "p1b", parent: "p1", name: "Confirm team & milestones", duration: "3d", after: ["p1a"], owner: "Coordinator", status: "To Do" },
            { key: "p2", name: "Phase 2 — Execution", owner: "Team" },
            { key: "p2a", parent: "p2", name: "Core deliverables", duration: "10d", after: ["p1b"], owner: "Team", status: "To Do" },
            { key: "p2b", parent: "p2", name: "Review & quality check", duration: "4d", after: ["p2a"], owner: "Reviewer", status: "To Do" },
            { key: "end", name: "Project Complete", duration: "0", after: ["p2b"], owner: "Sponsor", status: "To Do" },
          ],
          "portfolio",
        ),
        createKanbanSheet("Task Board"),
        buildPlainProcessFlowSheet("Workflow Diagram"),
      ],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-plain-product-launch",
    name: "Product & Release Launch System (Plain)",
    category: "system",
    tagline: "3-sheet launch planner: Roadmap, Execution Board & Release Flow",
    description:
      "Multi-sheet product or deliverable launch system linking a dated Roadmap, non-date Backlog Board, Release Approval Flowchart, and Portfolio Dashboard.",
    defaultView: "grid",
    scheduleEnabled: true,
    sheetCount: 3,
    badges: ["3 sheets", "Plain", "Launch", "Dashboard"],
    build: ({ start, name }) => ({
      sheets: [
        buildPlainScheduleSheet(
          start,
          name?.trim() || "Launch Roadmap",
          [
            { key: "k", name: "Launch Kickoff", duration: "0", owner: "Product Lead", status: "Done" },
            { key: "prep", name: "Readiness & Scope", owner: "Product Lead" },
            { key: "spec", parent: "prep", name: "Requirements & assets", duration: "5d", after: ["k"], owner: "Product Lead", status: "In Progress" },
            { key: "build", parent: "prep", name: "Build & staging verification", duration: "8d", after: ["spec"], owner: "Engineering", status: "To Do" },
            { key: "beta", parent: "prep", name: "Beta validation & sign-off", duration: "5d", after: ["build"], owner: "QA Lead", status: "To Do" },
            { key: "go", name: "Launch Readiness Gate", duration: "0", after: ["beta"], owner: "Sponsor", status: "To Do" },
            { key: "pub", name: "Go-Live & Post-Launch Monitoring", duration: "4d", after: ["go"], owner: "Operations", status: "To Do" },
          ],
          "portfolio",
        ),
        createKanbanSheet("Execution Board"),
        buildPlainProcessFlowSheet("Release Flow"),
      ],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-plain-operations",
    name: "Operations & Event Plan System (Plain)",
    category: "system",
    tagline: "3-sheet operational timeline, action board & approval workflow",
    description:
      "Flexible operational system with Master Timeline, Action Board, Approval Flow Diagram, and Milestone Watch Dashboard.",
    defaultView: "grid",
    scheduleEnabled: true,
    sheetCount: 3,
    badges: ["3 sheets", "Plain", "Operations", "Milestones"],
    build: ({ start, name }) => ({
      sheets: [
        buildPlainScheduleSheet(
          start,
          name?.trim() || "Operations Timeline",
          [
            { key: "s0", name: "Planning Opens", duration: "0", owner: "Coordinator", status: "Done" },
            { key: "ops1", name: "Logistics & Vendors", duration: "6d", after: ["s0"], owner: "Operations", status: "In Progress" },
            { key: "ops2", name: "Staffing & Briefing", duration: "5d", after: ["s0"], owner: "Lead", status: "To Do" },
            { key: "dry", name: "Dry Run & Readiness Check", duration: "2d", after: ["ops1", "ops2"], owner: "Coordinator", status: "To Do" },
            { key: "live", name: "Execution Window", duration: "3d", after: ["dry"], owner: "Team", status: "To Do" },
            { key: "wrap", name: "Post-Action Review & Closeout", duration: "2d", after: ["live"], owner: "Coordinator", status: "To Do" },
          ],
          "milestones",
        ),
        createKanbanSheet("Action Board"),
        buildBlankFlowNetworkSheet("Coordination Flow"),
      ],
      activeIndex: 0,
    }),
  },
  {
    id: "preset-studio-interior",
    name: "Canal Branch Library",
    category: "design",
    tagline: "Phoenix civic architecture · perforated-metal shading, Design Board & 60% DD",
    description:
      "Presentation-grade Phoenix civic library showcase pre-styled with a paper Design Board, perforated aluminum & concrete material palette, 60% DD schedule, phase Kanban board, and Executive Summary dashboard.",
    defaultView: "board",
    defaultBoardMode: "moodboard",
    scheduleEnabled: false,
    sheetCount: 3,
    badges: ["Showcase", "Architecture", "Design Board", "Schedule"],
    build: ({ start, name }) => {
      const styledBoard = buildCanalBranchLibraryBoardSheet(
        name?.trim() ? `${name.trim()} — 60% DD` : "Canal Branch Library — 60% DD",
      );
      const schedRaw = buildDesignScheduleSheet(
        start,
        name?.trim() ? `${name.trim()} — Delivery Schedule` : "Canal Branch Library — Delivery Schedule",
        true,
      );
      const barOverrides = applyStudioThemeToSheet(schedRaw, "architectural-slate");
      const styledSchedule = SheetSchema.parse({ ...schedRaw, barOverrides });
      const phaseBoard = buildDesignPhaseBoardSheet("Canal Branch Library — Phase Board");
      return { sheets: [styledBoard, styledSchedule, phaseBoard], activeIndex: 0 };
    },
  },
  {
    id: "preset-residential-renovation",
    name: "Residential Renovation & Permit Track",
    category: "design",
    tagline: "Architectural Slate theme, AHJ permit gates & site CA",
    description:
      "Pre-styled residential remodel schedule featuring Architectural Slate colors, AHJ permitting milestones, subcontractor handoffs, and executive schedule health KPIs.",
    defaultView: "grid",
    scheduleEnabled: true,
    sheetCount: 2,
    badges: ["Showcase", "Arch Slate", "Permits", "Dashboard"],
    build: ({ start, name }) => {
      const schedRaw = buildPlainScheduleSheet(
        start,
        name?.trim() || "Residential Renovation Programme",
        [
          { key: "k", name: "Existing Conditions Survey", duration: "0", owner: "Architect", status: "Done", progress: 100 },
          { key: "sd", name: "Schematic Concept & Massing", duration: "8d", after: ["k"], owner: "Designer", status: "Done", progress: 100 },
          { key: "dd", name: "Kitchen, Bath & Millwork DD", duration: "10d", after: ["sd"], owner: "Interiors", status: "In Progress", progress: 60 },
          { key: "ahj", name: "City Permit Submittal & Plan Check", duration: "15d", after: ["dd"], owner: "Expediter", status: "To Do" },
          { key: "bid", name: "GC Bidding & Trade Buyout", duration: "7d", after: ["dd"], owner: "PM", status: "To Do" },
          { key: "demo", name: "Demolition & Structural Framing", duration: "12d", after: ["ahj", "bid"], owner: "Contractor", status: "To Do" },
          { key: "finish", name: "MEP Trim, Stone & Finishes", duration: "14d", after: ["demo"], owner: "Site Super", status: "To Do" },
          { key: "co", name: "Final Sign-Off & Handover", duration: "0", after: ["finish"], owner: "Architect", status: "To Do" },
        ],
        "executive",
      );
      const barOverrides = applyStudioThemeToSheet(schedRaw, "architectural-slate");
      const styledSched = SheetSchema.parse({ ...schedRaw, barOverrides });
      return {
        sheets: [styledSched, buildDesignPhaseBoardSheet("Trade & Submittal Board")],
        activeIndex: 0,
      };
    },
  },
  {
    id: "preset-creative-campaign",
    name: "Creative Campaign & Brand Launch",
    category: "design",
    tagline: "Sage & Terracotta theme, Linen Design Board & launch schedule",
    description:
      "Editorial launch calendar and Linen canvas design board styled with the Sage & Terracotta theme for creative direction, art production, and client sign-off.",
    defaultView: "grid",
    scheduleEnabled: true,
    sheetCount: 2,
    badges: ["Showcase", "Sage & Terracotta", "Linen", "Launch"],
    build: ({ start, name }) => {
      const schedRaw = buildPlainScheduleSheet(
        start,
        name?.trim() || "Campaign Launch Schedule",
        [
          { key: "brief", name: "Creative Brief & Visual Audit", duration: "4d", owner: "Creative Dir.", status: "Done", progress: 100 },
          { key: "dir", name: "Art Direction & Shoot Prep", duration: "6d", after: ["brief"], owner: "Art Lead", status: "In Progress", progress: 65 },
          { key: "prod", name: "Photography & Motion Capture", duration: "5d", after: ["dir"], owner: "Producer", status: "To Do", progress: 20 },
          { key: "retouch", name: "Color Grade, Copy & Layout", duration: "7d", after: ["prod"], owner: "Studio", status: "To Do" },
          { key: "approve", name: "Client Sign-Off Gate", duration: "0", after: ["retouch"], owner: "Account Lead", status: "To Do" },
          { key: "live", name: "Omnichannel Campaign Launch", duration: "3d", after: ["approve"], owner: "Marketing", status: "To Do" },
        ],
        "executive",
      );
      const barOverrides = applyStudioThemeToSheet(schedRaw, "sage-terracotta");
      const styledSched = SheetSchema.parse({ ...schedRaw, barOverrides });
      const mb = buildDesignMoodboardSheet("Visual Direction Board");
      const linenBoard = SheetSchema.parse({
        ...mb,
        moodboard: {
          ...(mb.moodboard ?? MoodboardLayoutSchema.parse({})),
          background: "linen",
        },
      });
      return { sheets: [styledSched, linenBoard], activeIndex: 0 };
    },
  },
  ...AEC_WORKBOOK_PRESETS,
];

export function listProjectPresets(): ProjectPresetMeta[] {
  return PROJECT_PRESETS.map(({ build: _build, ...meta }) => meta);
}

export function resolveProjectPreset(ref: string): ProjectPreset | { error: string } {
  const want = ref.trim().toLowerCase();
  const hit =
    PROJECT_PRESETS.find((p) => p.id.toLowerCase() === want) ??
    PROJECT_PRESETS.find((p) => p.name.toLowerCase() === want);
  if (!hit) {
    return {
      error: `Unknown preset "${ref}". Available: ${PROJECT_PRESETS.map((p) => p.id).join(", ")}.`,
    };
  }
  return hit;
}
