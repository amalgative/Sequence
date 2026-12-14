import { NO_ARGS, register, store } from "./context";
import { plotTemplate, readyPlotContext } from "./plotContext";
import { activeBaseline } from "../../model/baseline";
import { REPORT_SUMMARY_FNS, ReportSchema } from "../../model/report";
import { runReport, type ReportResult } from "../../model/reportRun";
import { useReportViewStore } from "../../state/reportViewStore";
import { useDashboardViewStore } from "../../state/dashboardViewStore";
import { DashboardSchema } from "../../model/dashboard";
import { dashboardData, type DashboardData } from "../../engine/dashboard";
import { dashboardInputsFor } from "../dashboardInputs";
import { SNAPSHOT_KINDS, SnapshotSchema, type Snapshot } from "../../model/snapshot";
import { PACK_PAGE_SIZES, PackSchema, type Pack } from "../../model/pack";
import type { PackDeps, PackRowState } from "../pack";
import { compareDashboards, compareReports, defaultName, nextNumber, reportCsv, snapshotsOf } from "../../engine/snapshot";
import { useSnapshotViewStore } from "../../state/snapshotViewStore";
import type { PlottedPage } from "../../output/draw";
import { rowLabel } from "../../model/rowLabel";
import { z } from "zod";
import { newId } from "../../model/ids";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { makeValueReader } from "../../model/formatting";
import { openBoard, openCalendar, openPanel, openMilestoneMap } from "../../model/viewSurfaces";
import { ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY } from "../../output/faceStore";
import { bytesToBase64 } from "../../sync/publish";
import { MediaSchema, MilestoneMapSchema, MAP_LOGIC, MAP_PAGE_SIZES, MAP_PHASES, MAX_MEDIA_BYTES, UnderlaySchema, mediaSizeText, type MilestoneMap, type Underlay } from "../../model/milestoneMap";
import { createAnnotation } from "../../model/annotation";
import { useMilestoneMapViewStore } from "../../state/milestoneMapViewStore";
import { TimescalePairSchema } from "../../model/view";

// ---------------------------------------------------------------------------
// §6.5 Milestone Map and §6.6 media on the timeline
// ---------------------------------------------------------------------------

/*
 * ⚠ These imports sit with the section they serve rather than at the top of the file, so this whole
 * capability is ONE contiguous block — `import` declarations are hoisted, so where they appear in the
 * module changes nothing at run time. The logic is in `conductor/milestoneMap.ts` and
 * `output/milestoneMap.ts`; what follows is registrations.
 */

const mapView = () => useMilestoneMapViewStore.getState();
const MAP_ID = z.string().optional().describe("Omit for the map open in the panel, else the first on this schedule — or a new one if there is none.");

/**
 * The map an edit applies to. ⚠ When the schedule has none yet, a NEW one is made and the result
 * says `created` — the panel shows an unsaved default map, and its first drag must not be refused.
 */
async function mapFor(mapId: string | undefined): Promise<{ map: MilestoneMap; created: boolean } | { error: string }> {
  const { sheet } = store();
  if (mapId) {
    const found = (sheet.milestoneMaps ?? []).find((m) => m.id === mapId);
    return found ? { map: found, created: false } : { error: `No milestone map ${mapId} on this schedule.` };
  }
  const { newMap, resolveMap } = await import("../milestoneMap");
  const found = resolveMap(sheet, undefined, mapView().openMapId);
  return found ? { map: found, created: false } : { map: newMap(), created: true };
}

/** Save a whole map through its schema — one undo step. */
function commitMap(map: MilestoneMap): MilestoneMap {
  const parsed = MilestoneMapSchema.parse(map);
  store().saveMilestoneMap(parsed);
  return parsed;
}

/** Is this row one the map places (a milestone, or a phase it shows) — hidden ones included? */
async function onMap(map: MilestoneMap, rowId: string): Promise<boolean> {
  const { sheet, derived } = store();
  const { mapItems } = await import("../../output/milestoneMap");
  return mapItems(sheet, derived, { ...map, hidden: [] }).items.some((i) => i.rowId === rowId);
}

// ⚠ KB under a megabyte — "0.13 MB" for a photo the detail panel lists as 130 KB (`mediaSizeText`).
const MB = mediaSizeText;

register({
  name: "view.milestoneMap",
  title: "Milestone map",
  summary: "Show or hide the milestone map — milestones and phases placed by date, laid out freely up and down",
  description:
    "Toggle the Milestone Map (`Mod+6`) — a dock panel beside the schedule, like Board and Calendar. Milestones (as the engine decides them) and phases (summaries, drawn as spans) are placed ACROSS by their live dates and DOWN wherever the map says; connectors, notes, pictures and underlays sit on it. It shows the printed page itself, so what it shows is what map.exportPdf prints.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const result = openMilestoneMap("toggle");
    return result ? { [result]: "map" } : { error: "The workspace is not ready yet." };
  },
});

register({
  name: "map.open",
  title: "Open a milestone map",
  summary: "Show a saved milestone map in its panel",
  description: "Show a saved milestone map in the Milestone Map panel, opening the panel if it is closed. For its contents, use map.read.",
  kind: "read",
  params: z.object({ mapId: z.string() }),
  handler: ({ mapId }) => {
    const map = (store().sheet.milestoneMaps ?? []).find((m) => m.id === mapId);
    if (!map) return { error: `No milestone map ${mapId} on this schedule.` };
    mapView().showMap(map.id);
    openMilestoneMap("show");
    return { opened: "map", name: map.name };
  },
});

/**
 * §6.5's presentation mode — the panel with its control rows, status line and empty-field hints
 * gone, so the page takes their height. ⚠ A VIEW state (`milestoneMapViewStore`), so `read`: it
 * changes nothing in the file, is not undoable, and the palette must not label it "changes data".
 */
register({
  name: "map.present",
  title: "Present milestone map",
  summary: "Show the milestone map without its editing controls, for a room or a slide — or go back to editing",
  description:
    "Turn the Milestone Map's presentation mode on (`on: true`), off (`on: false`), or omit `on` to switch it. Presenting hides the map's control rows, its status line and empty-field hints, and the page grows to fill the panel; markers cannot be dragged while it is on. Turning it on opens the map panel if it is closed. Escape in the map leaves it. Not saved with the file.",
  kind: "read",
  params: z.object({ on: z.boolean().optional().describe("Omit to switch.") }),
  handler: ({ on }) => {
    const next = on ?? !mapView().presenting;
    if (next && openMilestoneMap("show") === null) return { error: "The workspace is not ready yet." };
    mapView().setPresenting(next);
    return { presenting: next };
  },
});

register({
  name: "map.list",
  title: "Milestone maps…",
  summary: "The milestone maps saved on this schedule",
  description: "The milestone maps saved on this schedule, with how many markers each has placed by hand and what else is drawn on it.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    maps: (store().sheet.milestoneMaps ?? []).map((m) => ({
      id: m.id,
      name: m.name,
      size: m.size,
      placed: Object.keys(m.markers).length,
      hidden: m.hidden.length,
      connectors: m.connectors.length,
      notes: m.annotations.length,
      underlays: m.underlays.length,
    })),
  }),
});

register({
  name: "map.save",
  title: "Save a milestone map…",
  summary: "Create a milestone map, or change one's name, page size, phases or logic lines",
  description:
    "Create a milestone map, or change an existing one's SETTINGS: name, description, page size (" +
    MAP_PAGE_SIZES.join(", ") +
    "), phases (" +
    MAP_PHASES.join(" | ") +
    " — which summaries show, as spans), logic (" +
    MAP_LOGIC.join(" | ") +
    " — the schedule's own links between shown markers; `all` also draws links that run through rows the map does not show, DASHED), timescale ({upper, lower} or null for auto) and showMedia. ⚠ Never touches the layout — positions, connectors, notes and underlays have their own actions. Saved with the schedule; one undo step.",
  kind: "mutate",
  params: z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing map's id to change its settings."),
    name: z.string().min(1),
    description: z.string().optional(),
    size: z.enum(MAP_PAGE_SIZES).optional(),
    phases: z.enum(MAP_PHASES).optional(),
    logic: z.enum(MAP_LOGIC).optional(),
    timescale: TimescalePairSchema.nullable().optional(),
    showMedia: z.boolean().optional(),
  }),
  handler: async ({ id, ...fields }) => {
    const existing = id ? (store().sheet.milestoneMaps ?? []).find((m) => m.id === id) : undefined;
    if (id && !existing) return { error: `No milestone map ${id} on this schedule.` };
    const defined = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const base = existing ?? (await import("../milestoneMap")).newMap(fields.name);
    const saved = commitMap({ ...base, ...defined } as MilestoneMap);
    return { saved: saved.id, name: saved.name, created: !existing };
  },
});

