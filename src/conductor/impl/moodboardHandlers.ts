import { store } from "./handlerHelpers";
import { applyMoodboardPaletteSwatches } from "../../model/moodboardPalette";
import { valuesFor } from "../../model/dropdownValues";
import { mergeExportHeaderWithBrand } from "../../model/studioBrand";
import { useStudioBrandStore } from "../../state/studioBrandStore";
import { useMaterialLibraryStore } from "../../state/materialLibraryStore";
import { useStudioModeStore } from "../../state/studioModeStore";
import {
  alignMoodboardCards,
  alignMoodboardSelection,
  alignMoodboardSwatches,
  arrangeMoodboardSelectionGrid,
  distributeMoodboardSelection,
  autoKeyMoodboardSpecs,
  batchUpdateMoodboardCards,
  captureMoodboardRevision,
  computeMoodboardArrange,
  computeMoodboardCardHeightForRatio,
  defaultMoodboardLayout,
  deleteMoodboardRevision,
  distributeMoodboardCards,
  duplicateMoodboardNonCardItems,
  fitMoodboardFrameToContents,
  groupMoodboardItems,
  isDrawingFileName,
  isPdfFileName,
  isPreviewableImageName,
  matchMoodboardCardSizes,
  restoreMoodboardRevision,
  MoodboardConnectorSchema,
  MoodboardPinSchema,
  MoodboardShapeSchema,
  MoodboardStrokeSchema,
  nextMoodboardTopZ,
  parseClientHandoutFeedback,
  parseMoodboardTemplate,
  reorderMoodboardItemZ,
  reorderMoodboardSelectionZ,
  serializeMoodboardTemplate,
  snapMoodboardCoord,
  ungroupMoodboardItems,
  type MoodboardCardLayout,
  type MoodboardLayout,
  type MoodboardZDirection,
  type MoodboardZTarget,
} from "../../model/moodboard";
import { newId } from "../../model/ids";
import { estimateDataUrlBytes, RowAttachmentSchema, validateAttachmentSize } from "../../model/attachment";
import { MediaSchema } from "../../model/milestoneMap";
import { useBoardViewStore } from "../../state/boardViewStore";
import { useCommentsStore } from "../../state/commentsStore";
import { usePresentationDeckStore } from "../../state/presentationDeckStore";
import { bytesToBase64 } from "../../sync/publish";

function currentMoodboard(): MoodboardLayout {
  return store().sheet.moodboard ?? defaultMoodboardLayout();
}
function currentRowIds(): string[] {
  return store().sheet.rows.map((r) => String(r.id));
}
function nextCardZ(layout: MoodboardLayout): number {
  return nextMoodboardTopZ(layout, currentRowIds());
}
function zDirectionFromFlags(flags: {
  bringToFront?: boolean;
  sendToBack?: boolean;
  bringForward?: boolean;
  sendBackward?: boolean;
}): MoodboardZDirection | null {
  if (flags.bringToFront) return "front";
  if (flags.sendToBack) return "back";
  if (flags.bringForward) return "forward";
  if (flags.sendBackward) return "backward";
  return null;
}
function stripExt(name: string): string {
  const cleaned = name.trim();
  const dot = cleaned.lastIndexOf(".");
  if (dot > 0) return cleaned.slice(0, dot);
  return cleaned || "Untitled Item";
}

import type * as _AT from "../actions/moodboardActions";

export const h_board_setMode: (args: _AT.P_board_setMode) => unknown = ({ mode }) => {
    useBoardViewStore.getState().setMode(mode);
    return { mode };
  };
export const h_moodboard_placeCard: (args: _AT.P_moodboard_placeCard) => unknown = ({ rowId, x, y, w, h, z, frame, bgColor, pinned, hidden, imageFit, imagePosition, aspectRatio, caption, specKey, approval, bringToFront, sendToBack, bringForward, sendBackward }) => {
    const s = store();
    if (!s.sheet.rows.some((r) => String(r.id) === rowId)) {
      return { error: `No row ${rowId} on this sheet.` };
    }
    const rowIds = s.sheet.rows.map((r) => String(r.id));
    const zDir = zDirectionFromFlags({ bringToFront, sendToBack, bringForward, sendBackward });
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
      const nextZ = z !== undefined ? z : existing.z;
      const nextW = w ?? existing.w;
      const nextRatio = aspectRatio ?? existing.aspectRatio;
      const computedH =
        h !== undefined
          ? h
          : aspectRatio !== undefined && aspectRatio !== "free"
            ? computeMoodboardCardHeightForRatio(nextW, aspectRatio, existing.h)
            : existing.h;
      const nextCard: MoodboardCardLayout = {
        ...existing,
        x: snappedX,
        y: snappedY,
        w: nextW,
        h: computedH,
        z: nextZ,
        frame: frame ?? existing.frame,
      };
      if (bgColor === null) delete nextCard.bgColor;
      else if (bgColor !== undefined) nextCard.bgColor = bgColor;
      if (pinned !== undefined) {
        if (pinned) nextCard.pinned = true;
        else delete nextCard.pinned;
      }
      if (hidden !== undefined) {
        if (hidden) nextCard.hidden = true;
        else delete nextCard.hidden;
      }
      if (imageFit !== undefined) nextCard.imageFit = imageFit;
      if (imagePosition !== undefined) nextCard.imagePosition = imagePosition;
      if (nextRatio !== undefined) nextCard.aspectRatio = nextRatio;
      if (caption === null) delete nextCard.caption;
      else if (caption !== undefined) {
        const cleanCap = caption.trim();
        if (cleanCap) nextCard.caption = cleanCap;
        else delete nextCard.caption;
      }
      if (specKey === null) delete nextCard.specKey;
      else if (specKey !== undefined) {
        const cleanKey = specKey.trim().slice(0, 16);
        if (cleanKey) nextCard.specKey = cleanKey;
        else delete nextCard.specKey;
      }
      if (approval === null) delete nextCard.approval;
      else if (approval !== undefined) nextCard.approval = approval;
      const nextLayout: MoodboardLayout = {
        ...prev,
        cards: {
          ...prev.cards,
          [rowId]: nextCard,
        },
      };
      const reordered = zDir
        ? reorderMoodboardItemZ(nextLayout, rowIds, { kind: "card", id: rowId }, zDir)
        : nextLayout;
      resultCard = reordered.cards[rowId] ?? nextCard;
      return reordered;
    });
    if (approval !== undefined) {
      const latest = store();
      const statusCol = latest.sheet.columns.find((c) => c.type === "dropdown" && /^status$/i.test(c.name.trim()));
      const values = statusCol ? valuesFor(statusCol) : [];
      if (statusCol && values.length > 0) {
        const candidates =
          approval === "approved"
            ? ["Approved", "Done", "Complete"]
            : approval === "revise"
              ? ["In Review", "Revise", "In Progress"]
              : approval === "hold"
                ? ["To Do", "Hold", "On Hold"]
                : [];
        const matched = candidates.find((c) => values.includes(c));
        if (matched) {
          latest.setCell(rowId as never, statusCol.id, matched);
        }
      }
    }
    return { rowId, card: resultCard };
  };
export const h_moodboard_addFrame: (args: _AT.P_moodboard_addFrame) => unknown = ({ title, x, y, w, h, color }) => {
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
  };
export const h_moodboard_updateFrame: (args: _AT.P_moodboard_updateFrame) => unknown = ({ frameId, title, x, y, w, h, color, z, bringToFront, sendToBack, bringForward, sendBackward }) => {
    const cur = currentMoodboard();
    const existing = cur.frames.find((f) => f.id === frameId);
    if (!existing) {
      return { error: `No design board frame ${frameId}.` };
    }
    const zDir = zDirectionFromFlags({ bringToFront, sendToBack, bringForward, sendBackward });
    const rowIds = currentRowIds();
    store().setMoodboardLayout((prev) => {
      const f = prev.frames.find((item) => item.id === frameId);
      if (!f) return prev;
      const nextTitle = title !== undefined ? title.trim() || f.title : f.title;
      const nextX = x !== undefined ? snapMoodboardCoord(x, prev.snapToGrid) : f.x;
      const nextY = y !== undefined ? snapMoodboardCoord(y, prev.snapToGrid) : f.y;
      const nextW = w ?? f.w;
      const nextH = h ?? f.h;
      const nextColor = color ?? f.color;
      const nextZ = z !== undefined ? z : f.z;
      const unchanged =
        !zDir &&
        nextTitle === f.title &&
        nextX === f.x &&
        nextY === f.y &&
        nextW === f.w &&
        nextH === f.h &&
        nextColor === f.color &&
        nextZ === f.z;
      if (unchanged) {
        return prev;
      }
      const nextLayout: MoodboardLayout = {
        ...prev,
        frames: prev.frames.map((item) =>
          item.id === frameId
            ? {
                ...item,
                title: nextTitle,
                x: nextX,
                y: nextY,
                w: nextW,
                h: nextH,
                color: nextColor,
                ...(nextZ !== undefined ? { z: nextZ } : {}),
              }
            : item,
        ),
      };
      return zDir
        ? reorderMoodboardItemZ(nextLayout, rowIds, { kind: "frame", id: frameId }, zDir)
        : nextLayout;
    });
    return { updated: frameId };
  };
export const h_moodboard_removeFrame: (args: _AT.P_moodboard_removeFrame) => unknown = ({ frameId }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      frames: prev.frames.filter((f) => f.id !== frameId),
    }));
    return { removed: frameId };
  };
