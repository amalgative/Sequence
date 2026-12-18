import { NO_ARGS, register, store } from "./context";
import { rowLabel } from "../../model/rowLabel";
import { z } from "zod";
import { newId } from "../../model/ids";
import { openBoard, openCalendar, openMilestoneMap, openNetwork, toggleDetail } from "../../model/viewSurfaces";
import type { PlottedPage } from "../../output/draw";
import { bytesToBase64 } from "../../sync/publish";
import { MediaSchema, MilestoneMapSchema, MAP_LOGIC, MAP_PAGE_SIZES, MAP_PHASES, MAX_MEDIA_BYTES, UnderlaySchema, mediaSizeText, type MilestoneMap, type Underlay } from "../../model/milestoneMap";
import { BlobRefSchema, RowAttachmentSchema, attachmentsForRow, decodeDataUrlBytes, estimateDataUrlBytes, formatAttachmentBytes, validateAttachmentSize } from "../../model/attachment";
import { parseBlobOffloadCapability, shouldOffloadAttachment, uploadAttachmentBlob } from "../../sync/blobOffload";
import type { Fetcher } from "../../sync/serverAdmin";
import { useCollabStore } from "../../state/collabStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useSecretsStore } from "../../state/secretsStore";
import { createAnnotation } from "../../model/annotation";
import { useMilestoneMapViewStore } from "../../state/milestoneMapViewStore";
import { TimescalePairSchema, ViewSchema, type View } from "../../model/view";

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
    connectorRouting: z.enum(["straight", "elbow"]).optional(),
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
    const [{ layoutMap, newMap, resolveMap }, { faceMeasurer, SHIPPED_FAMILY }] = await Promise.all([
      import("../milestoneMap"),
      import("../../output/faceStore"),
    ]);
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
  const [{ layoutMap, newMap, resolveMap }, { ensureFamilyLoaded, faceMeasurer, SHIPPED_FAMILY }] = await Promise.all([
    import("../milestoneMap"),
    import("../../output/faceStore"),
  ]);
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
    const [{ pagesToPdf }, { faceLibrary }] = await Promise.all([
      import("../../output/pdf"),
      import("../../output/faceStore"),
    ]);
    const bytes = pagesToPdf([printed.page], { library: faceLibrary() });
    return { map: printed.name, pages: 1, bytes: bytes.length, base64: bytesToBase64(bytes) };
  },
});

register({
  name: "map.exportSvg",
  title: "Export milestone map as SVG…",
  summary: "Draw a milestone map as a vector SVG, pictures included",
  description: "Draw a milestone map as one SVG document (optionally with semantic named vector layers for illustration and page-layout editors), exactly as the panel and the PDF show it. Returns the document itself.",
  kind: "read",
  params: z.object({
    mapId: MAP_ID,
    layered: z.boolean().optional().describe("Emit named semantic <g> layers for vector and page-layout editors."),
  }),
  handler: async ({ mapId, layered }) => {
    const printed = await printedMap(mapId);
    if ("error" in printed) return printed;
    const { pagesToSvg } = await import("../../output/svg");
    return {
      map: printed.name,
      document: pagesToSvg([printed.page], layered ? { layered: true, title: printed.name } : undefined)[0],
    };
  },
});

