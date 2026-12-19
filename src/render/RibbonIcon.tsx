import type { KeyboardEvent } from "react";

export type RibbonIconName =
  // Modes & chevrons
  | "kanban"
  | "designBoard"
  | "chevronUp"
  | "chevronDown"
  | "chevronLeft"
  | "chevronRight"
  // Tabs
  | "organize"
  | "filter"
  | "cards"
  | "export"
  | "canvas"
  | "create"
  | "review"
  | "timeline"
  | "analysis"
  | "format"
  | "tools"
  | "network"
  | "milestone"
  | "dashboard"
  | "report"
  | "snapshot"
  | "distribute"
  | "archive"
  // Actions
  | "plus"
  | "search"
  | "undo"
  | "redo"
  | "compare"
  | "materials"
  | "revisions"
  | "layers"
  | "present"
  | "collapseLanes"
  | "calendar"
  | "image"
  | "style"
  | "csv"
  | "pdf"
  | "sheet"
  | "handout"
  | "recap"
  | "tidy"
  | "snap"
  | "studio"
  | "touch"
  | "camera"
  | "file"
  | "note"
  | "sticky"
  | "swatch"
  | "frame"
  | "shape"
  | "label"
  | "heading"
  | "connect"
  | "pen"
  | "highlighter"
  | "eyedropper"
  | "key"
  | "copy"
  | "upload"
  | "download"
  | "sync"
  | "fit"
  | "today"
  | "zoomIn"
  | "zoomOut"
  | "trace"
  | "baseline"
  | "necking"
  | "progressLine"
  | "badges"
  | "find"
  | "bulkEdit"
  | "legend"
  | "clientView"
  | "focus"
  | "clear"
  | "reset";

