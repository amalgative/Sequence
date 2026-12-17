/** @jsxRuntime automatic @jsxImportSource react */
/*
 * ⚠ The pragma above is load-bearing: `tools/command-register.mjs` imports this file,
 * and `commandRegisterBlockers.test.ts` runs that tool from a scratch directory where
 * no tsconfig is found — so without it, tsx compiles the JSX the classic way and the
 * register dies on "React is not defined".
 */
/**
 * The activity rail's icons — one hand-drawn 24×24 picture per panel, in the family
 * style Redline's and Draft's `ui/icons.tsx` set: `fill="none"`, `currentColor`,
 * stroke 2, round caps and joins, and no dependency.
 *
 * ⚠⚠ **Why this file exists (2026-10-03).** The rail drew a single Unicode
 * character per panel (`▤`, `⚙`, `£`…), and each came from whichever font the
 * webview found it in — so the icons were different SIZES as well as different
 * styles, and Settings' gear rendered visibly smaller than its neighbours. One
 * viewBox and one stroke weight is the only way twenty-two icons come out the same
 * size; `RailIcon` draws them all into the same box.
 *
 * ⚠ **Keyed by `PanelId`, as a `Record`, so a panel without an icon does not
 * compile** — and `railIcons.test.ts` checks the same at run time (the runner strips
 * types), along with every icon being distinct from every other.
 *
 * ⚠ Each picture is chosen to be read at 18px without its tooltip: the noun a person
 * would draw for that panel, not a decoration on a neighbour's. Where two obvious
 * pictures collide, the comment says which one moved and why.
 */

