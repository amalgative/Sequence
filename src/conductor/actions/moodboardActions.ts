import { z } from "zod";
import { NO_ARGS, register, store } from "./context";
import {
  computeMoodboardArrange,
  defaultMoodboardLayout,
  isDrawingFileName,
  isPdfFileName,
  isPreviewableImageName,
  MOODBOARD_BACKGROUNDS,
  MOODBOARD_FRAMES,
  snapMoodboardCoord,
  type MoodboardCardLayout,
  type MoodboardLayout,
} from "../../model/moodboard";
import { BOARD_MODES } from "../../model/view";
import { newId } from "../../model/ids";
import { estimateDataUrlBytes, RowAttachmentSchema, validateAttachmentSize } from "../../model/attachment";
import { MediaSchema } from "../../model/milestoneMap";
import { useBoardViewStore } from "../../state/boardViewStore";

function currentMoodboard(): MoodboardLayout {
  return store().sheet.moodboard ?? defaultMoodboardLayout();
}

function nextCardZ(layout: MoodboardLayout): number {
  let max = 0;
  for (const c of Object.values(layout.cards)) {
    if (c.z > max) max = c.z;
  }
  return max + 1;
}

function stripExt(name: string): string {
  const cleaned = name.trim();
  const dot = cleaned.lastIndexOf(".");
  if (dot > 0) return cleaned.slice(0, dot);
  return cleaned || "Untitled Item";
}

register({
  name: "board.setMode",
  title: "Switch board mode",
  summary: "Toggle Board view between structured Kanban lanes and freeform Mood Board / Design Board",
  description:
    "Set the active Board view mode to `kanban` (grouped lane columns) or `moodboard` (freeform spatial design pinboard with images, PDFs, drawings, section frames, and color swatches).",
  kind: "mutate",
  params: z.object({
    mode: z.enum(BOARD_MODES),
  }),
  handler: ({ mode }) => {
    useBoardViewStore.getState().setMode(mode);
    return { mode };
  },
});

register({
  name: "moodboard.placeCard",
  title: "Place or style mood board card",
  summary: "Move, resize, restyle, or re-order a row card on the Mood Board canvas",
  description:
    "Update coordinates `(x, y)`, size `(w, h)`, frame style (`card`, `frameless`, `polaroid`, `blueprint`), background tint, or z-index for a card on the Mood Board.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().min(1),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    w: z.number().min(140).max(960).optional(),
    h: z.number().min(120).max(960).optional(),
    z: z.number().int().min(0).optional(),
    frame: z.enum(MOODBOARD_FRAMES).optional(),
    bgColor: z.string().nullable().optional(),
    bringToFront: z.boolean().optional(),
    sendToBack: z.boolean().optional(),
  }),
  handler: ({ rowId, x, y, w, h, z, frame, bgColor, bringToFront, sendToBack }) => {
    const s = store();
    if (!s.sheet.rows.some((r) => String(r.id) === rowId)) {
      return { error: `No row ${rowId} on this sheet.` };
    }
    let resultCard: MoodboardCardLayout | null = null;
    s.setMoodboardLayout((prev) => {
      const existing = prev.cards[rowId] ?? {
        x: 64,
        y: 64,
        w: 248,
        h: 232,
        z: nextCardZ(prev),
        frame: "card" as const,
      };
      const snappedX = x !== undefined ? snapMoodboardCoord(x, prev.snapToGrid) : existing.x;
      const snappedY = y !== undefined ? snapMoodboardCoord(y, prev.snapToGrid) : existing.y;
      const nextZ = bringToFront
        ? nextCardZ(prev)
        : sendToBack
          ? 0
          : z ?? existing.z;
      const nextCard: MoodboardCardLayout = {
        ...existing,
        x: snappedX,
        y: snappedY,
        w: w ?? existing.w,
        h: h ?? existing.h,
        z: nextZ,
        frame: frame ?? existing.frame,
      };
      if (bgColor === null) delete nextCard.bgColor;
      else if (bgColor !== undefined) nextCard.bgColor = bgColor;
      resultCard = nextCard;
      return {
        ...prev,
        cards: {
          ...prev.cards,
          [rowId]: nextCard,
        },
      };
    });
    return { rowId, card: resultCard };
  },
});

