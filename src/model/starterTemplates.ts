/**
 * The three templates that ship — §18.4's "shipped library", started small.
 *
 * ⚠ Each is a real construction programme in miniature: a start and a finish milestone, every task
 * tied into the logic, owners named by ROLE (never a person or a firm — a template that shipped a
 * made-up company would put it on somebody's live programme), and a Trade and an Area column so
 * the grouping a site team reaches for first is already there.
 *
 * ⚠ They are BUILT, not stored: each call makes a fresh sheet anchored on `STARTER_ANCHOR`, and
 * `instantiateTemplate` moves it to the date the person picks — the same path a saved template
 * takes, so the shipped ones cannot work while the saved ones do not.
 */

import { appendRow, createColumn, createScheduleSheet } from "./factory";
import { newId } from "./ids";
import type { Row } from "./row";
import type { Sheet } from "./sheet";
import type { ProjectCalendar } from "./scheduleSettings";
import type { ScheduleSystemColumn } from "./column";
import { ViewSchema } from "./view";

/** A Monday. Every starter is drawn from here and moved to the chosen start. */
export const STARTER_ANCHOR = "2026-01-05";

export interface StarterTemplate {
  id: string;
  name: string;
  description: string;
  build: () => Sheet;
}

const FIVE_DAY: ProjectCalendar = {
  id: "cal_five_day",
  name: "5-day (Mon–Fri)",
  workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
  hoursPerDay: 8,
};
const SIX_DAY: ProjectCalendar = {
  id: "cal_six_day",
  name: "6-day (Mon–Sat)",
  workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
  hoursPerDay: 8,
};
const SEVEN_DAY: ProjectCalendar = {
  id: "cal_seven_day",
  name: "7-day (continuous)",
  workdays: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
  hoursPerDay: 8,
};

interface Line {
  key: string;
  name: string;
  /** Omitted on a summary — its span comes from its children. */
  duration?: string;
  parent?: string;
  /** Keys of predecessors; `"key:SS:3"` for a non-FS link or a lag. */
  after?: string[];
  owner?: string;
  trade?: string;
  area?: string;
  calendar?: string;
}

interface Shape {
  name: string;
  trades: string[];
  areas: string[];
  calendars: ProjectCalendar[];
  /** Show the Calendar column, because this template is about calendars. */
  showCalendar?: boolean;
  /** A saved view grouped by Trade. */
  byTradeView?: boolean;
  lines: Line[];
}

function build(shape: Shape): Sheet {
  const base = createScheduleSheet(shape.name);
  const sys = (s: ScheduleSystemColumn) => base.columns.find((c) => c.system === s)!;
  const trade = createColumn("Trade", "dropdown", { width: 130, options: { values: shape.trades } });
  const area = createColumn("Area", "dropdown", { width: 120, options: { values: shape.areas } });
  const ownerAt = base.columns.findIndex((c) => c.system === "owner");
  const columns = [...base.columns.slice(0, ownerAt + 1), trade, area, ...base.columns.slice(ownerAt + 1)].map((c) =>
    c.system === "calendar" && shape.showCalendar ? { ...c, hidden: false } : c,
  );

  const name = base.columns[0].id;
  const rows: Row[] = [];
  const byKey = new Map<string, Row>();
  for (const l of shape.lines) {
    const parent = l.parent ? byKey.get(l.parent) : undefined;
    if (l.parent && !parent) throw new Error(`starter ${shape.name}: ${l.key} names unknown parent ${l.parent}`);
    const cells: Row["cells"] = { [name]: l.name };
    if (l.duration !== undefined) cells[sys("duration").id] = l.duration;
    if (l.owner) cells[sys("owner").id] = l.owner;
    if (l.trade) cells[trade.id] = l.trade;
    if (l.area) cells[area.id] = l.area;
    if (l.calendar) cells[sys("calendar").id] = l.calendar;
    if (l.after?.length) {
      cells[sys("predecessors").id] = l.after.map((ref) => {
        const [key, type = "FS", lag = "0"] = ref.split(":");
        const from = byKey.get(key);
        if (!from) throw new Error(`starter ${shape.name}: ${l.key} follows unknown ${key}`);
        return `${from.id}:${type}:${Number(lag)}`;
      });
    }
    const row = appendRow(rows, cells, parent?.id ?? null);
    rows.push(row);
    byKey.set(l.key, row);
  }

  const [project, ...others] = shape.calendars;
  const sheet: Sheet = {
    ...base,
    columns,
    rows,
    schedule: { ...base.schedule, projectStart: STARTER_ANCHOR, projectCalendar: project, calendars: others },
  };
  if (shape.byTradeView) {
    sheet.views = [
      ViewSchema.parse({
        id: newId("view"),
        name: "By trade",
        type: "gantt",
        sheetId: sheet.id,
        description: "Every row grouped under its trade.",
        groupBy: [trade.id],
        columnIds: columns.filter((c) => !c.hidden).map((c) => c.id),
      }),
    ];
  }
  return sheet;
}