register({
  name: "map.delete",
  title: "Delete a milestone map",
  summary: "Remove a saved milestone map",
  description: "Remove a saved milestone map — its layout, connectors, notes and underlays. The schedule and its pictures are untouched; one undo step brings it back.",
  kind: "mutate",
  params: z.object({ mapId: z.string() }),
  handler: ({ mapId }) => {
    const map = (store().sheet.milestoneMaps ?? []).find((m) => m.id === mapId);
    if (!map) return { error: `No milestone map ${mapId} on this schedule.` };
    store().deleteMilestoneMap(mapId);
    if (mapView().openMapId === mapId) mapView().showMap(null);
    return { deleted: mapId, name: map.name };
  },
});

register({
  name: "map.read",
  title: "Read a milestone map",
  summary: "Where every marker, picture and connector sits on a milestone map, from today's dates",
  description:
    "A milestone map laid out against the schedule AS IT IS NOW: each marker's row, kind (milestone or phase), live dates, page x (from its date — never stored) and vertical position (a 0–1 fraction of the lane band, saved or automatic), each picture's box, and what was left off and why. Reads the unsaved default map when the schedule has none.",
  kind: "read",
  params: z.object({ mapId: MAP_ID }),
  handler: async ({ mapId }) => {
    const { sheet, derived } = store();
    const { layoutMap, newMap, resolveMap } = await import("../milestoneMap");
    const map = mapId ? (sheet.milestoneMaps ?? []).find((m) => m.id === mapId) : (resolveMap(sheet, undefined, mapView().openMapId) ?? newMap());
    if (!map) return { error: `No milestone map ${mapId} on this schedule.` };
    const out = layoutMap(sheet, derived, map, SHIPPED_FAMILY, faceMeasurer(SHIPPED_FAMILY) ?? undefined);
    return {
      map: { id: map.id, name: map.name, saved: (sheet.milestoneMaps ?? []).some((m) => m.id === map.id), size: map.size },
      window: { from: out.from, to: out.to, pxPerDay: out.pxPerDay },
      markers: out.markers.map((m) => ({ rowId: m.rowId, name: m.name, kind: m.kind, start: m.start, finish: m.finish, critical: m.critical, x: m.x, y: m.fraction, auto: m.auto })),
      media: out.media,
      connectors: map.connectors.length,
      notes: map.annotations.length,
      underlays: map.underlays.map((u) => ({ id: u.id, name: u.name, x: u.x, y: u.y, scale: u.scale, opacity: u.opacity })),
      omitted: out.omitted,
    };
  },
});

register({
  name: "map.placeMarker",
  title: "Move a marker up or down",
  summary: "Move a milestone map marker up or down — never in time, which is the schedule's",
  description:
    "Set where a marker sits VERTICALLY on a milestone map: `y` is 0 (top of the lane band) to 1 (the timescale). ⛔ There is no x and no date here, deliberately — a marker's place across the map IS its date, which the schedule owns; passing one is refused. To move a milestone in time, change the schedule. Saved with the schedule; one undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, rowId: z.string(), y: z.number().min(0).max(1) }).strict(),
  handler: async ({ mapId, rowId, y }) => {
    const at = await mapFor(mapId);
    if ("error" in at) return at;
    if (!(await onMap(at.map, rowId))) return { error: `${rowLabel(store().sheet.rows, store().sheet.columns, rowId)} is not on this map — only milestones, and the phases the map shows, are placed on it.` };
    const map = commitMap({ ...at.map, markers: { ...at.map.markers, [rowId]: { y } } });
    const task = store().derived?.tasks.get(rowId);
    return { placed: rowId, name: rowLabel(store().sheet.rows, store().sheet.columns, rowId), y, date: task?.start ?? null, map: map.name, created: at.created };
  },
});

register({
  name: "map.resetMarker",
  title: "Place a marker automatically",
  summary: "Let the map place a marker (or every marker) automatically again",
  description: "Forget a marker's hand-placed vertical position on a milestone map, so the automatic layout places it again — or every marker's, when `rowId` is omitted. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, rowId: z.string().optional() }),
  handler: async ({ mapId, rowId }) => {
    const at = await mapFor(mapId);
    if ("error" in at) return at;
    const markers = { ...at.map.markers };
    const count = rowId ? (rowId in markers ? 1 : 0) : Object.keys(markers).length;
    if (rowId) delete markers[rowId];
    const map = commitMap({ ...at.map, markers: rowId ? markers : {} });
    return { reset: count, map: map.name };
  },
});

register({
  name: "map.hideMarker",
  title: "Hide or show a marker",
  summary: "Leave a milestone off this map, or put it back",
  description: "Hide a milestone or phase on this map only (`hidden: true`), or show it again. A presentation choice — the row, its dates and its logic are untouched, and the printed map counts what it hides. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, rowId: z.string(), hidden: z.boolean() }),
  handler: async ({ mapId, rowId, hidden }) => {
    const at = await mapFor(mapId);
    if ("error" in at) return at;
    const set = new Set(at.map.hidden);
    if (hidden) set.add(rowId);
    else set.delete(rowId);
    const map = commitMap({ ...at.map, hidden: [...set] });
    return { [hidden ? "hid" : "showed"]: rowId, name: rowLabel(store().sheet.rows, store().sheet.columns, rowId), map: map.name };
  },
});

register({
  name: "map.connect",
  title: "Connect two markers",
  summary: "Draw a connector from one milestone map marker to another",
  description:
    "Draw a connector on a milestone map from one marker to another, optionally labelled. It is anchored to both ROWS, so it follows them as their dates move. ⚠ A drawn connector is presentation — it adds no logic to the schedule; the schedule's own links are drawn by the map's `logic` setting. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, from: z.string(), to: z.string(), label: z.string().optional() }),
  handler: async ({ mapId, from, to, label }) => {
    const at = await mapFor(mapId);
    if ("error" in at) return at;
    if (from === to) return { error: "A connector needs two different markers." };
    const { sheet } = store();
    for (const id of [from, to]) if (!(await onMap(at.map, id))) return { error: `${rowLabel(sheet.rows, sheet.columns, id)} is not on this map.` };
    const id = newId("mapConnector");
    const map = commitMap({ ...at.map, connectors: [...at.map.connectors, { id, from, to, label: label ?? "" }] });
    return { connected: id, from: rowLabel(sheet.rows, sheet.columns, from), to: rowLabel(sheet.rows, sheet.columns, to), map: map.name };
  },
});

register({
  name: "map.disconnect",
  title: "Remove a connector",
  summary: "Remove a connector drawn on a milestone map",
  description: "Remove a connector a person drew on a milestone map. The schedule's own logic lines are not connectors — switch them with map.save's `logic`. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, connectorId: z.string() }),
  handler: async ({ mapId, connectorId }) => {
    const at = await mapFor(mapId);
    if ("error" in at) return at;
    if (!at.map.connectors.some((k) => k.id === connectorId)) return { error: `No connector ${connectorId} on this map.` };
    const map = commitMap({ ...at.map, connectors: at.map.connectors.filter((k) => k.id !== connectorId) });
    return { disconnected: connectorId, map: map.name };
  },
});

register({
  name: "map.annotate",
  title: "Add a note to a milestone map",
  summary: "Add or change a note, callout, arrow or shape on a milestone map",
  description:
    "Add an annotation to a milestone map, or replace one by passing its `id` — the SAME model as an output template's annotation layer: kind (text, note, callout, arrow, line, rect, ellipse, northPoint, image), an `anchor` ({kind:'row', rowId, dx, dy} in mm from the marker — it moves with the marker; {kind:'date', date, y}; or {kind:'page', x, y} as fractions), optional `to` for a leader, text, width/height (mm), fontSize (pt), color, fill, stroke. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, annotation: z.record(z.string(), z.unknown()) }),
  handler: async ({ mapId, annotation }) => {
    const at = await mapFor(mapId);
    if ("error" in at) return at;
    let ann;
    try {
      ann = createAnnotation(annotation as never);
    } catch (e) {
      return { error: `That note is not valid: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}` };
    }
    const exists = at.map.annotations.some((a) => a.id === ann.id);
    const map = commitMap({ ...at.map, annotations: exists ? at.map.annotations.map((a) => (a.id === ann.id ? ann : a)) : [...at.map.annotations, ann] });
    return { annotated: ann.id, kind: ann.kind, text: ann.text, replaced: exists, map: map.name };
  },
});

register({
  name: "map.removeAnnotation",
  title: "Remove a note from a milestone map",
  summary: "Remove a note, callout or shape from a milestone map",
  description: "Remove one annotation from a milestone map. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, annotationId: z.string() }),
  handler: async ({ mapId, annotationId }) => {
    const at = await mapFor(mapId);
    if ("error" in at) return at;
    if (!at.map.annotations.some((a) => a.id === annotationId)) return { error: `No note ${annotationId} on this map.` };
    const map = commitMap({ ...at.map, annotations: at.map.annotations.filter((a) => a.id !== annotationId) });
    return { removed: annotationId, map: map.name };
  },
});