export const h_moodboard_addSwatch: (args: _AT.P_moodboard_addSwatch) => unknown = ({ label, hex, spec, supplier, unitCost, unit, leadTimeWeeks, x, y }) => {
    const id = newId("mbSwatch");
    const cleanSpec = spec?.trim() || undefined;
    const cleanSupplier = supplier?.trim() || undefined;
    const cleanUnit = unit?.trim().slice(0, 24) || undefined;
    store().setMoodboardLayout((prev) => ({
      ...prev,
      swatches: [
        ...prev.swatches,
        {
          id,
          label: label.trim() || hex,
          hex,
          ...(cleanSpec ? { spec: cleanSpec } : {}),
          ...(cleanSupplier ? { supplier: cleanSupplier } : {}),
          ...(unitCost !== undefined ? { unitCost } : {}),
          ...(cleanUnit ? { unit: cleanUnit } : {}),
          ...(leadTimeWeeks !== undefined ? { leadTimeWeeks } : {}),
          x: snapMoodboardCoord(x, prev.snapToGrid),
          y: snapMoodboardCoord(y, prev.snapToGrid),
          z: nextMoodboardTopZ(prev, currentRowIds()),
        },
      ],
    }));
    return { swatchId: id, hex, label };
  };
export const h_moodboard_updateSwatch: (args: _AT.P_moodboard_updateSwatch) => unknown = ({ swatchId, label, hex, spec, specKey, supplier, unitCost, unit, leadTimeWeeks, textureUrl, width, layout, x, y, z, bringToFront, sendToBack, bringForward, sendBackward }) => {
    const zDir = zDirectionFromFlags({ bringToFront, sendToBack, bringForward, sendBackward });
    const rowIds = currentRowIds();
    store().setMoodboardLayout((prev) => {
      const sw = prev.swatches.find((item) => item.id === swatchId);
      if (!sw) return prev;
      const nextLabel = label !== undefined ? label.trim() || sw.label : sw.label;
      const nextHex = hex ?? sw.hex;
      const nextSpec = spec !== undefined ? spec.trim() || undefined : sw.spec;
      const nextSpecKey = specKey === null ? undefined : specKey !== undefined ? specKey.trim().slice(0, 16) || undefined : sw.specKey;
      const nextSupplier = supplier === null ? undefined : supplier !== undefined ? supplier.trim() || undefined : sw.supplier;
      const nextUnitCost = unitCost === null ? undefined : unitCost !== undefined ? unitCost : sw.unitCost;
      const nextUnit = unit === null ? undefined : unit !== undefined ? unit.trim().slice(0, 24) || undefined : sw.unit;
      const nextLead = leadTimeWeeks === null ? undefined : leadTimeWeeks !== undefined ? leadTimeWeeks : sw.leadTimeWeeks;
      const nextTexture = textureUrl !== undefined ? (textureUrl?.trim() ? textureUrl.trim() : undefined) : sw.textureUrl;
      const nextWidth = width !== undefined ? Math.max(160, Math.min(360, Math.round(width))) : sw.width;
      const nextLayout = layout ?? sw.layout;
      const nextX = x !== undefined ? snapMoodboardCoord(x, prev.snapToGrid) : sw.x;
      const nextY = y !== undefined ? snapMoodboardCoord(y, prev.snapToGrid) : sw.y;
      const nextZ = z !== undefined ? z : sw.z;
      if (
        !zDir &&
        nextLabel === sw.label &&
        nextHex === sw.hex &&
        nextSpec === sw.spec &&
        nextSpecKey === sw.specKey &&
        nextSupplier === sw.supplier &&
        nextUnitCost === sw.unitCost &&
        nextUnit === sw.unit &&
        nextLead === sw.leadTimeWeeks &&
        nextTexture === sw.textureUrl &&
        nextWidth === sw.width &&
        nextLayout === sw.layout &&
        nextX === sw.x &&
        nextY === sw.y &&
        nextZ === sw.z
      ) {
        return prev;
      }
      const nextBoard: MoodboardLayout = {
        ...prev,
        swatches: prev.swatches.map((item) =>
          item.id === swatchId
            ? {
                ...item,
                label: nextLabel,
                hex: nextHex,
                ...(spec !== undefined ? { spec: nextSpec } : {}),
                ...(specKey !== undefined ? { specKey: nextSpecKey } : {}),
                ...(supplier !== undefined ? { supplier: nextSupplier } : {}),
                ...(unitCost !== undefined ? { unitCost: nextUnitCost } : {}),
                ...(unit !== undefined ? { unit: nextUnit } : {}),
                ...(leadTimeWeeks !== undefined ? { leadTimeWeeks: nextLead } : {}),
                ...(textureUrl !== undefined ? { textureUrl: nextTexture } : {}),
                ...(width !== undefined ? { width: nextWidth } : {}),
                ...(layout !== undefined ? { layout: nextLayout } : {}),
                ...(nextZ !== undefined ? { z: nextZ } : {}),
                x: nextX,
                y: nextY,
              }
            : item,
        ),
      };
      return zDir
        ? reorderMoodboardItemZ(nextBoard, rowIds, { kind: "swatch", id: swatchId }, zDir)
        : nextBoard;
    });
    return { updated: swatchId };
  };
export const h_moodboard_removeSwatch: (args: _AT.P_moodboard_removeSwatch) => unknown = ({ swatchId }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      swatches: prev.swatches.filter((sw) => sw.id !== swatchId),
    }));
    return { removed: swatchId };
  };
export const h_moodboard_importPalette: (args: _AT.P_moodboard_importPalette) => unknown = ({ swatches, replace }) => {
    let added = 0;
    let total = 0;
    store().setMoodboardLayout((prev) => {
      const next = applyMoodboardPaletteSwatches(prev.swatches, swatches, {
        replace,
        snapToGrid: prev.snapToGrid,
      });
      added = next.added;
      total = next.swatches.length;
      return { ...prev, swatches: next.swatches };
    });
    return { added, total };
  };
export const h_moodboard_setBackground: (args: _AT.P_moodboard_setBackground) => unknown = ({ background, snapToGrid }) => {
    let savedBg = currentMoodboard().background;
    let savedSnap = currentMoodboard().snapToGrid;
    store().setMoodboardLayout((prev) => {
      savedBg = background ?? prev.background;
      savedSnap = snapToGrid ?? prev.snapToGrid;
      return { ...prev, background: savedBg, snapToGrid: savedSnap };
    });
    return { background: savedBg, snapToGrid: savedSnap };
  };
export const h_moodboard_autoArrange: (args: _AT.P_moodboard_autoArrange) => unknown = ({ style }) => {
    const s = store();
    const rowIds = s.sheet.rows.map((r) => String(r.id));
    s.setMoodboardLayout((prev) => ({
      ...prev,
      cards: computeMoodboardArrange(rowIds, { style, existing: prev.cards }),
    }));
    return { style, count: rowIds.length };
  };
export const h_moodboard_addFileCard: (args: _AT.P_moodboard_addFileCard) => unknown = async ({ rowId, name, mime, bytes, dataUrl, x, y, caption, frame, pdfPage }) => {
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
          const prepared = await prepareImage(dataUrl, {}, isPdf ? { page: pdfPage } : undefined);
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
  };
export const h_moodboard_summary = () => {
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
  };