const FIT_OUT: Shape = {
  name: "Building fit-out",
  trades: ["Preliminaries", "Strip-out", "Drylining", "Mechanical", "Electrical", "Ceilings", "Joinery", "Decoration", "Flooring", "Commissioning"],
  areas: ["Whole floor", "Office areas", "Core and WCs", "Kitchen and breakout"],
  calendars: [FIVE_DAY],
  byTradeView: true,
  lines: [
    { key: "start", name: "Site possession", duration: "0", owner: "Project manager", area: "Whole floor" },
    { key: "pre", name: "Pre-construction" },
    { key: "survey", parent: "pre", name: "Measured survey and setting out", duration: "3d", after: ["start"], owner: "Site manager", trade: "Preliminaries", area: "Whole floor" },
    { key: "longlead", parent: "pre", name: "Procure long-lead items (doors, AHUs, light fittings)", duration: "20d", after: ["start"], owner: "Commercial manager", trade: "Preliminaries", area: "Whole floor" },
    { key: "setup", parent: "pre", name: "Site set-up and welfare", duration: "3d", after: ["start"], owner: "Site manager", trade: "Preliminaries", area: "Whole floor" },
    { key: "strip", name: "Strip-out and first fix" },
    { key: "softstrip", parent: "strip", name: "Soft strip", duration: "5d", after: ["setup", "survey"], owner: "Site manager", trade: "Strip-out", area: "Whole floor" },
    { key: "studs", parent: "strip", name: "Metal stud partitions", duration: "10d", after: ["softstrip"], owner: "Site manager", trade: "Drylining", area: "Office areas" },
    { key: "mech1", parent: "strip", name: "Mechanical first fix", duration: "10d", after: ["softstrip:FS:0", "studs:SS:3"], owner: "M&E manager", trade: "Mechanical", area: "Whole floor" },
    { key: "elec1", parent: "strip", name: "Electrical first fix", duration: "10d", after: ["studs:SS:3"], owner: "M&E manager", trade: "Electrical", area: "Whole floor" },
    { key: "inspect", parent: "strip", name: "First-fix inspection", duration: "0", after: ["mech1", "elec1"], owner: "Site manager", area: "Whole floor" },
    { key: "close", name: "Close-in" },
    { key: "board", parent: "close", name: "Board, tape and joint partitions", duration: "8d", after: ["inspect"], owner: "Site manager", trade: "Drylining", area: "Office areas" },
    { key: "grid", parent: "close", name: "Ceiling grid", duration: "6d", after: ["inspect"], owner: "Site manager", trade: "Ceilings", area: "Office areas" },
    { key: "fin", name: "Second fix and finishes" },
    { key: "mech2", parent: "fin", name: "Mechanical second fix", duration: "8d", after: ["grid"], owner: "M&E manager", trade: "Mechanical", area: "Whole floor" },
    { key: "elec2", parent: "fin", name: "Electrical second fix", duration: "8d", after: ["grid", "longlead"], owner: "M&E manager", trade: "Electrical", area: "Whole floor" },
    { key: "tiles", parent: "fin", name: "Ceiling tiles", duration: "4d", after: ["mech2", "elec2"], owner: "Site manager", trade: "Ceilings", area: "Office areas" },
    { key: "deco", parent: "fin", name: "Decoration", duration: "8d", after: ["board"], owner: "Site manager", trade: "Decoration", area: "Whole floor" },
    { key: "joinery", parent: "fin", name: "Doors, ironmongery and joinery", duration: "6d", after: ["deco:SS:3", "longlead"], owner: "Site manager", trade: "Joinery", area: "Whole floor" },
    { key: "kitchen", parent: "fin", name: "Kitchen and breakout fit", duration: "5d", after: ["deco:SS:3"], owner: "Site manager", trade: "Joinery", area: "Kitchen and breakout" },
    { key: "floor", parent: "fin", name: "Floor finishes", duration: "6d", after: ["deco", "tiles"], owner: "Site manager", trade: "Flooring", area: "Whole floor" },
    { key: "handover", name: "Commissioning and handover" },
    { key: "commission", parent: "handover", name: "Testing and commissioning", duration: "5d", after: ["mech2", "elec2"], owner: "M&E manager", trade: "Commissioning", area: "Whole floor" },
    { key: "snag", parent: "handover", name: "Snagging and defects", duration: "5d", after: ["floor", "joinery", "kitchen", "commission"], owner: "Site manager", area: "Whole floor" },
    { key: "clean", parent: "handover", name: "Builders' clean", duration: "2d", after: ["snag"], owner: "Site manager", area: "Whole floor" },
    { key: "om", parent: "handover", name: "O&M manuals and handover file", duration: "10d", after: ["commission:SS:0"], owner: "Project manager", area: "Whole floor" },
    { key: "pc", name: "Practical completion", duration: "0", after: ["clean", "om"], owner: "Project manager", area: "Whole floor" },
  ],
};