register({
  name: "map.setUnderlay",
  title: "Place an underlay behind a milestone map",
  summary: "Put a site plan or diagram behind a milestone map, or change its size, place or opacity",
  description:
    "The timeline underlay — a site plan, elevation or phase diagram drawn BEHIND the markers, a property of this map (not sheet data). Pass `src` (a data URL, PNG or JPEG) to add one; pass `underlayId` to change one. `x`/`y` place its top-left corner as fractions of the lane band, `scale` is its width as a fraction of the band's, `opacity` 0–1. Pictures over " +
    MB(MAX_MEDIA_BYTES) +
    " are downscaled to fit. One undo step.",
  kind: "mutate",
  params: z.object({
    mapId: MAP_ID,
    underlayId: z.string().optional(),
    src: z.string().optional(),
    page: z.number().int().positive().optional().describe("For a PDF: which page, 1-based."),
    name: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    scale: z.number().optional(),
    opacity: z.number().optional(),
  }),
  handler: async ({ mapId, underlayId, src, page, name, ...place }) => {
    const at = await mapFor(mapId);
    if ("error" in at) return at;
    const existing = underlayId ? at.map.underlays.find((u) => u.id === underlayId) : undefined;
    if (underlayId && !existing) return { error: `No underlay ${underlayId} on this map.` };
    if (!existing && !src) return { error: "Give the picture to place (src) — or an underlayId to change one." };
    const built = await buildUnderlay(existing, src, page, name, place);
    if ("error" in built) return built;
    const underlays = existing ? at.map.underlays.map((u) => (u.id === existing.id ? built.underlay : u)) : [...at.map.underlays, built.underlay];
    const map = commitMap({ ...at.map, underlays });
    return { underlay: built.underlay.id, name: built.underlay.name, opacity: built.underlay.opacity, scale: built.underlay.scale, created: !existing, map: map.name, note: built.note };
  },
});

register({
  name: "map.removeUnderlay",
  title: "Remove an underlay",
  summary: "Take an underlay off a milestone map",
  description: "Remove an underlay from a milestone map. One undo step.",
  kind: "mutate",
  params: z.object({ mapId: MAP_ID, underlayId: z.string() }),
  handler: async ({ mapId, underlayId }) => {
    const at = await mapFor(mapId);
    if ("error" in at) return at;
    const u = at.map.underlays.find((x) => x.id === underlayId);
    if (!u) return { error: `No underlay ${underlayId} on this map.` };
    const map = commitMap({ ...at.map, underlays: at.map.underlays.filter((x) => x.id !== underlayId) });
    return { removed: underlayId, name: u.name, map: map.name };
  },
});

register({
  name: "view.setUnderlay",
  title: "Place an underlay behind the Gantt",
  summary: "Put a site plan or diagram behind the Gantt's bars, or change its size, place or opacity",
  description:
    "The underlay behind the GANTT's bars — a view property (\"not sheet data\"), like the link mode and the tier pair: it is in the live view and in any view saved after it (view.save), and ⚠ an underlay not saved into a view is not in the file. Pass `src` (a data URL — PNG, JPEG, or a PDF with `page`) to add one; `underlayId` to change one. Anchored in TIME: `x` is where its left edge falls as a fraction of the project's span and `scale` its width as a fraction of that span, so it stays under the same phase at any zoom and in print; `y` is a fraction of the rows' height; `opacity` 0–1. Pictures over " +
    MB(MAX_MEDIA_BYTES) +
    " are downscaled to fit. Printed behind the bars by every output.",
  kind: "mutate",
  params: z.object({
    underlayId: z.string().optional(),
    src: z.string().optional(),
    page: z.number().int().positive().optional().describe("For a PDF: which page, 1-based."),
    name: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    scale: z.number().optional(),
    opacity: z.number().optional(),
  }),
  handler: async ({ underlayId, src, page, name, ...place }) => {
    const list = store().view.underlays;
    const existing = underlayId ? list.find((u) => u.id === underlayId) : undefined;
    if (underlayId && !existing) return { error: `No underlay ${underlayId} behind the Gantt.` };
    if (!existing && !src) return { error: "Give the picture to place (src) — or an underlayId to change one." };
    const built = await buildUnderlay(existing, src, page, name, place);
    if ("error" in built) return built;
    store().setUnderlays(existing ? list.map((u) => (u.id === existing.id ? built.underlay : u)) : [...list, built.underlay]);
    return { underlay: built.underlay.id, name: built.underlay.name, opacity: built.underlay.opacity, scale: built.underlay.scale, created: !existing, view: "gantt", note: built.note };
  },
});

register({
  name: "view.removeUnderlay",
  title: "Remove the Gantt's underlay",
  summary: "Take an underlay off the Gantt",
  description: "Remove an underlay from behind the Gantt's bars (the live view). A saved view that carries it keeps it until saved again.",
  kind: "mutate",
  params: z.object({ underlayId: z.string() }),
  handler: ({ underlayId }) => {
    const list = store().view.underlays;
    const u = list.find((x) => x.id === underlayId);
    if (!u) return { error: `No underlay ${underlayId} behind the Gantt.` };
    store().setUnderlays(list.filter((x) => x.id !== underlayId));
    return { removed: underlayId, name: u.name, view: "gantt" };
  },
});

/**
 * An underlay built or changed — the picture prepared through the one pipeline (`prepareImage`),
 * the placement merged and validated. Shared by the map's and the Gantt's actions, so the two
 * cannot accept different pictures.
 */
