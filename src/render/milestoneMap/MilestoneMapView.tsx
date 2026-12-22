/**
 * The Milestone Map — `spec.md` §6.5, with §6.6's media and underlays. A dock panel like Board and
 * Calendar (`view.milestoneMap`, `Mod+6`), beside the schedule rather than replacing it.
 *
 * ⚠⚠ **It draws the PRINTED PAGE.** `output/milestoneMap.ts` lays the map out as the plotter's
 * display list and this panel shows that list as inline SVG, scaled to fit — so the panel and the
 * PDF are one layout, not two kept in step (§12.11's WYSIWYG). SVG rather than a canvas because a
 * map is tens of markers, not a 4,000-row Gantt (A7's canvas argument is about thousands of bars),
 * and because a marker then IS an element a click lands on (`data-from`, `output/draw.ts`).
 *
 * ⛔ **A drag moves a marker UP OR DOWN, never in time** — the date is the schedule's (§6.5). The
 * pointer's x is never read: `fractionAt` takes a y and nothing else, and `map.placeMarker` refuses
 * any other field. Changing WHEN a milestone falls is the Gantt's and the grid's job, under the
 * engine; here it is only where on the page it sits.
 *
 * ⚠ Every edit is a conductor action (invariant 9), so a map an agent builds and one a person drags
 * are the same map.
 */

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useMilestoneMapViewStore } from "../../state/milestoneMapViewStore";
import { conductor } from "../../conductor/actions";
import { resolveMap, newMap } from "../../conductor/milestoneMap";
import { fractionAt, milestoneMapPage, snapMarkerFraction } from "../../output/milestoneMap";
import { opToSvg } from "../../output/svg";
import { SHIPPED_FAMILY, faceMeasurer } from "../../output/faceStore";
import type { DrawOp } from "../../output/draw";
import { MAP_LOGIC, MAP_PAGE_SIZES, MAP_PHASES, mediaForRow, type MapLogic, type MapPageSize, type MapPhases } from "../../model/milestoneMap";
import { Select } from "../../common/Select";
import { specRef } from "../../specRef";
import { PICTURE_ACCEPT, usePictureChooser } from "./usePictureChooser";
import { activeUnderlay, underlayLabels } from "../../model/underlay";
import { useT } from "../../i18n";
import {
  RibbonIcon,
  onRibbonTabListKeyDown,
  readRibbonCollapsed,
  readRibbonTab,
  writeRibbonState,
  type RibbonIconName,
} from "../RibbonIcon";

type MapRibbonTab = "map" | "markers" | "view" | "export";
const MAP_RIBBON_TABS: readonly MapRibbonTab[] = ["map", "markers", "view", "export"];
const MAP_RIBBON_TAB_KEY = "amalgative.sequence.mapRibbonTab";
const MAP_RIBBON_COLLAPSED_KEY = "amalgative.sequence.mapRibbonCollapsed";

type Note = { text: string; error?: boolean } | null;

/**
 * ⚠ ONE LINE, never wrapping, and the status line is always there. Found by driving: the page is
 * fitted to the pane, so any toolbar that wrapped or appeared resized the page under the pointer —
 * a marker seemed to slide sideways when grabbed, the one thing §6.5 says a drag never does. Fixed
 * heights above the page are what keep its scale still. A crowded toolbar scrolls sideways instead.
 */
const bar: React.CSSProperties = { display: "flex", flexWrap: "nowrap", whiteSpace: "nowrap", overflowX: "auto", overflowY: "hidden", alignItems: "center", gap: 6, padding: "4px 8px", borderBottom: "1px solid var(--border)", fontSize: 11, flex: "0 0 auto", height: 36, boxSizing: "border-box" };
const field: React.CSSProperties = { background: "var(--bg-input, transparent)", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text)", font: "inherit", fontSize: 11, padding: "2px 6px" };

