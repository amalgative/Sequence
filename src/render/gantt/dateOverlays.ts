/**
 * The screen Gantt's three date overlays (§6.2) — today, the data date and §4.7's progress line —
 * and the data date's marker in the timescale.
 *
 * ## ⚠⚠ THE DATA DATE IS DRAWN LAST, AND IN ITS OWN STYLE
 *
 * The data-date line was a 1px dashed line drawn FIRST, and the progress line — 1.5px, solid, the
 * accent colour — was then drawn from the data date, down the data date wherever a row is on plan,
 * and back to the data date at the foot. On a programme on plan the progress line is a straight
 * line exactly ON the data date, so it covered it completely: the data date read as the blue
 * progress line, and a person could not see where the schedule was stated as of (2026-10-03).
 *
 * So, as the printed Gantt marks it (`output/plot.ts` `dateLine`): the danger colour, dashed, and
 * HEAVIER than the progress line — and on screen it is drawn AFTER the progress line, so its dashes
 * sit on top and the progress line shows between them. A kink still reads as the progress line
 * leaving the data date; a straight run reads as both. The timescale carries a marker at the data
 * date too, so the line can be found when it falls between two bars.
 *
 * ⚠ The progress line keeps its colour and weight (§12.8): a different look for it would be a
 * second change nobody asked for. Only the ORDER and the data date's own style moved.
 *
 * Pure but for the context it draws into — a small structural type, so a test can hand it a
 * recorder and read back what was drawn, in what order and in what style.
 */

/** The part of a 2D canvas context these overlays use. */
export interface OverlayContext {
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  globalAlpha: number;
  setLineDash(segments: number[]): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  stroke(): void;
  fill(): void;
}

/** The data-date line's own style — heavier than the progress line, dashed, in the danger colour. */
export const DATA_DATE_LINE = { width: 2, dash: [6, 4] } as const;
/** §4.7's progress line — unchanged. */
export const PROGRESS_LINE_WIDTH = 1.5;
/** The data date's marker in the timescale: a downward triangle this many px tall, at the foot. */
export const DATA_DATE_MARKER = 6;

export interface DateOverlays {
  /** The body's height. */
  height: number;
  /** Today's x, or null when today is outside the window. */
  todayX: number | null;
  /** The data date's x, or null when the schedule has none. */
  dataX: number | null;
  /** The progress line's row points (x, y), between its two anchors at the data date. */
  progress: readonly (readonly [number, number])[];
  colors: { accent: string; danger: string; progress?: string };
}

const px = (x: number) => Math.round(x) + 0.5;

export function drawDateOverlays(c: OverlayContext, o: DateOverlays): void {
  const h = o.height;
  // ---- today, first: orientation, and the one to lose when the two coincide ----
  if (o.todayX !== null) {
    c.strokeStyle = o.colors.accent;
    c.lineWidth = 1;
    c.globalAlpha = 0.55;
    c.beginPath();
    c.moveTo(px(o.todayX), 0);
    c.lineTo(px(o.todayX), h);
    c.stroke();
    c.globalAlpha = 1;
  }
  if (o.dataX === null) return;
  const dataX = px(o.dataX);

  // ---- §4.7's progress line, anchored at the data date top and bottom ----
  if (o.progress.length > 0) {
    c.strokeStyle = o.colors.progress ?? o.colors.accent;
    c.lineWidth = PROGRESS_LINE_WIDTH;
    c.setLineDash([]);
    c.beginPath();
    c.moveTo(dataX, 0);
    for (const [x, y] of o.progress) c.lineTo(px(x), y);
    c.lineTo(dataX, h);
    c.stroke();
  }

  // ---- the data date, LAST — over the progress line, never under it ----
  c.strokeStyle = o.colors.danger;
  c.lineWidth = DATA_DATE_LINE.width;
  c.setLineDash([...DATA_DATE_LINE.dash]);
  // ⚠ On the pixel BOUNDARY, not the half-pixel the 1px lines use: a 2px line centred on a half
  // pixel smears over three columns at partial strength, and the light theme's red read as pink.
  const lineX = Math.round(o.dataX);
  c.beginPath();
  c.moveTo(lineX, 0);
  c.lineTo(lineX, h);
  c.stroke();
  c.setLineDash([]);
  c.lineWidth = 1;
}

/** The data date's marker at the foot of the timescale, pointing down at its line. */
export function drawDataDateMarker(c: OverlayContext, dataX: number, headerHeight: number, danger: string): void {
  const x = Math.round(dataX);
  const s = DATA_DATE_MARKER;
  c.fillStyle = danger;
  c.beginPath();
  c.moveTo(x - s * 0.75, headerHeight - s);
  c.lineTo(x + s * 0.75, headerHeight - s);
  c.lineTo(x, headerHeight);
  c.closePath();
  c.fill();
}
