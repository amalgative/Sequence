/**
 * Inline tool glyphs (24×24, currentColor). Stroke-based to echo the vector
 * drawing tools; the Select cursor is filled. Keyed by tool id (string) so it
 * covers both live tools and the disabled "coming soon" placeholders in the
 * toolbar; an unknown id falls back to a neutral dot. Kept dependency-free.
 */
const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

const PATHS: Record<string, React.ReactNode> = {
  // Navigation
  select: <path d="M5 3v15l4-4 2.5 6 2-0.8-2.4-5.7H17z" fill="currentColor" stroke="none" />,
  textselect: <path d="M12 5v14M9.5 5h5M9.5 19h5" {...STROKE} />,
  pan: (
    <path
      d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3"
      {...STROKE}
    />
  ),
  zoom: (
    <>
      <circle cx="10" cy="10" r="7" {...STROKE} />
      <line x1="15" y1="15" x2="21" y2="21" {...STROKE} />
      <line x1="10" y1="6.5" x2="10" y2="13.5" {...STROKE} />
      <line x1="6.5" y1="10" x2="13.5" y2="10" {...STROKE} />
    </>
  ),
  // Annotate
  text: <path d="M6 6h12M12 6v13M9 19h6" {...STROKE} />,
  pen: <path d="M3 14c1.6-4 3.2 4 5 0s3.4-4 5 0 2 2 3 0" {...STROKE} />,
  highlight: (
    <>
      <path d="M15 4l5 5-8 8-5 1 1-5 7-9z" {...STROKE} />
      <path d="M4 21h8" {...STROKE} />
    </>
  ),
  callout: (
    <>
      <rect x="9" y="4" width="12" height="9" rx="1" {...STROKE} />
      <path d="M9 13 3 20" {...STROKE} />
    </>
  ),
  // Sticky note: a page with a turned-up corner + ruled lines.
  note: (
    <>
      <path d="M5 4h10l4 4v12H5z" {...STROKE} />
      <path d="M15 4v4h4" {...STROKE} />
      <path d="M8 12h8M8 16h5" {...STROKE} />
    </>
  ),
  // Page flag: a signature tab — a rectangle notched by a triangle at one end.
  flag: <path d="M3 7h18l-5 5 5 5H3z" {...STROKE} />,
  // A postage stamp: perforated (dotted) border + a pictured centre.
  stamp: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="1" strokeDasharray="0.5 2.4" {...STROKE} />
      <rect x="7.5" y="7.5" width="9" height="9" {...STROKE} />
      <path d="M7.5 16.5l2.6-3 1.7 1.7 2.1-2.5 1.6 1.9v1.9z" fill="currentColor" stroke="none" />
    </>
  ),
  // A paper plane (Takeoff tool — re-fires the last Takeoff Hanger tool).
  takeoff: (
    <>
      <path d="M21 3 10 14" {...STROKE} />
      <path d="M21 3 14.5 21 10 14 3 9.5z" {...STROKE} />
    </>
  ),
  image: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1" {...STROKE} />
      <circle cx="8.5" cy="10" r="1.5" {...STROKE} />
      <path d="M4 18l5-4 3.5 2.5L16 12l4 4" {...STROKE} />
    </>
  ),
  capture: (
    <>
      <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" {...STROKE} />
      <circle cx="12" cy="13" r="3.2" {...STROKE} />
    </>
  ),
  // Draw
  line: <line x1="4" y1="20" x2="20" y2="4" {...STROKE} />,
  arrow: <path d="M4 20 20 4M20 4l-6 1.4M20 4l-1.4 6" {...STROKE} />,
  polyline: <polyline points="3 15 8 8 13 15 20 6" {...STROKE} />,
  rectangle: <rect x="4" y="6" width="16" height="12" rx="1" {...STROKE} />,
  ellipse: <ellipse cx="12" cy="12" rx="9" ry="6" {...STROKE} />,
  polygon: <polygon points="12 3 21 9.5 17.5 20 6.5 20 3 9.5" {...STROKE} />,
  arc: <path d="M4 19A15 15 0 0 1 19 4" {...STROKE} />,
  dimension: (
    <path d="M4 12h16M5 9v6M19 9v6M8 12l-3-2M8 12l-3 2M16 12l3-2M16 12l3 2" {...STROKE} />
  ),
  // Measure
  setscale: (
    <>
      <rect x="3" y="8" width="18" height="7" rx="1" {...STROKE} />
      <path d="M7 8v3M11 8v4M15 8v3M19 8v3" {...STROKE} />
    </>
  ),
  regionscale: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1" strokeDasharray="3 2" {...STROKE} />
      <path d="M8 15 16 9M8 15v-3M16 9h-3" {...STROKE} />
    </>
  ),
  length: (
    <>
      <path d="M5 19 19 5" {...STROKE} />
      <path d="M3 17l4 4M17 3l4 4" {...STROKE} />
    </>
  ),
  multilength: <polyline points="3 17 9 10 14 14 21 6" {...STROKE} />,
  perimeter: <polygon points="12 4 20 10 17 20 7 20 4 10" {...STROKE} />,
  area: (
    <>
      <rect x="4" y="6" width="16" height="12" {...STROKE} />
      <path d="M7 18 12 6M12 18 17 6" {...STROKE} />
    </>
  ),
  count: (
    <>
      <path d="M12 21s6-5.6 6-10a6 6 0 1 0-12 0c0 4.4 6 10 6 10z" {...STROKE} />
      <circle cx="12" cy="11" r="2" {...STROKE} />
    </>
  ),
  lengthdim: (
    <path d="M4 12h16M5 9v6M19 9v6M8 12l-3-2M8 12l-3 2M16 12l3-2M16 12l3 2" {...STROKE} />
  ),
};