const EARTHWORKS: Shape = {
  name: "Earthworks and drainage package",
  trades: ["Preliminaries", "Earthworks", "Drainage", "Testing"],
  areas: ["Site-wide", "Zone A", "Zone B", "Outfall"],
  calendars: [FIVE_DAY, SIX_DAY],
  showCalendar: true,
  byTradeView: true,
  lines: [
    { key: "start", name: "Package start", duration: "0", owner: "Package manager", area: "Site-wide" },
    { key: "enable", name: "Enabling works" },
    { key: "setup", parent: "enable", name: "Site set-up, welfare and haul roads", duration: "5d", after: ["start"], owner: "Site manager", trade: "Preliminaries", area: "Site-wide" },
    { key: "services", parent: "enable", name: "Locate and protect existing services", duration: "3d", after: ["start"], owner: "Site engineer", trade: "Preliminaries", area: "Site-wide" },
    { key: "topsoil", parent: "enable", name: "Topsoil strip and stockpile", duration: "6d", after: ["setup", "services"], owner: "Site manager", trade: "Earthworks", area: "Site-wide", calendar: SIX_DAY.id },
    { key: "bulk", name: "Bulk earthworks" },
    { key: "cutA", parent: "bulk", name: "Cut and fill to Zone A", duration: "12d", after: ["topsoil"], owner: "Site manager", trade: "Earthworks", area: "Zone A", calendar: SIX_DAY.id },
    { key: "cutB", parent: "bulk", name: "Cut and fill to Zone B", duration: "12d", after: ["cutA"], owner: "Site manager", trade: "Earthworks", area: "Zone B", calendar: SIX_DAY.id },
    { key: "proof", parent: "bulk", name: "Proof roll and compaction testing", duration: "2d", after: ["cutB"], owner: "Site engineer", trade: "Testing", area: "Site-wide" },
    { key: "drain", name: "Foul and surface water drainage" },
    { key: "outfall", parent: "drain", name: "Outfall and headwall", duration: "5d", after: ["topsoil"], owner: "Drainage foreman", trade: "Drainage", area: "Outfall" },
    { key: "runsA", parent: "drain", name: "Excavate and lay pipe runs, Zone A", duration: "10d", after: ["cutA", "outfall"], owner: "Drainage foreman", trade: "Drainage", area: "Zone A" },
    { key: "runsB", parent: "drain", name: "Excavate and lay pipe runs, Zone B", duration: "10d", after: ["cutB", "runsA"], owner: "Drainage foreman", trade: "Drainage", area: "Zone B" },
    { key: "chambers", parent: "drain", name: "Manholes and inspection chambers", duration: "8d", after: ["runsA:SS:5", "runsB:FF:3"], owner: "Drainage foreman", trade: "Drainage", area: "Site-wide" },
    { key: "tank", parent: "drain", name: "Attenuation tank", duration: "8d", after: ["runsA"], owner: "Drainage foreman", trade: "Drainage", area: "Zone A" },
    { key: "connect", parent: "drain", name: "Connection to public sewer", duration: "3d", after: ["chambers", "tank"], owner: "Package manager", trade: "Drainage", area: "Outfall" },
    { key: "cctv", parent: "drain", name: "CCTV survey and air testing", duration: "3d", after: ["connect"], owner: "Site engineer", trade: "Testing", area: "Site-wide" },
    { key: "formation", name: "Formation and sub-base" },
    { key: "trim", parent: "formation", name: "Trim to formation", duration: "5d", after: ["proof", "runsB"], owner: "Site manager", trade: "Earthworks", area: "Site-wide", calendar: SIX_DAY.id },
    { key: "subbase", parent: "formation", name: "Lay and compact sub-base", duration: "8d", after: ["trim"], owner: "Site manager", trade: "Earthworks", area: "Site-wide", calendar: SIX_DAY.id },
    { key: "plate", parent: "formation", name: "Plate bearing tests", duration: "2d", after: ["subbase"], owner: "Site engineer", trade: "Testing", area: "Site-wide" },
    { key: "done", name: "Package complete", duration: "0", after: ["plate", "cctv"], owner: "Package manager", area: "Site-wide" },
  ],
};