register({
  name: "moodboard.addFrame",
  title: "Add mood board section frame",
  summary: "Create a titled grouping frame on the Mood Board canvas",
  description: "Add a labeled section frame (backdrop container) onto the Mood Board canvas.",
  kind: "mutate",
  params: z.object({
    title: z.string().default("Section"),
    x: z.number().finite().default(40),
    y: z.number().finite().default(40),
    w: z.number().min(180).max(2400).default(440),
    h: z.number().min(140).max(2400).default(340),
    color: z.string().default("#3b82f6"),
  }),
  handler: ({ title, x, y, w, h, color }) => {
    const id = newId("mbFrame");
    store().setMoodboardLayout((prev) => ({
      ...prev,
      frames: [
        ...prev.frames,
        {
          id,
          title: title.trim() || "Section",
          x: snapMoodboardCoord(x, prev.snapToGrid),
          y: snapMoodboardCoord(y, prev.snapToGrid),
          w,
          h,
          color,
        },
      ],
    }));
    return { frameId: id, title };
  },
});

register({
  name: "moodboard.updateFrame",
  title: "Update mood board section frame",
  summary: "Move, resize, rename, or recolor a Mood Board section frame",
  description: "Modify a Mood Board section frame's title, position, size, or accent color.",
  kind: "mutate",
  params: z.object({
    frameId: z.string().min(1),
    title: z.string().optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    w: z.number().min(180).max(2400).optional(),
    h: z.number().min(140).max(2400).optional(),
    color: z.string().optional(),
  }),
  handler: ({ frameId, title, x, y, w, h, color }) => {
    const cur = currentMoodboard();
    if (!cur.frames.some((f) => f.id === frameId)) {
      return { error: `No mood board frame ${frameId}.` };
    }
    store().setMoodboardLayout((prev) => ({
      ...prev,
      frames: prev.frames.map((f) =>
        f.id === frameId
          ? {
              ...f,
              title: title !== undefined ? title.trim() || f.title : f.title,
              x: x !== undefined ? snapMoodboardCoord(x, prev.snapToGrid) : f.x,
              y: y !== undefined ? snapMoodboardCoord(y, prev.snapToGrid) : f.y,
              w: w ?? f.w,
              h: h ?? f.h,
              color: color ?? f.color,
            }
          : f,
      ),
    }));
    return { updated: frameId };
  },
});

register({
  name: "moodboard.removeFrame",
  title: "Remove mood board section frame",
  summary: "Delete a section frame from the Mood Board canvas",
  description: "Remove a section frame without deleting any cards inside it.",
  kind: "mutate",
  params: z.object({
    frameId: z.string().min(1),
  }),
  handler: ({ frameId }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      frames: prev.frames.filter((f) => f.id !== frameId),
    }));
    return { removed: frameId };
  },
});

register({
  name: "moodboard.addSwatch",
  title: "Add color swatch",
  summary: "Add a color palette swatch onto the Mood Board canvas",
  description: "Place a named hex color swatch chip onto the Mood Board canvas.",
  kind: "mutate",
  params: z.object({
    label: z.string().default("New Swatch"),
    hex: z.string().min(1).default("#2E7D32"),
    x: z.number().finite().default(80),
    y: z.number().finite().default(80),
  }),
  handler: ({ label, hex, x, y }) => {
    const id = newId("mbSwatch");
    store().setMoodboardLayout((prev) => ({
      ...prev,
      swatches: [
        ...prev.swatches,
        {
          id,
          label: label.trim() || hex,
          hex,
          x: snapMoodboardCoord(x, prev.snapToGrid),
          y: snapMoodboardCoord(y, prev.snapToGrid),
        },
      ],
    }));
    return { swatchId: id, hex, label };
  },
});

register({
  name: "moodboard.updateSwatch",
  title: "Update color swatch",
  summary: "Move, rename, or change the color of a Mood Board swatch",
  description: "Modify an existing Mood Board swatch position, label, or hex color.",
  kind: "mutate",
  params: z.object({
    swatchId: z.string().min(1),
    label: z.string().optional(),
    hex: z.string().optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
  }),
  handler: ({ swatchId, label, hex, x, y }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      swatches: prev.swatches.map((sw) =>
        sw.id === swatchId
          ? {
              ...sw,
              label: label !== undefined ? label.trim() || sw.label : sw.label,
              hex: hex ?? sw.hex,
              x: x !== undefined ? snapMoodboardCoord(x, prev.snapToGrid) : sw.x,
              y: y !== undefined ? snapMoodboardCoord(y, prev.snapToGrid) : sw.y,
            }
          : sw,
      ),
    }));
    return { updated: swatchId };
  },
});