export const h_moodboard_exportPdf: (args: _AT.P_moodboard_exportPdf) => unknown = async ({ size, title, titleBlock, perSection }) => {
    const { sheet } = store();
    const brand = useStudioBrandStore.getState().brand;
    const effHdr = mergeExportHeaderWithBrand(sheet.moodboard?.exportHeader, brand);
    const brandedSheet = {
      ...sheet,
      moodboard: {
        ...(sheet.moodboard ?? defaultMoodboardLayout()),
        exportHeader: {
          ...(effHdr.clientName ? { clientName: effHdr.clientName } : {}),
          ...(effHdr.subtitle ? { subtitle: effHdr.subtitle } : {}),
          ...(effHdr.logoDataUrl ? { logoDataUrl: effHdr.logoDataUrl } : {}),
        },
      },
    };
    const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { moodboardPage, moodboardSectionPages }, { pagesToPdf }] =
      await Promise.all([
        import("../../output/faceStore"),
        import("../../output/moodboard"),
        import("../../output/pdf"),
      ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const input = {
      sheet: brandedSheet,
      style: { size, family: SHIPPED_FAMILY, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined },
      title,
      embedSvg: false,
      titleBlock,
    };
    const pages = perSection ? moodboardSectionPages(input) : [moodboardPage(input)];
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    return {
      board: title?.trim() || sheet.name || "Design Board",
      size,
      pages: pages.length,
      bytes: bytes.length,
      base64: bytesToBase64(bytes),
    };
  };
export const h_moodboard_exportSvg: (args: _AT.P_moodboard_exportSvg) => unknown = async ({ size, title, layered, titleBlock }) => {
    const { sheet } = store();
    const brand = useStudioBrandStore.getState().brand;
    const effHdr = mergeExportHeaderWithBrand(sheet.moodboard?.exportHeader, brand);
    const brandedSheet = {
      ...sheet,
      moodboard: {
        ...(sheet.moodboard ?? defaultMoodboardLayout()),
        exportHeader: {
          ...(effHdr.clientName ? { clientName: effHdr.clientName } : {}),
          ...(effHdr.subtitle ? { subtitle: effHdr.subtitle } : {}),
          ...(effHdr.logoDataUrl ? { logoDataUrl: effHdr.logoDataUrl } : {}),
        },
      },
    };
    const [{ ensureFamilyLoaded, faceMeasurer, SHIPPED_FAMILY }, { moodboardPage }, { pagesToSvg }] = await Promise.all([
      import("../../output/faceStore"),
      import("../../output/moodboard"),
      import("../../output/svg"),
    ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const boardName = title?.trim() || sheet.name || "Design Board";
    const page = moodboardPage({
      sheet: brandedSheet,
      style: { size, family: SHIPPED_FAMILY, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined },
      title: boardName,
      embedSvg: true,
      titleBlock,
    });
    const document = pagesToSvg([page], layered ? { layered: true, title: boardName } : undefined)[0] ?? "";
    return {
      board: boardName,
      size,
      document,
    };
  };
export const h_moodboard_exportPng: (args: _AT.P_moodboard_exportPng) => unknown = async ({ size, title, scale, titleBlock }) => {
    if (typeof document === "undefined") {
      return { error: "PNG needs a canvas to rasterise into, so this one only works with the app running. Use moodboard.exportSvg headless." };
    }
    const { sheet } = store();
    const brand = useStudioBrandStore.getState().brand;
    const effHdr = mergeExportHeaderWithBrand(sheet.moodboard?.exportHeader, brand);
    const brandedSheet = {
      ...sheet,
      moodboard: {
        ...(sheet.moodboard ?? defaultMoodboardLayout()),
        exportHeader: {
          ...(effHdr.clientName ? { clientName: effHdr.clientName } : {}),
          ...(effHdr.subtitle ? { subtitle: effHdr.subtitle } : {}),
          ...(effHdr.logoDataUrl ? { logoDataUrl: effHdr.logoDataUrl } : {}),
        },
      },
    };
    const [{ ensureFamilyLoaded, faceMeasurer, SHIPPED_FAMILY }, { moodboardPage }, { pageToPng }] = await Promise.all([
      import("../../output/faceStore"),
      import("../../output/moodboard"),
      import("../../output/png"),
    ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const boardName = title?.trim() || sheet.name || "Design Board";
    const page = moodboardPage({
      sheet: brandedSheet,
      style: { size, family: SHIPPED_FAMILY, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined },
      title: boardName,
      embedSvg: true,
      titleBlock,
    });
    const blob = await pageToPng(page, { scale });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      board: boardName,
      size,
      bytes: bytes.byteLength,
      dataUrl: `data:image/png;base64,${bytesToBase64(bytes)}`,
    };
  };
export const h_moodboard_exportPptx: (args: _AT.P_moodboard_exportPptx) => unknown = async ({ size, title }) => {
    const { sheet } = store();
    const brand = useStudioBrandStore.getState().brand;
    const effHdr = mergeExportHeaderWithBrand(sheet.moodboard?.exportHeader, brand);
    const brandedSheet = {
      ...sheet,
      moodboard: {
        ...(sheet.moodboard ?? defaultMoodboardLayout()),
        exportHeader: {
          ...(effHdr.clientName ? { clientName: effHdr.clientName } : {}),
          ...(effHdr.subtitle ? { subtitle: effHdr.subtitle } : {}),
          ...(effHdr.logoDataUrl ? { logoDataUrl: effHdr.logoDataUrl } : {}),
        },
      },
    };
    const [{ ensureFamilyLoaded, faceMeasurer, SHIPPED_FAMILY }, { moodboardPage }, { pagesToPptx }] = await Promise.all([
      import("../../output/faceStore"),
      import("../../output/moodboard"),
      import("../../output/pptx"),
    ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const boardName = title?.trim() || sheet.name || "Design Board";
    const page = moodboardPage({
      sheet: brandedSheet,
      style: { size, family: SHIPPED_FAMILY, measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined },
      title: boardName,
      embedSvg: false,
    });
    const bytes = pagesToPptx([page], { title: boardName });
    return {
      board: boardName,
      size,
      pages: 1,
      bytes: bytes.length,
      base64: bytesToBase64(bytes),
    };
  };
export const h_moodboard_addConnector: (args: _AT.P_moodboard_addConnector) => unknown = ({ fromRowId, toRowId, label, color, style, arrow }) => {
    if (fromRowId === toRowId) return { error: "Pick two different cards to connect." };
    const s = store();
    const hasFrom = s.sheet.rows.some((r) => String(r.id) === fromRowId);
    const hasTo = s.sheet.rows.some((r) => String(r.id) === toRowId);
    if (!hasFrom || !hasTo) return { error: "Both endpoints must be cards on this sheet." };
    const conn = MoodboardConnectorSchema.parse({
      id: newId("mbConn"),
      fromRowId,
      toRowId,
      label,
      color,
      style,
      arrow,
    });
    s.setMoodboardLayout((prev) => ({
      ...prev,
      connectors: [...(prev.connectors ?? []), conn],
    }));
    return { connectorId: conn.id, fromRowId, toRowId };
  };
export const h_moodboard_updateConnector: (args: _AT.P_moodboard_updateConnector) => unknown = ({ connectorId, label, color, style, arrow }) => {
    const cur = currentMoodboard();
    if (!(cur.connectors ?? []).some((c) => c.id === connectorId)) {
      return { error: `No design board connector ${connectorId}.` };
    }
    store().setMoodboardLayout((prev) => ({
      ...prev,
      connectors: (prev.connectors ?? []).map((c) =>
        c.id === connectorId
          ? {
              ...c,
              label: label !== undefined ? label : c.label,
              color: color !== undefined ? color : c.color,
              style: style !== undefined ? style : c.style,
              arrow: arrow !== undefined ? arrow : c.arrow,
            }
          : c,
      ),
    }));
    return { connectorId };
  };
export const h_moodboard_removeConnector: (args: _AT.P_moodboard_removeConnector) => unknown = ({ connectorId }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      connectors: (prev.connectors ?? []).filter((c) => c.id !== connectorId),
    }));
    return { removed: connectorId };
  };
export const h_moodboard_alignCards: (args: _AT.P_moodboard_alignCards) => unknown = ({ rowIds, shapeIds, swatchIds, pinIds, edge }) => {
    const total = rowIds.length + (shapeIds?.length ?? 0) + (swatchIds?.length ?? 0) + (pinIds?.length ?? 0);
    if (total < 2) return { edge, count: 0 };
    const hasMixed = Boolean(shapeIds?.length || swatchIds?.length || pinIds?.length);
    store().setMoodboardLayout((prev) =>
      hasMixed
        ? alignMoodboardSelection(prev, { rowIds, shapeIds, swatchIds, pinIds }, edge, prev.snapToGrid)
        : { ...prev, cards: alignMoodboardCards(prev.cards, rowIds, edge, prev.snapToGrid) },
    );
    return { edge, count: total };
  };
export const h_moodboard_distributeCards: (args: _AT.P_moodboard_distributeCards) => unknown = ({ rowIds, shapeIds, swatchIds, pinIds, axis }) => {
    const total = rowIds.length + (shapeIds?.length ?? 0) + (swatchIds?.length ?? 0) + (pinIds?.length ?? 0);
    if (total < 3) return { axis, count: 0 };
    const hasMixed = Boolean(shapeIds?.length || swatchIds?.length || pinIds?.length);
    store().setMoodboardLayout((prev) =>
      hasMixed
        ? distributeMoodboardSelection(prev, { rowIds, shapeIds, swatchIds, pinIds }, axis, prev.snapToGrid)
        : { ...prev, cards: distributeMoodboardCards(prev.cards, rowIds, axis, prev.snapToGrid) },
    );
    return { axis, count: total };
  };
export const h_moodboard_matchCardSize: (args: _AT.P_moodboard_matchCardSize) => unknown = ({ rowIds, axis }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      cards: matchMoodboardCardSizes(prev.cards, rowIds, axis),
    }));
    return { axis, count: rowIds.length };
  };
export const h_moodboard_addStroke: (args: _AT.P_moodboard_addStroke) => unknown = ({ mode, color, width, points }) => {
    const stroke = MoodboardStrokeSchema.parse({
      id: newId("mbStroke"),
      mode,
      color,
      width: width ?? (mode === "highlighter" ? 16 : 3),
      points: points.map(([x, y]: [number, number]) => [Math.round(x), Math.round(y)]),
    });
    store().setMoodboardLayout((prev) => ({
      ...prev,
      strokes: [...(prev.strokes ?? []), stroke],
    }));
    return { strokeId: stroke.id, mode };
  };
export const h_moodboard_removeStroke: (args: _AT.P_moodboard_removeStroke) => unknown = ({ strokeId }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      strokes: (prev.strokes ?? []).filter((s) => s.id !== strokeId),
    }));
    return { removed: strokeId };
  };
export const h_moodboard_clearStrokes = () => {
    const before = (currentMoodboard().strokes ?? []).length;
    store().setMoodboardLayout((prev) => ({ ...prev, strokes: [] }));
    return { cleared: before };
  };
export const h_moodboard_addShape: (args: _AT.P_moodboard_addShape) => unknown = ({ kind, x, y, w, h, text, color, fill, fontSize, fontFamily, letterSpacing }) => {
    const layout = currentMoodboard();
    const shape = MoodboardShapeSchema.parse({
      id: newId("mbShape"),
      kind,
      x: snapMoodboardCoord(Math.max(0, x), layout.snapToGrid),
      y: snapMoodboardCoord(Math.max(0, y), layout.snapToGrid),
      w,
      h,
      text: text || (kind === "text" ? "Label" : kind === "callout" ? "Callout" : ""),
      color,
      fill: fill ?? (kind === "callout" ? "#fef9c3" : null),
      fontSize,
      ...(fontFamily ? { fontFamily } : {}),
      ...(letterSpacing !== undefined ? { letterSpacing } : {}),
      z: nextMoodboardTopZ(layout, currentRowIds()),
    });
    store().setMoodboardLayout((prev) => ({
      ...prev,
      shapes: [...(prev.shapes ?? []), { ...shape, z: nextMoodboardTopZ(prev, currentRowIds()) }],
    }));
    return { shapeId: shape.id, kind: shape.kind };
  };
