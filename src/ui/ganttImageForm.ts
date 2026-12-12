/**
 * File ▸ Export ▸ Gantt as PNG… — what the dialog's choices send (`GanttImageDialog.tsx` only draws
 * them). The same two actions an agent calls: `output.exportImage` to save, `output.copyImage` to
 * copy, with the same parameters, so a person's picture and an agent's are the same picture.
 */

import { create } from "zustand";
import { IMAGE_WIDTH_PRESETS, MAX_IMAGE_SCALE, MAX_IMAGE_WIDTH, MIN_IMAGE_SCALE, MIN_IMAGE_WIDTH } from "../output/ganttImage";

export type SizeChoice = `${(typeof IMAGE_WIDTH_PRESETS)[number]}` | "custom" | "scale";

export interface GanttImageForm {
  /** A preset width, a typed width, or a scale of the on-screen size. */
  size: SizeChoice;
  customWidth: string;
  scale: string;
  range: "visible" | "programme" | "custom";
  from: string;
  to: string;
  rows: "view" | "all";
  grid: boolean;
  theme: "light" | "app";
  titleBlock: boolean;
}

export const DEFAULT_FORM: GanttImageForm = {
  size: "1920",
  customWidth: "2560",
  scale: "2",
  range: "visible",
  from: "",
  to: "",
  rows: "view",
  grid: false,
  theme: "light",
  titleBlock: false,
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The action's parameters for this form, or the sentence saying what is wrong with it. */
export function formParams(f: GanttImageForm): { params: Record<string, unknown> } | { error: string } {
  const params: Record<string, unknown> = { range: f.range, rows: f.rows, grid: f.grid, theme: f.theme, titleBlock: f.titleBlock };
  if (f.size === "scale") {
    const scale = Number(f.scale);
    if (!Number.isFinite(scale) || scale < MIN_IMAGE_SCALE || scale > MAX_IMAGE_SCALE) return { error: `Give a scale from ${MIN_IMAGE_SCALE} to ${MAX_IMAGE_SCALE}.` };
    params.scale = scale;
  } else {
    const width = f.size === "custom" ? Number(f.customWidth) : Number(f.size);
    if (!Number.isInteger(width) || width < MIN_IMAGE_WIDTH || width > MAX_IMAGE_WIDTH) return { error: `Give a width from ${MIN_IMAGE_WIDTH} to ${MAX_IMAGE_WIDTH} pixels, as a whole number.` };
    params.width = width;
  }
  if (f.range === "custom") {
    if (!ISO.test(f.from) || !ISO.test(f.to)) return { error: "Give both dates of the custom range." };
    if (f.from > f.to) return { error: "The range ends before it starts." };
    params.from = f.from;
    params.to = f.to;
  }
  return { params };
}

/** Whether the dialog is open — mounted once in `App`, opened from the File menu. */
interface GanttImageDialogState {
  open: boolean;
  show: () => void;
  close: () => void;
}

export const useGanttImageDialogStore = create<GanttImageDialogState>((set) => ({
  open: false,
  show: () => set({ open: true }),
  close: () => set({ open: false }),
}));