register({
  name: "moodboard.removeSwatch",
  title: "Remove color swatch",
  summary: "Delete a color swatch from the Mood Board canvas",
  description: "Remove a color palette swatch from the active sheet's Mood Board.",
  kind: "mutate",
  params: z.object({
    swatchId: z.string().min(1),
  }),
  handler: ({ swatchId }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      swatches: prev.swatches.filter((sw) => sw.id !== swatchId),
    }));
    return { removed: swatchId };
  },
});

register({
  name: "moodboard.setBackground",
  title: "Set mood board canvas background",
  summary: "Choose canvas texture (dots, grid, plain, or cork) and snap-to-grid",
  description: "Configure Mood Board backdrop style and grid snapping.",
  kind: "mutate",
  params: z.object({
    background: z.enum(MOODBOARD_BACKGROUNDS).optional(),
    snapToGrid: z.boolean().optional(),
  }),
  handler: ({ background, snapToGrid }) => {
    let savedBg = currentMoodboard().background;
    let savedSnap = currentMoodboard().snapToGrid;
    store().setMoodboardLayout((prev) => {
      savedBg = background ?? prev.background;
      savedSnap = snapToGrid ?? prev.snapToGrid;
      return { ...prev, background: savedBg, snapToGrid: savedSnap };
    });
    return { background: savedBg, snapToGrid: savedSnap };
  },
});

register({
  name: "moodboard.autoArrange",
  title: "Auto-arrange mood board cards",
  summary: "Tidy Mood Board cards into a masonry, uniform grid, or compact pinboard layout",
  description: "Recompute non-overlapping positions for all visible Mood Board cards in a single undo step.",
  kind: "mutate",
  params: z.object({
    style: z.enum(["masonry", "grid", "compact"]).default("masonry"),
  }),
  handler: ({ style }) => {
    const s = store();
    const rowIds = s.sheet.rows.map((r) => String(r.id));
    s.setMoodboardLayout((prev) => ({
      ...prev,
      cards: computeMoodboardArrange(rowIds, { style, existing: prev.cards }),
    }));
    return { style, count: rowIds.length };
  },
});