export const h_moodboard_updateShape: (args: _AT.P_moodboard_updateShape) => unknown = ({ shapeId, kind, x, y, w, h, text, color, fill, fontSize, fontFamily, letterSpacing, locked, hidden, z, bringToFront, sendToBack, bringForward, sendBackward }) => {
    const exists = (currentMoodboard().shapes ?? []).some((s) => s.id === shapeId);
    if (!exists) return { error: `No shape "${shapeId}" on the Design Board.` };
    const zDir = zDirectionFromFlags({ bringToFront, sendToBack, bringForward, sendBackward });
    const rowIds = currentRowIds();
    store().setMoodboardLayout((prev) => {
      const shapes = prev.shapes ?? [];
      const curShape = shapes.find((s) => s.id === shapeId);
      if (!curShape) return prev;
      const nextShape = {
        ...curShape,
        ...(kind !== undefined ? { kind } : {}),
        ...(x !== undefined ? { x: snapMoodboardCoord(Math.max(0, x), prev.snapToGrid) } : {}),
        ...(y !== undefined ? { y: snapMoodboardCoord(Math.max(0, y), prev.snapToGrid) } : {}),
        ...(w !== undefined ? { w: Math.round(w) } : {}),
        ...(h !== undefined ? { h: Math.round(h) } : {}),
        ...(text !== undefined ? { text } : {}),
        ...(color !== undefined ? { color } : {}),
        ...(fill !== undefined ? { fill } : {}),
        ...(fontSize !== undefined ? { fontSize } : {}),
        ...(fontFamily !== undefined ? { fontFamily } : {}),
        ...(letterSpacing !== undefined ? { letterSpacing } : {}),
        ...(locked !== undefined ? { locked: locked || undefined } : {}),
        ...(hidden !== undefined ? { hidden: hidden || undefined } : {}),
        ...(z !== undefined ? { z } : {}),
      };
      if (
        !zDir &&
        nextShape.kind === curShape.kind &&
        nextShape.x === curShape.x &&
        nextShape.y === curShape.y &&
        nextShape.w === curShape.w &&
        nextShape.h === curShape.h &&
        nextShape.text === curShape.text &&
        nextShape.color === curShape.color &&
        nextShape.fill === curShape.fill &&
        nextShape.fontSize === curShape.fontSize &&
        nextShape.fontFamily === curShape.fontFamily &&
        nextShape.letterSpacing === curShape.letterSpacing &&
        nextShape.locked === curShape.locked &&
        nextShape.hidden === curShape.hidden &&
        nextShape.z === curShape.z
      ) {
        return prev;
      }
      const nextBoard: MoodboardLayout = {
        ...prev,
        shapes: shapes.map((s) => (s.id !== shapeId ? s : nextShape)),
      };
      return zDir
        ? reorderMoodboardItemZ(nextBoard, rowIds, { kind: "shape", id: shapeId }, zDir)
        : nextBoard;
    });
    return { updated: shapeId };
  };
export const h_moodboard_removeShape: (args: _AT.P_moodboard_removeShape) => unknown = ({ shapeId }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      shapes: (prev.shapes ?? []).filter((s) => s.id !== shapeId),
    }));
    return { removed: shapeId };
  };
export const h_moodboard_exportTemplate: (args: _AT.P_moodboard_exportTemplate) => unknown = ({ name }) => {
    const label = name?.trim() || `${store().sheet.name} Board`;
    const json = serializeMoodboardTemplate({ name: label, layout: currentMoodboard() });
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "mood-board";
    return { filename: `${slug}.ammb`, name: label, json };
  };
export const h_moodboard_importTemplate: (args: _AT.P_moodboard_importTemplate) => unknown = ({ json }) => {
    const parsed = parseMoodboardTemplate(json);
    if (!parsed.ok) return { error: parsed.error };
    store().setMoodboardLayout((prev) => ({
      ...prev,
      background: parsed.layout.background,
      snapToGrid: parsed.layout.snapToGrid,
      frames: parsed.layout.frames,
      swatches: parsed.layout.swatches,
      shapes: parsed.layout.shapes ?? [],
      strokes: parsed.layout.strokes ?? [],
    }));
    useBoardViewStore.getState().setMode("moodboard");
    return {
      name: parsed.name,
      frames: parsed.layout.frames.length,
      swatches: parsed.layout.swatches.length,
      shapes: (parsed.layout.shapes ?? []).length,
    };
  };
export const h_moodboard_setExportHeader: (args: _AT.P_moodboard_setExportHeader) => unknown = ({ clientName, subtitle, logoDataUrl }) => {
    store().setMoodboardLayout((prev) => {
      const cur = prev.exportHeader ?? {};
      const nextClient = clientName !== undefined ? (clientName.trim() || undefined) : cur.clientName;
      const nextSub = subtitle !== undefined ? (subtitle.trim() || undefined) : cur.subtitle;
      const nextLogo = logoDataUrl !== undefined ? (logoDataUrl?.trim() || undefined) : cur.logoDataUrl;
      const hasAny = Boolean(nextClient || nextSub || nextLogo);
      return {
        ...prev,
        exportHeader: hasAny
          ? {
              ...(nextClient ? { clientName: nextClient } : {}),
              ...(nextSub ? { subtitle: nextSub } : {}),
              ...(nextLogo ? { logoDataUrl: nextLogo } : {}),
            }
          : undefined,
      };
    });
    return { updated: true };
  };
export const h_moodboard_alignSwatches: (args: _AT.P_moodboard_alignSwatches) => unknown = ({ mode }) => {
    let count = 0;
    store().setMoodboardLayout((prev) => {
      count = prev.swatches.length;
      if (count < 2) return prev;
      return {
        ...prev,
        swatches: alignMoodboardSwatches(prev.swatches, mode, prev.snapToGrid),
      };
    });
    return { mode, count };
  };
export const h_moodboard_importClientFeedback: (args: _AT.P_moodboard_importClientFeedback) => unknown = ({ payload, reviewer }) => {
    const parsed = parseClientHandoutFeedback(payload);
    if (!parsed.ok) return { error: parsed.error };
    const st = store();
    const countMatches = (candidate: typeof st.sheet) => {
      const col0 = candidate.columns[0];
      const titles = new Set(
        col0
          ? candidate.rows.map((r) => String(r.cells[col0.id] ?? "").trim().toLowerCase()).filter(Boolean)
          : [],
      );
      const ids = new Set(candidate.rows.map((r) => String(r.id)));
      let hits = 0;
      for (const item of parsed.data.items) {
        if ((item.rowId && ids.has(item.rowId)) || (item.title && titles.has(item.title.trim().toLowerCase()))) {
          hits++;
        }
      }
      return hits;
    };
    if (countMatches(st.sheet) === 0 && st.sheets.length > 1) {
      let bestSheet = st.sheet;
      let bestHits = 0;
      for (const cand of st.sheets) {
        const hits = countMatches(cand);
        if (hits > bestHits) {
          bestHits = hits;
          bestSheet = cand;
        }
      }
      if (bestHits > 0 && bestSheet.id !== st.sheet.id) {
        st.switchSheet(bestSheet.id);
      }
    }
    const sheet = store().sheet;
    const titleCol = sheet.columns[0];
    const statusCol = sheet.columns.find((c) => c.type === "dropdown" && /^status$/i.test(c.name.trim()));
    const statusValues = statusCol ? valuesFor(statusCol) : [];
    const author = (reviewer?.trim() || parsed.data.reviewer?.trim() || "Client Review").slice(0, 80);

    let updated = 0;
    let commented = 0;
    let unmatched = 0;
    let pinsAdded = 0;
    let votesRecorded = 0;

    st.runAsOneStep(() => {
      const s = store();
      const titleMap = new Map<string, string>();
      if (titleCol) {
        for (const r of s.sheet.rows) {
          const t = String(r.cells[titleCol.id] ?? "").trim().toLowerCase();
          if (t && !titleMap.has(t)) titleMap.set(t, String(r.id));
        }
      }

      const patchCards: Record<string, MoodboardCardLayout> = { ...(s.sheet.moodboard?.cards ?? {}) };
      const nextPins = [...(s.sheet.moodboard?.pins ?? [])];
      let layoutDirty = false;
      const now = Date.now();
      let pinSeq = nextPins.length + 1;

      for (const item of parsed.data.items) {
        const directRow = item.rowId && s.sheet.rows.some((r) => String(r.id) === item.rowId) ? item.rowId : null;
        const matchedRowId =
          directRow ?? (item.title ? titleMap.get(item.title.trim().toLowerCase()) ?? null : null);
        if (!matchedRowId) {
          unmatched++;
          continue;
        }
        const existingBox = patchCards[matchedRowId] ?? {
          x: 64,
          y: 64,
          w: 248,
          h: 232,
          z: Object.keys(patchCards).length + 1,
          frame: "card" as const,
        };
        if (item.approval !== undefined) {
          const nextCard = { ...existingBox };
          if (item.approval === null) delete nextCard.approval;
          else nextCard.approval = item.approval;
          patchCards[matchedRowId] = nextCard;
          layoutDirty = true;
          updated++;

          if (item.approval && statusCol && statusValues.length > 0) {
            const candidates =
              item.approval === "approved"
                ? ["Approved", "Done", "Complete"]
                : item.approval === "revise"
                  ? ["In Review", "Revise", "In Progress"]
                  : ["To Do", "Hold", "On Hold"];
            const matchedStatus = candidates.find((c) => statusValues.includes(c));
            if (matchedStatus) s.setCell(matchedRowId as never, statusCol.id, matchedStatus);
          }
        }
        if (item.pins && item.pins.length > 0) {
          for (const cp of item.pins) {
            const px = Math.round(existingBox.x + cp.xPct * existingBox.w);
            const py = Math.round(existingBox.y + cp.yPct * existingBox.h);
            const lbl = cp.label.trim() ? `${author}: ${cp.label.trim()}` : `${author} pin`;
            nextPins.push(
              MoodboardPinSchema.parse({
                id: newId("mbPin"),
                x: px,
                y: py,
                targetX: px,
                targetY: py,
                code: String(pinSeq).padStart(2, "0"),
                label: lbl,
                color: "#c2410c",
              }),
            );
            pinSeq++;
            pinsAdded++;
            layoutDirty = true;
          }
        }
        if (item.vote) {
          useCommentsStore.getState().add({
            rowId: matchedRowId,
            parentId: null,
            author,
            body: `Preferred Option ${item.vote}`,
            at: now,
            sheetId: s.sheet.id,
          });
          votesRecorded++;
          commented++;
        }
        const noteText = item.note?.trim();
        if (noteText) {
          useCommentsStore.getState().add({
            rowId: matchedRowId,
            parentId: null,
            author,
            body: noteText,
            at: now,
            sheetId: s.sheet.id,
          });
          commented++;
        }
      }

      if (parsed.data.optionVote && s.sheet.rows.length > 0) {
        const ov = parsed.data.optionVote;
        const chosenLabel = ov.choice === "A" ? ov.labelA || "Option A" : ov.labelB || "Option B";
        const body = `Design Direction Vote: Option ${ov.choice} (${chosenLabel})${ov.note?.trim() ? ` — ${ov.note.trim()}` : ""}`;
        useCommentsStore.getState().add({
          rowId: String(s.sheet.rows[0]!.id),
          parentId: null,
          author,
          body,
          at: now,
          sheetId: s.sheet.id,
        });
        votesRecorded++;
        commented++;
        usePresentationDeckStore.getState().castCompareVote(author, ov.choice);
      }

      if (layoutDirty) {
        s.setMoodboardLayout((prev) => ({
          ...prev,
          cards: patchCards,
          pins: nextPins,
        }));
      }
    });

    return { updated, commented, unmatched, pinsAdded, votesRecorded, reviewer: author };
  };