register({
  name: "map.exportPptx",
  title: "Export milestone map as PPTX…",
  summary: "Export a milestone map as an editable slide deck (.pptx)",
  description: "Render a milestone map into an editable OOXML presentation slide deck (.pptx) with native shapes, lines, connectors, pictures, and text boxes, returned base64-encoded.",
  kind: "read",
  params: z.object({ mapId: MAP_ID }),
  handler: async ({ mapId }) => {
    const printed = await printedMap(mapId);
    if ("error" in printed) return printed;
    const { pagesToPptx } = await import("../../output/pptx");
    const bytes = pagesToPptx([printed.page], { title: printed.name });
    return { map: printed.name, pages: 1, bytes: bytes.length, base64: bytesToBase64(bytes) };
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

register({
  name: "media.updatePlacement",
  title: "Reposition or resize a picture on the Gantt",
  summary: "Adjust a row picture's Gantt position or size, or reset to its bar default",
  description: "Update a row picture's Gantt offset (ganttOffsetX, ganttOffsetY) or height (ganttHeight), or reset them back to default. One undo step.",
  kind: "mutate",
  params: z.object({
    mediaId: z.string().min(1),
    ganttOffsetX: z.number().optional(),
    ganttOffsetY: z.number().optional(),
    ganttHeight: z.number().positive().optional(),
    reset: z.boolean().optional(),
  }),
  handler: ({ mediaId, ganttOffsetX, ganttOffsetY, ganttHeight, reset }) => {
    const { sheet } = store();
    const existing = (sheet.media ?? []).find((m) => m.id === mediaId);
    if (!existing) return { error: `No picture ${mediaId} on this schedule.` };
    if (reset) {
      store().updateMediaPlacement(mediaId, { ganttOffsetX: null, ganttOffsetY: null, ganttHeight: null });
      return { updated: mediaId, reset: true, name: existing.name };
    }
    store().updateMediaPlacement(mediaId, {
      ...(ganttOffsetX !== undefined ? { ganttOffsetX } : {}),
      ...(ganttOffsetY !== undefined ? { ganttOffsetY } : {}),
      ...(ganttHeight !== undefined ? { ganttHeight } : {}),
    });
    return {
      updated: mediaId,
      name: existing.name,
      ganttOffsetX: ganttOffsetX ?? existing.ganttOffsetX ?? 0,
      ganttOffsetY: ganttOffsetY ?? existing.ganttOffsetY ?? 0,
      ganttHeight: ganttHeight ?? existing.ganttHeight ?? null,
    };
  },
});

let attachmentBlobFetcherForTests: Fetcher | null = null;
export function setAttachmentBlobFetcherForTests(fn: Fetcher | null): void {
  attachmentBlobFetcherForTests = fn;
}

register({
  name: "row.attachFile",
  title: "Attach file to a row…",
  summary: "Attach any file to a row (or the selected row), stored inline or by cloud ref",
  description:
    "Attach an arbitrary file (PDF, spreadsheet, drawing, spec, photo) to a row on this schedule. Supply either an inline dataUrl (up to 10 MB) or a blobRef returned by blob upload, or automatically offload when connected to a blobOffload-capable cloud server. One undo step.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    name: z.string().min(1),
    mime: z.string().optional(),
    bytes: z.number().int().nonnegative().optional(),
    dataUrl: z.string().optional(),
    blobRef: BlobRefSchema.optional(),
    caption: z.string().optional(),
    addedBy: z.string().optional(),
  }),
  handler: async ({ rowId, name, mime, bytes, dataUrl, blobRef, caption, addedBy }) => {
    const { sheet, selection } = store();
    const target = rowId ?? selection.rowId ?? undefined;
    if (!target) return { error: "Select a row first, or name one (rowId)." };
    if (!sheet.rows.some((r) => String(r.id) === target)) return { error: `No row ${target} on this schedule.` };
    if (!dataUrl && !blobRef) return { error: "Provide file data (dataUrl) or a cloud blobRef." };
    const actualBytes = bytes ?? (dataUrl ? estimateDataUrlBytes(dataUrl) : 0);

    let resolvedDataUrl = dataUrl;
    let resolvedBlobRef = blobRef;
    let offloaded = Boolean(blobRef && !dataUrl);
    let offloadFallback: string | undefined;

    if (resolvedDataUrl && !resolvedBlobRef) {
      const caps = useCollabStore.getState().serverInfo?.capabilities;
      const cfg = parseBlobOffloadCapability(caps);
      if (cfg && shouldOffloadAttachment(actualBytes, caps)) {
        const serverUrl = useSettingsStore.getState().settings.collab.serverUrl;
        const secrets = useSecretsStore.getState().apiKeys;
        const token = secrets["collab.sessionToken"] || secrets["collab.joinCode"] || "";
        const rawBytes = decodeDataUrlBytes(resolvedDataUrl);
        if (serverUrl && token && rawBytes) {
          const uploaded = await uploadAttachmentBlob({
            serverUrl,
            token,
            bytes: rawBytes,
            mime: mime || "application/octet-stream",
            filename: name.trim(),
            endpoint: cfg.endpoint,
            ...(attachmentBlobFetcherForTests ? { fetcher: attachmentBlobFetcherForTests } : {}),
          });
          if ("blobRef" in uploaded) {
            resolvedBlobRef = uploaded.blobRef;
            resolvedDataUrl = undefined;
            offloaded = true;
          } else {
            offloadFallback = uploaded.error;
          }
        }
      }
    }

    if (resolvedDataUrl) {
      const check = validateAttachmentSize(actualBytes);
      if ("error" in check) return check;
    }
    const attachment = RowAttachmentSchema.parse({
      id: newId("attachment"),
      rowId: target,
      name: name.trim(),
      mime: mime || "application/octet-stream",
      bytes: actualBytes,
      ...(resolvedDataUrl ? { dataUrl: resolvedDataUrl } : {}),
      ...(resolvedBlobRef ? { blobRef: resolvedBlobRef } : {}),
      caption: caption ?? "",
      addedAt: new Date().toISOString(),
      addedBy: addedBy ?? "",
    });
    store().attachRowFile(attachment);
    const row = rowLabel(sheet.rows, sheet.columns, target);
    return {
      attached: attachment.id,
      rowId: target,
      row,
      name: attachment.name,
      bytes: attachment.bytes,
      mime: attachment.mime,
      offloaded,
      ...(resolvedBlobRef ? { blobRef: resolvedBlobRef } : {}),
      ...(offloadFallback ? { offloadFallback } : {}),
      note: offloaded
        ? `Attached “${attachment.name}” (${formatAttachmentBytes(attachment.bytes)}) to ${row} (offloaded to cloud storage).`
        : `Attached “${attachment.name}” (${formatAttachmentBytes(attachment.bytes)}) to ${row}.`,
    };
  },
});

register({
  name: "row.listAttachments",
  title: "Row attachments…",
  summary: "List files attached to a row or across the schedule",
  description: "List attached files (for one row or the whole schedule) including name, MIME type, byte size, and blob reference if offloaded.",
  kind: "read",
  params: z.object({ rowId: z.string().optional() }),
  handler: ({ rowId }) => {
    const { sheet } = store();
    const all = rowId ? attachmentsForRow(sheet.attachments, rowId) : (sheet.attachments ?? []);
    return {
      attachments: all.map((a) => ({
        id: a.id,
        rowId: a.rowId,
        row: rowLabel(sheet.rows, sheet.columns, a.rowId),
        name: a.name,
        mime: a.mime,
        bytes: a.bytes,
        hasBlobRef: Boolean(a.blobRef),
        addedAt: a.addedAt,
      })),
      totalBytes: all.reduce((sum, a) => sum + a.bytes, 0),
    };
  },
});

register({
  name: "row.removeAttachment",
  title: "Remove row attachment",
  summary: "Remove an attached file from its row",
  description: "Remove an attached file from a row on this schedule. One undo step brings it back.",
  kind: "mutate",
  params: z.object({ attachmentId: z.string().min(1) }),
  handler: ({ attachmentId }) => {
    const { sheet } = store();
    const existing = (sheet.attachments ?? []).find((a) => a.id === attachmentId);
    if (!existing) return { error: `No attachment ${attachmentId} on this schedule.` };
    store().removeRowAttachment(attachmentId);
    return {
      removed: attachmentId,
      name: existing.name,
      rowId: existing.rowId,
      row: rowLabel(sheet.rows, sheet.columns, existing.rowId),
    };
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
  name: "view.network",
  title: "Network diagram",
  summary: "Show or hide the PDM / PERT network diagram — tasks arranged by dependency depth",
  description:
    "Toggle the PDM / PERT network diagram view showing tasks and milestones layered topologically left-to-right with predecessor links, float, and critical-path emphasis.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const result = openNetwork();
    return result ? { [result]: "network" } : { error: "The workspace is not ready yet." };
  },
});

register({
  name: "view.detail",
  title: "Toggle Row Detail panel",
  summary: "Show or hide the Row Detail inspector panel across any view",
  description: "Toggle the dock's Row Detail panel open or closed in Schedule, Board, Calendar, and Network views.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const result = toggleDetail();
    return result ? { [result]: "detail" } : { error: "The workspace is not ready yet." };
  },
});