const FALLBACK_ICON = <circle cx="12" cy="12" r="3" {...STROKE} />;

export function ToolIcon({ tool }: { tool: string }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      {PATHS[tool] ?? FALLBACK_ICON}
    </svg>
  );
}

/**
 * Left-rail panel glyphs (24×24, currentColor) for the activity bar. Covers the
 * live panels (pages/bookmarks/layers) and every disabled "coming soon" stub so
 * the whole roadmap is visible — see `ui/panels/activityPanels.ts`.
 */
export type PanelIconId =
  | "files"
  | "pages"
  | "bookmarks"
  | "layers"
  | "flags"
  | "forms"
  | "links"
  | "measurements"
  | "properties"
  | "redaction"
  | "search"
  | "sets"
  | "signatures"
  | "spaces"
  | "stitching"
  | "collaboration"
  | "toolbox"
  | "stamp-collection"
  | "version-control"
  | "3d-model"
  | "audit-log"
  | "color-palettes"
  | "ai";

const PANEL_PATHS: Record<PanelIconId, React.ReactNode> = {
  // A page with another page behind it.
  files: (
    <>
      <rect x="7" y="3" width="12" height="16" rx="1" {...STROKE} />
      <path d="M4 6v15h11" {...STROKE} />
    </>
  ),
  // A page (thumbnail) with text lines.
  pages: (
    <>
      <rect x="5" y="3" width="11" height="18" rx="1" {...STROKE} />
      <path d="M8 8h5M8 12h5M8 16h3" {...STROKE} />
    </>
  ),
  // A bookmark ribbon.
  bookmarks: <path d="M7 3h10v18l-5-4-5 4z" {...STROKE} />,
  // Stacked layers.
  layers: (
    <path d="M12 3 3 8l9 5 9-5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5" {...STROKE} />
  ),
  // Stacked signature tabs (the flag glyph, twice).
  flags: (
    <>
      <path d="M3 4h18l-4.5 4L21 12H3z" {...STROKE} />
      <path d="M3 15h18l-4.5 3L21 21H3z" {...STROKE} />
    </>
  ),
  // A form field with a checkbox line.
  forms: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1" {...STROKE} />
      <path d="M8 10h8M8 14h5" {...STROKE} />
      <path d="M8 9.5l-2 0" {...STROKE} />
    </>
  ),
  // A chain link.
  links: (
    <>
      <path d="M10 14l4-4" {...STROKE} />
      <path d="M9 7l1.5-1.5a3.5 3.5 0 0 1 5 5L14 12" {...STROKE} />
      <path d="M15 17l-1.5 1.5a3.5 3.5 0 0 1-5-5L10 12" {...STROKE} />
    </>
  ),
  // A ruler.
  measurements: (
    <>
      <rect x="3" y="8" width="18" height="8" rx="1" {...STROKE} />
      <path d="M7 8v3M11 8v4M15 8v3" {...STROKE} />
    </>
  ),
  // Property sliders.
  properties: (
    <>
      <path d="M4 8h16M4 16h16" {...STROKE} />
      <circle cx="9" cy="8" r="2.2" {...STROKE} />
      <circle cx="15" cy="16" r="2.2" {...STROKE} />
    </>
  ),
  // Text with a filled redaction bar.
  redaction: (
    <>
      <path d="M4 7h16M4 18h9" {...STROKE} />
      <rect x="4" y="11" width="16" height="4" fill="currentColor" stroke="none" />
    </>
  ),
  // A magnifier.
  search: (
    <>
      <circle cx="10" cy="10" r="6" {...STROKE} />
      <line x1="15" y1="15" x2="21" y2="21" {...STROKE} />
    </>
  ),
  // A 2×2 grid of sheets (a drawing set).
  sets: (
    <>
      <rect x="4" y="4" width="7" height="7" {...STROKE} />
      <rect x="13" y="4" width="7" height="7" {...STROKE} />
      <rect x="4" y="13" width="7" height="7" {...STROKE} />
      <rect x="13" y="13" width="7" height="7" {...STROKE} />
    </>
  ),
  // A signature squiggle on a line.
  signatures: (
    <>
      <path d="M3 16c3 0 3-7 5.5-7S11 15 13.5 15 17 12 21 12" {...STROKE} />
      <path d="M3 20h18" {...STROKE} />
    </>
  ),
  // Partitioned rooms (a floor plan / spaces).
  spaces: (
    <>
      <rect x="3" y="4" width="18" height="16" {...STROKE} />
      <path d="M12 4v16M3 12h9" {...STROKE} />
    </>
  ),
  // Two sheets side by side, joined on a dashed seam — the matchline.
  stitching: (
    <>
      <rect x="2" y="5" width="9" height="14" {...STROKE} />
      <rect x="13" y="5" width="9" height="14" {...STROKE} />
      <path d="M12 4v3M12 10v4M12 17v3" {...STROKE} />
    </>
  ),
  // Two people (collaboration / Studio).
  collaboration: (
    <>
      <circle cx="8" cy="9" r="2.6" {...STROKE} />
      <circle cx="16" cy="9" r="2.6" {...STROKE} />
      <path d="M3 19a5 5 0 0 1 9.4-2.4M11.6 16.6A5 5 0 0 1 21 19" {...STROKE} />
    </>
  ),
  // An aircraft hangar — arched-roof building with a door (Takeoff Hanger panel).
  toolbox: (
    <>
      <path d="M3 20v-7a9 5 0 0 1 18 0v7" {...STROKE} />
      <path d="M8.5 20v-5h7v5" {...STROKE} />
      <path d="M3 20h18" {...STROKE} />
    </>
  ),
  // A stack of postage stamps — perforated front stamp with a pictured scene,
  // plus a second stamp behind it (Stamp Collection panel; distinct from `sets`).
  "stamp-collection": (
    <>
      <rect x="8" y="3.5" width="12" height="12" rx="1" {...STROKE} />
      <rect x="4" y="8" width="12" height="12" rx="1" strokeDasharray="0.5 2.4" {...STROKE} />
      <path d="M6.5 19l2.5-3 1.8 1.8 2-2.4 1.7 2v1.6z" fill="currentColor" stroke="none" />
    </>
  ),
  // A version branch.
  "version-control": (
    <>
      <circle cx="7" cy="6" r="2" {...STROKE} />
      <circle cx="7" cy="18" r="2" {...STROKE} />
      <circle cx="17" cy="8" r="2" {...STROKE} />
      <path d="M7 8v8M7 13a6 6 0 0 0 8-3.5" {...STROKE} />
    </>
  ),
  // An isometric cube.
  "3d-model": (
    <>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" {...STROKE} />
      <path d="M12 12v9M4 7.5l8 4.5 8-4.5" {...STROKE} />
    </>
  ),
  // A log sheet with a check.
  "audit-log": (
    <>
      <rect x="4" y="3" width="16" height="18" rx="1" {...STROKE} />
      <path d="M8 8h8M8 16h8M8 12l2 2 3-3" {...STROKE} />
    </>
  ),
  // A painter's palette.
  "color-palettes": (
    <>
      <path
        d="M12 3a9 9 0 0 0 0 18c1.4 0 2-1 1.6-2.2-.4-1.2.3-2.3 1.6-2.3h1.8A4 4 0 0 0 21 12c0-5-4-9-9-9z"
        {...STROKE}
      />
      <circle cx="8" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="16" cy="11" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  // A sparkle (AI assistant) — a large four-point star + a small one.
  ai: (
    <>
      <path d="M13 3l1.8 4.7L19.5 9.5 14.8 11.3 13 16l-1.8-4.7L6.5 9.5l4.7-1.8z" {...STROKE} />
      <path d="M18.5 15l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" {...STROKE} />
    </>
  ),
};