function renderPaths(name: RibbonIconName) {
  switch (name) {
    case "kanban":
      return (
        <>
          <rect x="2" y="2.5" width="3.5" height="10" rx="0.8" />
          <rect x="6.5" y="2.5" width="3.5" height="7" rx="0.8" />
          <rect x="11" y="2.5" width="3" height="11" rx="0.8" />
        </>
      );
    case "designBoard":
      return (
        <>
          <rect x="2" y="2" width="12" height="12" rx="1.4" />
          <rect x="4.3" y="4.3" width="3.8" height="4.8" rx="0.5" />
          <circle cx="10.8" cy="6.2" r="1.4" />
          <path d="M4.3 11.4h7.4" />
        </>
      );
    case "chevronUp":
      return <path d="M4 10l4-4 4 4" />;
    case "chevronDown":
      return <path d="M4 6l4 4 4-4" />;
    case "chevronLeft":
      return <path d="M10 4L6 8l4 4" />;
    case "chevronRight":
      return <path d="M6 4l4 4-4 4" />;
    case "network":
      return (
        <>
          <rect x="2" y="2.5" width="4.2" height="3.2" rx="0.7" />
          <rect x="9.8" y="2.5" width="4.2" height="3.2" rx="0.7" />
          <rect x="5.9" y="10.3" width="4.2" height="3.2" rx="0.7" />
          <path d="M6.2 4.1h3.6" />
          <path d="M4.1 5.7v2.4a1 1 0 0 0 1 1h2.9v1.2" />
          <path d="M11.9 5.7v2.4a1 1 0 0 1-1 1H8" />
        </>
      );
    case "milestone":
      return (
        <>
          <path d="M8 2.2l4.8 5.8L8 13.8 3.2 8 8 2.2z" />
          <circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none" />
        </>
      );
    case "dashboard":
      return (
        <>
          <rect x="2.2" y="2.2" width="5" height="6" rx="0.9" />
          <rect x="8.8" y="2.2" width="5" height="3.5" rx="0.9" />
          <rect x="8.8" y="7.3" width="5" height="6.5" rx="0.9" />
          <rect x="2.2" y="9.8" width="5" height="4" rx="0.9" />
        </>
      );
    case "report":
      return (
        <>
          <rect x="2.8" y="2.2" width="10.4" height="11.6" rx="1.1" />
          <path d="M5.2 5.4h5.6" />
          <path d="M5.2 8h5.6" />
          <path d="M5.2 10.6h3.4" />
        </>
      );
    case "snapshot":
      return (
        <>
          <path d="M2.5 5.2a1.2 1.2 0 0 1 1.2-1.2h1.6l1-1.5h3.4l1 1.5h1.6a1.2 1.2 0 0 1 1.2 1.2v6.6a1.2 1.2 0 0 1-1.2 1.2H3.7a1.2 1.2 0 0 1-1.2-1.2V5.2z" />
          <circle cx="8" cy="8.4" r="2.2" />
        </>
      );
    case "distribute":
      return (
        <>
          <path d="M2.5 2.5h11" />
          <path d="M2.5 13.5h11" />
          <rect x="4.5" y="6.2" width="7" height="3.6" rx="0.8" />
        </>
      );
    case "archive":
      return (
        <>
          <rect x="2" y="2.8" width="12" height="3" rx="0.7" />
          <path d="M3.2 5.8v6.5a1 1 0 0 0 1 1h7.6a1 1 0 0 0 1-1V5.8" />
          <path d="M6.4 8.8h3.2" />
        </>
      );
    case "organize":
      return (
        <>
          <path d="M2.5 4h11" />
          <path d="M2.5 8h7.5" />
          <path d="M2.5 12h4.5" />
          <path d="M12.5 7.5v5.5" />
          <path d="M10.5 11l2 2 2-2" />
        </>
      );
    case "filter":
      return <path d="M2.5 3.2h11L9.2 8.3v4l-2.4 1.2V8.3L2.5 3.2z" />;
    case "cards":
      return (
        <>
          <rect x="2" y="3" width="5.2" height="4.5" rx="0.9" />
          <rect x="8.8" y="3" width="5.2" height="4.5" rx="0.9" />
          <rect x="2" y="9" width="5.2" height="4" rx="0.9" />
          <rect x="8.8" y="9" width="5.2" height="4" rx="0.9" />
        </>
      );
    case "export":
      return (
        <>
          <path d="M8 2.5v7.5" />
          <path d="M5.2 5.3L8 2.5l2.8 2.8" />
          <path d="M3 10.5v2a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-2" />
        </>
      );
    case "canvas":
      return (
        <>
          <path d="M2.5 5.5h11" />
          <path d="M2.5 10.5h11" />
          <path d="M5.5 2.5v11" />
          <path d="M10.5 2.5v11" />
        </>
      );
    case "create":
      return (
        <>
          <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
          <path d="M8 5.2v5.6" />
          <path d="M5.2 8h5.6" />
        </>
      );
    case "review":
      return (
        <>
          <circle cx="8" cy="8" r="5.5" />
          <path d="M5.6 8.1l1.7 1.7 3.2-3.4" />
        </>
      );
    case "timeline":
      return (
        <>
          <path d="M2.5 4h5.5" />
          <path d="M5.5 8h6.5" />
          <path d="M8.5 12h5" />
          <path d="M2.5 2.5v11" />
        </>
      );
    case "analysis":
      return (
        <>
          <path d="M2.5 12.5h11" />
          <path d="M3 10.2l3-3.2 2.4 2 4.1-5" />
          <circle cx="12.5" cy="4" r="0.9" fill="currentColor" stroke="none" />
        </>
      );
    case "format":
      return (
        <>
          <path d="M3.2 12.5l3.3-9 3.3 9" />
          <path d="M4.3 9.5h4.4" />
          <path d="M11 4.5v8" />
          <path d="M9.8 6.5h2.4" />
        </>
      );
    case "tools":
      return (
        <path d="M10.6 2.8a3.1 3.1 0 0 0-3.7 4.2L3 10.9a1.4 1.4 0 0 0 2 2l3.9-3.9a3.1 3.1 0 0 0 4.2-3.7l-1.9 1.9-1.7-1.7 1.1-2.7z" />
      );
    case "plus":
      return (
        <>
          <path d="M8 3v10" />
          <path d="M3 8h10" />
        </>
      );
    case "search":
      return (
        <>
          <circle cx="7" cy="7" r="4.2" />
          <path d="M10.2 10.2l3.3 3.3" />
        </>
      );
    case "undo":
      return (
        <>
          <path d="M6.2 4.2L3 7.2l3.2 3" />
          <path d="M3.4 7.2h6.1a3.2 3.2 0 1 1 0 6.4H7" />
        </>
      );
    case "redo":
      return (
        <>
          <path d="M9.8 4.2L13 7.2l-3.2 3" />
          <path d="M12.6 7.2H6.5a3.2 3.2 0 1 0 0 6.4H9" />
        </>
      );
    case "compare":
      return (
        <>
          <rect x="2" y="3" width="4.6" height="10" rx="0.8" />
          <rect x="9.4" y="3" width="4.6" height="10" rx="0.8" />
          <path d="M8 1.8v12.4" strokeDasharray="1.6 1.6" />
        </>
      );
    case "materials":
      return (
        <>
          <path d="M8 2.2L2.5 5.4 8 8.6l5.5-3.2L8 2.2z" />
          <path d="M2.5 8.2L8 11.4l5.5-3.2" />
          <path d="M2.5 11L8 14.2l5.5-3.2" />
        </>
      );
    case "revisions":
      return (
        <>
          <path d="M3 7.8A5 5 0 1 1 4.5 11.4" />
          <path d="M2.4 5.4V8h2.6" />
          <path d="M8 5.2V8l2 1.4" />
        </>
      );
    case "layers":
      return (
        <>
          <path d="M8 2.5L2.2 5.7 8 8.9l5.8-3.2L8 2.5z" />
          <path d="M2.2 10.3L8 13.5l5.8-3.2" />
        </>
      );
    case "present":
      return (
        <>
          <rect x="2" y="2.6" width="12" height="8.6" rx="1.2" />
          <path d="M6.8 5.3l3 1.7-3 1.7V5.3z" fill="currentColor" stroke="none" />
          <path d="M5.5 13.4h5" />
          <path d="M8 11.2v2.2" />
        </>
      );
    case "collapseLanes":
      return (
        <>
          <path d="M5.8 5.5L3.3 8l2.5 2.5" />
          <path d="M10.2 5.5L12.7 8l-2.5 2.5" />
          <path d="M8 2.8v10.4" />
        </>
      );
    case "calendar":
      return (
        <>
          <rect x="2.4" y="3.5" width="11.2" height="10" rx="1.2" />
          <path d="M2.4 6.6h11.2" />
          <path d="M5.4 2.2v2.4" />
          <path d="M10.6 2.2v2.4" />
        </>
      );
    case "image":
      return (
        <>
          <rect x="2.2" y="3" width="11.6" height="10" rx="1.2" />
          <circle cx="5.6" cy="6.2" r="1.1" />
          <path d="M2.8 11.2l3.3-3.1 2.5 2.2 2.2-1.9 2.4 2.8" />
        </>
      );
    case "style":
      return (
        <>
          <circle cx="8" cy="8" r="5.5" />
          <circle cx="6.2" cy="6.1" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="9.8" cy="6.1" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="5.6" cy="9.2" r="0.8" fill="currentColor" stroke="none" />
          <path d="M9.6 10.6c.8 0 1.4-.5 1.4-1.2 0-.6-.5-1.1-1.2-1.1" />
        </>
      );
    case "csv":
      return (
        <>
          <rect x="2.4" y="2.8" width="11.2" height="10.4" rx="1" />
          <path d="M2.4 6.2h11.2" />
          <path d="M2.4 9.6h11.2" />
          <path d="M6.4 6.2v7" />
        </>
      );
    case "pdf":
      return (
        <>
          <path d="M4 2.2h5.2l3.3 3.3v8.3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1z" />
          <path d="M9 2.4v3.3h3.3" />
          <path d="M5.4 9.6h5.2" />
          <path d="M5.4 11.9h3.4" />
        </>
      );
    case "sheet":
      return (
        <>
          <rect x="2" y="3" width="12" height="10" rx="1" />
          <path d="M2 10.2h12" />
          <path d="M9.8 10.2V13" />
          <path d="M4.2 5.8h7.6" />
        </>
      );
    case "handout":
      return (
        <>
          <rect x="2.5" y="2.5" width="11" height="11" rx="1.4" />
          <path d="M2.5 5.6h11" />
          <path d="M5.5 8.5h5" />
          <path d="M5.5 10.9h3.2" />
        </>
      );
    case "recap":
      return (
        <>
          <rect x="3" y="2.2" width="10" height="11.6" rx="1.2" />
          <path d="M5.5 5.5h5" />
          <path d="M5.5 8h5" />
          <path d="M5.5 10.5h3.2" />
        </>
      );
    case "tidy":
      return (
        <>
          <rect x="2.4" y="2.4" width="4.4" height="5.6" rx="0.6" />
          <rect x="9.2" y="2.4" width="4.4" height="3.6" rx="0.6" />
          <rect x="2.4" y="10" width="4.4" height="3.6" rx="0.6" />
          <rect x="9.2" y="8" width="4.4" height="5.6" rx="0.6" />
        </>
      );
    case "snap":
      return (
        <>
          <path d="M4.5 2.8v4.6a3.5 3.5 0 1 0 7 0V2.8" />
          <path d="M3 5.2h3" />
          <path d="M10 5.2h3" />
        </>
      );
    case "studio":
      return (
        <>
          <path d="M8 2.4l1.3 3.7 3.7 1.3-3.7 1.3L8 12.4 6.7 8.7 3 7.4l3.7-1.3L8 2.4z" />
          <path d="M12.2 11l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5.5-1.4z" />
        </>
      );
    case "touch":
      return (
        <>
          <circle cx="8" cy="5.5" r="2.2" />
          <path d="M6.4 7.4v4.2a1.6 1.6 0 0 0 3.2 0V7.4" />
          <path d="M3.2 5.5a4.8 4.8 0 0 1 9.6 0" opacity="0.55" />
        </>
      );
    case "camera":
      return (
        <>
          <path d="M2.4 5.4A1.2 1.2 0 0 1 3.6 4.2h1.8l1-1.6h3.2l1 1.6h1.8a1.2 1.2 0 0 1 1.2 1.2v6.4a1.2 1.2 0 0 1-1.2 1.2H3.6a1.2 1.2 0 0 1-1.2-1.2V5.4z" />
          <circle cx="8" cy="8.5" r="2.2" />
        </>
      );
    case "file":
      return (
        <>
          <path d="M4 2.2h5.2l3.3 3.3v8.3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1z" />
          <path d="M9 2.4v3.3h3.3" />
        </>
      );
    case "note":
      return (
        <>
          <rect x="2.6" y="2.6" width="10.8" height="10.8" rx="1.2" />
          <path d="M5.2 6h5.6" />
          <path d="M5.2 8.6h5.6" />
          <path d="M5.2 11.1h3.2" />
        </>
      );
    case "sticky":
      return (
        <>
          <path d="M3 2.8h10v7.2l-3.2 3.2H3V2.8z" />
          <path d="M9.8 13.2V10H13" />
        </>
      );
    case "swatch":
      return (
        <>
          <rect x="3" y="2.4" width="10" height="7" rx="0.8" fill="currentColor" fillOpacity="0.18" />
          <rect x="3" y="2.4" width="10" height="11.2" rx="1.1" />
          <path d="M5.4 11.5h5.2" />
        </>
      );
    case "frame":
      return (
        <>
          <rect x="2.2" y="3.2" width="11.6" height="9.6" rx="1" strokeDasharray="2.2 1.6" />
          <path d="M4.2 3.2V2.2h3.6v1" />
        </>
      );
    case "shape":
      return (
        <>
          <rect x="2.2" y="2.6" width="6.5" height="6.5" rx="0.8" />
          <circle cx="10.6" cy="10.4" r="3.2" />
        </>
      );
    case "label":
      return (
        <>
          <path d="M3.2 4.2h9.6" />
          <path d="M8 4.2v8.2" />
          <path d="M6 12.4h4" />
        </>
      );
    case "heading":
      return (
        <>
          <path d="M3.4 3.5v9" />
          <path d="M8.8 3.5v9" />
          <path d="M3.4 8h5.4" />
          <path d="M11.6 12.5V6.8l-1.1 1" />
        </>
      );
    case "connect":
      return (
        <>
          <circle cx="3.8" cy="11.5" r="1.6" />
          <circle cx="12.2" cy="4.5" r="1.6" />
          <path d="M5.2 10.4l5.6-4.8" />
        </>
      );
    case "pen":
      return (
        <>
          <path d="M10.8 2.6l2.6 2.6-7.8 7.8-3.1.5.5-3.1 7.8-7.8z" />
          <path d="M9.3 4.1l2.6 2.6" />
        </>
      );
    case "highlighter":
      return (
        <>
          <path d="M9.8 2.5l3.7 3.7-5.9 5.9-3.7-3.7 5.9-5.9z" />
          <path d="M3.9 8.4L2.4 13l4.6-1.5" />
          <path d="M2.2 13.6h11.6" />
        </>
      );
    case "eyedropper":
      return (
        <>
          <path d="M10.8 2.8a1.6 1.6 0 0 1 2.3 2.3l-1.5 1.5-2.3-2.3 1.5-1.5z" />
          <path d="M9.3 4.3L3.8 9.8l-.8 3 3-.8 5.5-5.5" />
        </>
      );
    case "key":
      return (
        <>
          <circle cx="5.5" cy="8" r="2.7" />
          <path d="M8.2 8h5.3" />
          <path d="M11.4 8v2.2" />
          <path d="M13.2 8v1.6" />
        </>
      );
    case "copy":
      return (
        <>
          <rect x="5.4" y="5.4" width="7.8" height="8.2" rx="1" />
          <path d="M3.4 10.4H2.9a.9.9 0 0 1-.9-.9V3.2a.9.9 0 0 1 .9-.9h6.3a.9.9 0 0 1 .9.9v.5" />
        </>
      );
    case "upload":
      return (
        <>
          <path d="M8 10.8V3" />
          <path d="M5.2 5.8L8 3l2.8 2.8" />
          <path d="M3 13h10" />
        </>
      );
    case "download":
      return (
        <>
          <path d="M8 2.8v7.8" />
          <path d="M5.2 7.8L8 10.6l2.8-2.8" />
          <path d="M3 13h10" />
        </>
      );
    case "sync":
      return (
        <>
          <path d="M3.2 6.8A5 5 0 0 1 11.7 4.4l1.1 1.1" />
          <path d="M12.8 3.2v2.4h-2.4" />
          <path d="M12.8 9.2A5 5 0 0 1 4.3 11.6l-1.1-1.1" />
          <path d="M3.2 12.8v-2.4h2.4" />
        </>
      );
    case "fit":
      return (
        <>
          <path d="M2.5 5.8V3.2a.7.7 0 0 1 .7-.7h2.6" />
          <path d="M13.5 5.8V3.2a.7.7 0 0 0-.7-.7h-2.6" />
          <path d="M2.5 10.2v2.6a.7.7 0 0 0 .7.7h2.6" />
          <path d="M13.5 10.2v2.6a.7.7 0 0 1-.7.7h-2.6" />
        </>
      );
    case "today":
      return (
        <>
          <path d="M8 2v12" strokeDasharray="1.8 1.8" />
          <circle cx="8" cy="8" r="2.2" fill="currentColor" fillOpacity="0.2" />
        </>
      );
    case "zoomIn":
      return (
        <>
          <circle cx="7" cy="7" r="4.2" />
          <path d="M10.2 10.2l3.2 3.2" />
          <path d="M7 5.2v3.6" />
          <path d="M5.2 7h3.6" />
        </>
      );
    case "zoomOut":
      return (
        <>
          <circle cx="7" cy="7" r="4.2" />
          <path d="M10.2 10.2l3.2 3.2" />
          <path d="M5.2 7h3.6" />
        </>
      );
    case "trace":
      return (
        <>
          <circle cx="3.2" cy="8" r="1.4" />
          <circle cx="12.8" cy="4.4" r="1.4" />
          <circle cx="12.8" cy="11.6" r="1.4" />
          <path d="M4.6 7.5l6.8-2.6" />
          <path d="M4.6 8.5l6.8 2.6" />
        </>
      );
    case "baseline":
      return (
        <>
          <path d="M2.5 6h8.5" strokeWidth={2.2} />
          <path d="M2.5 10.5h11" strokeDasharray="2 1.6" />
        </>
      );
    case "necking":
      return (
        <>
          <path d="M2.2 5.2h3.4l1.1 2.8-1.1 2.8H2.2" />
          <path d="M13.8 5.2h-3.4L9.3 8l1.1 2.8h3.4" />
          <path d="M6.7 8h2.6" />
        </>
      );
    case "progressLine":
      return (
        <>
          <path d="M8 2l-2.4 4.2 3.6 3.2L7 14" />
          <path d="M2.5 8h11" opacity="0.35" strokeDasharray="1.6 1.6" />
        </>
      );
    case "badges":
      return (
        <>
          <path d="M2.5 4.2h7l3.5 3.8-3.5 3.8h-7V4.2z" />
          <circle cx="6.2" cy="8" r="0.9" fill="currentColor" stroke="none" />
        </>
      );
    case "find":
      return (
        <>
          <circle cx="6.4" cy="6.6" r="3.6" />
          <path d="M9.1 9.3l2.6 2.6" />
          <path d="M10.8 4.2h2.7" />
          <path d="M11.6 6.8h2" />
        </>
      );
    case "bulkEdit":
      return (
        <>
          <path d="M3 4.5h6.2" />
          <path d="M3 8h6.2" />
          <path d="M3 11.5h4.2" />
          <path d="M11.8 6.8l1.8 1.8-3.4 3.4-2 .3.3-2 3.3-3.5z" />
        </>
      );
    case "legend":
      return (
        <>
          <rect x="2.2" y="3.2" width="2.6" height="2.6" rx="0.5" fill="currentColor" stroke="none" />
          <path d="M6.6 4.5h7.2" />
          <circle cx="3.5" cy="8.2" r="1.3" fill="currentColor" stroke="none" />
          <path d="M6.6 8.2h7.2" />
          <path d="M2.2 12h2.6" strokeWidth={2.2} />
          <path d="M6.6 12h7.2" />
        </>
      );
    case "clientView":
      return (
        <>
          <path d="M1.8 8s2.4-4.2 6.2-4.2S14.2 8 14.2 8s-2.4 4.2-6.2 4.2S1.8 8 1.8 8z" />
          <circle cx="8" cy="8" r="1.9" />
        </>
      );
    case "focus":
      return (
        <>
          <rect x="2.2" y="3" width="11.6" height="10" rx="1.2" />
          <path d="M5.6 5.6v4.8" />
          <path d="M10.4 5.6v4.8" />
        </>
      );
    case "clear":
      return (
        <>
          <path d="M4.2 4.2l7.6 7.6" />
          <path d="M11.8 4.2l-7.6 7.6" />
        </>
      );
    case "reset":
      return (
        <>
          <path d="M3.2 8a4.8 4.8 0 1 1 1.4 3.4" />
          <path d="M2.6 5.3V8h2.7" />
        </>
      );
  }
}