register({
  name: "moodboard.addFileCard",
  title: "Pin file as mood board card",
  summary: "Create a Mood Board card (or update an existing row) from an image, PDF, drawing, or file",
  description:
    "Attach a dropped or picked file (image, PDF, CAD drawing, spec) to a new or existing row, generate a visual thumbnail when supported, and place the card on the Mood Board canvas.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    name: z.string().min(1),
    mime: z.string().optional(),
    bytes: z.number().int().nonnegative().optional(),
    dataUrl: z.string().min(1),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    caption: z.string().optional(),
    frame: z.enum(MOODBOARD_FRAMES).optional(),
  }),
  handler: async ({ rowId, name, mime, bytes, dataUrl, x, y, caption, frame }) => {
    const s = store();
    const cleanName = name.trim();
    const resolvedMime = mime || (isPdfFileName(cleanName) ? "application/pdf" : "application/octet-stream");
    const actualBytes = bytes ?? estimateDataUrlBytes(dataUrl);
    const sizeCheck = validateAttachmentSize(actualBytes);
    if ("error" in sizeCheck) return sizeCheck;

    const isImg = isPreviewableImageName(cleanName, resolvedMime);
    const isPdf = isPdfFileName(cleanName, resolvedMime);
    const isDrawing = isDrawingFileName(cleanName);

    let targetRowId = rowId;
    const isNewRow = !targetRowId;
    if (targetRowId && !s.sheet.rows.some((r) => String(r.id) === targetRowId)) {
      return { error: `No row ${targetRowId} on this sheet.` };
    }

    let mediaCandidate: ReturnType<typeof MediaSchema.parse> | null = null;
    if (isImg || isPdf) {
      if (isImg && resolvedMime === "image/svg+xml") {
        mediaCandidate = MediaSchema.parse({
          id: newId("media"),
          rowId: targetRowId ?? "pending",
          name: cleanName,
          caption: caption ?? "",
          src: dataUrl,
          width: 400,
          height: 280,
          bytes: actualBytes,
          thumb: dataUrl,
          original: null,
          addedAt: new Date().toISOString(),
        });
      } else {
        try {
          const { prepareImage } = await import("../milestoneMap");
          const prepared = await prepareImage(dataUrl, {}, isPdf ? { page: 1 } : undefined);
          if (!("error" in prepared)) {
            mediaCandidate = MediaSchema.parse({
              id: newId("media"),
              rowId: targetRowId ?? "pending",
              name: cleanName,
              caption: caption ?? "",
              src: prepared.src,
              width: prepared.width,
              height: prepared.height,
              bytes: prepared.bytes,
              thumb: prepared.thumb,
              original: prepared.original,
              addedAt: new Date().toISOString(),
            });
          } else if (isImg) {
            // Fallback to raw image data URL when headless or SVG/WebP without canvas
            mediaCandidate = MediaSchema.parse({
              id: newId("media"),
              rowId: targetRowId ?? "pending",
              name: cleanName,
              caption: caption ?? "",
              src: dataUrl,
              width: 320,
              height: 220,
              bytes: actualBytes,
              thumb: dataUrl,
              original: null,
              addedAt: new Date().toISOString(),
            });
          }
        } catch {
          if (isImg) {
            mediaCandidate = MediaSchema.parse({
              id: newId("media"),
              rowId: targetRowId ?? "pending",
              name: cleanName,
              caption: caption ?? "",
              src: dataUrl,
              width: 320,
              height: 220,
              bytes: actualBytes,
              thumb: dataUrl,
              original: null,
              addedAt: new Date().toISOString(),
            });
          }
        }
      }
    }

    let placedCoords = { x: 64, y: 64 };
    s.runAsOneStep(() => {
      const st = store();
      if (!targetRowId) {
        const created = st.addRow(undefined, "below");
        targetRowId = String(created);
        const titleCol = st.sheet.columns[0];
        if (titleCol) st.setCell(created, titleCol.id, stripExt(cleanName));
      }
      const attachment = RowAttachmentSchema.parse({
        id: newId("attachment"),
        rowId: targetRowId,
        name: cleanName,
        mime: resolvedMime,
        bytes: actualBytes,
        dataUrl,
        caption: caption ?? "",
        addedAt: new Date().toISOString(),
        addedBy: "",
      });
      st.attachRowFile(attachment);
      if (mediaCandidate) {
        st.addMedia({ ...mediaCandidate, rowId: targetRowId });
      }
      st.setMoodboardLayout((prev) => {
        const existingCount = Object.keys(prev.cards).length;
        const defaultX = 48 + (existingCount % 4) * 270;
        const defaultY = 56 + Math.floor(existingCount / 4) * 246;
        const px = snapMoodboardCoord(x ?? defaultX, prev.snapToGrid);
        const py = snapMoodboardCoord(y ?? defaultY, prev.snapToGrid);
        placedCoords = { x: px, y: py };
        const chosenFrame = frame ?? prev.cards[targetRowId!]?.frame ?? (isDrawing ? "blueprint" : "card");
        return {
          ...prev,
          cards: {
            ...prev.cards,
            [targetRowId!]: {
              ...(prev.cards[targetRowId!] ?? { w: 248, h: mediaCandidate ? 236 : 192 }),
              x: px,
              y: py,
              w: prev.cards[targetRowId!]?.w ?? 248,
              h: prev.cards[targetRowId!]?.h ?? (mediaCandidate ? 236 : 192),
              z: nextCardZ(prev),
              frame: chosenFrame,
            },
          },
        };
      });
    });

    return {
      rowId: targetRowId,
      created: isNewRow,
      name: cleanName,
      hasPreview: Boolean(mediaCandidate),
      ...placedCoords,
    };
  },
});

register({
  name: "moodboard.summary",
  title: "Read mood board summary",
  summary: "Return cards, frames, swatches, and canvas settings on the active Mood Board",
  description: "Inspect placed cards, frames, swatches, and background configuration on the active sheet.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
    const m = currentMoodboard();
    return {
      background: m.background,
      snapToGrid: m.snapToGrid,
      cardCount: Object.keys(m.cards).length,
      frameCount: m.frames.length,
      swatchCount: m.swatches.length,
      cards: m.cards,
      frames: m.frames,
      swatches: m.swatches,
    };
  },
});
