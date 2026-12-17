/**
 * Visual Mood Board / Design Board canvas mode for `BoardView`.
 *
 * Supports freeform placement and resizing of visual cards (images, PDFs rendered
 * to thumbnails + attached, CAD/BIM drawings, spreadsheets, docs, and notes),
 * titled section frames, color palette swatches, grid snapping, zoom/pan, and
 * native OS or in-app File Explorer drag-and-drop.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { BoardMode } from "../../model/view";
import {
  defaultMoodboardLayout,
  fileExtensionBadge,
  isDrawingFileName,
  isPdfFileName,
  isPreviewableImageName,
  MOODBOARD_BACKGROUNDS,
  MOODBOARD_FRAMES,
  snapMoodboardCoord,
  type MoodboardBackground,
  type MoodboardCardLayout,
  type MoodboardFrameStyle,
} from "../../model/moodboard";
import { formatAttachmentBytes } from "../../model/attachment";
import { useSheetStore } from "../../store/sheetStore";
import { useCommentsStore } from "../../state/commentsStore";
import { useNoticeStore } from "../../state/noticeStore";
import { useRowCommentsDialogStore } from "../../state/rowCommentsDialogStore";
import { consumeDraggedExplorerFile, EXPLORER_DRAG_MIME, saveAttachedFile } from "../../state/fileExplorerStore";
import { conductor } from "../../conductor/actions";
import { ContextMenu, type ContextMenuItem } from "../../common/ContextMenu";
import { ImageLightbox } from "../../common/ImageLightbox";
import { Select } from "../../common/Select";
import { openPanel } from "../../model/viewSurfaces";
import { isDeleteItemKey, isEditableKeyTarget } from "../deleteSelectedItem";
import { useT } from "../../i18n";

const SWATCH_PRESETS = ["#2E7D32", "#0EA5E9", "#C79B6B", "#64748B", "#D97706", "#DC2626", "#7C3AED", "#1E293B"];

const CARD_TINTS: { label: string; value: string | null }[] = [
  { label: "Default", value: null },
  { label: "Warm Cream", value: "#f7f3eb" },
  { label: "Cool Mist", value: "#eef3f8" },
  { label: "Sage Tint", value: "#edf5ef" },
  { label: "Soft Amber", value: "#fdf6e7" },
  { label: "Blueprint Navy", value: "#0f2942" },
];

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result ?? ""));
    fr.onerror = () => reject(fr.error ?? new Error("The file could not be read."));
    fr.readAsDataURL(file);
  });
}

function canvasBackgroundStyle(bg: MoodboardBackground, zoom: number): React.CSSProperties {
  const step = 20 * zoom;
  if (bg === "dots") {
    return {
      backgroundColor: "var(--bg-app)",
      backgroundImage: "radial-gradient(color-mix(in srgb, var(--text-dim) 28%, transparent) 1.2px, transparent 1.2px)",
      backgroundSize: `${step}px ${step}px`,
    };
  }
  if (bg === "grid") {
    return {
      backgroundColor: "var(--bg-app)",
      backgroundImage:
        "linear-gradient(to right, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, var(--border) 55%, transparent) 1px, transparent 1px)",
      backgroundSize: `${step * 2}px ${step * 2}px`,
    };
  }
  if (bg === "cork") {
    return {
      backgroundColor: "color-mix(in srgb, #b88b58 20%, var(--bg-app))",
      backgroundImage: "radial-gradient(color-mix(in srgb, #8f6336 18%, transparent) 1px, transparent 1px)",
      backgroundSize: `${Math.max(10, Math.round(14 * zoom))}px ${Math.max(10, Math.round(14 * zoom))}px`,
    };
  }
  return { backgroundColor: "var(--bg-app)" };
}

export function MoodboardView({
  mode,
  onChangeMode,
}: {
  mode: BoardMode;
  onChangeMode: (next: BoardMode) => void;
}) {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const selection = useSheetStore((s) => s.selection);
  const select = useSheetStore((s) => s.select);
  const setCell = useSheetStore((s) => s.setCell);
  const comments = useCommentsStore((s) => s.comments);

  const layout = sheet.moodboard ?? defaultMoodboardLayout();
  const titleCol = sheet.columns[0];
  const notesCol = sheet.columns.find((c) => c !== titleCol && c.type === "text");
  const categoryCol = sheet.columns.find((c) => c !== titleCol && c.type === "dropdown");

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragOver, setIsDragOver] = useState(false);
  const [dropTargetRowId, setDropTargetRowId] = useState<string | null>(null);
  const [previewMedia, setPreviewMedia] = useState<{ title: string; src: string } | null>(null);
  const [editingTitleRowId, setEditingTitleRowId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [editingFrameId, setEditingFrameId] = useState<string | null>(null);
  const [frameTitleDraft, setFrameTitleDraft] = useState("");
  const [editingSwatchId, setEditingSwatchId] = useState<string | null>(null);
  const [swatchLabelDraft, setSwatchLabelDraft] = useState("");
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    kind: "card" | "canvas" | "frame";
    rowId?: string;
    frameId?: string;
    canvasX?: number;
    canvasY?: number;
  } | null>(null);

  const viewportRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceFileRowRef = useRef<string | null>(null);
  const dragOpRef = useRef<
    | { kind: "pan"; startX: number; startY: number; origPanX: number; origPanY: number }
    | { kind: "cardMove"; rowId: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: "cardResize"; rowId: string; startX: number; startY: number; origW: number; origH: number }
    | { kind: "frameMove"; frameId: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: "frameResize"; frameId: string; startX: number; startY: number; origW: number; origH: number }
    | { kind: "swatchMove"; swatchId: string; startX: number; startY: number; origX: number; origY: number }
    | null
  >(null);

  const mediaByRow = useMemo(() => {
    const map = new Map<string, NonNullable<typeof sheet.media>>();
    for (const m of sheet.media ?? []) {
      const list = map.get(m.rowId) ?? [];
      list.push(m);
      map.set(m.rowId, list);
    }
    return map;
  }, [sheet.media]);

  const attachmentsByRow = useMemo(() => {
    const map = new Map<string, NonNullable<typeof sheet.attachments>>();
    for (const a of sheet.attachments ?? []) {
      const list = map.get(a.rowId) ?? [];
      list.push(a);
      map.set(a.rowId, list);
    }
    return map;
  }, [sheet.attachments]);

  const commentsCountByRow = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of comments) {
      if (!c.rowId || c.deletedAt != null || c.resolvedAt != null) continue;
      map.set(c.rowId, (map.get(c.rowId) ?? 0) + 1);
    }
    return map;
  }, [comments]);

  const cardPlacements = useMemo(() => {
    const out: { row: (typeof sheet.rows)[number]; box: MoodboardCardLayout }[] = [];
    let fallbackIdx = 0;
    for (const row of sheet.rows) {
      const id = String(row.id);
      const saved = layout.cards[id];
      if (saved) {
        out.push({ row, box: saved });
      } else {
        const col = fallbackIdx % 4;
        const r = Math.floor(fallbackIdx / 4);
        fallbackIdx++;
        out.push({
          row,
          box: {
            x: 40 + col * 268,
            y: 48 + r * 244,
            w: 244,
            h: 220,
            z: fallbackIdx,
            frame: "card",
          },
        });
      }
    }
    return out;
  }, [sheet.rows, layout.cards]);

  const clientToCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const rect = viewportRef.current?.getBoundingClientRect();
      if (!rect) return { x: 80, y: 80 };
      const sx = viewportRef.current?.scrollLeft ?? 0;
      const sy = viewportRef.current?.scrollTop ?? 0;
      return {
        x: Math.round((clientX - rect.left + sx - pan.x) / zoom),
        y: Math.round((clientY - rect.top + sy - pan.y) / zoom),
      };
    },
    [pan.x, pan.y, zoom],
  );

  // Global mouse drag listener for smooth panning, moving, and resizing cards/frames/swatches.
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const op = dragOpRef.current;
      if (!op) return;
      const dx = (e.clientX - op.startX) / zoom;
      const dy = (e.clientY - op.startY) / zoom;
      const st = useSheetStore.getState();

      if (op.kind === "pan") {
        setPan({ x: op.origPanX + (e.clientX - op.startX), y: op.origPanY + (e.clientY - op.startY) });
        return;
      }

      st.setMoodboardLayout((prev) => {
        if (op.kind === "cardMove") {
          const cur = prev.cards[op.rowId] ?? { x: op.origX, y: op.origY, w: 244, h: 220, z: 1, frame: "card" as const };
          return {
            ...prev,
            cards: {
              ...prev.cards,
              [op.rowId]: {
                ...cur,
                x: snapMoodboardCoord(Math.max(0, op.origX + dx), prev.snapToGrid),
                y: snapMoodboardCoord(Math.max(0, op.origY + dy), prev.snapToGrid),
              },
            },
          };
        }
        if (op.kind === "cardResize") {
          const cur = prev.cards[op.rowId] ?? { x: 40, y: 48, w: op.origW, h: op.origH, z: 1, frame: "card" as const };
          return {
            ...prev,
            cards: {
              ...prev.cards,
              [op.rowId]: {
                ...cur,
                w: Math.max(150, Math.min(960, Math.round(op.origW + dx))),
                h: Math.max(120, Math.min(960, Math.round(op.origH + dy))),
              },
            },
          };
        }
        if (op.kind === "frameMove") {
          return {
            ...prev,
            frames: prev.frames.map((f) =>
              f.id === op.frameId
                ? {
                    ...f,
                    x: snapMoodboardCoord(Math.max(0, op.origX + dx), prev.snapToGrid),
                    y: snapMoodboardCoord(Math.max(0, op.origY + dy), prev.snapToGrid),
                  }
                : f,
            ),
          };
        }
        if (op.kind === "frameResize") {
          return {
            ...prev,
            frames: prev.frames.map((f) =>
              f.id === op.frameId
                ? {
                    ...f,
                    w: Math.max(200, Math.min(2400, Math.round(op.origW + dx))),
                    h: Math.max(150, Math.min(2400, Math.round(op.origH + dy))),
                  }
                : f,
            ),
          };
        }
        if (op.kind === "swatchMove") {
          return {
            ...prev,
            swatches: prev.swatches.map((sw) =>
              sw.id === op.swatchId
                ? {
                    ...sw,
                    x: snapMoodboardCoord(Math.max(0, op.origX + dx), prev.snapToGrid),
                    y: snapMoodboardCoord(Math.max(0, op.origY + dy), prev.snapToGrid),
                  }
                : sw,
            ),
          };
        }
        return prev;
      });
    };
    const onUp = () => {
      dragOpRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [zoom]);

  const pinFilesAt = useCallback(
    async (files: File[], dropX: number, dropY: number, existingRowId?: string) => {
      if (files.length === 0) return;
      useNoticeStore.getState().show(`Pinning ${files.length} file${files.length === 1 ? "" : "s"} to Mood Board…`);
      for (let i = 0; i < files.length; i++) {
        const file = files[i]!;
        const dataUrl = await fileToDataUrl(file);
        const res = await conductor.dispatch("moodboard.addFileCard", {
          ...(existingRowId && i === 0 ? { rowId: existingRowId } : {}),
          name: file.name,
          mime: file.type || undefined,
          bytes: file.size,
          dataUrl,
          x: dropX + i * 36,
          y: dropY + i * 28,
        });
        const err = !res.ok ? res.error : (res.result as { error?: string } | null)?.error;
        if (err) {
          useNoticeStore.getState().show(err, { tone: "refusal", undoAfter: null });
        }
      }
    },
    [],
  );

  const handleDrop = useCallback(
    async (e: DragEvent, targetRowId?: string) => {
      const hasFiles = (e.dataTransfer?.files?.length ?? 0) > 0;
      const hasExplorer = Array.from(e.dataTransfer?.types ?? []).includes(EXPLORER_DRAG_MIME);
      if (!hasFiles && !hasExplorer) return;
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);
      setDropTargetRowId(null);

      const pos = clientToCanvas(e.clientX, e.clientY);
      if (hasExplorer) {
        const item = consumeDraggedExplorerFile();
        if (item) {
          try {
            const dataUrl = await item.readDataUrl();
            const res = await conductor.dispatch("moodboard.addFileCard", {
              ...(targetRowId ? { rowId: targetRowId } : {}),
              name: item.name,
              mime: item.mime,
              bytes: item.size,
              dataUrl,
              x: pos.x,
              y: pos.y,
            });
            const err = !res.ok ? res.error : (res.result as { error?: string } | null)?.error;
            if (err) useNoticeStore.getState().show(err, { tone: "refusal", undoAfter: null });
          } catch (err) {
            useNoticeStore.getState().show(String(err), { tone: "refusal", undoAfter: null });
          }
          return;
        }
      }

      if (hasFiles) {
        await pinFilesAt(Array.from(e.dataTransfer.files), pos.x, pos.y, targetRowId);
      }
    },
    [clientToCanvas, pinFilesAt],
  );

  const addNoteCard = (cx = 64, cy = 64) => {
    const st = useSheetStore.getState();
    st.runAsOneStep(() => {
      const createdId = st.addRow(undefined, "below");
      if (titleCol) st.setCell(createdId, titleCol.id, "Design Note");
      if (notesCol) st.setCell(createdId, notesCol.id, "Double-click title or drop an image / PDF / drawing here.");
      st.setMoodboardLayout((prev) => ({
        ...prev,
        cards: {
          ...prev.cards,
          [String(createdId)]: {
            x: snapMoodboardCoord(cx, prev.snapToGrid),
            y: snapMoodboardCoord(cy, prev.snapToGrid),
            w: 244,
            h: 196,
            z: Object.keys(prev.cards).length + 2,
            frame: "card",
          },
        },
      }));
    });
  };

  const addSwatch = (cx = 96, cy = 96) => {
    const hex = SWATCH_PRESETS[layout.swatches.length % SWATCH_PRESETS.length]!;
    void conductor.dispatch("moodboard.addSwatch", {
      label: `Swatch ${layout.swatches.length + 1}`,
      hex,
      x: cx,
      y: cy,
    });
  };

  const addFrame = (cx = 40, cy = 40) => {
    void conductor.dispatch("moodboard.addFrame", {
      title: `Section ${layout.frames.length + 1}`,
      x: cx,
      y: cy,
      w: 440,
      h: 340,
      color: SWATCH_PRESETS[layout.frames.length % SWATCH_PRESETS.length]!,
    });
  };

  const fitAll = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    }
  };

  const canvasExtent = useMemo(() => {
    let maxX = 1200;
    let maxY = 820;
    for (const c of cardPlacements) {
      maxX = Math.max(maxX, c.box.x + c.box.w + 140);
      maxY = Math.max(maxY, c.box.y + c.box.h + 140);
    }
    for (const f of layout.frames) {
      maxX = Math.max(maxX, f.x + f.w + 120);
      maxY = Math.max(maxY, f.y + f.h + 120);
    }
    for (const sw of layout.swatches) {
      maxX = Math.max(maxX, sw.x + 220);
      maxY = Math.max(maxY, sw.y + 160);
    }
    return { w: maxX, h: maxY };
  }, [cardPlacements, layout.frames, layout.swatches]);

  const menuItems: ContextMenuItem[] = useMemo(() => {
    if (!ctxMenu) return [];
    if (ctxMenu.kind === "card" && ctxMenu.rowId) {
      const rowId = ctxMenu.rowId;
      const curBox = layout.cards[rowId] ?? { x: 40, y: 48, w: 244, h: 220, z: 1, frame: "card" as MoodboardFrameStyle };
      const rowMedia = mediaByRow.get(rowId)?.[0];
      return [
        ...(rowMedia
          ? [
              {
                label: tr("Open in lightbox"),
                onClick: () => setPreviewMedia({ title: rowMedia.name || "Preview", src: rowMedia.src }),
              },
            ]
          : []),
        {
          label: tr("Attach / replace file…"),
          onClick: () => {
            replaceFileRowRef.current = rowId;
            fileInputRef.current?.click();
          },
        },
        {
          label: tr("Comments…"),
          onClick: () => useRowCommentsDialogStore.getState().openForRow(rowId),
        },
        ...MOODBOARD_FRAMES.map((frameStyle, idx) => ({
          ...(idx === 0 ? { separatorBefore: true } : {}),
          label: `${curBox.frame === frameStyle ? "✓ " : ""}${tr(`Frame: ${frameStyle}`)}`,
          onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, frame: frameStyle }),
        })),
        ...CARD_TINTS.map((tint, idx) => ({
          ...(idx === 0 ? { separatorBefore: true } : {}),
          label: `${(curBox.bgColor ?? null) === tint.value ? "✓ " : ""}${tr(`Tint: ${tint.label}`)}`,
          onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, bgColor: tint.value }),
        })),
        {
          separatorBefore: true,
          label: tr("Bring to front"),
          onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, bringToFront: true }),
        },
        {
          label: tr("Send to back"),
          onClick: () => void conductor.dispatch("moodboard.placeCard", { rowId, sendToBack: true }),
        },
        {
          label: tr("Delete card"),
          onClick: () => {
            useSheetStore.getState().deleteRows([rowId as never]);
          },
        },
      ];
    }
    if (ctxMenu.kind === "frame" && ctxMenu.frameId) {
      const fid = ctxMenu.frameId;
      return [
        {
          label: tr("Rename section"),
          onClick: () => {
            const f = layout.frames.find((x) => x.id === fid);
            if (f) {
              setEditingFrameId(fid);
              setFrameTitleDraft(f.title);
            }
          },
        },
        {
          label: tr("Remove frame"),
          onClick: () => void conductor.dispatch("moodboard.removeFrame", { frameId: fid }),
        },
      ];
    }
    const cx = ctxMenu.canvasX ?? 80;
    const cy = ctxMenu.canvasY ?? 80;
    return [
      { label: tr("+ Note Card"), onClick: () => addNoteCard(cx, cy) },
      { label: tr("+ Color Swatch"), onClick: () => addSwatch(cx, cy) },
      { label: tr("+ Section Frame"), onClick: () => addFrame(cx, cy) },
      { label: tr("+ Add Files…"), onClick: () => ((replaceFileRowRef.current = null), fileInputRef.current?.click()) },
      {
        separatorBefore: true,
        label: tr("Auto-Arrange (Masonry)"),
        onClick: () => void conductor.dispatch("moodboard.autoArrange", { style: "masonry" }),
      },
      { label: tr("Reset zoom"), onClick: fitAll },
    ];
  }, [ctxMenu, layout.cards, layout.frames, mediaByRow, tr]);

  return (
    <div
      data-surface="moodboard"
      tabIndex={0}
      onKeyDown={(e) => {
        if (isDeleteItemKey(e) && !isEditableKeyTarget(e.target) && selection.rowId) {
          e.preventDefault();
          useSheetStore.getState().deleteRows([selection.rowId]);
        }
      }}
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        outline: "none",
      }}
    >
      {/* Top toolbar with Kanban / Mood Board switcher + design tools */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 10px",
          borderBottom: "1px solid var(--border)",
          flex: "0 0 auto",
          fontSize: 11,
          color: "var(--text-dim)",
          flexWrap: "wrap",
          background: "var(--bg-panel)",
        }}
      >
        <div
          role="group"
          aria-label={tr("Board mode")}
          data-board-mode-toggle
          style={{
            display: "inline-flex",
            border: "1px solid var(--border)",
            borderRadius: 4,
            overflow: "hidden",
          }}
        >
          <button
            type="button"
            data-board-mode="kanban"
            aria-pressed={mode === "kanban"}
            onClick={() => onChangeMode("kanban")}
            style={{
              border: "none",
              background: mode === "kanban" ? "var(--accent)" : "var(--bg-app)",
              color: mode === "kanban" ? "var(--accent-fg)" : "var(--text)",
              padding: "2px 8px",
              fontSize: 11,
              fontWeight: mode === "kanban" ? 600 : 400,
              cursor: "pointer",
            }}
          >
            {tr("Kanban")}
          </button>
          <button
            type="button"
            data-board-mode="moodboard"
            aria-pressed={mode === "moodboard"}
            onClick={() => onChangeMode("moodboard")}
            style={{
              border: "none",
              borderLeft: "1px solid var(--border)",
              background: mode === "moodboard" ? "var(--accent)" : "var(--bg-app)",
              color: mode === "moodboard" ? "var(--accent-fg)" : "var(--text)",
              padding: "2px 8px",
              fontSize: 11,
              fontWeight: mode === "moodboard" ? 600 : 400,
              cursor: "pointer",
            }}
          >
            {tr("Mood Board")}
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,.pdf,.dwg,.dxf,.rvt,.rfa,.skp,.3dm,.ifc,.amed,.csv,.xlsx,.docx,.txt,*"
          style={{ display: "none" }}
          onChange={(e) => {
            const list = Array.from(e.target.files ?? []);
            const rowOverride = replaceFileRowRef.current ?? undefined;
            replaceFileRowRef.current = null;
            e.target.value = "";
            if (list.length > 0) {
              void pinFilesAt(list, 64, 64, rowOverride);
            }
          }}
        />

        <button
          type="button"
          className="tool"
          data-moodboard-add-files
          onClick={() => {
            replaceFileRowRef.current = null;
            fileInputRef.current?.click();
          }}
          title={tr("Attach images, PDFs, or drawings onto the board")}
        >
          {tr("+ Add Files")}
        </button>
        <button type="button" className="tool" data-moodboard-add-note onClick={() => addNoteCard(72, 72)}>
          {tr("+ Note Card")}
        </button>
        <button type="button" className="tool" data-moodboard-add-swatch onClick={() => addSwatch(96, 96)}>
          {tr("+ Swatch")}
        </button>
        <button type="button" className="tool" data-moodboard-add-frame onClick={() => addFrame(40, 40)}>
          {tr("+ Frame")}
        </button>

        <span style={{ borderLeft: "1px solid var(--border)", height: 14 }} />

        <Select
          ariaLabel={tr("Auto-Arrange")}
          value="masonry"
          onChange={(v) => void conductor.dispatch("moodboard.autoArrange", { style: v as "masonry" | "grid" | "compact" })}
          options={[
            { value: "masonry", label: tr("Arrange: Masonry") },
            { value: "grid", label: tr("Arrange: Grid") },
            { value: "compact", label: tr("Arrange: Compact") },
          ]}
        />
        <button
          type="button"
          className="tool"
          onClick={() => void conductor.dispatch("moodboard.autoArrange", { style: "masonry" })}
          title={tr("Auto-Arrange cards in masonry order")}
        >
          {tr("Tidy")}
        </button>

        <Select
          ariaLabel={tr("Canvas background")}
          value={layout.background}
          onChange={(v) => void conductor.dispatch("moodboard.setBackground", { background: v as MoodboardBackground })}
          options={MOODBOARD_BACKGROUNDS.map((bg) => ({
            value: bg,
            label: `${tr("Backdrop")}: ${tr(bg.charAt(0).toUpperCase() + bg.slice(1))}`,
          }))}
        />

        <button
          type="button"
          className="tool"
          aria-pressed={layout.snapToGrid}
          onClick={() => void conductor.dispatch("moodboard.setBackground", { snapToGrid: !layout.snapToGrid })}
          style={{
            borderColor: layout.snapToGrid ? "var(--accent)" : undefined,
            color: layout.snapToGrid ? "var(--text)" : undefined,
          }}
        >
          {layout.snapToGrid ? tr("Snap: On") : tr("Snap: Off")}
        </button>

        <span style={{ flex: 1 }} />

        <button type="button" className="tool" onClick={() => setZoom((z) => Math.max(0.4, Math.round((z - 0.15) * 100) / 100))}>
          −
        </button>
        <button type="button" className="tool" onClick={fitAll} title={tr("Reset zoom and view all")}>
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className="tool" onClick={() => setZoom((z) => Math.min(2.2, Math.round((z + 0.15) * 100) / 100))}>
          +
        </button>
      </div>

      {/* Freeform drop-capable canvas */}
      <div
        ref={viewportRef}
        data-moodboard-canvas
        onDragOver={(e) => {
          const types = Array.from(e.dataTransfer?.types ?? []);
          if (types.includes("Files") || types.includes(EXPLORER_DRAG_MIME)) {
            e.preventDefault();
            setIsDragOver(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDragOver(false);
        }}
        onDrop={(e) => void handleDrop(e)}
        onMouseDown={(e) => {
          if (e.button === 0 && e.target === e.currentTarget) {
            dragOpRef.current = {
              kind: "pan",
              startX: e.clientX,
              startY: e.clientY,
              origPanX: pan.x,
              origPanY: pan.y,
            };
          }
        }}
        onContextMenu={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          const pt = clientToCanvas(e.clientX, e.clientY);
          setCtxMenu({ x: e.clientX, y: e.clientY, kind: "canvas", canvasX: pt.x, canvasY: pt.y });
        }}
        style={{
          position: "relative",
          flex: "1 1 auto",
          overflow: "auto",
          minHeight: 0,
          ...canvasBackgroundStyle(layout.background, zoom),
          outline: isDragOver ? "2px dashed var(--accent)" : undefined,
          outlineOffset: -6,
        }}
      >
        {isDragOver && (
          <div
            style={{
              position: "sticky",
              top: 12,
              left: 12,
              right: 12,
              margin: "12px auto",
              maxWidth: 420,
              zIndex: 20,
              padding: "10px 14px",
              borderRadius: 6,
              background: "var(--bg-panel)",
              border: "1.5px dashed var(--accent)",
              color: "var(--text)",
              fontSize: 12,
              fontWeight: 600,
              textAlign: "center",
              pointerEvents: "none",
              boxShadow: "0 6px 20px rgba(0,0,0,0.28)",
            }}
          >
            {tr("Drop images, PDFs, or drawings anywhere to pin them to the Mood Board")}
          </div>
        )}

        {cardPlacements.length === 0 && layout.frames.length === 0 && layout.swatches.length === 0 && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
              textAlign: "center",
              padding: 24,
              color: "var(--text-dim)",
              gap: 8,
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
              {tr("Mood Board Canvas")}
            </div>
            <div style={{ fontSize: 12, maxWidth: 420, lineHeight: 1.5 }}>
              {tr("Drag and drop images, PDFs, drawings, or files from your OS or File Explorer panel, or use the toolbar above to add swatches, notes, and section frames.")}
            </div>
          </div>
        )}

        <div
          style={{
            position: "relative",
            width: canvasExtent.w,
            height: canvasExtent.h,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: "0 0",
          }}
        >
          {/* Section Frames (behind cards) */}
          {layout.frames.map((frame) => (
            <div
              key={frame.id}
              data-moodboard-frame={frame.id}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setCtxMenu({ x: e.clientX, y: e.clientY, kind: "frame", frameId: frame.id });
              }}
              style={{
                position: "absolute",
                left: frame.x,
                top: frame.y,
                width: frame.w,
                height: frame.h,
                borderRadius: 10,
                border: `1.5px dashed ${frame.color}`,
                background: `color-mix(in srgb, ${frame.color} 7%, transparent)`,
                zIndex: 0,
              }}
            >
              <div
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  dragOpRef.current = {
                    kind: "frameMove",
                    frameId: frame.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: frame.x,
                    origY: frame.y,
                  };
                }}
                onDoubleClick={() => {
                  setEditingFrameId(frame.id);
                  setFrameTitleDraft(frame.title);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "6px 10px",
                  cursor: "grab",
                  color: "var(--text)",
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {editingFrameId === frame.id ? (
                  <input
                    type="text"
                    autoFocus
                    aria-label={tr("Section title")}
                    value={frameTitleDraft}
                    onChange={(e) => setFrameTitleDraft(e.target.value)}
                    onBlur={() => {
                      void conductor.dispatch("moodboard.updateFrame", { frameId: frame.id, title: frameTitleDraft });
                      setEditingFrameId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        void conductor.dispatch("moodboard.updateFrame", { frameId: frame.id, title: frameTitleDraft });
                        setEditingFrameId(null);
                      } else if (e.key === "Escape") {
                        setEditingFrameId(null);
                      }
                    }}
                    style={{
                      fontSize: 12,
                      padding: "1px 4px",
                      background: "var(--bg-app)",
                      color: "var(--text)",
                      border: "1px solid var(--accent)",
                      borderRadius: 3,
                    }}
                  />
                ) : (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: frame.color, display: "inline-block" }} />
                    {frame.title}
                  </span>
                )}
                <button
                  type="button"
                  aria-label={`${tr("Remove frame")} ${frame.title}`}
                  onClick={() => void conductor.dispatch("moodboard.removeFrame", { frameId: frame.id })}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "var(--text-dim)",
                    cursor: "pointer",
                    fontSize: 12,
                    padding: "0 2px",
                  }}
                >
                  ×
                </button>
              </div>
              <div
                title={tr("Resize frame")}
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  dragOpRef.current = {
                    kind: "frameResize",
                    frameId: frame.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origW: frame.w,
                    origH: frame.h,
                  };
                }}
                style={{
                  position: "absolute",
                  right: 2,
                  bottom: 2,
                  width: 14,
                  height: 14,
                  cursor: "nwse-resize",
                  opacity: 0.55,
                  borderRight: `2px solid ${frame.color}`,
                  borderBottom: `2px solid ${frame.color}`,
                  borderBottomRightRadius: 4,
                }}
              />
            </div>
          ))}

          {/* Cards */}
          {cardPlacements.map(({ row, box }) => {
            const rowId = String(row.id);
            const title = titleCol ? String(row.cells[titleCol.id] ?? "").trim() : "";
            const displayTitle = title || tr("Untitled Card");
            const notes = notesCol ? String(row.cells[notesCol.id] ?? "").trim() : "";
            const category = categoryCol ? String(row.cells[categoryCol.id] ?? "").trim() : "";
            const rowMedia = mediaByRow.get(rowId) ?? [];
            const rowFiles = attachmentsByRow.get(rowId) ?? [];
            const primaryMedia = rowMedia[0];
            const primaryFile = rowFiles[0];
            const commentCount = commentsCountByRow.get(rowId) ?? 0;
            const isSelected = String(selection.rowId) === rowId;
            const isBlueprint = box.frame === "blueprint" || box.bgColor === "#0f2942";
            const isPolaroid = box.frame === "polaroid";
            const isFrameless = box.frame === "frameless";
            const cardBg = isBlueprint
              ? "#0f2942"
              : isPolaroid
                ? "#faf8f3"
                : box.bgColor || "var(--bg-panel)";
            const cardText = isBlueprint ? "#e0f2fe" : isPolaroid ? "#1f2937" : "var(--text)";
            const cardDim = isBlueprint ? "#93c5fd" : isPolaroid ? "#4b5563" : "var(--text-dim)";

            return (
              <div
                key={rowId}
                data-moodboard-card={rowId}
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  if ((e.target as HTMLElement).closest("button, input, a")) return;
                  e.stopPropagation();
                  select(row.id, titleCol?.id ?? null);
                  dragOpRef.current = {
                    kind: "cardMove",
                    rowId,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: box.x,
                    origY: box.y,
                  };
                }}
                onDragOver={(e) => {
                  const types = Array.from(e.dataTransfer?.types ?? []);
                  if (types.includes("Files") || types.includes(EXPLORER_DRAG_MIME)) {
                    e.preventDefault();
                    e.stopPropagation();
                    setDropTargetRowId(rowId);
                  }
                }}
                onDragLeave={() => setDropTargetRowId((cur) => (cur === rowId ? null : cur))}
                onDrop={(e) => void handleDrop(e, rowId)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  select(row.id, titleCol?.id ?? null);
                  setCtxMenu({ x: e.clientX, y: e.clientY, kind: "card", rowId });
                }}
                style={{
                  position: "absolute",
                  left: box.x,
                  top: box.y,
                  width: box.w,
                  height: box.h,
                  zIndex: Math.max(1, box.z),
                  display: "flex",
                  flexDirection: "column",
                  background: isFrameless ? "transparent" : cardBg,
                  color: cardText,
                  border:
                    dropTargetRowId === rowId
                      ? "2px dashed var(--accent)"
                      : isSelected
                        ? "2px solid var(--accent)"
                        : isFrameless
                          ? "1px solid transparent"
                          : isBlueprint
                            ? "1.5px solid #38bdf8"
                            : "1px solid var(--border)",
                  borderRadius: isPolaroid ? 4 : 8,
                  padding: isFrameless ? 2 : isPolaroid ? "8px 8px 12px" : 8,
                  boxShadow: isFrameless ? "none" : "0 4px 14px rgba(0,0,0,0.20)",
                  cursor: "grab",
                  overflow: "hidden",
                  boxSizing: "border-box",
                }}
              >
                {/* Visual preview body (rendered image / PDF page-1 / file-type icon card) */}
                {primaryMedia ? (
                  <div
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setPreviewMedia({ title: displayTitle, src: primaryMedia.src });
                    }}
                    title={tr("Double-click to open full size")}
                    style={{
                      flex: "1 1 auto",
                      minHeight: 72,
                      borderRadius: isPolaroid ? 2 : 5,
                      overflow: "hidden",
                      background: "var(--bg-app)",
                      border: "1px solid color-mix(in srgb, var(--border) 50%, transparent)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "zoom-in",
                    }}
                  >
                    <img
                      src={primaryMedia.thumb || primaryMedia.src}
                      alt={displayTitle}
                      draggable={false}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  </div>
                ) : primaryFile ? (
                  <div
                    style={{
                      flex: "1 1 auto",
                      minHeight: 68,
                      borderRadius: 5,
                      background: isBlueprint
                        ? "rgba(56, 189, 248, 0.12)"
                        : "color-mix(in srgb, var(--accent) 8%, var(--bg-app))",
                      border: "1px dashed var(--border)",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 4,
                      padding: 6,
                      textAlign: "center",
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: "3px 8px",
                        borderRadius: 4,
                        background: isPdfFileName(primaryFile.name, primaryFile.mime)
                          ? "#dc2626"
                          : isDrawingFileName(primaryFile.name)
                            ? "#2563eb"
                            : isPreviewableImageName(primaryFile.name, primaryFile.mime)
                              ? "#16a34a"
                              : "var(--accent)",
                        color: "#ffffff",
                        letterSpacing: 0.5,
                      }}
                    >
                      {fileExtensionBadge(primaryFile.name)}
                    </span>
                    <span style={{ fontSize: 10, color: cardDim, wordBreak: "break-word", maxWidth: "100%" }}>
                      {primaryFile.name} · {formatAttachmentBytes(primaryFile.bytes)}
                    </span>
                  </div>
                ) : (
                  notes && (
                    <div
                      style={{
                        flex: "1 1 auto",
                        minHeight: 50,
                        fontSize: 11,
                        lineHeight: 1.45,
                        color: cardDim,
                        overflow: "hidden",
                        padding: "4px 2px",
                      }}
                    >
                      {notes}
                    </div>
                  )
                )}

                {/* Card title & metadata footer */}
                <div style={{ flex: "0 0 auto", marginTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
                  {editingTitleRowId === rowId ? (
                    <input
                      type="text"
                      autoFocus
                      aria-label={tr("Card title")}
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      onBlur={() => {
                        if (titleCol && titleDraft.trim()) setCell(row.id, titleCol.id, titleDraft.trim());
                        setEditingTitleRowId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          if (titleCol && titleDraft.trim()) setCell(row.id, titleCol.id, titleDraft.trim());
                          setEditingTitleRowId(null);
                        } else if (e.key === "Escape") {
                          setEditingTitleRowId(null);
                        }
                      }}
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "2px 4px",
                        background: "var(--bg-app)",
                        color: "var(--text)",
                        border: "1px solid var(--accent)",
                        borderRadius: 3,
                      }}
                    />
                  ) : (
                    <div
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setEditingTitleRowId(rowId);
                        setTitleDraft(displayTitle);
                      }}
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        cursor: "text",
                      }}
                      title={displayTitle}
                    >
                      {displayTitle}
                    </div>
                  )}

                  {(primaryMedia && notes) && (
                    <div
                      style={{
                        fontSize: 10,
                        color: cardDim,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={notes}
                    >
                      {notes}
                    </div>
                  )}

                  <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                    {category && (
                      <span
                        style={{
                          fontSize: 9,
                          padding: "1px 5px",
                          borderRadius: 999,
                          border: "1px solid var(--border)",
                          color: cardDim,
                        }}
                      >
                        {category}
                      </span>
                    )}
                    {primaryFile?.dataUrl && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void saveAttachedFile(primaryFile.name, primaryFile.dataUrl!, primaryFile.mime).then((handled) => {
                            if (!handled) {
                              select(row.id, titleCol?.id ?? null);
                              openPanel("detail");
                            }
                          });
                        }}
                        title={`${tr("Download")} ${primaryFile.name}`}
                        style={{
                          fontSize: 9,
                          padding: "1px 5px",
                          borderRadius: 3,
                          border: "1px solid var(--border)",
                          background: "transparent",
                          color: cardDim,
                          cursor: "pointer",
                        }}
                      >
                        ↓ {fileExtensionBadge(primaryFile.name)}
                      </button>
                    )}
                    {rowFiles.length > 0 && (
                      <span style={{ fontSize: 9, color: cardDim }} title={`${rowFiles.length} file(s)`}>
                        📎{rowFiles.length}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        useRowCommentsDialogStore.getState().openForRow(rowId);
                      }}
                      title={tr("Comments…")}
                      style={{
                        marginLeft: "auto",
                        fontSize: 9,
                        padding: "0 4px",
                        borderRadius: 3,
                        border: "1px solid var(--border)",
                        background: "transparent",
                        color: cardDim,
                        cursor: "pointer",
                      }}
                    >
                      {commentCount > 0 ? `💬${commentCount}` : "💬"}
                    </button>
                  </div>
                </div>

                {/* Resize corner handle */}
                <div
                  title={tr("Resize card")}
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    dragOpRef.current = {
                      kind: "cardResize",
                      rowId,
                      startX: e.clientX,
                      startY: e.clientY,
                      origW: box.w,
                      origH: box.h,
                    };
                  }}
                  style={{
                    position: "absolute",
                    right: 2,
                    bottom: 2,
                    width: 12,
                    height: 12,
                    cursor: "nwse-resize",
                    opacity: 0.45,
                    borderRight: "2px solid var(--text-dim)",
                    borderBottom: "2px solid var(--text-dim)",
                  }}
                />
              </div>
            );
          })}

          {/* Color Palette Swatches */}
          {layout.swatches.map((sw) => (
            <div
              key={sw.id}
              data-moodboard-swatch={sw.id}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                if ((e.target as HTMLElement).closest("input, button")) return;
                e.stopPropagation();
                dragOpRef.current = {
                  kind: "swatchMove",
                  swatchId: sw.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: sw.x,
                  origY: sw.y,
                };
              }}
              style={{
                position: "absolute",
                left: sw.x,
                top: sw.y,
                width: 152,
                zIndex: 5,
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: 7,
                borderRadius: 8,
                background: "var(--bg-panel)",
                border: "1px solid var(--border)",
                boxShadow: "0 3px 10px rgba(0,0,0,0.18)",
                cursor: "grab",
              }}
            >
              <label
                title={tr("Pick swatch color")}
                style={{
                  position: "relative",
                  width: 34,
                  height: 34,
                  borderRadius: 6,
                  background: sw.hex,
                  border: "1px solid var(--border)",
                  flex: "0 0 auto",
                  cursor: "pointer",
                }}
              >
                <input
                  type="color"
                  aria-label={`${tr("Color")} ${sw.label}`}
                  value={sw.hex}
                  onChange={(e) =>
                    void conductor.dispatch("moodboard.updateSwatch", { swatchId: sw.id, hex: e.target.value.toUpperCase() })
                  }
                  style={{ opacity: 0, position: "absolute", inset: 0, width: "100%", height: "100%", cursor: "pointer" }}
                />
              </label>
              <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                {editingSwatchId === sw.id ? (
                  <input
                    type="text"
                    autoFocus
                    aria-label={tr("Swatch name")}
                    value={swatchLabelDraft}
                    onChange={(e) => setSwatchLabelDraft(e.target.value)}
                    onBlur={() => {
                      void conductor.dispatch("moodboard.updateSwatch", { swatchId: sw.id, label: swatchLabelDraft });
                      setEditingSwatchId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        void conductor.dispatch("moodboard.updateSwatch", { swatchId: sw.id, label: swatchLabelDraft });
                        setEditingSwatchId(null);
                      } else if (e.key === "Escape") {
                        setEditingSwatchId(null);
                      }
                    }}
                    style={{
                      width: "100%",
                      fontSize: 11,
                      padding: "1px 3px",
                      background: "var(--bg-app)",
                      color: "var(--text)",
                      border: "1px solid var(--accent)",
                      borderRadius: 3,
                    }}
                  />
                ) : (
                  <div
                    onDoubleClick={() => {
                      setEditingSwatchId(sw.id);
                      setSwatchLabelDraft(sw.label);
                    }}
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: "var(--text)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      cursor: "text",
                    }}
                  >
                    {sw.label}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(sw.hex);
                    useNoticeStore.getState().show(`Copied ${sw.hex}`);
                  }}
                  title={tr("Copy hex color")}
                  style={{
                    border: "none",
                    padding: 0,
                    background: "transparent",
                    color: "var(--text-dim)",
                    fontSize: 10,
                    fontFamily: "monospace",
                    cursor: "pointer",
                  }}
                >
                  {sw.hex.toUpperCase()}
                </button>
              </div>
              <button
                type="button"
                aria-label={`${tr("Remove swatch")} ${sw.label}`}
                onClick={() => void conductor.dispatch("moodboard.removeSwatch", { swatchId: sw.id })}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "var(--text-dim)",
                  cursor: "pointer",
                  fontSize: 12,
                  padding: "0 2px",
                  alignSelf: "flex-start",
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </div>

      {ctxMenu && <ContextMenu x={ctxMenu.x} y={ctxMenu.y} items={menuItems} onClose={() => setCtxMenu(null)} />}
      {previewMedia && <ImageLightbox title={previewMedia.title} src={previewMedia.src} onClose={() => setPreviewMedia(null)} />}
    </div>
  );
}