export function PanelIcon({ id }: { id: PanelIconId }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      {PANEL_PATHS[id]}
    </svg>
  );
}

/** View-control glyphs (24×24, currentColor) for the status bar / View menu. */
export type ViewIconId =
  | "fit"
  | "fitWidth"
  | "actualSize"
  | "pageSingle"
  | "pageScroll"
  | "markups"
  | "layout"
  | "addView"
  | "profiles"
  | "theme"
  | "darkSheets";

const VIEW_PATHS: Record<ViewIconId, React.ReactNode> = {
  // Markups list — text lines.
  markups: <path d="M5 7h14M5 12h14M5 17h9" {...STROKE} />,
  // Viewport layout — a split (two-pane) frame.
  layout: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1" {...STROKE} />
      <path d="M12 5v14" {...STROKE} />
    </>
  ),
  // New view — a frame with a plus.
  addView: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1" {...STROKE} />
      <path d="M12 9v6M9 12h6" {...STROKE} />
    </>
  ),
  // Fit page — corner brackets framing the view.
  fit: <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" {...STROKE} />,
  // Fit width — a horizontal double-arrow between two bars.
  fitWidth: (
    <>
      <path d="M4 6v12M20 6v12M7 12h10" {...STROKE} />
      <path d="M9 9l-3 3 3 3M15 9l3 3-3 3" {...STROKE} />
    </>
  ),
  // Actual size (1:1) — a framed "1:1".
  actualSize: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="1" {...STROKE} />
      <text x="12" y="15.5" textAnchor="middle" fontSize="8" fontWeight="700" fill="currentColor" stroke="none">1:1</text>
    </>
  ),
  // Single page — one page sheet.
  pageSingle: <rect x="7" y="3.5" width="10" height="17" rx="1" {...STROKE} />,
  // Continuous scroll — stacked pages with a down chevron.
  pageScroll: (
    <>
      <rect x="6" y="2.5" width="12" height="8" rx="1" {...STROKE} />
      <rect x="6" y="13.5" width="12" height="8" rx="1" {...STROKE} />
    </>
  ),
  // Workspace profiles — a person / ID badge.
  profiles: (
    <>
      <circle cx="12" cy="8" r="3.5" {...STROKE} />
      <path d="M5 20a7 7 0 0 1 14 0" {...STROKE} />
    </>
  ),
  // Theme — a half-filled contrast circle (light/dark).
  theme: (
    <>
      <circle cx="12" cy="12" r="8" {...STROKE} />
      <path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" stroke="none" />
    </>
  ),
  // Dark sheets (invert) — a page with its lower-right half darkened.
  darkSheets: (
    <>
      <rect x="5" y="3.5" width="14" height="17" rx="1" {...STROKE} />
      <path d="M19 3.5 L5 20.5 L19 20.5 Z" fill="currentColor" stroke="none" />
    </>
  ),
};