/** A dispatch whose refusal comes back as a note rather than a thrown error. */
async function run(name: string, params: Record<string, unknown>, setNote: (n: Note) => void): Promise<Record<string, unknown> | null> {
  const r = await conductor.dispatch(name, params);
  const res = (r.ok ? r.result : { error: r.error }) as Record<string, unknown> | null;
  if (res && typeof res.error === "string") {
    setNote({ text: res.error, error: true });
    return null;
  }
  return res ?? {};
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Where an export is written — a chooser on the desktop, a download on the web.
 * ⚠ INJECTED by `App` rather than imported: `render/` may not reach `platform/`
 * (`architecture.test.ts`), and the save path is `platform/exportFile.ts`'s, shared by every export.
 */
export type SaveExport = (kind: "pdf" | "svg" | "pptx" | "png", defaultName: string, data: Uint8Array | string, mime: string) => Promise<string | null>;

export function MilestoneMapView({ save }: { save: SaveExport }) {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  const select = useSheetStore((s) => s.select);
  const openMapId = useMilestoneMapViewStore((s) => s.openMapId);
  const showMap = useMilestoneMapViewStore((s) => s.showMap);
  const openMedia = useMilestoneMapViewStore((s) => s.openMedia);
  /**
   * §6.5's presentation mode — the page alone, for a room or a slide. A view state, never saved.
   * ⚠ Entered and left through `map.present` (invariant 9), the same door the palette and an agent use.
   */
  const presenting = useMilestoneMapViewStore((s) => s.presenting);
  /** Whether "Done presenting" shows: only with the pointer over the map or the control focused. */
  const [revealExit, setRevealExit] = useState(false);
  const [mapTab, setMapTabState] = useState<MapRibbonTab>(() =>
    readRibbonTab(MAP_RIBBON_TAB_KEY, MAP_RIBBON_TABS, "map"),
  );
  const [ribbonCollapsed, setRibbonCollapsedState] = useState<boolean>(() =>
    readRibbonCollapsed(MAP_RIBBON_COLLAPSED_KEY),
  );
  const setMapTab = (next: MapRibbonTab) => {
    setMapTabState(next);
    writeRibbonState(MAP_RIBBON_TAB_KEY, next);
  };
  const setRibbonCollapsed = (next: boolean | ((prev: boolean) => boolean)) => {
    setRibbonCollapsedState((prev) => {
      const val = typeof next === "function" ? next(prev) : next;
      writeRibbonState(MAP_RIBBON_COLLAPSED_KEY, val ? "1" : "0");
      return val;
    });
  };

  const savedMap = resolveMap(sheet, undefined, openMapId);
  // ⚠ A sheet with no map yet still SHOWS one — every default, unsaved — so opening the view is
  //   never a blank panel. The first edit saves it (`map.*` creates a map when none exists).
  const draft = useMemo(() => newMap(), []);
  const map = savedMap ?? draft;
  const mapParam = savedMap ? { mapId: savedMap.id } : {};

  const [drag, setDrag] = useState<{ rowId: string; startY: number; grab: number; y: number; moved: boolean } | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapLineY, setSnapLineY] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [search, setSearch] = useState("");
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [noteText, setNoteText] = useState("");
  const [newName, setNewName] = useState("");
  /** Which underlay the sliders and Remove act on — `activeUnderlay` falls back to the newest. */
  const [underlayId, setUnderlayId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const attachRef = useRef<HTMLInputElement>(null);
  const underlayRef = useRef<HTMLInputElement>(null);

  const chooser = usePictureChooser((text, error) => setNote({ text, error }));
  const measure = faceMeasurer(SHIPPED_FAMILY) ?? undefined;
  const layout = useMemo(
    () =>
      milestoneMapPage({
        sheet,
        derived,
        map,
        family: SHIPPED_FAMILY,
        measure,
        // ⚠ The selection highlight is editor chrome, so a presenting map does not draw it.
        selectedRowId: presenting ? undefined : selection.rowId,
        preview: drag?.moved ? { rowId: drag.rowId, y: drag.y } : undefined,
      }),
    [sheet, derived, map, measure, selection.rowId, drag, presenting],
  );
  const selected = layout.markers.find((m) => m.rowId === selection.rowId) ?? null;

  /** Client → page coordinates, through the SVG's own transform — the scale-to-fit is undone here. */
  const pageY = (clientX: number, clientY: number): number | null => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    return new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse()).y;
  };

  const place = (rowId: string, y: number) => void run("map.placeMarker", { ...mapParam, rowId, y }, setNote);

  const onPointerDown = (e: React.PointerEvent) => {
    const from = (e.target as Element).closest("[data-from]")?.getAttribute("data-from") ?? "";
    const [kind, id] = [from.slice(0, from.indexOf(":")), from.slice(from.indexOf(":") + 1)];
    if (kind === "media") {
      openMedia(id);
      return;
    }
    // ⛔ Presenting is for looking at: a marker is not grabbed, so nothing moves in front of a room.
    if (kind !== "marker" || presenting) return;
    const m = layout.markers.find((x) => x.rowId === id);
    const y = pageY(e.clientX, e.clientY);
    if (!m || y === null) return;
    select(id as never, selection.columnId);
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    setDrag({ rowId: id, startY: y, grab: y - m.y, y: m.fraction, moved: false });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const y = pageY(e.clientX, e.clientY);
    if (y === null) return;
    // ⛔ Only y. The pointer's x is not read — see the header.
    const moved = drag.moved || Math.abs(y - drag.startY) > 3;
    const rawFrac = fractionAt(layout.lanes, y - drag.grab);
    const peers = layout.markers.filter((m) => m.rowId !== drag.rowId).map((m) => m.fraction);
    const snapped = snapEnabled && !e.altKey ? snapMarkerFraction(rawFrac, peers) : { y: rawFrac, snappedTo: null };
    setDrag({ ...drag, moved, y: snapped.y });
    setSnapLineY(moved && snapped.snappedTo !== null ? layout.lanes.y + snapped.snappedTo * layout.lanes.h : null);
  };
  const onPointerUp = () => {
    if (!drag) return;
    if (drag.moved) place(drag.rowId, Math.round(drag.y * 1000) / 1000);
    setDrag(null);
    setSnapLineY(null);
  };

  // Escape abandons a drag and leaves no trace — `App`'s Esc ladder defers to `data-dragging`.
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrag(null);
        setSnapLineY(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drag]);

  /** Invariant 9's other half: a drag has a keyboard twin. ↑/↓ nudge the selected marker. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!selected || presenting) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const step = e.shiftKey ? 0.1 : 0.02;
      place(selected.rowId, Math.round(Math.max(0, Math.min(1, selected.fraction + (e.key === "ArrowUp" ? -step : step))) * 1000) / 1000);
    } else if (e.key === "Enter") {
      const first = mediaForRow(sheet.media, selected.rowId)[0];
      if (first) openMedia(first.id);
    }
  };

  const attach = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !selected) return;
    const target = selected;
    const pic = await chooser.choose(file);
    if (!pic) return;
    setNote({ text: `Attaching ${pic.name}…` });
    const r = await run("media.attach", { rowId: target.rowId, src: pic.src, name: pic.name, ...(pic.page ? { page: pic.page } : {}) }, setNote);
    if (r) setNote({ text: String(r.note ?? `Attached ${pic.name} to ${target.name}.`) });
  };

  const addUnderlay = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const pic = await chooser.choose(file);
    if (!pic) return;
    setNote({ text: `Placing ${pic.name}…` });
    const r = await run("map.setUnderlay", { ...mapParam, src: pic.src, name: pic.name, ...(pic.page ? { page: pic.page } : {}) }, setNote);
    if (r) {
      // The one just placed is the one the controls now hold — the person is about to adjust it.
      if (typeof r.underlay === "string") setUnderlayId(r.underlay);
      setNote({ text: String(r.note ?? `Placed ${pic.name} behind the markers.`) });
    }
  };

  const exportAs = async (kind: "pdf" | "svg" | "layeredSvg" | "pptx" | "png") => {
    const action =
      kind === "pdf"
        ? "map.exportPdf"
        : kind === "svg" || kind === "layeredSvg"
          ? "map.exportSvg"
          : kind === "pptx"
            ? "map.exportPptx"
            : "map.exportPng";
    const params = kind === "layeredSvg" ? { ...mapParam, layered: true } : mapParam;
    const r = await run(action, params, setNote);
    if (!r) return;
    const stem = map.name.replace(/[^\w-]+/g, "_") || "milestone-map";
    const data =
      kind === "pdf" || kind === "pptx"
        ? fromBase64(String(r.base64))
        : kind === "svg" || kind === "layeredSvg"
          ? String(r.document)
          : fromBase64(String(r.dataUrl).split(",")[1] ?? "");
    const mime =
      kind === "pdf"
        ? "application/pdf"
        : kind === "pptx"
          ? "application/vnd.openxmlformats-officedocument.presentationml.presentation"
          : kind === "svg" || kind === "layeredSvg"
            ? "image/svg+xml"
            : "image/png";
    const ext = kind === "layeredSvg" ? "svg" : kind;
    const filename = kind === "layeredSvg" ? `${stem}_layered.svg` : `${stem}.${ext}`;
    try {
      const written = await save(ext, filename, data, mime);
      setNote(written ? { text: `Exported to ${written}` } : { text: "Export cancelled." });
    } catch (err) {
      setNote({ text: `Could not write the file: ${err instanceof Error ? err.message : String(err)}`, error: true });
    }
  };

  /**
   * Paint order is array order, and images keep their identity across renders: a run of ordinary
   * ops is one `<g>` of `svg.ts`'s own markup, and each image is its own element — so a 10 MB
   * underlay is not re-parsed out of an HTML string on every pointer move of a drag.
   */
  const pieces = useMemo(() => {
    const out: ({ kind: "run"; html: string } | { kind: "image"; op: Extract<DrawOp, { op: "image" }> })[] = [];
    let run: string[] = [];
    for (const op of layout.page.ops) {
      if (op.op === "image") {
        if (run.length) out.push({ kind: "run", html: run.join("") });
        run = [];
        out.push({ kind: "image", op });
      } else run.push(opToSvg(op));
    }
    if (run.length) out.push({ kind: "run", html: run.join("") });
    return out;
  }, [layout]);

  if (!sheet.scheduleEnabled) {
    return (
      <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6 }}>
        A milestone map places a schedule's milestones by date{specRef("§6.5")}, and this sheet is not scheduled yet.
      </div>
    );
  }

  const maps = sheet.milestoneMaps ?? [];
  const others = layout.markers.filter((m) => m.rowId !== selected?.rowId);
  const hidden = map.hidden.filter((id) => sheet.rows.some((r) => String(r.id) === id));
  const u = activeUnderlay(map.underlays, underlayId);

  return (
    <div
      data-milestone-map
      data-presenting={presenting ? "true" : "false"}
      onPointerEnter={() => setRevealExit(true)}
      onPointerLeave={() => setRevealExit(false)}
      style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, position: "relative" }}
    >
      {chooser.dialog}
      {/*
        ⚠ PRESENTING collapses every row above the page — controls, instruction line, underlay row and
        status line — and the page, `flex: 1`, takes their height (§6.5). The rows are not rendered at
        all rather than hidden, so their fields' placeholder text is not on screen either.
      */}
      {!presenting && (
      <>
      {(() => {
        const markerFilterCount = (search.trim() ? 1 : 0) + (criticalOnly ? 1 : 0);
        const mapTabsMeta: readonly [MapRibbonTab, string, RibbonIconName, number][] = [
          ["map", tr("Map"), "milestone", 0],
          ["markers", tr("Markers"), "filter", markerFilterCount],
          ["view", tr("View"), "fit", 0],
          ["export", tr("Export"), "export", 0],
        ];
        return (
          <div data-map-controls data-board-ribbon="true" data-ribbon-open={!ribbonCollapsed ? "true" : "false"}>
            <input ref={underlayRef} type="file" accept={PICTURE_ACCEPT} hidden aria-label="Choose an underlay picture" onChange={(e) => void addUnderlay(e)} />
            <div data-ribbon-tabs="true">
              <div data-ribbon-strip-item="true">
                {maps.length > 1 ? (
                  <Select ariaLabel="Milestone map" value={map.id} options={maps.map((m) => ({ value: m.id, label: m.name }))} onChange={(v) => showMap(v)} />
                ) : (
                  <strong style={{ fontSize: 12, padding: "0 2px", whiteSpace: "nowrap" }}>{map.name}</strong>
                )}
              </div>
              <div
                role="tablist"
                aria-label={tr("Milestone map ribbon")}
                data-ribbon-tablist="true"
                onKeyDown={(e) =>
                  onRibbonTabListKeyDown(e, MAP_RIBBON_TABS, mapTab, (next) => {
                    setMapTab(next);
                    setRibbonCollapsed(false);
                  })
                }
              >
                {mapTabsMeta.map(([id, label, icon, badge]) => {
                  const isOpen = !ribbonCollapsed && mapTab === id;
                  const isRemembered = ribbonCollapsed && mapTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      data-ribbon-tab={id}
                      data-ribbon-remembered={isRemembered ? "true" : undefined}
                      aria-selected={isOpen}
                      onClick={() => {
                        if (isOpen) {
                          setRibbonCollapsed(true);
                        } else {
                          setMapTab(id);
                          setRibbonCollapsed(false);
                        }
                      }}
                    >
                      <RibbonIcon name={icon} />
                      <span>{label}</span>
                      {badge > 0 && <span data-ribbon-badge="true">{badge}</span>}
                      {isOpen && <span data-ribbon-tab-flag="true" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
              <span style={{ flex: 1 }} />
              <div data-ribbon-strip-item="true">
                <button
                  type="button"
                  data-ribbon-btn="primary"
                  title="Show the map without these controls. Esc brings them back."
                  onClick={() => void conductor.dispatch("map.present", { on: true })}
                >
                  <RibbonIcon name="present" />
                  <span>Present</span>
                </button>
                <button
                  type="button"
                  data-ribbon-collapse
                  aria-expanded={!ribbonCollapsed}
                  title={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
                  aria-label={ribbonCollapsed ? tr("Expand ribbon") : tr("Collapse ribbon")}
                  onClick={() => setRibbonCollapsed((v) => !v)}
                >
                  <RibbonIcon name={ribbonCollapsed ? "chevronDown" : "chevronUp"} size={12} />
                </button>
              </div>
            </div>

            {!ribbonCollapsed && (
              <div
                key={mapTab}
                data-ribbon-tray="true"
                role="tabpanel"
                aria-label={tr(mapTab === "map" ? "Map" : mapTab === "markers" ? "Markers" : mapTab === "view" ? "View" : "Export")}
              >
                {mapTab === "map" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <input
                          aria-label="New map name"
                          placeholder="New map name"
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          style={{ ...field, width: 112, height: 24, background: "var(--bg-app)" }}
                        />
                        <button
                          type="button"
                          data-ribbon-btn=""
                          disabled={!newName.trim()}
                          onClick={async () => {
                            const r = await run("map.save", { name: newName.trim() }, setNote);
                            if (r?.saved) {
                              showMap(String(r.saved));
                              setNewName("");
                            }
                          }}
                        >
                          <RibbonIcon name="plus" size={12} />
                          <span>New map</span>
                        </button>
                        {!savedMap && (
                          <span title="Not saved yet — first change saves it" style={{ color: "var(--text-dim)", fontSize: 10, whiteSpace: "nowrap" }}>(unsaved)</span>
                        )}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Map")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <Select ariaLabel="Page size" value={map.size} options={MAP_PAGE_SIZES.map((s) => ({ value: s, label: s }))} onChange={(v: MapPageSize) => void run("map.save", { ...(savedMap ? { id: map.id } : {}), name: map.name, size: v }, setNote)} />
                        <Select ariaLabel="Phases" value={map.phases} options={MAP_PHASES.map((p) => ({ value: p, label: { top: "Top-level phases", all: "Every phase", none: "No phases" }[p] }))} onChange={(v: MapPhases) => void run("map.save", { ...(savedMap ? { id: map.id } : {}), name: map.name, phases: v }, setNote)} />
                        <Select ariaLabel="Logic" value={map.logic} options={MAP_LOGIC.map((p) => ({ value: p, label: { none: "No logic lines", direct: "Direct links", all: "Links, incl. through hidden rows" }[p] }))} onChange={(v: MapLogic) => void run("map.save", { ...(savedMap ? { id: map.id } : {}), name: map.name, logic: v }, setNote)} />
                        <Select
                          ariaLabel="Connector routing"
                          value={map.connectorRouting ?? "straight"}
                          options={[
                            { value: "straight", label: "Lines: Straight" },
                            { value: "elbow", label: "Lines: Elbow" },
                          ]}
                          onChange={(v: "straight" | "elbow") =>
                            void run("map.save", { ...(savedMap ? { id: map.id } : {}), name: map.name, connectorRouting: v }, setNote)
                          }
                        />
                      </div>
                      <div data-ribbon-group-label="true">{tr("Page & Logic")}</div>
                    </div>
                  </>
                )}

                {mapTab === "markers" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <div data-ribbon-search="true">
                          <RibbonIcon name="search" size={12} />
                          <input
                            type="search"
                            data-map-search
                            aria-label={tr("Search milestones")}
                            placeholder={tr("Search milestones…")}
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            style={{ width: 140 }}
                          />
                        </div>
                        <button
                          type="button"
                          data-ribbon-btn="pill"
                          data-map-critical-only
                          aria-pressed={criticalOnly}
                          onClick={() => setCriticalOnly((v) => !v)}
                        >
                          {tr("Critical only")}
                        </button>
                        {(search.trim() || criticalOnly) && (
                          <span data-map-match-count style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                            {layout.markers.filter((m) => (!criticalOnly || m.critical) && (!search.trim() || m.name.toLowerCase().includes(search.trim().toLowerCase()))).length} / {layout.markers.length}
                          </span>
                        )}
                      </div>
                      <div data-ribbon-group-label="true">{tr("Filter")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-map-distribute
                          disabled={layout.markers.length === 0}
                          title={tr("Evenly space visible milestone pins vertically")}
                          onClick={() => {
                            const q = search.trim().toLowerCase();
                            const visible = [...layout.markers]
                              .filter((m) => (!criticalOnly || m.critical) && (!q || m.name.toLowerCase().includes(q)))
                              .sort((a, b) => a.fraction - b.fraction);
                            if (visible.length === 0) return;
                            const markers = { ...map.markers };
                            visible.forEach((m, i) => {
                              const existing = markers[m.rowId];
                              const y = visible.length === 1 ? 0.5 : Math.round((0.12 + (i / (visible.length - 1)) * 0.76) * 1000) / 1000;
                              markers[m.rowId] = existing ? { ...existing, y } : { y };
                            });
                            useSheetStore.getState().saveMilestoneMap({ ...map, markers });
                          }}
                        >
                          <RibbonIcon name="distribute" />
                          <span>{tr("Distribute")}</span>
                        </button>
                        <div data-map-milestone-jump>
                          <Select
                            ariaLabel={tr("Jump to milestone")}
                            value=""
                            options={[
                              { value: "", label: tr("Jump to…") },
                              ...layout.markers
                                .filter((m) => (!criticalOnly || m.critical) && (!search.trim() || m.name.toLowerCase().includes(search.trim().toLowerCase())))
                                .map((m) => ({ value: m.rowId, label: m.name })),
                            ]}
                            onChange={(rowId) => {
                              if (rowId) select(rowId as never, selection.columnId);
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-map-snap-toggle
                          aria-pressed={snapEnabled}
                          onClick={() => setSnapEnabled((s) => !s)}
                          title="Snap dragged markers horizontally in alignment with peer markers (hold Alt to bypass)"
                        >
                          <RibbonIcon name="snap" />
                          <span>Snap</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Arrange")}</div>
                    </div>
                  </>
                )}

                {mapTab === "view" && (
                  <>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <button
                          type="button"
                          data-ribbon-btn="icon"
                          data-map-zoom-out
                          aria-label={tr("Zoom out")}
                          onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                          title="Zoom out milestone map"
                        >
                          <RibbonIcon name="zoomOut" />
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-map-zoom-reset
                          onClick={() => setZoom(1)}
                          title="Fit milestone map to pane"
                        >
                          {Math.round(zoom * 100)}%
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn=""
                          data-map-zoom-fit
                          onClick={() => setZoom(1)}
                          title={tr("Fit milestone map to pane")}
                        >
                          <RibbonIcon name="fit" />
                          <span>{tr("Fit")}</span>
                        </button>
                        <button
                          type="button"
                          data-ribbon-btn="icon"
                          data-map-zoom-in
                          aria-label={tr("Zoom in")}
                          onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.25) * 100) / 100))}
                          title="Zoom in milestone map"
                        >
                          <RibbonIcon name="zoomIn" />
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Zoom")}</div>
                    </div>
                    <div data-ribbon-group="true">
                      <div data-ribbon-group-controls="true">
                        <label style={{ display: "inline-flex", gap: 4, alignItems: "center", fontSize: 11 }}>
                          <input type="checkbox" checked={map.showMedia} onChange={(e) => void run("map.save", { ...(savedMap ? { id: map.id } : {}), name: map.name, showMedia: e.target.checked }, setNote)} />
                          <span>Media</span>
                        </label>
                        {/* ⚠ It ADDS — said on the button once there is one to add beside (`activeUnderlay`). */}
                        <button type="button" data-ribbon-btn="" onClick={() => underlayRef.current?.click()}>
                          <RibbonIcon name="image" />
                          <span>{map.underlays.length ? "Add underlay…" : "Underlay…"}</span>
                        </button>
                      </div>
                      <div data-ribbon-group-label="true">{tr("Media & Underlay")}</div>
                    </div>
                  </>
                )}

                {mapTab === "export" && (
                  <div data-ribbon-group="true">
                    <div data-ribbon-group-controls="true">
                      <button type="button" data-ribbon-btn="" onClick={() => void exportAs("pdf")}>
                        <RibbonIcon name="pdf" />
                        <span>Export PDF…</span>
                      </button>
                      <button type="button" data-ribbon-btn="" data-map-export-pptx onClick={() => void exportAs("pptx")} title="Editable presentation slide deck (.pptx)">
                        <RibbonIcon name="present" />
                        <span>PPTX…</span>
                      </button>
                      <button type="button" data-ribbon-btn="" onClick={() => void exportAs("svg")}>
                        <RibbonIcon name="file" />
                        <span>SVG…</span>
                      </button>
                      <button type="button" data-ribbon-btn="" onClick={() => void exportAs("layeredSvg")} title="SVG grouped into semantic vector layers for illustration and page-layout tools">
                        <RibbonIcon name="layers" />
                        <span>Layered SVG…</span>
                      </button>
                      <button type="button" data-ribbon-btn="" onClick={() => void exportAs("png")}>
                        <RibbonIcon name="image" />
                        <span>PNG…</span>
                      </button>
                    </div>
                    <div data-ribbon-group-label="true">{tr("Deliverables")}</div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/*
        ⚠ ALWAYS present, holding a hint when nothing is selected. Found by driving: a bar that
        appeared on selection shrank the page below it, so the whole map rescaled — and a marker
        seemed to move sideways the moment it was grabbed, the one thing §6.5 says a drag never does.
      */}
      {!selected && (
        <div style={{ ...bar, color: "var(--text-dim)" }} data-map-selection>
          Select a marker to move it (drag, or ↑/↓), attach a picture, connect it or add a note. Its place across the map is its date.
        </div>
      )}
      {selected && (
        <div style={bar} data-map-selection>
          <strong>{selected.name}</strong>
          <span style={{ color: "var(--text-dim)" }}>
            {selected.start === selected.finish ? selected.start : `${selected.start} – ${selected.finish}`} · {selected.auto ? "placed automatically" : "placed by hand"} · ↑/↓ to move
          </span>
          <button type="button" className="tool" onClick={() => attachRef.current?.click()}>
            Attach picture…
          </button>
          <span style={{ display: "inline-flex", gap: 3, alignItems: "center" }} aria-label="Align marker lane vertically">
            <button type="button" className="tool" title="Snap marker to upper lane" onClick={() => place(selected.rowId, 0.15)}>
              Lane Top
            </button>
            <button type="button" className="tool" title="Center marker in lane band" onClick={() => place(selected.rowId, 0.5)}>
              Lane Mid
            </button>
            <button type="button" className="tool" title="Snap marker to lower lane" onClick={() => place(selected.rowId, 0.85)}>
              Lane Bot
            </button>
          </span>
          <input ref={attachRef} type="file" accept={PICTURE_ACCEPT} hidden aria-label="Choose a picture to attach" onChange={(e) => void attach(e)} />
          {!selected.auto && (
            <button type="button" className="tool" onClick={() => void run("map.resetMarker", { ...mapParam, rowId: selected.rowId }, setNote)}>
              Auto position
            </button>
          )}
          <button type="button" className="tool" onClick={() => void run("map.hideMarker", { ...mapParam, rowId: selected.rowId, hidden: true }, setNote)}>
            Hide
          </button>
          {others.length > 0 && (
            <Select
              ariaLabel="Connect to"
              value={"" as string}
              buttonLabel="Connect to…"
              options={others.map((m) => ({ value: m.rowId, label: m.name }))}
              onChange={(to) => void run("map.connect", { ...mapParam, from: selected.rowId, to }, setNote)}
            />
          )}
          <input aria-label="Note text" placeholder="Note on this marker" value={noteText} onChange={(e) => setNoteText(e.target.value)} style={{ ...field, width: 160 }} />
          <button
            type="button"
            className="tool"
            disabled={!noteText.trim()}
            onClick={async () => {
              const r = await run(
                "map.annotate",
                { ...mapParam, annotation: { kind: "callout", text: noteText.trim(), anchor: { kind: "row", rowId: selected.rowId, dx: 6, dy: -16 }, to: { kind: "row", rowId: selected.rowId, dx: 0, dy: 0 }, fill: "#fff8c5", stroke: "#d4a72c" } },
                setNote,
              );
              if (r) setNoteText("");
            }}
          >
            Add note
          </button>
          {mediaForRow(sheet.media, selected.rowId).map((m) => (
            <button key={m.id} type="button" className="tool" onClick={() => openMedia(m.id)} title="Open full size">
              🖼 {m.name || "picture"}
            </button>
          ))}
        </div>
      )}

      {(u || hidden.length > 0 || map.connectors.length > 0 || map.annotations.length > 0) && (
        <div style={bar} data-map-underlay-row>
          {u && (
            <>
              {map.underlays.length > 1 ? (
                <Select ariaLabel="Underlay to adjust" value={u.id} options={underlayLabels(map.underlays)} onChange={(id) => setUnderlayId(id)} />
              ) : (
                <span>Underlay “{u.name || "picture"}”</span>
              )}
              {(["opacity", "scale", "x", "y"] as const).map((k) => (
                <label key={k} style={{ display: "inline-flex", gap: 3, alignItems: "center" }}>
                  {k === "opacity" ? "Opacity" : k === "scale" ? "Scale" : k === "x" ? "Across" : "Down"}
                  <input
                    type="range"
                    aria-label={`Underlay ${k}`}
                    min={k === "opacity" ? 0 : k === "scale" ? 0.1 : -0.5}
                    max={k === "opacity" ? 1 : k === "scale" ? 2 : 1}
                    step={0.01}
                    value={u[k]}
                    onChange={(e) => void run("map.setUnderlay", { ...mapParam, underlayId: u.id, [k]: Number(e.target.value) }, setNote)}
                  />
                </label>
              ))}
              <button className="tool" onClick={() => void run("map.removeUnderlay", { ...mapParam, underlayId: u.id }, setNote)}>
                Remove underlay
              </button>
            </>
          )}
          {hidden.length > 0 && (
            <Select
              ariaLabel="Show a hidden marker"
              value={"" as string}
              buttonLabel={`Hidden (${hidden.length})…`}
              options={hidden.map((id) => ({ value: id, label: sheet.rows.find((r) => String(r.id) === id) ? String(sheet.rows.find((r) => String(r.id) === id)!.cells[sheet.columns[0]?.id] ?? id) : id }))}
              onChange={(id) => void run("map.hideMarker", { ...mapParam, rowId: id, hidden: false }, setNote)}
            />
          )}
          {map.connectors.length > 0 && (
            <Select
              ariaLabel="Remove a connector"
              value={"" as string}
              buttonLabel={`Connectors (${map.connectors.length})…`}
              options={map.connectors.map((k) => ({ value: k.id, label: `Remove: ${layout.markers.find((m) => m.rowId === k.from)?.name ?? "?"} → ${layout.markers.find((m) => m.rowId === k.to)?.name ?? "?"}` }))}
              onChange={(id) => void run("map.disconnect", { ...mapParam, connectorId: id }, setNote)}
            />
          )}
          {map.annotations.length > 0 && (
            <Select
              ariaLabel="Remove a note"
              value={"" as string}
              buttonLabel={`Notes (${map.annotations.length})…`}
              options={map.annotations.map((a) => ({ value: a.id, label: `Remove: ${a.text || a.kind}` }))}
              onChange={(id) => void run("map.removeAnnotation", { ...mapParam, annotationId: id }, setNote)}
            />
          )}
        </div>
      )}

      <div role="status" style={{ padding: "3px 8px", fontSize: 11, height: 20, boxSizing: "border-box", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", flex: "0 0 auto", color: note?.error ? "var(--danger)" : "var(--text-dim)" }}>
        {note?.text ?? ""}
      </div>
      </>
      )}

      {presenting && (
        <button
          className="tool"
          data-map-present-exit
          onClick={() => void conductor.dispatch("map.present", { on: false })}
          onFocus={() => setRevealExit(true)}
          onBlur={() => setRevealExit(false)}
          // ⚠ Invisible, not absent, until the pointer is over the map or the button has focus — so a
          //   capture of the room's screen does not carry it, and Tab still finds it. No z-index: it is
          //   the panel's only POSITIONED child, so it paints over the unpositioned page without one.
          style={{ position: "absolute", top: 8, right: 8, opacity: revealExit ? 1 : 0, transition: "opacity 120ms" }}
        >
          Done presenting
        </button>
      )}

      <div
        tabIndex={0}
        data-surface="timeline"
        data-dragging={drag?.moved ? "true" : "false"}
        // ⚠ `group`: a name on a role-less div is not exposed (axe: serious, 2026-10-06).
        role="group"
        aria-label={presenting ? "Milestone map, presenting. Press Escape to return to editing." : "Milestone map. Select a marker, then press the up and down arrows to move it."}
        onKeyDown={onKeyDown}
        // ⚠ No inline `outline: none` (2026-10-06): it hid the keyboard focus ring — tokens.css draws it.
        style={{ flex: 1, minHeight: 0, overflow: "auto", background: "var(--bg-sunken, #2a2d33)", padding: 8 }}
      >
        <svg
          ref={svgRef}
          data-map-page
          viewBox={`0 0 ${layout.page.widthPx} ${layout.page.heightPx}`}
          preserveAspectRatio="xMidYMin meet"
          style={{
            width: `${zoom * 100}%`,
            height: zoom === 1 ? "100%" : `${zoom * 100}%`,
            minHeight: 240,
            display: "block",
            cursor: drag?.moved ? "ns-resize" : "default",
            touchAction: "none",
            userSelect: "none",
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            setDrag(null);
            setSnapLineY(null);
          }}
        >
          {pieces.map((p, i) =>
            p.kind === "run" ? (
              <g key={i} dangerouslySetInnerHTML={{ __html: p.html }} />
            ) : (
              <image
                key={p.op.from ?? i}
                data-from={p.op.from}
                x={p.op.x}
                y={p.op.y}
                width={Math.max(0, p.op.w)}
                height={Math.max(0, p.op.h)}
                preserveAspectRatio="none"
                opacity={p.op.opacity}
                href={p.op.src}
                style={{ cursor: p.op.from?.startsWith("media:") ? "zoom-in" : undefined }}
              />
            ),
          )}
          {snapLineY !== null && (
            <line
              data-map-snap-guide
              x1={layout.lanes.x}
              x2={layout.lanes.x + layout.lanes.w}
              y1={snapLineY}
              y2={snapLineY}
              stroke="var(--accent)"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              pointerEvents="none"
            />
          )}
          {(search.trim() || criticalOnly) &&
            layout.markers
              .filter((m) => (!criticalOnly || m.critical) && (!search.trim() || m.name.toLowerCase().includes(search.trim().toLowerCase())))
              .map((m) =>
                m.kind === "milestone" ? (
                  <circle
                    key={`hl-${m.rowId}`}
                    cx={m.x}
                    cy={m.y}
                    r={11}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    pointerEvents="none"
                  />
                ) : (
                  <rect
                    key={`hl-${m.rowId}`}
                    x={Math.min(m.x0, m.x1) - 4}
                    y={m.y - 8}
                    width={Math.max(12, Math.abs(m.x1 - m.x0) + 8)}
                    height={16}
                    rx={4}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    pointerEvents="none"
                  />
                ),
              )}
        </svg>
      </div>
    </div>
  );
}
