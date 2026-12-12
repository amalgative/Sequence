/**
 * Bar labels — `spec.md` §6.2.
 *
 * "**Bar labels** are configurable — left, right, inside, above — each slot
 * bound to any column or a formula."
 *
 * Pure: slots, a bar's box and a value reader in; text and where to draw it out.
 * The Gantt only positions a canvas cursor from what this returns, so the
 * placement rules are testable without a canvas.
 *
 * ⚠ The slot MODEL is Sequence's own, not the output template's — see
 * `model/view.ts` for why the two are deliberately separate objects while
 * sharing a vocabulary.
 */

import { formatCell } from "../../model/coerce";
import { NAME_COLUMN, type BarLabels, type BarLabelSlot } from "../../model/view";
import type { CellValue, Column, Sheet } from "../../model";
import type { ValueReader } from "../../model/formatting";

/** Gap between a bar and a label beside it. */
const GAP = 6;

export interface BarBoxLike {
  x: number;
  width: number;
  /** Top of the BAR, not of the row — a §3.5 rule can make the bar shorter. */
  top: number;
  height: number;
}

export interface LabelPlacement {
  slot: BarLabelSlot;
  text: string;
  x: number;
  y: number;
  align: "left" | "right" | "center";
  /**
   * How much room the label has before it runs into something. `null` means
   * unbounded — a label hanging off the right of a bar has the rest of the
   * timeline to itself.
   */
  maxWidth: number | null;
}

function columnFor(sheet: Sheet, columnId: string | null): Column | undefined {
  if (!columnId) return undefined;
  return columnId === NAME_COLUMN ? sheet.columns[0] : sheet.columns.find((c) => c.id === columnId);
}

/**
 * ⚠ Read through the VALUE READER, not `row.cells`. A slot may be bound to
 * Start, Finish or Total float, and those are derived — they never live in a
 * cell (A5). Binding a label to a column the user can see in the grid and
 * getting a blank on the bar would be the obvious bug.
 */
function textFor(
  sheet: Sheet,
  rowId: string,
  columnId: string | null,
  read: ValueReader,
): string {
  const col = columnFor(sheet, columnId);
  if (!col) return "";
  const raw = read(rowId, col.id);
  if (raw === null || raw === undefined) return "";
  const t = typeof raw;
  const value: CellValue =
    t === "string" || t === "number" || t === "boolean" || Array.isArray(raw)
      ? (raw as CellValue)
      : null;
  return formatCell(value, col);
}

export interface BarLabelInput {
  sheet: Sheet;
  rowId: string;
  slots: BarLabels;
  box: BarBoxLike;
  read: ValueReader;
  /**
   * §3.5's `barLabel`, when a rule set one.
   *
   * ⚠ It overrides the RIGHT slot specifically, rather than every slot or a
   * slot of its own. Right is the primary caption — it is what the Gantt drew
   * before slots existed and what `right` still defaults to — so a rule saying
   * "label this bar ⚠ LONG LEAD" replaces the caption a reader is already
   * looking at. Applying it to all four would stamp the same text around the bar
   * four times.
   */
  ruleLabel?: string;
}

/**
 * The text each slot shows for one bar — everything about a label that does not depend on WHERE
 * the bar is. Empty string for an empty slot.
 *
 * ⚠ Split from the placement so the Gantt's label-edge pass can read a programme's labels once
 * per change and re-place them on every zoom frame (`labelEdges.ts`) — the reads and the cell
 * formatting were most of that pass, and none of it moves with the zoom.
 */
export interface BarLabelTexts {
  left: string;
  right: string;
  inside: string;
  above: string;
}

export function barLabelTexts({ sheet, rowId, slots, read, ruleLabel }: Omit<BarLabelInput, "box">): BarLabelTexts {
  return {
    left: textFor(sheet, rowId, slots.left, read),
    // §3.5's override, applied here and only here — see `ruleLabel`.
    right: ruleLabel !== undefined ? ruleLabel : textFor(sheet, rowId, slots.right, read),
    inside: textFor(sheet, rowId, slots.inside, read),
    above: textFor(sheet, rowId, slots.above, read),
  };
}

export function barLabelPlacements(input: BarLabelInput): LabelPlacement[] {
  return placeBarLabels(barLabelTexts(input), input.box);
}

/** Where each slot's text goes around `box` — the one placement rule; every caller comes here. */
/**
 * ⚠ Written out slot by slot, with no helper closure and no object spread: the Gantt's label-edge
 * pass runs this for every bar of the programme on every zoom frame. An empty slot draws nothing
 * at all — no stray gap, no ghost.
 */
export function placeBarLabels(texts: BarLabelTexts, box: BarBoxLike): LabelPlacement[] {
  const cy = box.top + box.height / 2;
  const out: LabelPlacement[] = [];

  if (texts.left !== "") {
    out.push({
      slot: "left",
      text: texts.left,
      x: box.x - GAP,
      y: cy,
      align: "right",
      // Bounded by the bar's own left edge: a long label to the LEFT would run
      // back over earlier bars, and unlike the right-hand side there is no empty
      // timeline to spill into.
      maxWidth: Math.max(0, box.x - GAP),
    });
  }

  if (texts.right !== "") {
    out.push({ slot: "right", text: texts.right, x: box.x + box.width + GAP, y: cy, align: "left", maxWidth: null });
  }

  if (texts.inside !== "") {
    out.push({
      slot: "inside",
      text: texts.inside,
      x: box.x + box.width / 2,
      y: cy,
      align: "center",
      // ⚠ Clamped to the bar. An inside label that overflows is drawn ON the
      // programme either side of its own bar, which reads as belonging to the
      // neighbours.
      maxWidth: Math.max(0, box.width - GAP),
    });
  }

  if (texts.above !== "") {
    out.push({
      slot: "above",
      text: texts.above,
      x: box.x + box.width / 2,
      // Sits on the bar's top edge, so it stays put when a §3.5 rule makes the
      // bar shorter and the row's own height has not changed.
      y: box.top - 1,
      align: "center",
      maxWidth: null,
    });
  }

  return out;
}