export function ViewIcon({ id }: { id: ViewIconId }) {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      {VIEW_PATHS[id]}
    </svg>
  );
}

/**
 * App-toolbar glyphs (24×24, currentColor) — ROADMAP 3.5.3.
 *
 * ⚠ Drawn in THIS file's idiom — the shared `STROKE`, a 24-unit box, `currentColor`
 * so a greyed button greys its glyph with its text — rather than a second icon set
 * or a dependency. `ProfileSelect` and `ThemeSelect` already draw their glyphs from
 * here, and the toolbar sits beside them.
 *
 * ⚠ A `Record` over a closed union, so an id with no drawing is a TYPE error rather
 * than a blank button — `toolbarItems.ts` names every id it uses from this type.
 */
export type ActionIconId =
  | "save"
  | "undo"
  | "redo"
  | "addRow"
  | "addColumn"
  | "indent"
  | "outdent"
  | "link"
  | "grid"
  | "split"
  | "gantt"
  | "board"
  | "calendar"
  | "network"
  | "detail"
  | "zoomIn"
  | "zoomOut"
  | "fit"
  | "fitSelection"
  | "today"
  | "reports"
  | "dashboards"
  | "packs"
  | "criticalPath"
  | "criticalOnly"
  | "traceDrivers"
  | "copyFormat"
  | "more";