const TWO_CALENDARS: Shape = {
  name: "Programme with 5-day and 7-day calendars",
  trades: ["Design", "Approvals", "Construction", "Commissioning"],
  areas: ["Site-wide"],
  calendars: [FIVE_DAY, SEVEN_DAY],
  showCalendar: true,
  lines: [
    { key: "start", name: "Project start", duration: "0", owner: "Project manager" },
    { key: "pre", name: "Pre-construction" },
    { key: "design", parent: "pre", name: "Design", duration: "15d", after: ["start"], owner: "Design manager", trade: "Design" },
    { key: "approval", parent: "pre", name: "Statutory approval period (calendar days)", duration: "28d", after: ["design"], owner: "Project manager", trade: "Approvals", calendar: SEVEN_DAY.id },
    { key: "build", name: "Construction" },
    { key: "ground", parent: "build", name: "Groundworks and slab pour", duration: "15d", after: ["approval"], owner: "Site manager", trade: "Construction" },
    { key: "cure", parent: "build", name: "Concrete curing (runs through weekends)", duration: "7d", after: ["ground"], owner: "Site manager", trade: "Construction", calendar: SEVEN_DAY.id },
    { key: "frame", parent: "build", name: "Frame and envelope", duration: "25d", after: ["cure"], owner: "Site manager", trade: "Construction" },
    { key: "services", parent: "build", name: "Services installation", duration: "20d", after: ["frame:SS:10"], owner: "Site manager", trade: "Construction" },
    { key: "close", name: "Completion" },
    { key: "commission", parent: "close", name: "Commissioning", duration: "5d", after: ["frame", "services"], owner: "Project manager", trade: "Commissioning" },
    { key: "finish", name: "Project completion", duration: "0", after: ["commission"], owner: "Project manager" },
  ],
};

export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    id: "starter-fit-out",
    name: FIT_OUT.name,
    description: "An interior fit-out of one floor: strip-out, first fix, close-in, finishes, commissioning and handover. Grouped by trade.",
    build: () => build(FIT_OUT),
  },
  {
    id: "starter-earthworks",
    name: EARTHWORKS.name,
    description: "Enabling works, bulk cut and fill by zone, drainage runs, chambers and connections, then formation. Earthmoving runs on a 6-day calendar.",
    build: () => build(EARTHWORKS),
  },
  {
    id: "starter-two-calendars",
    name: TWO_CALENDARS.name,
    description: "A skeleton programme with a 5-day project calendar and a 7-day calendar for approval periods and curing. Rename the rows and build on it.",
    build: () => build(TWO_CALENDARS),
  },
];