register({
  name: "view.save",
  title: "Save this view…",
  summary: "Save the current way of looking at the sheet as a named view",
  description:
    "Save the current way of looking at the sheet as a named view \u2014 filter, search, sort, flatten, grouping, frozen count, link mode, timescale, bar labels, row height, split ratio, the Gantt's underlays, the visible COLUMN SELECTION, the Board's lanes and swimlanes and the Calendar's person filter. Views are objects saved WITH the sheet, not per-user layouts \u2014 the deliberate break from the established desktop schedulers. \u26a0 `shared` records intent only: permission is server-side per reader and there is no server until Phase 4.",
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
  name: "view.update",
  title: "Update saved view from current",
  summary: "Overwrite an existing saved view with the current filter, sort, zoom, columns, and board/calendar settings",
  description: "Update an existing saved view in place using the current view state (including zoomPxPerDay) while keeping its name, description, owner, and default status.",
  kind: "mutate",
  params: z.object({ viewId: z.string().min(1) }),
  handler: ({ viewId }) => {
    const existing = store().sheet.views.find((v) => v.id === viewId);
    if (!existing) return { error: `No view "${viewId}"` };
    store().updateView(viewId);
    return { updated: viewId, name: existing.name };
  },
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
  name: "view.rename",
  title: "Rename a saved view",
  summary: "Rename an existing saved view on this sheet",
  description: "Rename a saved view on this sheet without changing its filter, sort, grouping, or layout.",
  kind: "mutate",
  params: z.object({ viewId: z.string().min(1), name: z.string().min(1) }),
  handler: ({ viewId, name }) => {
    const ok = store().renameView(viewId, name);
    return ok ? { renamed: viewId, name: name.trim() } : { error: `No view "${viewId}"` };
  },
});