export function RibbonIcon({ name, size = 13 }: { name: RibbonIconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.55}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0, display: "block" }}
    >
      {renderPaths(name)}
    </svg>
  );
}

/** Roving keyboard navigation across a ribbon tablist (ArrowLeft / ArrowRight / Home / End). */
export function onRibbonTabListKeyDown<T extends string>(
  e: KeyboardEvent<HTMLDivElement>,
  ids: readonly T[],
  activeId: T,
  onSelect: (id: T) => void,
) {
  if (ids.length === 0) return;
  let nextIdx = -1;
  const curIdx = Math.max(0, ids.indexOf(activeId));
  if (e.key === "ArrowRight") {
    nextIdx = (curIdx + 1) % ids.length;
  } else if (e.key === "ArrowLeft") {
    nextIdx = (curIdx - 1 + ids.length) % ids.length;
  } else if (e.key === "Home") {
    nextIdx = 0;
  } else if (e.key === "End") {
    nextIdx = ids.length - 1;
  } else {
    return;
  }
  e.preventDefault();
  const nextId = ids[nextIdx];
  if (!nextId) return;
  onSelect(nextId);
  const btn = e.currentTarget.querySelector<HTMLButtonElement>(`[data-ribbon-tab="${nextId}"]`);
  btn?.focus();
}

/** SSR-safe helper to read a persisted ribbon tab or flag from localStorage. */
export function readRibbonTab<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw && (allowed as readonly string[]).includes(raw)) return raw as T;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

/** SSR-safe helper to read a persisted ribbon collapsed state from localStorage. */
export function readRibbonCollapsed(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/** SSR-safe helper to write a ribbon preference string to localStorage. */
export function writeRibbonState(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}