async function buildUnderlay(
  existing: Underlay | undefined,
  src: string | undefined,
  page: number | undefined,
  name: string | undefined,
  place: Record<string, number | undefined>,
): Promise<{ underlay: Underlay; note: string | null } | { error: string }> {
  let picture: { src: string; width: number; height: number } | null = null;
  let note: string | null = null;
  if (src) {
    const { prepareImage } = await import("../milestoneMap");
    const prepared = await prepareImage(src, {}, { page });
    if ("error" in prepared) return prepared;
    picture = prepared;
    if (prepared.original && prepared.original.width !== prepared.width) note = `Reduced from ${prepared.original.width} × ${prepared.original.height} to ${prepared.width} × ${prepared.height} to fit in the file.`;
  }
  const defined = Object.fromEntries(Object.entries({ ...place, ...(name !== undefined ? { name } : {}) }).filter(([, v]) => v !== undefined));
  const parsed = UnderlaySchema.safeParse({ ...(existing ?? { id: newId("underlay") }), ...(picture ? { src: picture.src, width: picture.width, height: picture.height } : {}), ...defined });
  if (!parsed.success) return { error: `That underlay is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".")} — ${i.message}`).join("; ")}.` };
  return { underlay: parsed.data, note };
}

/** The page as printed — the shipped face loaded first, so the measure and the drawing agree. */
async function printedMap(mapId: string | undefined): Promise<{ page: PlottedPage; name: string } | { error: string }> {
  const { sheet, derived } = store();
  const { layoutMap, newMap, resolveMap } = await import("../milestoneMap");
  const map = mapId ? (sheet.milestoneMaps ?? []).find((m) => m.id === mapId) : (resolveMap(sheet, undefined, mapView().openMapId) ?? newMap());
  if (!map) return { error: `No milestone map ${mapId} on this schedule.` };
  await ensureFamilyLoaded(SHIPPED_FAMILY);
  return { page: layoutMap(sheet, derived, map, SHIPPED_FAMILY, faceMeasurer(SHIPPED_FAMILY) ?? undefined).page, name: map.name };
}

register({
  name: "map.exportPdf",
  title: "Export milestone map as PDF…",
  summary: "Print a milestone map to a vector PDF, pictures included",
  description:
    "Print a milestone map to a one-page vector PDF exactly as the panel shows it — markers at today's dates, the layout, connectors, notes, pictures and underlays (\"media participates in output\"). Returns the PDF base64-encoded.",
  kind: "read",
  params: z.object({ mapId: MAP_ID }),
  handler: async ({ mapId }) => {
    const printed = await printedMap(mapId);
    if ("error" in printed) return printed;
    const { pagesToPdf } = await import("../../output/pdf");
    const bytes = pagesToPdf([printed.page], { library: faceLibrary() });
    return { map: printed.name, pages: 1, bytes: bytes.length, base64: bytesToBase64(bytes) };
  },
});

register({
  name: "map.exportSvg",
  title: "Export milestone map as SVG…",
  summary: "Draw a milestone map as a vector SVG, pictures included",
  description: "Draw a milestone map as one SVG document, exactly as the panel and the PDF show it. Returns the document itself.",
  kind: "read",
  params: z.object({ mapId: MAP_ID }),
  handler: async ({ mapId }) => {
    const printed = await printedMap(mapId);
    if ("error" in printed) return printed;
    const { pagesToSvg } = await import("../../output/svg");
    return { map: printed.name, document: pagesToSvg([printed.page])[0] };
  },
});

register({
  name: "map.exportPng",
  title: "Export milestone map as PNG…",
  summary: "Rasterise a milestone map to a PNG image, for a slide",
  description: "Rasterise a milestone map to PNG — the drop-into-a-deck path. Returns a data URL. Needs the app running (a canvas); use map.exportSvg headless.",
  kind: "read",
  params: z.object({ mapId: MAP_ID, scale: z.number().optional().describe("Pixels per page pixel; 2 is the UI's default, for a slide.") }),
  handler: async ({ mapId, scale }) => {
    if (typeof document === "undefined") return { error: "PNG needs a canvas to rasterise into, so this one only works with the app running. Use map.exportSvg for a headless artifact." };
    const printed = await printedMap(mapId);
    if ("error" in printed) return printed;
    const { pageToPng } = await import("../../output/png");
    const blob = await pageToPng(printed.page, scale === undefined ? {} : { scale });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { map: printed.name, bytes: bytes.byteLength, dataUrl: `data:image/png;base64,${bytesToBase64(bytes)}` };
  },
});

register({
  name: "media.attach",
  title: "Attach a picture to a row…",
  summary: "Attach a picture to a row or milestone — it moves with the row's date on the map and the Gantt",
  description:
    "Attach a picture to a ROW (the selected one when `rowId` is omitted): shown as a thumbnail beside it on the Milestone Map and the Gantt, opening full size on click, and printed with them (map, Gantt, packs). Bound to the row, so when its date moves the picture moves too. `src` is a data URL — PNG, JPEG, anything a browser decodes, or a PDF, of which `page` (1-based, default 1; media.pdfPages counts them) is rendered by pdf.js. ⛔ Stored INSIDE the file (owner's ruling), capped at " +
    MB(MAX_MEDIA_BYTES) +
    " per picture: a larger one is DOWNSCALED until it fits and the result says by how much — never refused for size alone. ⚠ Of a PDF only the rendered PAGE is stored; the PDF's own bytes are not kept. ⚠ Headless (no canvas), only a PNG without transparency under the cap can be attached, and no PDF. Draft renders are not reachable from here; attach an exported render. One undo step.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    src: z.string().min(1),
    page: z.number().int().positive().optional().describe("For a PDF: which page, 1-based. Default 1."),
    name: z.string().optional(),
    caption: z.string().optional(),
  }),
  handler: async ({ rowId, src, page, name, caption }) => {
    const { sheet, selection } = store();
    const target = rowId ?? selection.rowId ?? undefined;
    if (!target) return { error: "Select a row first, or name one (rowId)." };
    if (!sheet.rows.some((r) => String(r.id) === target)) return { error: `No row ${target} on this schedule.` };
    const { prepareImage } = await import("../milestoneMap");
    const prepared = await prepareImage(src, {}, { page });
    if ("error" in prepared) return prepared;
    const media = MediaSchema.parse({
      id: newId("media"),
      rowId: target,
      name: name ?? "",
      caption: caption ?? "",
      src: prepared.src,
      width: prepared.width,
      height: prepared.height,
      bytes: prepared.bytes,
      thumb: prepared.thumb,
      original: prepared.original,
      addedAt: new Date().toISOString(),
    });
    store().addMedia(media);
    const row = rowLabel(sheet.rows, sheet.columns, target);
    const fromPdf = prepared.original?.type === "application/pdf" ? ` (page ${prepared.original.page ?? 1} of the PDF; the PDF itself is not kept)` : "";
    const reduced = !fromPdf && prepared.original && (prepared.original.width !== prepared.width || prepared.original.bytes > prepared.bytes);
    return {
      attached: media.id,
      name: media.name,
      rowId: target,
      row,
      width: media.width,
      height: media.height,
      bytes: media.bytes,
      reduced: reduced ? prepared.original : null,
      note: reduced
        ? `Attached to ${row}, reduced from ${prepared.original!.width} × ${prepared.original!.height} (${MB(prepared.original!.bytes)}) to ${media.width} × ${media.height} (${MB(media.bytes)}) to fit in the file.`
        : `Attached to ${row}${fromPdf} (${media.width} × ${media.height}, ${MB(media.bytes)}).`,
    };
  },
});

register({
  name: "media.pdfPages",
  title: "Count a PDF's pages",
  summary: "How many pages a PDF has, before choosing one to attach",
  description: "How many pages a PDF (a data URL) has — what the page picker offers before media.attach, map.setUnderlay or view.setUnderlay renders the chosen one. Read by pdf.js, loaded on first use.",
  kind: "read",
  params: z.object({ src: z.string().min(1) }),
  handler: async ({ src }) => (await import("../milestoneMap")).pdfPages(src),
});

register({
  name: "media.remove",
  title: "Remove a picture",
  summary: "Remove a picture from its row",
  description: "Remove a picture from the row it is attached to — from the map, the Gantt and the file. One undo step brings it back.",
  kind: "mutate",
  params: z.object({ mediaId: z.string() }),
  handler: ({ mediaId }) => {
    const { sheet } = store();
    const m = (sheet.media ?? []).find((x) => x.id === mediaId);
    if (!m) return { error: `No picture ${mediaId} on this schedule.` };
    store().removeMedia(mediaId);
    if (mapView().mediaId === mediaId) mapView().closeMedia();
    return { removed: mediaId, name: m.name, row: rowLabel(sheet.rows, sheet.columns, m.rowId) };
  },
});

register({
  name: "media.list",
  title: "Pictures…",
  summary: "The pictures attached to rows on this schedule",
  description: "The pictures on this schedule — or on one row — with the row each is anchored to, its size in the file, and any whose row is no longer on the schedule.",
  kind: "read",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const { sheet } = store();
    const all = (sheet.media ?? []).filter((m) => !rowId || m.rowId === rowId);
    const rows = new Set(sheet.rows.map((r) => String(r.id)));
    return {
      media: all.map((m) => ({ id: m.id, name: m.name, caption: m.caption, rowId: m.rowId, row: rowLabel(sheet.rows, sheet.columns, m.rowId), width: m.width, height: m.height, bytes: m.bytes })),
      totalBytes: all.reduce((a, m) => a + m.bytes, 0),
      offSchedule: all.filter((m) => !rows.has(m.rowId)).length,
    };
  },
});

register({
  name: "media.open",
  title: "Open a picture",
  summary: "Open a picture full size",
  description: "Open a picture full size, with the row it is anchored to and that row's date as it is now.",
  kind: "read",
  params: z.object({ mediaId: z.string() }),
  handler: ({ mediaId }) => {
    const m = (store().sheet.media ?? []).find((x) => x.id === mediaId);
    if (!m) return { error: `No picture ${mediaId} on this schedule.` };
    mapView().openMedia(mediaId);
    return { opened: "media", name: m.name };
  },
});

// ---------------------------------------------------------------------------
// Period bands — spec.md §6.2 / §12.8
// ---------------------------------------------------------------------------

register({
  name: "view.listPeriodBands",
  title: "Period bands",
  summary: "The named bands drawn behind the bars — phases, sections, shutdowns, contract milestones",
  description:
    "The named period bands drawn behind the bars — phases, sections, shutdowns, contract milestones. Held on the SHEET, so the Gantt and printed output draw the same list and cannot disagree about where a phase runs.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    bands: store().sheet.periodBands.map((b, index) => ({ index, ...b })),
  }),
});

register({
  name: "view.addPeriodBand",
  title: "Add a period band",
  summary: "Add a named band behind the bars, from one date to another, both days included",
  description:
    "Add a named band behind the bars, from one date to another INCLUSIVE. Shows on the Gantt and in output. Dates are YYYY-MM-DD and both are required — a band with no dates draws nothing, which reads as a broken feature rather than an unfinished one.",
  kind: "mutate",
  params: z.object({
    from: z.string(),
    to: z.string(),
    label: z.string().optional(),
    color: z.string().optional(),
    opacity: z.number().min(0).max(1).optional(),
  }),
  handler: ({ from, to, label, color, opacity }) => {
    if (to < from) return { error: `"${to}" is before "${from}" — a band runs forwards.` };
    store().addPeriodBand({
      from,
      to,
      ...(label !== undefined ? { label } : {}),
      ...(color !== undefined ? { color } : {}),
      ...(opacity !== undefined ? { opacity } : {}),
    });
    return { count: store().sheet.periodBands.length };
  },
});

register({
  name: "view.deletePeriodBand",
  title: "Delete a period band",
  summary: "Remove a band by its index, as reported by view.listPeriodBands",
  description:
    "Remove a band by its index, as reported by view.listPeriodBands. One undo step, like any sheet edit.",
  kind: "mutate",
  params: z.object({ index: z.number().int().min(0) }),
  handler: ({ index }) => {
    const bands = store().sheet.periodBands;
    if (index >= bands.length) {
      return { error: `No band at index ${index} — there ${bands.length === 1 ? "is" : "are"} ${bands.length}.` };
    }
    const removed = bands[index];
    store().deletePeriodBand(index);
    return { removed: removed.label || `${removed.from}\u2192${removed.to}` };
  },
});

// ---------------------------------------------------------------------------
// Views — spec.md §6.8
// ---------------------------------------------------------------------------

register({
  name: "view.calendar",
  title: "Calendar",
  summary: "Show or hide the calendar view — tasks as spans, milestones as points, non-working days shaded",
  description:
    "Toggle the calendar view — month or week, tasks as spans and milestones as points, non-working days shaded. Opens beside the schedule rather than replacing it: a calendar and a Gantt answer different questions about the same week.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const result = openCalendar();
    return result ? { [result]: "calendar" } : { error: "The workspace is not ready yet." };
  },
});

register({
  name: "view.board",
  title: "Board",
  summary: "Show or hide the board view — cards grouped by a column, with optional swimlanes",
  description:
    "Toggle the board view — kanban over any dropdown, contact, symbol or checkbox column, with an optional second axis as swimlanes. ⚠ Dragging a card writes the grouping column's value and NEVER changes dates, because drag-to-reschedule would let anyone move a critical path from a phone.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const result = openBoard();
    return result ? { [result]: "board" } : { error: "The workspace is not ready yet." };
  },
});

register({
  name: "view.save",
  title: "Save this view…",
  summary: "Save the current way of looking at the sheet as a named view",
  description:
    "Save the current way of looking at the sheet as a named view \u2014 filter, search, sort, flatten, grouping, frozen count, link mode, timescale, bar labels, row height, split ratio, the Gantt's underlays and the visible COLUMN SELECTION. Views are objects saved WITH the sheet, not per-user layouts \u2014 the deliberate break from the established desktop schedulers. \u26a0 `shared` records intent only: permission is server-side per reader and there is no server until Phase 4.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    owner: z.string().optional().describe("A name. There are no accounts until Phase 4; nothing checks this"),
    shared: z.boolean().optional(),
  }),
  handler: ({ name, description, owner, shared }) => ({
    id: store().saveView(name, { description, owner, shared }),
  }),
});

register({
  name: "view.list",
  title: "Views…",
  summary: "The views saved on this sheet, and which one is the default",
  description: "The views saved on this sheet, and which one is the default.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet, view } = store();
    return {
      current: { search: view.search, sort: view.sort.length, flatten: view.flatten },
      defaultViewId: sheet.defaultViewId,
      views: sheet.views.map((v) => ({
        id: v.id,
        name: v.name,
        description: v.description || null,
        owner: v.owner || null,
        shared: v.shared,
        isDefault: v.id === sheet.defaultViewId,
        filter: v.search || null,
        sorted: v.sort.length > 0,
      })),
    };
  },
});

register({
  name: "view.apply",
  title: "Apply a view",
  summary: "Restore a saved view — its filter, sort, grouping, timescale and the rest",
  description:
    "Restore a saved view \u2014 its filter, search, sort, flatten, grouping, frozen count, link mode, timescale, bar labels, row height, split ratio AND its column selection. \u26a0\u26a0 MOSTLY not undoable, and the exception is the one that matters: everything above is view state and never touches a cell, EXCEPT the column selection, which lives on the sheet and travels with the file \u2014 so a view that records one pushes a COMMIT and applying it CAN be undone. `view.columnVisible` says the same thing from the other side. \u26a0 Collapse and collapsed groups are deliberately NOT restored: which phases you have folded shut is where you are in the sheet, not what the view says about it.",
  kind: "mutate",
  params: z.object({ viewId: z.string() }),
  handler: ({ viewId }) => {
    if (!store().sheet.views.some((v) => v.id === viewId)) return { error: `No view "${viewId}"` };
    store().applyView(viewId);
    return { applied: viewId };
  },
});

register({
  name: "view.duplicate",
  title: "Duplicate a view…",
  summary: "Copy a view under a new name",
  description: "Copy a view under a new name.",
  kind: "mutate",
  params: z.object({ viewId: z.string(), name: z.string().min(1) }),
  handler: ({ viewId, name }) => {
    const id = store().duplicateView(viewId, name);
    return id ? { id } : { error: `No view "${viewId}"` };
  },
});

register({
  name: "view.delete",
  title: "Delete a view",
  summary: "Remove a saved view",
  description: "Remove a saved view. The sheet's rows and columns are untouched.",
  kind: "mutate",
  params: z.object({ viewId: z.string() }),
  handler: ({ viewId }) => {
    store().deleteView(viewId);
    return { deleted: viewId };
  },
});

// ---------------------------------------------------------------------------
// §12.1 — reports
// ---------------------------------------------------------------------------

/**
 * ⛔ Scope, by the owner's ruling (2026-09-23): a report covers THIS schedule. `model/report.ts`
 * says why and how the sources list grows later; every result carries a `scope` sentence so no
 * reader mistakes one schedule's report for a portfolio's.
 */
const reportParams = z.object({
  id: z.string().optional().describe("Omit to create. Pass an existing report's id to replace it whole."),
  name: z.string().min(1),
  description: z.string().optional(),
  columns: z.array(z.string()).optional().describe("Column NAMES, in order. Omit for every visible column."),
  filter: z
    .object({
      combinator: z.enum(["and", "or"]).optional(),
      conditions: z.array(z.object({ column: z.string(), op: z.string(), value: z.unknown().optional() })),
    })
    .optional(),
  groupBy: z.array(z.string()).optional().describe("Column names to group by, outermost first; each group carries subtotals."),
  sort: z.array(z.object({ column: z.string(), dir: z.enum(["asc", "desc"]) })).optional(),
  summaries: z
    .array(z.object({ column: z.string(), fn: z.enum(REPORT_SUMMARY_FNS) }))
    .optional()
    .describe("Summary rows: count, sum, average, min, max, earliest, latest, worst (a variance's or a float's bad end)."),
  includeSummaryRows: z.boolean().optional().describe("Also list rows that roll up children. Off by default — they would count the work twice."),
});

register({
  name: "report.save",
  title: "Save a report…",
  summary: "Create or replace a saved report on this schedule",
  description:
    "Create or replace a report — a saved query presented as rows: chosen columns (by NAME), a filter, grouping with subtotals, sort, and summary rows. Saved with the schedule, one undo step. ⚠ It covers this schedule only; reporting across schedules waits on what a Project is. A filter naming a column this schedule lacks makes the report refuse to run rather than widen.",
  kind: "mutate",
  params: reportParams,
  handler: (p) => {
    const existing = p.id ? (store().sheet.reports ?? []).find((r) => r.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No report ${p.id} on this schedule.` };
    const parsed = ReportSchema.safeParse({
      id: existing?.id ?? newId("report"),
      name: p.name,
      ...(p.description !== undefined ? { description: p.description } : {}),
      columns: p.columns ?? [],
      filter: { combinator: p.filter?.combinator ?? "and", conditions: p.filter?.conditions ?? [] },
      groupBy: p.groupBy ?? [],
      sort: p.sort ?? [],
      summaries: p.summaries ?? [],
      includeSummaryRows: p.includeSummaryRows ?? false,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    });
    if (!parsed.success) {
      return { error: `That report is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "report"} — ${i.message}`).join("; ")}.` };
    }
    store().saveReport(parsed.data);
    return { saved: parsed.data.id, name: parsed.data.name, created: !existing };
  },
});

register({
  name: "report.list",
  title: "Reports…",
  summary: "The reports saved on this schedule",
  description: "The reports saved on this schedule, with what each one asks.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    reports: (store().sheet.reports ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description ?? null,
      columns: r.columns,
      filters: r.filter.conditions.length,
      groupBy: r.groupBy,
      summaries: r.summaries.map((x) => `${x.fn} of ${x.column}`),
    })),
  }),
});

register({
  name: "report.run",
  title: "Run a report",
  summary: "Run a saved report against the schedule as it is now",
  description:
    "Run a saved report against the schedule as it stands — calculated dates and floats included — and return its rows, group subtotals, summary rows, and every column name that did not resolve. ⚠ Always carries `scope`: this schedule only.",
  kind: "read",
  params: z.object({ reportId: z.string() }),
  handler: ({ reportId }) => {
    const { sheet, derived } = store();
    const report = (sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    const read = makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet));
    const result = runReport(sheet, report, read);
    return result.ok ? result : { error: result.error };
  },
});

register({
  name: "report.open",
  title: "Open a report",
  summary: "Open a saved report on screen, editable in place",
  description:
    "Open a saved report on screen — its rows, subtotals and summary rows over the schedule as it is now, with cells editable where the grid's are. For the data itself, use report.run.",
  kind: "read",
  params: z.object({ reportId: z.string() }),
  handler: ({ reportId }) => {
    const report = (store().sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    useReportViewStore.getState().open(reportId);
    return { opened: "report", name: report.name };
  },
});

register({
  name: "report.delete",
  title: "Delete a report",
  summary: "Remove a saved report",
  description: "Remove a saved report. The schedule's rows and columns are untouched; one undo step brings it back.",
  kind: "mutate",
  params: z.object({ reportId: z.string() }),
  handler: ({ reportId }) => {
    const report = (store().sheet.reports ?? []).find((r) => r.id === reportId);
    if (!report) return { error: `No report ${reportId} on this schedule.` };
    store().deleteReport(reportId);
    return { deleted: reportId, name: report.name };
  },
});

// ---------------------------------------------------------------------------
// §12.2 — dashboards
// ---------------------------------------------------------------------------

/**
 * ⛔ One schedule's dashboard (owner's scope ruling, 2026-09-23), all eight of §12.2's widgets. The
 * data comes from `engine/dashboard.ts` through `dashboardInputsFor` — the same inputs the screen
 * and the printed page use.
 */
register({
  name: "dashboard.save",
  title: "Save a dashboard…",
  summary: "Create or replace a dashboard of widgets on this schedule",
  description:
    "Create or replace a dashboard: a grid of widgets — metric, chart (bar, column, stacked, line, area, pie, donut, scatter), sCurve, costSummary (budget at completion, the plan's total cost, planned value, earned value and actual cost at the data date — the figures cost.earnedValue reports), earnedValue (CPI and SPI, with the EAC and the programme's EAC formula named), resourceLoad (a heatmap of each resource's load by day, week or month against capacity, over-allocation in red with the figure — `unit`, and `resourceId` for one resource or null for all; the same reading as resource.load and levelling), report (an embedded saved report), gantt (a live Gantt through an output template), quality, shortcuts, text. Widgets read the schedule's work rows or a saved report's rows (`source.reportId`), columns by NAME. Saved with the schedule; one undo step. ⚠ This schedule only.",
  kind: "mutate",
  params: z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing dashboard's id to replace it whole."),
    name: z.string().min(1),
    description: z.string().optional(),
    columns: z.number().int().min(1).max(4).optional(),
    widgets: z.array(z.record(z.string(), z.unknown())).describe("Each needs `kind`; see the description for the kinds. `id` is assigned when omitted."),
  }),
  handler: (p) => {
    const existing = p.id ? (store().sheet.dashboards ?? []).find((d) => d.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No dashboard ${p.id} on this schedule.` };
    const parsed = DashboardSchema.safeParse({
      id: existing?.id ?? newId("dashboard"),
      name: p.name,
      ...(p.description !== undefined ? { description: p.description } : {}),
      columns: p.columns ?? existing?.columns ?? 3,
      widgets: p.widgets.map((w: Record<string, unknown>) => ({ ...w, id: typeof w.id === "string" ? w.id : newId("widget") })),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    });
    if (!parsed.success) {
      return { error: `That dashboard is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "dashboard"} — ${i.message}`).join("; ")}.` };
    }
    store().saveDashboard(parsed.data);
    return { saved: parsed.data.id, name: parsed.data.name, widgets: parsed.data.widgets.length, created: !existing };
  },
});

register({
  name: "dashboard.list",
  title: "Dashboards…",
  summary: "The dashboards saved on this schedule",
  description: "The dashboards saved on this schedule, with their widgets' kinds.",
  kind: "read",
  params: NO_ARGS,
  handler: () => ({
    dashboards: (store().sheet.dashboards ?? []).map((d) => ({ id: d.id, name: d.name, columns: d.columns, widgets: d.widgets.map((w) => w.kind) })),
  }),
});

register({
  name: "dashboard.data",
  title: "Read a dashboard",
  summary: "Every widget's data, as the dashboard shows it now",
  description:
    "Every widget of a dashboard, computed against the schedule as it stands — the same numbers the screen and the printed page draw — each with the notes that say what it could not show. ⚠ Carries `scope`: this schedule only.",
  kind: "read",
  params: z.object({ dashboardId: z.string() }),
  handler: ({ dashboardId }) => {
    const { sheet, derived } = store();
    const dashboard = (sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    return dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id));
  },
});

register({
  name: "dashboard.open",
  title: "Open a dashboard",
  summary: "Show a saved dashboard on screen",
  description: "Show a saved dashboard on screen. For its numbers, use dashboard.data.",
  kind: "read",
  params: z.object({ dashboardId: z.string() }),
  handler: ({ dashboardId }) => {
    const dashboard = (store().sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    useDashboardViewStore.getState().open(dashboardId);
    return { opened: "dashboard", name: dashboard.name };
  },
});

register({
  name: "dashboard.exportPdf",
  title: "Export dashboard as PDF…",
  summary: "Print a dashboard to a vector PDF, on as many pages as it needs",
  description:
    "Print a dashboard to an A3-landscape vector PDF (rows that do not fit carry on to the next page), drawn by the plotter from the SAME widget data the screen shows (dashboard.data). Charts are redrawn as vectors; a Gantt widget is plotted through its output template; a text widget's web-address image is fetched and embedded (PNG or JPEG, up to 5 MB), and when it cannot be, the widget's printed note says why. Returns the PDF base64-encoded.",
  kind: "read",
  params: z.object({ dashboardId: z.string() }),
  handler: async ({ dashboardId }) => {
    const { sheet, derived } = store();
    const dashboard = (sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    // ⚠ A text widget's web-address picture is FETCHED here and drawn as bytes: the PDF writer
    // embeds only a data URL and silently dropped the address. When it cannot be fetched, the
    // widget's printed note says why (`widgetImages.ts`). The screen's data is not touched.
    const [{ withPrintableImages }, { plot }, { dashboardPages }, { pagesToPdf }] = await Promise.all([
      import("../widgetImages"),
      import("../../output/plot"),
      import("../../output/dashboardPage"),
      import("../../output/pdf"),
    ]);
    const data = await withPrintableImages(dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id)));
    const gantt = new Map<string, PlottedPage>();
    for (const w of dashboard.widgets) {
      if (w.kind !== "gantt") continue;
      const ctx = await readyPlotContext(w.templateId ?? undefined);
      if ("error" in ctx) continue; // the page says "No Gantt could be plotted"
      const first = plot(ctx.input).pages[0];
      if (first) gantt.set(w.id, first);
    }
    const pages = dashboardPages({ data, family: SHIPPED_FAMILY, gantt, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return { template: dashboard.name, pages: pages.length, bytes: bytes.length, base64: btoa(binary) };
  },
});

register({
  name: "view.dashboard",
  title: "Dashboard",
  summary: "Show or hide a dashboard — the first one on this schedule, or the Dashboards panel if there is none",
  description:
    "Toggle the dashboard view (`Mod+5`): closes the open dashboard, otherwise opens the first one saved on this schedule — or, when there is none yet, the Dashboards panel to write one.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const view = useDashboardViewStore.getState();
    if (view.openId) {
      view.close();
      return { closed: "dashboard" };
    }
    const first = (store().sheet.dashboards ?? [])[0];
    if (first) {
      view.open(first.id);
      return { opened: "dashboard", name: first.name };
    }
    openPanel("dashboards");
    return { opened: "dashboards" };
  },
});

register({
  name: "dashboard.delete",
  title: "Delete a dashboard",
  summary: "Remove a saved dashboard",
  description: "Remove a saved dashboard. The schedule is untouched; one undo step brings it back.",
  kind: "mutate",
  params: z.object({ dashboardId: z.string() }),
  handler: ({ dashboardId }) => {
    const dashboard = (store().sheet.dashboards ?? []).find((d) => d.id === dashboardId);
    if (!dashboard) return { error: `No dashboard ${dashboardId} on this schedule.` };
    store().deleteDashboard(dashboardId);
    return { deleted: dashboardId, name: dashboard.name };
  },
});

// ---------------------------------------------------------------------------
// §12.10 — packs
// ---------------------------------------------------------------------------

/** What a pack snapshot holds: the finished pages, where each section starts, and the schedule it printed. */
interface PackContent {
  pages: PlottedPage[];
  sections: { number: string; title: string; kind: string; firstPage: number; pageCount: number }[];
  rows: PackRowState[];
  problems: string[];
}

async function pdfOf(pages: PlottedPage[]): Promise<{ pages: number; bytes: number; base64: string }> {
  const { pagesToPdf } = await import("../../output/pdf");
  const bytes = pagesToPdf(pages, { library: faceLibrary() });
  return { pages: pages.length, bytes: bytes.length, base64: bytesToBase64(bytes) };
}

/** The plotter as a pack drives it — `output.exportPdf`'s own path, with the rows and provenance a pack sets. */
const packPlot: PackDeps["plotPages"] = async (templateId, { sheet, snapshotName }) => {
  const ctx = await readyPlotContext(templateId ?? undefined);
  if ("error" in ctx) return { error: ctx.error ?? "The output template could not be readied." };
  const { plot } = await import("../../output/plot");
  return plot({ ...ctx.input, ...(sheet ? { sheet } : {}), snapshotName }).pages;
};

/**
 * §12.10 — produce a pack and FREEZE it (owner's ruling: the pages, not the data), as a §12.3
 * snapshot numbered with the pack's others. One click, and the snapshot is what reprints.
 */
async function takePackSnapshot(packId: string, name?: string): Promise<Record<string, unknown>> {
  const { sheet, derived } = store();
  const pack = (sheet.packs ?? []).find((p) => p.id === packId);
  if (!pack) return { error: `No pack ${packId} on this schedule.` };
  if (pack.parts.length === 0 && !pack.cover) return { error: `"${pack.name}" has nothing in it yet — add a part first.` };
  const dataDate = sheet.schedule.dataDate ?? null;
  const number = nextNumber(sheet.snapshots ?? [], pack.id);
  const snapshotName = name?.trim() || defaultName(pack.name, number, dataDate);
  await ensureFamilyLoaded(SHIPPED_FAMILY);
  const { producePack } = await import("../pack");
  const produced = await producePack(pack, snapshotName, { sheet, derived, plotPages: packPlot, family: SHIPPED_FAMILY, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined, pool: useResourcePoolStore.getState().pool });
  const content: PackContent = { pages: produced.assembled.pages, sections: produced.assembled.sections, rows: produced.rows, problems: produced.problems };
  const snapshot: Snapshot = SnapshotSchema.parse({
    id: newId("snapshot"),
    kind: "pack",
    sourceId: pack.id,
    sourceName: pack.name,
    number,
    name: snapshotName,
    dataDate,
    takenAt: new Date().toISOString(),
    content,
  });
  store().addSnapshot(snapshot);
  return { taken: snapshot.id, name: snapshot.name, number, dataDate, pages: content.pages.length, sections: content.sections, problems: content.problems };
}

register({
  name: "pack.save",
  title: "Save a report pack…",
  summary: "Create or replace a report pack: cover, contents and an ordered list of parts",
  description:
    "Create or replace a pack — an ordered set of outputs produced as ONE document. Branding: title, subtitle, organisation, logo (data URL), accent colour, and the page size of the pack's own pages (" +
    PACK_PAGE_SIZES.join(", ") +
    "); `cover` and `contents` switch those pages on. Parts, in order, each with optional `title` and `appendix` (appendices print last, lettered): narrative {text}, programme {templateId}, milestones {templateId}, milestoneMap {mapId — a milestone map printed as it looks; omit for the first}, lookahead {weeks}, report {reportId}, dashboard {dashboardId}, sCurve {unit}, quality, changes (the change register — what moved since this pack was last produced). A programme or milestone part plots at ITS template's page size. Saved with the schedule; one undo step.",
  kind: "mutate",
  params: z.object({
    id: z.string().optional().describe("Omit to create. Pass an existing pack's id to replace it whole."),
    name: z.string().min(1),
    title: z.string().optional(),
    subtitle: z.string().optional(),
    organisation: z.string().optional(),
    logo: z.string().nullable().optional(),
    accent: z.string().optional(),
    size: z.enum(PACK_PAGE_SIZES).optional(),
    cover: z.boolean().optional(),
    contents: z.boolean().optional(),
    parts: z.array(z.record(z.string(), z.unknown())).describe("Each needs `kind`; see the description. `id` is assigned when omitted."),
  }),
  handler: (p) => {
    const existing = p.id ? (store().sheet.packs ?? []).find((x) => x.id === p.id) : undefined;
    if (p.id && !existing) return { error: `No pack ${p.id} on this schedule.` };
    const { id: _id, parts, ...fields } = p;
    const defined = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const parsed = PackSchema.safeParse({
      ...(existing ?? {}),
      ...defined,
      id: existing?.id ?? newId("pack"),
      parts: parts.map((x: Record<string, unknown>) => ({ ...x, id: typeof x.id === "string" ? x.id : newId("packPart") })),
    });
    if (!parsed.success) {
      return { error: `That pack is not valid: ${parsed.error.issues.map((i) => `${i.path.join(".") || "pack"} — ${i.message}`).join("; ")}.` };
    }
    const unknown = packReferenceProblems(parsed.data);
    if (unknown.length) return { error: `That pack names things this schedule does not have: ${unknown.join("; ")}.` };
    store().savePack(parsed.data);
    return { saved: parsed.data.id, name: parsed.data.name, parts: parsed.data.parts.length, created: !existing };
  },
});

/** A part naming a report, dashboard or template that is not there — refused at save, not discovered at print. */
function packReferenceProblems(pack: Pack): string[] {
  const { sheet } = store();
  return pack.parts.flatMap((part, i) => {
    const at = `part ${i + 1} (${part.kind})`;
    // ⚠ An empty id is a part nobody finished filling in — said as that, not as "no report ".
    if (part.kind === "report" && !part.reportId) return [`${at}: choose which report it prints`];
    if (part.kind === "dashboard" && !part.dashboardId) return [`${at}: choose which dashboard it prints`];
    if (part.kind === "report" && !(sheet.reports ?? []).some((r) => r.id === part.reportId)) return [`${at}: no report ${part.reportId}`];
    if (part.kind === "dashboard" && !(sheet.dashboards ?? []).some((d) => d.id === part.dashboardId)) return [`${at}: no dashboard ${part.dashboardId}`];
    if ((part.kind === "programme" || part.kind === "milestones") && part.templateId && !plotTemplate(part.templateId)) return [`${at}: no output template ${part.templateId}`];
    if (part.kind === "milestoneMap" && part.mapId && !(sheet.milestoneMaps ?? []).some((m) => m.id === part.mapId)) return [`${at}: no milestone map ${part.mapId}`];
    return [];
  });
}

register({
  name: "pack.list",
  title: "Report packs…",
  summary: "The report packs saved on this schedule",
  description: "The packs saved on this schedule, with their parts in print order, and how many times each has been produced.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const { sheet } = store();
    return {
      packs: (sheet.packs ?? []).map((x) => ({
        id: x.id,
        name: x.name,
        parts: x.parts.map((part) => part.kind),
        produced: snapshotsOf(sheet.snapshots ?? [], x.id).length,
      })),
    };
  },
});

register({
  name: "pack.produce",
  title: "Produce a report pack",
  summary: "Produce a pack as one document and freeze it, so it reprints identically",
  description:
    "Produce a pack from the schedule as it is now — cover, contents, every part, with section and page numbers running across the whole document — and FREEZE the finished pages as a snapshot (\"<name> #N, data date D\"). Reprinting it later (snapshot.export, pack.exportZip) gives the same pages, whatever changes in the schedule, its templates or the app. Returns the snapshot and each section's first page.",
  kind: "mutate",
  params: z.object({ packId: z.string(), name: z.string().optional().describe("Omit for \"<name> #N, data date D\".") }),
  handler: ({ packId, name }) => takePackSnapshot(packId, name),
});

register({
  name: "pack.exportZip",
  title: "Export a report pack as one file per part…",
  summary: "A produced pack as a ZIP, one PDF per section",
  description:
    "One file per component: a produced pack (a pack snapshot) as a ZIP holding one PDF per section, in print order (01 Cover.pdf, 02 Contents.pdf, 03 1 Programme.pdf …), from the FROZEN pages — page numbers are the whole pack's. Returns the ZIP base64-encoded.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: async ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    if (s.kind !== "pack") return { error: `"${s.name}" is a ${s.kind} snapshot; only a produced pack exports one file per part.` };
    const c = s.content as PackContent;
    const [{ pagesToPdf }, { zipFiles }] = await Promise.all([
      import("../../output/pdf"),
      import("../../output/zip"),
    ]);
    const safe = (t: string) => t.replace(/[\\/:*?"<>|]+/g, "-").trim() || "Section";
    const files = c.sections.map((sec, i) => ({
      // The cover is filed as "Cover" — its title is the pack's, which says nothing about which file it is.
      name: `${String(i + 1).padStart(2, "0")} ${safe(sec.kind === "cover" ? "Cover" : sec.number ? `${sec.number} ${sec.title}` : sec.title)}.pdf`,
      data: pagesToPdf(c.pages.slice(sec.firstPage - 1, sec.firstPage - 1 + sec.pageCount), { library: faceLibrary() }),
    }));
    // ⚠ The zip's dates are the snapshot's, never now: the same pack zips to the same bytes.
    const zip = zipFiles(files, new Date(s.takenAt));
    return { name: s.name, files: files.map((f) => f.name), bytes: zip.length, base64: bytesToBase64(zip) };
  },
});

register({
  name: "pack.delete",
  title: "Delete a report pack",
  summary: "Remove a saved report pack — the packs it produced stay",
  description: "Remove a saved pack. Its produced packs (snapshots) are kept — they are the record of what was issued. One undo step brings it back.",
  kind: "mutate",
  params: z.object({ packId: z.string() }),
  handler: ({ packId }) => {
    const pack = (store().sheet.packs ?? []).find((x) => x.id === packId);
    if (!pack) return { error: `No pack ${packId} on this schedule.` };
    store().deletePack(packId);
    return { deleted: packId, name: pack.name };
  },
});

// ---------------------------------------------------------------------------
// §12.3 — snapshots
// ---------------------------------------------------------------------------

/**
 * ⛔ A snapshot stores the RESULT, never the query (see `model/snapshot.ts`): re-running a report
 * to show last month's snapshot would restate it against today's schedule. A dashboard snapshot
 * also keeps the Gantt pages it drew, so its PDF prints what was frozen, not today's plot.
 */
register({
  name: "snapshot.take",
  title: "Take a snapshot",
  summary: "Freeze a report, dashboard or report pack as a dated, named, unchangeable record",
  description:
    "Freeze a report or dashboard as a snapshot — dated (the schedule's data date), numbered per source (#1, #2 …), named (default: \"<name> #N, data date D\") and immutable. It keeps what the report or dashboard SHOWED; opening it later never recalculates. Snapshots feed dashboards' trend arrows and the S-curve's earned/actual history. A `pack` source PRODUCES the pack and freezes its finished pages (the same as pack.produce).",
  kind: "mutate",
  params: z.object({
    source: z.enum(SNAPSHOT_KINDS),
    id: z.string(),
    name: z.string().optional().describe("Omit for the default: \"<name> #N, data date D\"."),
  }),
  handler: async ({ source, id, name }) => {
    if (source === "pack") return takePackSnapshot(id, name);
    const { sheet, derived } = store();
    const dataDate = sheet.schedule.dataDate ?? null;
    let sourceName: string;
    let content: unknown;
    if (source === "report") {
      const report = (sheet.reports ?? []).find((r) => r.id === id);
      if (!report) return { error: `No report ${id} on this schedule.` };
      const result = runReport(sheet, report, makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet)));
      if (!result.ok) return { error: `"${report.name}" cannot run, so there is nothing to freeze: ${result.error}` };
      sourceName = report.name;
      content = { result };
    } else {
      const dashboard = (sheet.dashboards ?? []).find((d) => d.id === id);
      if (!dashboard) return { error: `No dashboard ${id} on this schedule.` };
      // ⚠⚠ DELIBERATE: a text widget's web-address picture is fetched NOW and frozen as a data URL,
      // so the snapshot holds the image BYTES (up to `MAX_WIDGET_IMAGE_BYTES`), not the address. A
      // frozen dashboard that printed whatever the address serves next month would not be frozen —
      // and its PDF, drawn from this data by `snapshot.export`, could not print an address at all.
      // When the fetch fails, the address and a note saying why are what is frozen instead.
      const [{ withPrintableImages }, { plot }] = await Promise.all([
        import("../widgetImages"),
        import("../../output/plot"),
      ]);
      const data = await withPrintableImages(dashboardData(dashboard, dashboardInputsFor(sheet, derived, dashboard.id)));
      // ⚠ The frozen Gantt's title block says WHICH snapshot it is (§12.11's provenance), not
      // "Live data" — the plotter prints whichever it is told.
      // ⚠ Numbered from the store AFTER the image fetch above, not from `sheet`: that await can take
      // seconds, and a second take in the meantime would otherwise be given the same "#N".
      const number = nextNumber(store().sheet.snapshots ?? [], id);
      const snapshotName = name?.trim() || defaultName(dashboard.name, number, dataDate);
      const gantt: Record<string, PlottedPage> = {};
      for (const w of dashboard.widgets) {
        if (w.kind !== "gantt") continue;
        const ctx = await readyPlotContext(w.templateId ?? undefined);
        if ("error" in ctx) continue;
        const first = plot({ ...ctx.input, snapshotName }).pages[0];
        if (first) gantt[w.id] = first;
      }
      sourceName = dashboard.name;
      content = { data, gantt };
    }
    const number = nextNumber(store().sheet.snapshots ?? [], id);
    const snapshot = SnapshotSchema.parse({
      id: newId("snapshot"),
      kind: source,
      sourceId: id,
      sourceName,
      number,
      name: name?.trim() || defaultName(sourceName, number, dataDate),
      dataDate,
      takenAt: new Date().toISOString(),
      content,
    });
    store().addSnapshot(snapshot);
    return { taken: snapshot.id, name: snapshot.name, number, dataDate };
  },
});

register({
  name: "snapshot.list",
  title: "Snapshots…",
  summary: "The snapshots on this schedule, newest first",
  description: "The snapshots on this schedule, optionally of one report or dashboard, newest first.",
  kind: "read",
  params: z.object({ sourceId: z.string().optional() }),
  handler: ({ sourceId }) => {
    const all = store().sheet.snapshots ?? [];
    const list = sourceId ? snapshotsOf(all, sourceId) : [...all].sort((a, b) => b.takenAt.localeCompare(a.takenAt));
    return { snapshots: list.map((s) => ({ id: s.id, kind: s.kind, source: s.sourceName, number: s.number, name: s.name, dataDate: s.dataDate, takenAt: s.takenAt })) };
  },
});

register({
  name: "snapshot.read",
  title: "Read a snapshot",
  summary: "What a snapshot froze — its rows or widgets, exactly as they were",
  description: "What a snapshot froze, exactly as it was: a report's result or a dashboard's widget data. Never recalculated.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    // ⚠ A pack's content is its PAGES — drawing ops by the thousand. What it froze is said by its
    // sections and problems; the pages come out through snapshot.export / pack.exportZip.
    if (s.kind === "pack") {
      const c = s.content as PackContent;
      return { name: s.name, kind: s.kind, dataDate: s.dataDate, takenAt: s.takenAt, pages: c.pages.length, sections: c.sections, problems: c.problems };
    }
    return { name: s.name, kind: s.kind, dataDate: s.dataDate, takenAt: s.takenAt, content: s.content };
  },
});

register({
  name: "snapshot.compare",
  title: "Compare snapshots",
  summary: "What changed between two snapshots of the same report or dashboard",
  description:
    "Compare two snapshots of the SAME report or dashboard, earlier then later: rows added, removed and changed (by column NAME) and summary changes for a report; each widget's changed numbers for a dashboard. Compares what was frozen, never today's schedule.",
  kind: "read",
  params: z.object({ earlierId: z.string(), laterId: z.string() }),
  handler: async ({ earlierId, laterId }) => {
    const all = store().sheet.snapshots ?? [];
    const a = all.find((x) => x.id === earlierId);
    const b = all.find((x) => x.id === laterId);
    if (!a || !b) return { error: "One of those snapshots is not on this schedule." };
    if (a.sourceId !== b.sourceId) return { error: `"${a.name}" and "${b.name}" are snapshots of different ${a.kind}s; only snapshots of the same one compare.` };
    const [earlier, later] = a.number <= b.number ? [a, b] : [b, a];
    if (a.kind === "pack") {
      // Two productions of one pack: what the schedule did between them — §12.10's change register.
      const { changeRegister } = await import("../pack");
      const changes = changeRegister((earlier.content as PackContent).rows, (later.content as PackContent).rows);
      return { kind: "pack", earlier: earlier.name, later: later.name, changes };
    }
    if (a.kind === "report") {
      const ea = (earlier.content as { result: Extract<ReportResult, { ok: true }> }).result;
      const lb = (later.content as { result: Extract<ReportResult, { ok: true }> }).result;
      return { kind: "report", earlier: earlier.name, later: later.name, ...compareReports(ea, lb) };
    }
    const ea = (earlier.content as { data: DashboardData }).data;
    const lb = (later.content as { data: DashboardData }).data;
    return { kind: "dashboard", earlier: earlier.name, later: later.name, ...compareDashboards(ea, lb) };
  },
});

register({
  name: "snapshot.open",
  title: "Open a snapshot",
  summary: "Show a frozen snapshot on screen",
  description: "Show a snapshot on screen, frozen — marked as a snapshot, with its date, and never recalculated.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    useSnapshotViewStore.getState().open(snapshotId);
    return { opened: "snapshot", name: s.name };
  },
});

register({
  name: "snapshot.export",
  title: "Export a snapshot…",
  summary: "Export a snapshot: a report as CSV, a dashboard as PDF",
  description:
    "Export a snapshot from what was FROZEN: a report snapshot as CSV (its rows as shown, then its summaries), a dashboard snapshot as a vector PDF drawn from its frozen widgets and Gantt pages.",
  kind: "read",
  params: z.object({ snapshotId: z.string() }),
  handler: async ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    if (s.kind === "pack") {
      // ⛔ The FROZEN pages, exactly as produced — reprinting last month's pack is this, not a re-run.
      return { template: s.name, ...(await pdfOf((s.content as PackContent).pages)) };
    }
    if (s.kind === "report") {
      return { name: s.name, csv: reportCsv((s.content as { result: Extract<ReportResult, { ok: true }> }).result) };
    }
    const content = s.content as { data: DashboardData; gantt?: Record<string, PlottedPage> };
    const [{ dashboardPages }, { pagesToPdf }] = await Promise.all([
      import("../../output/dashboardPage"),
      import("../../output/pdf"),
    ]);
    const pages = dashboardPages({
      data: { ...content.data, scope: `${content.data.scope} Snapshot: ${s.name}, taken ${s.takenAt.slice(0, 10)}.` },
      family: SHIPPED_FAMILY,
      gantt: new Map(Object.entries(content.gantt ?? {})),
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return { template: s.name, pages: pages.length, bytes: bytes.length, base64: btoa(binary) };
  },
});

register({
  name: "snapshot.delete",
  title: "Delete a snapshot",
  summary: "Remove a snapshot — its number is never reused",
  description: "Remove a snapshot. One undo step brings it back; its number is never reused, so #15 after a deleted #14 still says a month is missing.",
  kind: "mutate",
  params: z.object({ snapshotId: z.string() }),
  handler: ({ snapshotId }) => {
    const s = (store().sheet.snapshots ?? []).find((x) => x.id === snapshotId);
    if (!s) return { error: `No snapshot ${snapshotId} on this schedule.` };
    store().deleteSnapshot(snapshotId);
    return { deleted: snapshotId, name: s.name };
  },
});

register({
  name: "view.setDefault",
  title: "Set as the sheet default",
  summary: "Which view a sheet opens on, or none",
  description:
    "A sheet's default view. Pass null to clear it. Per-role defaults need roles, which are Phase 4.",
  kind: "mutate",
  params: z.object({ viewId: z.string().nullable() }),
  handler: ({ viewId }) => {
    store().setDefaultView(viewId);
    return { defaultViewId: store().sheet.defaultViewId };
  },
});