import type { ReactNode } from "react";
import type { PanelId } from "../panels/panels";

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export const RAIL_ICON_PATHS: Record<PanelId, ReactNode> = {
  // ── Plan ──
  /** A table: a header row, two rows below it, a name column. The grid IS the schedule. */
  schedule: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1.5" {...STROKE} />
      <path d="M3 9h18M3 14.5h18M9 9v11" {...STROKE} />
    </>
  ),
  /** Three rows, the middle one led out into a side card: one row, opened up. */
  detail: (
    <>
      <path d="M3 6h6M3 12h10M3 18h6" {...STROKE} />
      <rect x="13" y="3" width="8" height="18" rx="1.5" {...STROKE} />
    </>
  ),
  /** A funnel — what a filter does to rows. */
  views: <path d="M3 4.5h18l-7 8.5v6l-4 2v-8z" {...STROKE} />,
  /** A folder with a tab — a pinned project directory of drawings, PDFs, and photos. */
  files: (
    <path
      d="M3 6.5a1.5 1.5 0 0 1 1.5-1.5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z"
      {...STROKE}
    />
  ),
  /** A paint roller — formatting applied, here by a rule rather than by hand. */
  rules: (
    <>
      <rect x="3" y="3" width="15" height="6" rx="1.5" {...STROKE} />
      <path d="M18 6h2a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1h-8V14" {...STROKE} />
      <rect x="10" y="14" width="4" height="7" rx="1" {...STROKE} />
    </>
  ),
  /** A lightning bolt — something that happens by itself when a trigger fires. */
  automation: <path d="M13 2 4 14h7l-1 8 9-12h-7z" {...STROKE} />,

  // ── Track ──
  /**
   * Two bars, each with its BASELINE under it as a thin line set off to one side —
   * how a baseline is drawn on the Gantt: the plan you saved, beside the plan you have.
   */
  baselines: (
    <>
      <rect x="3" y="3.5" width="12" height="5" rx="1" {...STROKE} />
      <path d="M3 11.5h8.5" {...STROKE} />
      <rect x="9" y="13" width="12" height="5" rx="1" {...STROKE} />
      <path d="M6 21h11" {...STROKE} />
    </>
  ),
  /** A calendar with an arrow pointing forward — the next few weeks. */
  lookahead: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="1.5" {...STROKE} />
      <path d="M3 10h18M8 3v4M16 3v4" {...STROKE} />
      <path d="M7.5 15.5h8.5M13 12.5l3 3-3 3" {...STROKE} />
    </>
  ),
  /** A shield with a tick — the schedule checked and found sound. */
  quality: (
    <>
      <path d="M12 3l8 3v5.5c0 4.6-3.4 8.4-8 9.5-4.6-1.1-8-4.9-8-9.5V6z" {...STROKE} />
      <path d="M8.5 12l2.5 2.5 4.5-5" {...STROKE} />
    </>
  ),
  /**
   * A line running level, dropping, and climbing back past where it was, ending in an
   * arrow — an impact, and the recovery from it. ⚠ The level start is what keeps it
   * from reading as Quality check's tick. ⚠ NOT the "clock turning back" first suggested for it:
   * History has that picture, and two clocks on one rail would read as one panel.
   */
  recovery: (
    <>
      <path d="M3 8h2c2.5 0 3.5 9 7 9 3 0 4.5-4.5 8.5-10.5" {...STROKE} />
      <path d="M15.5 6.5h5v5" {...STROKE} />
    </>
  ),
  /** A branch — one plan forking into an alternative. */
  scenarios: (
    <>
      <circle cx="6" cy="5" r="2" {...STROKE} />
      <circle cx="6" cy="19" r="2" {...STROKE} />
      <circle cx="18" cy="7" r="2" {...STROKE} />
      <path d="M6 7v10M6 14.5c0-3 2.5-4 6.5-4.5 3-.4 5.5-.5 5.5-1.5" {...STROKE} />
    </>
  ),

  // ── Resources & cost ──
  /** Two people — the resource pool. */
  resources: (
    <>
      <circle cx="9" cy="8" r="3" {...STROKE} />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" {...STROKE} />
      <path d="M15.5 5.3a3 3 0 0 1 0 5.4M18 14.6c1.8.9 3 2.9 3 5.4" {...STROKE} />
    </>
  ),
  /**
   * A banknote. ⚠ Deliberately NO currency sign: the rail drew `£` until 2026-10-03,
   * and Sequence is not a GBP-only product. ⚠ Not a stack of coins either — a coin
   * stack is drawn exactly like a database cylinder, and Backups is two icons below.
   */
  cost: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="1.5" {...STROKE} />
      <circle cx="12" cy="12" r="2.5" {...STROKE} />
      <path d="M6.5 12h.01M17.5 12h.01" {...STROKE} />
    </>
  ),

  // ── Output ──
  /** A page with a turned corner and a bar chart on it — a report. */
  reports: (
    <>
      <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" {...STROKE} />
      <path d="M14 3v5h5" {...STROKE} />
      <path d="M9 17.5v-3M12 17.5v-6M15 17.5v-2" {...STROKE} />
    </>
  ),
  /** Four tiles of different sizes — a dashboard of widgets. */
  dashboards: (
    <>
      <rect x="3" y="3" width="8" height="10" rx="1" {...STROKE} />
      <rect x="13" y="3" width="8" height="6" rx="1" {...STROKE} />
      <rect x="13" y="11" width="8" height="10" rx="1" {...STROKE} />
      <rect x="3" y="15" width="8" height="6" rx="1" {...STROKE} />
    </>
  ),
  /** Three pages stacked — a pack is several reports issued together. */
  packs: (
    <>
      <rect x="10" y="2.5" width="11" height="14" rx="1" {...STROKE} />
      <path d="M7 5.5v13.5a1 1 0 0 0 1 1h10" {...STROKE} />
      <path d="M4 8.5v12a1 1 0 0 0 1 1h10" {...STROKE} />
    </>
  ),

  // ── Team ──
  /** A speech bubble. */
  comments: (
    <path d="M4 4.5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z" {...STROKE} />
  ),
  /** A bell. */
  notifications: (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l2 2H4z" {...STROKE} />
      <path d="M10 21.5h4" {...STROKE} />
    </>
  ),
  /** A clock whose rim turns BACK, anticlockwise — what changed, going back in time. */
  history: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5" {...STROKE} />
      <path d="M3.5 4v4.5H8" {...STROKE} />
      <path d="M12 7.5V12l3 2" {...STROKE} />
    </>
  ),
  /** A padlock — who may do what. */
  permissions: (
    <>
      <rect x="4" y="10.5" width="16" height="10.5" rx="1.5" {...STROKE} />
      <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" {...STROKE} />
      <path d="M12 14.5v2.5" {...STROKE} />
    </>
  ),
  /** A sparkle & message frame — the in-app AI assistant. */
  assistant: (
    <>
      <path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z" {...STROKE} />
      <path d="M18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z" {...STROKE} />
    </>
  ),
  /** A paperclip — a document attached to a row. */
  documents: (
    <path
      d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3l7.5-7.5"
      {...STROKE}
    />
  ),

  // ── Pinned at the bottom ──
  /** An archive box — copies put away safely. */
  backups: (
    <>
      <rect x="3" y="4" width="18" height="5" rx="1" {...STROKE} />
      <path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9" {...STROKE} />
      <path d="M10 13h4" {...STROKE} />
    </>
  ),
  /**
   * A gear, drawn as eight teeth on a ring, and the same size as every other icon —
   * the complaint that started this file was a `⚙` rendered smaller than its row.
   */
  settings: (
    <>
      <path
        d="M18.7 10.1 21.5 10.5 21.5 13.5 18.7 13.9 18.1 15.4 19.8 17.6 17.6 19.8 15.4 18.1 13.9 18.7 13.5 21.5 10.5 21.5 10.1 18.7 8.6 18.1 6.4 19.8 4.2 17.6 5.9 15.4 5.3 13.9 2.5 13.5 2.5 10.5 5.3 10.1 5.9 8.6 4.2 6.4 6.4 4.2 8.6 5.9 10.1 5.3 10.5 2.5 13.5 2.5 13.9 5.3 15.4 5.9 17.6 4.2 19.8 6.4 18.1 8.6z"
        {...STROKE}
      />
      <circle cx="12" cy="12" r="3" {...STROKE} />
    </>
  ),
};

/** The rail draws every icon at this size, so none can come out bigger than another. */
export const RAIL_ICON_SIZE = 18;

export function RailIcon({ id, size = RAIL_ICON_SIZE }: { id: PanelId; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" data-rail-icon={id}>
      {RAIL_ICON_PATHS[id]}
    </svg>
  );
}