export const h_moodboard_setPresentationSlides: (args: _AT.P_moodboard_setPresentationSlides) => unknown = ({ slides }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      presentationSlides: slides,
    }));
    usePresentationDeckStore.getState().hydrateFromSlides(slides);
    return { saved: slides.length };
  };
export const h_moodboard_autoKeySpecs: (args: _AT.P_moodboard_autoKeySpecs) => unknown = ({ overwrite }) => {
    const s = store();
    const rowIds = s.sheet.rows.map((r) => String(r.id));
    let keyedCards = 0;
    let keyedSwatches = 0;
    s.setMoodboardLayout((prev) => {
      const res = autoKeyMoodboardSpecs(prev, rowIds, { overwrite });
      keyedCards = res.keyedCards;
      keyedSwatches = res.keyedSwatches;
      return res.layout;
    });
    return { keyedCards, keyedSwatches };
  };
export const h_moodboard_addPin: (args: _AT.P_moodboard_addPin) => unknown = ({ x, y, targetX, targetY, code, label, color }) => {
    const id = newId("mbPin");
    let assignedCode = "";
    store().setMoodboardLayout((prev) => {
      const pins = prev.pins ?? [];
      assignedCode = code?.trim().slice(0, 16) || `D-${String(pins.length + 1).padStart(2, "0")}`;
      const pin = MoodboardPinSchema.parse({
        id,
        x: snapMoodboardCoord(x, prev.snapToGrid),
        y: snapMoodboardCoord(y, prev.snapToGrid),
        targetX: snapMoodboardCoord(targetX ?? x + 64, prev.snapToGrid),
        targetY: snapMoodboardCoord(targetY ?? y + 48, prev.snapToGrid),
        code: assignedCode,
        label: label.trim(),
        color,
        z: nextMoodboardTopZ(prev, currentRowIds()),
      });
      return {
        ...prev,
        pins: [...pins, pin],
      };
    });
    return { id, code: assignedCode };
  };
export const h_moodboard_updatePin: (args: _AT.P_moodboard_updatePin) => unknown = ({ pinId, x, y, targetX, targetY, code, label, color, z, bringToFront, sendToBack, bringForward, sendBackward }) => {
    const zDir = zDirectionFromFlags({ bringToFront, sendToBack, bringForward, sendBackward });
    const rowIds = currentRowIds();
    store().setMoodboardLayout((prev) => {
      const pins = prev.pins ?? [];
      if (!pins.some((p) => p.id === pinId)) return prev;
      const nextBoard: MoodboardLayout = {
        ...prev,
        pins: pins.map((p) =>
          p.id === pinId
            ? {
                ...p,
                ...(x !== undefined ? { x: snapMoodboardCoord(x, prev.snapToGrid) } : {}),
                ...(y !== undefined ? { y: snapMoodboardCoord(y, prev.snapToGrid) } : {}),
                ...(targetX !== undefined ? { targetX: snapMoodboardCoord(targetX, prev.snapToGrid) } : {}),
                ...(targetY !== undefined ? { targetY: snapMoodboardCoord(targetY, prev.snapToGrid) } : {}),
                ...(code !== undefined ? { code: code.trim().slice(0, 16) || p.code } : {}),
                ...(label !== undefined ? { label: label.trim() } : {}),
                ...(color !== undefined ? { color } : {}),
                ...(z !== undefined ? { z } : {}),
              }
            : p,
        ),
      };
      return zDir
        ? reorderMoodboardItemZ(nextBoard, rowIds, { kind: "pin", id: pinId }, zDir)
        : nextBoard;
    });
    return { updated: pinId };
  };
export const h_moodboard_removePin: (args: _AT.P_moodboard_removePin) => unknown = ({ pinId }) => {
    store().setMoodboardLayout((prev) => {
      const pins = prev.pins ?? [];
      if (!pins.some((p) => p.id === pinId)) return prev;
      return {
        ...prev,
        pins: pins.filter((p) => p.id !== pinId),
      };
    });
    return { removed: pinId };
  };
export const h_moodboard_createScheduleMilestones: (args: _AT.P_moodboard_createScheduleMilestones) => unknown = ({ rowIds, durationDays }) => {
    const st = store();
    const boardSheet = st.sheet;
    const targetSheet =
      st.sheets.find((sh) => sh.scheduleEnabled && sh.id !== boardSheet.id) ??
      (boardSheet.scheduleEnabled ? boardSheet : null);
    if (!targetSheet) {
      return { error: "Add a schedule-enabled sheet first to sync Design Board deliverables." };
    }

    const bTitleCol = boardSheet.columns[0];
    const layout = boardSheet.moodboard ?? defaultMoodboardLayout();
    const filterSet = rowIds && rowIds.length > 0 ? new Set(rowIds) : null;

    const candidates = boardSheet.rows
      .filter((r) => {
        const id = String(r.id);
        const box = layout.cards[id];
        if (box?.hidden) return false;
        if (filterSet && !filterSet.has(id)) return false;
        return true;
      })
      .map((r) => {
        const id = String(r.id);
        const box = layout.cards[id];
        const rawTitle = bTitleCol ? String(r.cells[bTitleCol.id] ?? "").trim() : "";
        const baseTitle = rawTitle || "Design Submittal";
        const keyPrefix = box?.specKey?.trim() ? `[${box.specKey.trim()}] ` : "";
        return {
          title: `${keyPrefix}${baseTitle} — Submittal`,
          baseTitle,
          approval: box?.approval,
          caption: box?.caption ?? "",
        };
      });

    if (candidates.length === 0) {
      return { created: 0, skipped: 0, targetSheet: targetSheet.name };
    }

    let created = 0;
    let skipped = 0;
    const origSheetId = boardSheet.id;

    st.runAsOneStep(() => {
      if (store().sheet.id !== targetSheet.id) {
        store().switchSheet(targetSheet.id);
      }
      const tgt = store().sheet;
      const tTitleCol = tgt.columns[0];
      const tDurCol = tgt.columns.find((c) => c.type === "duration");
      const tNotesCol = tgt.columns.find((c) => c !== tTitleCol && c.type === "text");
      const tStatusCol = tgt.columns.find((c) => c.type === "dropdown" && /^status$/i.test(c.name.trim()));
      const tStatusVals = tStatusCol ? valuesFor(tStatusCol) : [];

      const existingTitles = new Set<string>();
      if (tTitleCol) {
        for (const r of tgt.rows) {
          const v = String(r.cells[tTitleCol.id] ?? "").trim().toLowerCase();
          if (v) existingTitles.add(v);
        }
      }

      let afterId = tgt.rows[tgt.rows.length - 1]?.id;
      for (const c of candidates) {
        const norm = c.title.toLowerCase();
        const plainAlt = `${c.baseTitle.toLowerCase()} — submittal`;
        if (existingTitles.has(norm) || existingTitles.has(plainAlt)) {
          skipped++;
          continue;
        }
        const newRowId = store().addRow(afterId, "below");
        afterId = newRowId;
        existingTitles.add(norm);
        if (tTitleCol) store().setCell(newRowId, tTitleCol.id, c.title);
        if (tDurCol) store().setCell(newRowId, tDurCol.id, `${durationDays}d`);
        if (tNotesCol) {
          store().setCell(
            newRowId,
            tNotesCol.id,
            `From Design Board (${boardSheet.name})${c.caption ? ` · ${c.caption}` : ""}`,
          );
        }
        if (tStatusCol && tStatusVals.length > 0 && c.approval) {
          const matches =
            c.approval === "approved"
              ? ["Approved", "Done", "Complete"]
              : c.approval === "revise"
                ? ["In Review", "Revise", "In Progress"]
                : ["To Do", "Hold", "On Hold"];
          const chosen = matches.find((m) => tStatusVals.includes(m));
          if (chosen) store().setCell(newRowId, tStatusCol.id, chosen);
        }
        created++;
      }

      if (store().sheet.id !== origSheetId) {
        store().switchSheet(origSheetId);
      }
    });

    return { created, skipped, targetSheet: targetSheet.name };
  };