register({
  name: "view.exportJson",
  title: "Export saved views JSON",
  summary: "Serialize one or all saved views on this sheet as JSON for sharing across sheets",
  description:
    "Export saved views (or a single view when viewId is supplied) from this sheet as portable JSON definitions.",
  kind: "read",
  params: z.object({ viewId: z.string().optional() }),
  handler: ({ viewId }) => {
    const { sheet } = store();
    const list = viewId ? sheet.views.filter((v) => v.id === viewId) : sheet.views;
    if (viewId && list.length === 0) return { error: `No view "${viewId}"` };
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-views.json`,
      json: JSON.stringify({ version: 1, views: list }, null, 2),
      count: list.length,
    };
  },
});

register({
  name: "view.importJson",
  title: "Import saved views JSON",
  summary: "Validate and import saved view definitions from JSON onto this sheet",
  description:
    "Parse a JSON view export ({ views: [...] }, an array of views, or a single view object) and add valid saved views to this sheet with fresh ids.",
  kind: "mutate",
  params: z.object({ json: z.string().min(1) }),
  handler: ({ json }) => {
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(json);
    } catch (e) {
      return { error: `Invalid view JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
    const items = Array.isArray(parsedRaw)
      ? parsedRaw
      : typeof parsedRaw === "object" && parsedRaw !== null && Array.isArray((parsedRaw as { views?: unknown }).views)
        ? (parsedRaw as { views: unknown[] }).views
        : [parsedRaw];
    const sheetId = store().sheet.id;
    const valid: View[] = [];
    let skipped = 0;
    for (const item of items) {
      if (typeof item !== "object" || item === null) {
        skipped++;
        continue;
      }
      const res = ViewSchema.safeParse({
        ...(item as Record<string, unknown>),
        id: newId("view"),
        sheetId,
      });
      if (res.success) valid.push(res.data);
      else skipped++;
    }
    const imported = store().importViews(valid);
    return { imported, skipped };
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
