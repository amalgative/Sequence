/**
 * Standard print and slide page sizes — shared between `output/template.ts`,
 * Settings (`output.defaultPageSize`), and the conductor (`output.newTemplate`).
 *
 * Lives in `model/` (zero upward imports) so the settings schema, settings tree,
 * output store, and conductor all read one vocabulary (`enumDoors.test.ts`).
 */

export const PAGE_SIZE_IDS = [
  "a0",
  "a1",
  "a2",
  "a3",
  "a4",
  "ansi-a",
  "ansi-b",
  "ansi-d",
  "arch-d",
  "arch-e",
  "slide-16-9",
  "slide-4-3",
] as const;

export type PageSizeId = (typeof PAGE_SIZE_IDS)[number];

export const PAGE_SIZE_LABELS: Record<PageSizeId, string> = {
  a0: "ISO-A0 (841×1189 mm)",
  a1: "ISO-A1 (594×841 mm)",
  a2: "ISO-A2 (420×594 mm)",
  a3: "ISO-A3 (297×420 mm)",
  a4: "ISO-A4 (210×297 mm)",
  "ansi-a": "ANSI A (Letter)",
  "ansi-b": "ANSI B (Tabloid)",
  "ansi-d": "ANSI D",
  "arch-d": "ARCH D",
  "arch-e": "ARCH E",
  "slide-16-9": "Slide 16:9",
  "slide-4-3": "Slide 4:3",
};