export const h_moodboard_flagLongLeadOnSchedule: (args: _AT.P_moodboard_flagLongLeadOnSchedule) => unknown = ({ thresholdWeeks }) => {
    const st = store();
    const boardSheet = st.sheet;
    const layout = boardSheet.moodboard ?? defaultMoodboardLayout();
    const flagged = layout.swatches.filter(
      (sw) => typeof sw.leadTimeWeeks === "number" && Number.isFinite(sw.leadTimeWeeks) && sw.leadTimeWeeks >= thresholdWeeks,
    );
    const targetSheet =
      st.sheets.find((sh) => sh.scheduleEnabled && sh.id !== boardSheet.id) ??
      (boardSheet.scheduleEnabled ? boardSheet : null);
    if (!targetSheet) {
      return { error: "Add a schedule-enabled sheet first to flag long-lead procurement items." };
    }
    if (flagged.length === 0) {
      return { created: 0, updated: 0, thresholdWeeks, targetSheet: targetSheet.name };
    }

    let created = 0;
    let updated = 0;
    const origSheetId = boardSheet.id;

    st.runAsOneStep(() => {
      if (store().sheet.id !== targetSheet.id) {
        store().switchSheet(targetSheet.id);
      }
      const tgt = store().sheet;
      const tTitleCol = tgt.columns[0];
      const tDurCol = tgt.columns.find((c) => c.type === "duration");
      const tNotesCol = tgt.columns.find((c) => c !== tTitleCol && c.type === "text");
      const existingByTitle = new Map<string, (typeof tgt.rows)[number]["id"]>();
      if (tTitleCol) {
        for (const r of tgt.rows) {
          const k = String(r.cells[tTitleCol.id] ?? "").trim().toLowerCase();
          if (k) existingByTitle.set(k, r.id);
        }
      }

      let afterId = tgt.rows[tgt.rows.length - 1]?.id;
      for (const sw of flagged) {
        const keyPrefix = sw.specKey?.trim() ? `[${sw.specKey.trim()}] ` : "";
        const label = sw.label?.trim() || sw.hex.toUpperCase();
        const title = `${keyPrefix}${label} — Long-Lead Procurement`;
        const days = Math.max(1, Math.round((sw.leadTimeWeeks ?? 0) * 5));
        const detailParts = [
          `Lead time: ${sw.leadTimeWeeks} wk`,
          sw.supplier ? `Supplier: ${sw.supplier}` : "",
          sw.unitCost !== undefined ? `Unit cost: $${sw.unitCost.toFixed(2)}${sw.unit ? `/${sw.unit}` : ""}` : "",
          sw.spec ? sw.spec : "",
        ].filter(Boolean);
        const existingId = existingByTitle.get(title.toLowerCase());
        if (existingId) {
          if (tDurCol) store().setCell(existingId, tDurCol.id, `${days}d`);
          if (tNotesCol) store().setCell(existingId, tNotesCol.id, detailParts.join(" · "));
          updated++;
        } else {
          const rowId = store().addRow(afterId, "below");
          afterId = rowId;
          existingByTitle.set(title.toLowerCase(), rowId);
          if (tTitleCol) store().setCell(rowId, tTitleCol.id, title);
          if (tDurCol) store().setCell(rowId, tDurCol.id, `${days}d`);
          if (tNotesCol) store().setCell(rowId, tNotesCol.id, detailParts.join(" · "));
          created++;
        }
      }

      if (store().sheet.id !== origSheetId) {
        store().switchSheet(origSheetId);
      }
    });

    return { created, updated, thresholdWeeks, targetSheet: targetSheet.name };
  };
export const h_moodboard_arrangeSelection: (args: _AT.P_moodboard_arrangeSelection) => unknown = ({ rowIds, shapeIds, swatchIds, pinIds, columns, gap }) => {
    const targets = { rowIds, shapeIds, swatchIds, pinIds };
    const total = rowIds.length + (shapeIds?.length ?? 0) + (swatchIds?.length ?? 0) + (pinIds?.length ?? 0);
    if (total < 2) return { arranged: 0, error: "Select at least 2 Design Board items to arrange." };
    store().setMoodboardLayout((prev) =>
      arrangeMoodboardSelectionGrid(prev, targets, {
        columns,
        gap,
        snapToGrid: prev.snapToGrid,
      }),
    );
    return { arranged: total, columns: columns ?? 3 };
  };
export const h_moodboard_groupItems: (args: _AT.P_moodboard_groupItems) => unknown = ({ rowIds, shapeIds, swatchIds, pinIds }) => {
    const groupId = newId("mbGroup");
    let count = 0;
    store().setMoodboardLayout((prev) => {
      const res = groupMoodboardItems(prev, { rowIds, shapeIds, swatchIds, pinIds }, groupId);
      count = res.count;
      return res.layout;
    });
    return count >= 2 ? { groupId, count } : { groupId: null, count: 0 };
  };
export const h_moodboard_ungroupItems: (args: _AT.P_moodboard_ungroupItems) => unknown = ({ groupIds, rowIds, shapeIds, swatchIds, pinIds }) => {
    let ungrouped = 0;
    store().setMoodboardLayout((prev) => {
      const res = ungroupMoodboardItems(prev, { groupIds, rowIds, shapeIds, swatchIds, pinIds });
      ungrouped = res.ungrouped;
      return res.layout;
    });
    return { ungrouped };
  };
export const h_moodboard_fitFrame: (args: _AT.P_moodboard_fitFrame) => unknown = ({ frameId }) => {
    let fitted = false;
    let count = 0;
    store().setMoodboardLayout((prev) => {
      const res = fitMoodboardFrameToContents(prev, frameId);
      fitted = res.fitted;
      count = res.count;
      return res.layout;
    });
    return { frameId, fitted, count };
  };
export const h_moodboard_batchStyleCards: (args: _AT.P_moodboard_batchStyleCards) => unknown = ({ rowIds, frame, bgColor, approval }) => {
    const s = store();
    let updated = 0;
    s.runAsOneStep(() => {
      s.setMoodboardLayout((prev) => {
        const res = batchUpdateMoodboardCards(prev, rowIds, { frame, bgColor, approval });
        updated = res.updated;
        return res.layout;
      });
      if (approval !== undefined) {
        const latest = store();
        const statusCol = latest.sheet.columns.find((c) => c.type === "dropdown" && /^status$/i.test(c.name.trim()));
        const values = statusCol ? valuesFor(statusCol) : [];
        if (statusCol && values.length > 0) {
          const candidates =
            approval === "approved"
              ? ["Approved", "Done", "Complete"]
              : approval === "revise"
                ? ["In Review", "Revise", "In Progress"]
                : approval === "hold"
                  ? ["To Do", "Hold", "On Hold"]
                  : [];
          const matched = candidates.find((c) => values.includes(c));
          if (matched) {
            for (const rid of rowIds) {
              if (latest.sheet.rows.some((r) => String(r.id) === rid)) {
                latest.setCell(rid as never, statusCol.id, matched);
              }
            }
          }
        }
      }
    });
    return { updated };
  };