const ACTION_PATHS: Record<ActionIconId, React.ReactNode> = {
  // A floppy — still the one glyph everybody reads as Save.
  save: (
    <>
      <path d="M5 4h11l3 3v13H5z" {...STROKE} />
      <path d="M8 4v5h7V4M8 20v-6h8v6" {...STROKE} />
    </>
  ),
  undo: <path d="M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2" {...STROKE} />,
  redo: <path d="M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2" {...STROKE} />,
  // A row with a plus beside it.
  addRow: (
    <>
      <rect x="3" y="9" width="12" height="6" rx="1" {...STROKE} />
      <path d="M19 8v8M15 12h8" {...STROKE} />
    </>
  ),
  // A column with a plus beside it — Add row turned on its side, so the pair reads as one family.
  addColumn: (
    <>
      <rect x="5" y="4" width="6" height="16" rx="1" {...STROKE} />
      <path d="M18 8v8M14 12h8" {...STROKE} />
    </>
  ),
  // Outline rows, the lower one pushed right (indent) or pulled left (outdent).
  indent: <path d="M4 6h16M10 12h10M10 18h10M4 10l3 2-3 2" {...STROKE} />,
  outdent: <path d="M4 6h16M10 12h10M10 18h10M7 10l-3 2 3 2" {...STROKE} />,
  link: (
    <>
      <path d="M10 14l4-4" {...STROKE} />
      <path d="M9 7l1.5-1.5a3.5 3.5 0 0 1 5 5L14 12" {...STROKE} />
      <path d="M15 17l-1.5 1.5a3.5 3.5 0 0 1-5-5L10 12" {...STROKE} />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1" {...STROKE} />
      <path d="M4 10h16M4 14.5h16M10 5v14" {...STROKE} />
    </>
  ),
  split: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1" {...STROKE} />
      <path d="M11 5v14M13.5 9h4M14.5 13h4" {...STROKE} />
    </>
  ),
  // Staggered bars — the Gantt's own shape.
  gantt: <path d="M4 6h8M8 11h9M12 16h8" {...STROKE} strokeWidth={3} />,
  board: (
    <>
      <rect x="4" y="5" width="4.5" height="14" rx="1" {...STROKE} />
      <rect x="10" y="5" width="4.5" height="9" rx="1" {...STROKE} />
      <rect x="16" y="5" width="4" height="11" rx="1" {...STROKE} />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="1" {...STROKE} />
      <path d="M4 10h16M8 3v4M16 3v4" {...STROKE} />
    </>
  ),
  network: (
    <>
      <rect x="3" y="5" width="6" height="5" rx="1" {...STROKE} />
      <rect x="15" y="4" width="6" height="5" rx="1" {...STROKE} />
      <rect x="15" y="15" width="6" height="5" rx="1" {...STROKE} />
      <path d="M9 7.5h6M9 7.5l6 10" {...STROKE} />
    </>
  ),
  detail: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="1" {...STROKE} />
      <path d="M4 13.5h16M8 16.5h8" {...STROKE} />
    </>
  ),
  zoomIn: (
    <>
      <circle cx="10" cy="10" r="6.5" {...STROKE} />
      <path d="M15 15l5 5M10 7v6M7 10h6" {...STROKE} />
    </>
  ),
  zoomOut: (
    <>
      <circle cx="10" cy="10" r="6.5" {...STROKE} />
      <path d="M15 15l5 5M7 10h6" {...STROKE} />
    </>
  ),
  // Brackets with a double arrow between — fit the programme to the width.
  fit: (
    <>
      <path d="M4 6v12M20 6v12" {...STROKE} />
      <path d="M7 12h10M9.5 9.5 7 12l2.5 2.5M14.5 9.5 17 12l-2.5 2.5" {...STROKE} />
    </>
  ),
  // The same brackets holding one SOLID bar edge to edge — the selected task stretched to the width.
  fitSelection: (
    <>
      <path d="M4 6v12M20 6v12" {...STROKE} />
      <rect x="6.5" y="10" width="11" height="4" rx="1" fill="currentColor" stroke="none" />
      <path d="M8 6.5h4M12 17.5h4" {...STROKE} />
    </>
  ),
  // A calendar page with today's line through it.
  today: (
    <>
      <path d="M12 3v18" {...STROKE} />
      <path d="M5 8h4M5 13h5M14 11h5M15 16h4" {...STROKE} />
    </>
  ),
  reports: (
    <>
      <path d="M6 3h9l3 3v15H6z" {...STROKE} />
      <path d="M9 11h6M9 14h6M9 17h4" {...STROKE} />
    </>
  ),
  dashboards: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1" {...STROKE} />
      <rect x="13" y="4" width="7" height="4" rx="1" {...STROKE} />
      <rect x="13" y="10" width="7" height="10" rx="1" {...STROKE} />
      <rect x="4" y="13" width="7" height="7" rx="1" {...STROKE} />
    </>
  ),
  // Stacked sheets — a pack is several documents bound as one.
  packs: (
    <>
      <rect x="7" y="4" width="12" height="15" rx="1" {...STROKE} />
      <path d="M4 7v14h12" {...STROKE} />
    </>
  ),
  // The Gantt glyph's staggered bars, joined into ONE chain — bold bars, thin links: the path made
  // to stand out from the programme around it.
  criticalPath: (
    <>
      <path d="M3 6h6.5M9.5 12h6M15.5 18h5.5" {...STROKE} strokeWidth={3} />
      <path d="M9.5 6v6M15.5 12v6" {...STROKE} strokeWidth={1.5} />
    </>
  ),
  // A filter funnel with one bold bar beside it — only the critical bars get through.
  criticalOnly: (
    <>
      <path d="M3 5h12l-4.5 5.5V17l-3 1.5v-8z" {...STROKE} />
      <path d="M17 14h4" {...STROKE} strokeWidth={3} />
    </>
  ),
  // The chain stepping down to one marked task — what drives THIS, followed back to the start.
  traceDrivers: (
    <>
      <path d="M3 5h5v6h5v6h3" {...STROKE} />
      <circle cx="19" cy="17" r="2.6" fill="currentColor" stroke="none" />
    </>
  ),
  // A paintbrush — the head across the top, its ferrule bent down to a solid handle: Copy formatting.
  copyFormat: (
    <>
      <rect x="4" y="3" width="14" height="6" rx="1" {...STROKE} />
      <path d="M18 6h2v5h-8v3" {...STROKE} />
      <rect x="10.5" y="14" width="3" height="7" rx="0.5" fill="currentColor" stroke="none" />
    </>
  ),
  more: (
    <>
      <circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
};

export function ActionIcon({ id }: { id: ActionIconId }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      {ACTION_PATHS[id]}
    </svg>
  );
}