export const h_moodboard_duplicateItems: (args: _AT.P_moodboard_duplicateItems) => unknown = ({ rowIds, shapeIds, swatchIds, pinIds, offset }) => {
    const s = store();
    const newRowIds: string[] = [];
    let newShapeIds: string[] = [];
    let newSwatchIds: string[] = [];
    let newPinIds: string[] = [];
    let nonCardCount = 0;

    s.runAsOneStep(() => {
      const validRowIds = (rowIds ?? []).filter((id: string) => s.sheet.rows.some((r) => String(r.id) === id));
      if (validRowIds.length > 0) {
        const beforeLayout = store().sheet.moodboard ?? defaultMoodboardLayout();
        const plan = store().duplicateRows(validRowIds as never[]);
        if (plan) {
          const clonedCards: Record<string, MoodboardCardLayout> = {};
          let maxZ = nextCardZ(beforeLayout);
          for (const origId of validRowIds) {
            const copyId = plan.copyOf.get(origId);
            if (!copyId) continue;
            newRowIds.push(copyId);
            const origBox = beforeLayout.cards[origId];
            if (origBox) {
              const { groupId: _drop, ...rest } = origBox;
              clonedCards[copyId] = {
                ...rest,
                x: snapMoodboardCoord(origBox.x + offset, beforeLayout.snapToGrid),
                y: snapMoodboardCoord(origBox.y + offset, beforeLayout.snapToGrid),
                z: maxZ++,
              };
            }
          }
          if (Object.keys(clonedCards).length > 0) {
            store().setMoodboardLayout((prev) => ({
              ...prev,
              cards: { ...prev.cards, ...clonedCards },
            }));
          }
        }
      }

      if ((shapeIds?.length ?? 0) > 0 || (swatchIds?.length ?? 0) > 0 || (pinIds?.length ?? 0) > 0) {
        store().setMoodboardLayout((prev) => {
          const res = duplicateMoodboardNonCardItems(
            prev,
            { shapeIds, swatchIds, pinIds },
            {
              shape: () => newId("mbShape"),
              swatch: () => newId("mbSwatch"),
              pin: () => newId("mbPin"),
            },
            offset,
          );
          nonCardCount = res.duplicated;
          newShapeIds = res.newShapeIds;
          newSwatchIds = res.newSwatchIds;
          newPinIds = res.newPinIds;
          return res.layout;
        });
      }
    });

    return {
      duplicated: newRowIds.length + nonCardCount,
      rowIds: newRowIds,
      shapeIds: newShapeIds,
      swatchIds: newSwatchIds,
      pinIds: newPinIds,
    };
  };
export const h_moodboard_exportFinishSchedule: (args: _AT.P_moodboard_exportFinishSchedule) => unknown = async ({ format }) => {
    const { sheet, derived } = store();
    const { collectFinishSchedule, finishScheduleToCsv, finishScheduleToXlsx } = await import(
      "../../io/export/finishSchedule"
    );
    const board = sheet.name || "Design Board";
    const stem = board.replace(/[^\w-]+/g, "_") || "design-board";
    const entries = collectFinishSchedule(sheet, derived);
    if (format === "xlsx") {
      const bytes = finishScheduleToXlsx(entries, board, Date.now());
      return {
        board,
        format: "xlsx" as const,
        count: entries.length,
        filename: `${stem}-finish-schedule.xlsx`,
        xlsxBase64: bytesToBase64(bytes),
      };
    }
    const csv = finishScheduleToCsv(entries, board);
    return {
      board,
      format: "csv" as const,
      count: entries.length,
      filename: `${stem}-finish-schedule.csv`,
      csv,
    };
  };
export const h_studio_getBrandKit = () => ({ brand: useStudioBrandStore.getState().brand });
export const h_studio_setBrandKit: (args: _AT.P_studio_setBrandKit) => unknown = (patch) => {
    const brand = useStudioBrandStore.getState().update(patch);
    return { brand };
  };
export const h_materialLibrary_list = () => {
    const entries = useMaterialLibraryStore.getState().entries;
    return { count: entries.length, entries };
  };
export const h_materialLibrary_save: (args: _AT.P_materialLibrary_save) => unknown = (input) => {
    const lib = useMaterialLibraryStore.getState();
    if (input.id && lib.entries.some((e) => e.id === input.id)) {
      const existing = lib.entries.find((e) => e.id === input.id)!;
      const updated = { ...existing, ...input, id: existing.id };
      lib.update(updated);
      return { saved: updated, updated: true };
    }
    const created = lib.add({
      name: input.name,
      hex: input.hex,
      specKey: input.specKey,
      spec: input.spec,
      manufacturer: input.manufacturer,
      category: input.category,
      ...(input.textureUrl ? { textureUrl: input.textureUrl } : {}),
      ...(input.supplier?.trim() ? { supplier: input.supplier.trim() } : {}),
      ...(input.unitCost !== undefined ? { unitCost: input.unitCost } : {}),
      ...(input.unit?.trim() ? { unit: input.unit.trim().slice(0, 24) } : {}),
      ...(input.leadTimeWeeks !== undefined ? { leadTimeWeeks: input.leadTimeWeeks } : {}),
    });
    return { saved: created, updated: false };
  };
export const h_materialLibrary_delete: (args: _AT.P_materialLibrary_delete) => unknown = ({ id }) => {
    const before = useMaterialLibraryStore.getState().entries.length;
    useMaterialLibraryStore.getState().remove(id);
    const after = useMaterialLibraryStore.getState().entries.length;
    return { deleted: after < before, remaining: after };
  };
export const h_materialLibrary_dropToBoard: (args: _AT.P_materialLibrary_dropToBoard) => unknown = ({ id, x, y, layout }) => {
    const entry = useMaterialLibraryStore.getState().entries.find((e) => e.id === id);
    if (!entry) return { error: `No material entry found for ${id}.` };
    const swatchId = newId("mbSwatch");
    store().setMoodboardLayout((prev) => ({
      ...prev,
      swatches: [
        ...prev.swatches,
        {
          id: swatchId,
          label: entry.name,
          hex: entry.hex,
          ...(entry.specKey ? { specKey: entry.specKey } : {}),
          ...(entry.spec || entry.manufacturer
            ? { spec: [entry.spec, entry.manufacturer].filter(Boolean).join(" · ") }
            : {}),
          ...(entry.textureUrl ? { textureUrl: entry.textureUrl } : {}),
          ...(entry.supplier ? { supplier: entry.supplier } : {}),
          ...(entry.unitCost !== undefined ? { unitCost: entry.unitCost } : {}),
          ...(entry.unit ? { unit: entry.unit } : {}),
          ...(entry.leadTimeWeeks !== undefined ? { leadTimeWeeks: entry.leadTimeWeeks } : {}),
          layout,
          x: snapMoodboardCoord(x, prev.snapToGrid),
          y: snapMoodboardCoord(y, prev.snapToGrid),
          z: nextMoodboardTopZ(prev, currentRowIds()),
        },
      ],
    }));
    return { swatchId, name: entry.name };
  };
export const h_moodboard_saveRevision: (args: _AT.P_moodboard_saveRevision) => unknown = ({ name, note }) => {
    const id = newId("mbRevision");
    const createdAt = new Date().toISOString();
    let count = 0;
    store().setMoodboardLayout((prev) => {
      const next = captureMoodboardRevision(prev, { id, name, createdAt, note });
      count = next.revisions?.length ?? 0;
      return next;
    });
    return { revisionId: id, name: name.trim(), count };
  };
export const h_moodboard_restoreRevision: (args: _AT.P_moodboard_restoreRevision) => unknown = ({ revisionId }) => {
    let restored = false;
    store().setMoodboardLayout((prev) => {
      const res = restoreMoodboardRevision(prev, revisionId);
      restored = res.restored;
      return res.layout;
    });
    return { revisionId, restored };
  };
export const h_moodboard_deleteRevision: (args: _AT.P_moodboard_deleteRevision) => unknown = ({ revisionId }) => {
    let deleted = false;
    store().setMoodboardLayout((prev) => {
      const res = deleteMoodboardRevision(prev, revisionId);
      deleted = res.deleted;
      return res.layout;
    });
    return { revisionId, deleted };
  };
export const h_moodboard_updateCardTransform: (args: _AT.P_moodboard_updateCardTransform) => unknown = ({ rowId, rotation, cropZoom, cropX, cropY, richNote, aspectRatio }) => {
    let updated = false;
    store().setMoodboardLayout((prev) => {
      const box = prev.cards[rowId];
      if (!box) return prev;
      updated = true;
      const next = { ...box };
      if (rotation !== undefined) {
        if (rotation === null || rotation === 0) delete next.rotation;
        else next.rotation = rotation;
      }
      if (cropZoom !== undefined) {
        if (cropZoom === null || cropZoom <= 1) delete next.cropZoom;
        else next.cropZoom = cropZoom;
      }
      if (cropX !== undefined) {
        if (cropX === null) delete next.cropX;
        else next.cropX = cropX;
      }
      if (cropY !== undefined) {
        if (cropY === null) delete next.cropY;
        else next.cropY = cropY;
      }
      if (richNote !== undefined) {
        if (richNote === null || richNote === false) delete next.richNote;
        else next.richNote = true;
      }
      if (aspectRatio !== undefined) {
        next.aspectRatio = aspectRatio;
        if (aspectRatio !== "free") {
          next.h = computeMoodboardCardHeightForRatio(next.w, aspectRatio, next.h);
        }
      }
      return { ...prev, cards: { ...prev.cards, [rowId]: next } };
    });
    return { rowId, updated };
  };
export const h_moodboard_exportMeetingRecap: (args: _AT.P_moodboard_exportMeetingRecap) => unknown = async ({ format, reviewer, includeDeckNotes }) => {
    const s = store();
    const sheets = s.sheets.length > 0 ? s.sheets : [s.sheet];
    const [{ collectMeetingRecap, formatMeetingRecapMarkdown, meetingRecapToPdfPages }, { useStudioBrandStore }] =
      await Promise.all([
        import("../../output/meetingRecap"),
        import("../../state/studioBrandStore"),
      ]);
    const brand = useStudioBrandStore.getState().brand;
    const commentsByRow: Record<string, { author: string; body: string; at?: number }[]> = {};
    for (const c of useCommentsStore.getState().comments) {
      if (!c.rowId || !c.body.trim()) continue;
      (commentsByRow[c.rowId] ??= []).push({ author: c.author, body: c.body, at: c.at });
    }
    const deckSlides = includeDeckNotes ? usePresentationDeckStore.getState().slides : [];
    const recap = collectMeetingRecap(sheets, s.sheet, {
      clientName: s.sheet.moodboard?.exportHeader?.clientName || brand.firmName || undefined,
      subtitle: s.sheet.moodboard?.exportHeader?.subtitle || brand.subtitle || undefined,
      reviewer,
      commentsByRow,
      deckSlides,
    });
    const stem = `${(recap.projectName || "meeting").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "meeting"}-recap`;
    if (format === "md") {
      const markdown = formatMeetingRecapMarkdown(recap);
      return {
        filename: `${stem}.md`,
        mime: "text/markdown;charset=utf-8",
        format: "md" as const,
        markdown,
        counts: recap.counts,
        actionItemsCount: recap.actionItems.length,
      };
    }
    const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { pagesToPdf }] = await Promise.all([
      import("../../output/faceStore"),
      import("../../output/pdf"),
    ]);
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const pages = meetingRecapToPdfPages(recap, {
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
      accent: brand.primaryAccent || "#2e7d32",
      logoDataUrl: s.sheet.moodboard?.exportHeader?.logoDataUrl || brand.logoDataUrl || undefined,
      size: "11x17 landscape",
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
    return {
      filename: `${stem}.pdf`,
      mime: "application/pdf",
      format: "pdf" as const,
      pageCount: pages.length,
      base64: btoa(bin),
      counts: recap.counts,
      actionItemsCount: recap.actionItems.length,
    };
  };
export const h_view_toggleTouchMode: (args: _AT.P_view_toggleTouchMode) => unknown = ({ enabled }) => {
    const st = useStudioModeStore.getState();
    const next = enabled ?? !st.touchMode;
    st.setTouchMode(next);
    return { enabled: next };
  };
export const h_view_openPortfolio = async () => {
    const { usePortfolioModalStore } = await import("../../state/portfolioModalStore");
    usePortfolioModalStore.getState().openModal();
    return { opened: true };
  };
export const h_portfolio_summarizeCurrent = async () => {
    const s = store();
    const sheets = s.sheets.length > 0 ? s.sheets : [s.sheet];
    const { summarizePortfolioProjects, portfolioToMarkdown } = await import("../../engine/portfolio");
    const summary = summarizePortfolioProjects([{ fileName: `${s.sheet.name || "Project"}.amsq`, sheets }]);
    return { ...summary, markdown: portfolioToMarkdown(summary) };
  };
export const h_portfolio_exportPdf: (args: _AT.P_portfolio_exportPdf) => unknown = async ({ summaryJson }) => {
    const s = store();
    const [{ summarizePortfolioProjects }, { portfolioSummaryToPdfPages }, { useStudioBrandStore }, { ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { pagesToPdf }] =
      await Promise.all([
        import("../../engine/portfolio"),
        import("../../output/portfolioPage"),
        import("../../state/studioBrandStore"),
        import("../../output/faceStore"),
        import("../../output/pdf"),
      ]);
    let summary: ReturnType<typeof summarizePortfolioProjects>;
    if (summaryJson?.trim()) {
      summary = JSON.parse(summaryJson) as ReturnType<typeof summarizePortfolioProjects>;
    } else {
      const sheets = s.sheets.length > 0 ? s.sheets : [s.sheet];
      summary = summarizePortfolioProjects([{ fileName: `${s.sheet.name || "Project"}.amsq`, sheets }]);
    }
    const brand = useStudioBrandStore.getState().brand;
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const pages = portfolioSummaryToPdfPages(summary, {
      firmName: brand.firmName || undefined,
      logoDataUrl: brand.logoDataUrl || s.sheet.moodboard?.exportHeader?.logoDataUrl || undefined,
      accent: brand.primaryAccent || "#2e7d32",
      date: new Date().toISOString().slice(0, 10),
      family: SHIPPED_FAMILY,
      measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
    });
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
    return {
      filename: "studio-portfolio.pdf",
      mime: "application/pdf",
      artifact: "pdf" as const,
      pageCount: pages.length,
      base64: btoa(bin),
    };
  };
export const h_view_openSheetComposer = async () => {
    const { useSheetComposerModalStore } = await import("../../state/sheetComposerModalStore");
    useSheetComposerModalStore.getState().openModal();
    return { opened: true };
  };
export const h_moodboard_setComposedSheets: (args: _AT.P_moodboard_setComposedSheets) => unknown = ({ specs }) => {
    store().setMoodboardLayout((prev) => ({
      ...prev,
      composedSheets: specs,
    }));
    return { saved: specs.length };
  };
export const h_sheetComposer_exportPdf: (args: _AT.P_sheetComposer_exportPdf) => unknown = async ({ specsJson, includeRevisions, qrUrl }) => {
    const s = store();
    const [
      { composeArchitecturalSheets, defaultComposedSheets },
      { useStudioBrandStore },
      { ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY },
      { pagesToPdf },
    ] = await Promise.all([
      import("../../output/sheetComposer"),
      import("../../state/studioBrandStore"),
      import("../../output/faceStore"),
      import("../../output/pdf"),
    ]);
    let specs =
      s.sheet.moodboard?.composedSheets && s.sheet.moodboard.composedSheets.length > 0
        ? s.sheet.moodboard.composedSheets
        : defaultComposedSheets();
    if (specsJson?.trim()) {
      const parsed = JSON.parse(specsJson) as ReturnType<typeof defaultComposedSheets>;
      if (Array.isArray(parsed) && parsed.length > 0) specs = parsed;
    }
    const brand = useStudioBrandStore.getState().brand;
    await ensureFamilyLoaded(SHIPPED_FAMILY);
    const pages = composeArchitecturalSheets(
      s.sheets.length > 0 ? s.sheets : [s.sheet],
      s.sheet,
      specs,
      {
        firmName: brand.firmName || undefined,
        logoDataUrl: brand.logoDataUrl || s.sheet.moodboard?.exportHeader?.logoDataUrl || undefined,
        accent: brand.primaryAccent || "#2e7d32",
        date: new Date().toISOString().slice(0, 10),
        includeRevisions,
        qrUrl: qrUrl ?? null,
        family: SHIPPED_FAMILY,
        measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
      },
    );
    const bytes = pagesToPdf(pages, { library: faceLibrary() });
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
    return {
      filename: "architectural-sheets.pdf",
      mime: "application/pdf",
      artifact: "pdf" as const,
      pageCount: pages.length,
      base64: btoa(bin),
    };
  };
export const h_studio_proposePhaseSchedule: (args: _AT.P_studio_proposePhaseSchedule) => unknown = async ({ brief, startDate, apply }) => {
    const { generateDesignPhaseScheduleProposal } = await import("../../engine/aiStudioWorkflows");
    const proposal = generateDesignPhaseScheduleProposal(brief, startDate);
    if (!apply) {
      return { applied: false, ...proposal };
    }
    const s = store();
    const sheetName = proposal.projectTitle.slice(0, 48) || "Studio Phase Schedule";
    let added = 0;
    s.runAsOneStep(() => {
      const cur = store();
      cur.addSheet(sheetName);
      const target = store().sheet;
      const titleCol = target.columns[0];
      const durCol = target.columns.find((c) => c.system === "duration" || /^duration$/i.test(c.name.trim()));
      const startCol = target.columns.find((c) => c.system === "start" || /^start$/i.test(c.name.trim()));
      for (const task of proposal.tasks) {
        const rowId = store().addRow();
        if (rowId && titleCol) {
          store().setCell(rowId, titleCol.id, task.title);
          if (durCol) store().setCell(rowId, durCol.id, task.isMilestone ? "0d" : `${task.durationDays}d`);
          if (startCol && added === 0) store().setCell(rowId, startCol.id, proposal.startDate);
          added++;
        }
      }
    });
    return { applied: true, sheetName, rowsAdded: added, ...proposal };
  };
export const h_studio_auditDesignBoard = async () => {
    const s = store();
    const { auditDesignBoardReadiness } = await import("../../engine/aiStudioWorkflows");
    return auditDesignBoardReadiness(s.sheets.length > 0 ? s.sheets : [s.sheet], s.sheet);
  };
export const h_studio_draftPackNarrative: (args: _AT.P_studio_draftPackNarrative) => unknown = async ({ date }) => {
    const s = store();
    const [{ draftPackCoverNarrative }, { useStudioBrandStore }] = await Promise.all([
      import("../../engine/aiStudioWorkflows"),
      import("../../state/studioBrandStore"),
    ]);
    const firmName = useStudioBrandStore.getState().brand.firmName || undefined;
    return draftPackCoverNarrative(s.sheets.length > 0 ? s.sheets : [s.sheet], s.sheet, { firmName, date });
  };
export const h_moodboard_reorderZ: (args: _AT.P_moodboard_reorderZ) => unknown = ({ rowIds, swatchIds, shapeIds, pinIds, direction }) => {
    const targets: MoodboardZTarget[] = [];
    for (const id of rowIds ?? []) targets.push({ kind: "card", id });
    for (const id of swatchIds ?? []) targets.push({ kind: "swatch", id });
    for (const id of shapeIds ?? []) targets.push({ kind: "shape", id });
    for (const id of pinIds ?? []) targets.push({ kind: "pin", id });
    if (targets.length === 0) return { error: "Select at least one Design Board item to reorder." };
    const allRowIds = currentRowIds();
    store().setMoodboardLayout((prev) => reorderMoodboardSelectionZ(prev, allRowIds, targets, direction));
    return { reordered: targets.length, direction };
  };
