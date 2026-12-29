import { z } from "zod";
import { NO_ARGS, register } from "./context";
import { MOODBOARD_ALIGN_EDGES, MOODBOARD_APPROVALS, MOODBOARD_ASPECT_RATIOS, MoodboardComposedSheetSchema, MOODBOARD_BACKGROUNDS, MOODBOARD_CONNECTOR_ARROWS, MOODBOARD_CONNECTOR_STYLES, MOODBOARD_FONT_FAMILIES, MOODBOARD_FRAMES, MOODBOARD_IMAGE_FITS, MOODBOARD_IMAGE_POSITIONS, MOODBOARD_SHAPE_KINDS, MOODBOARD_SLIDE_IDS, MOODBOARD_STROKE_MODES, MOODBOARD_SWATCH_LAYOUTS } from "../../model/moodboard";
import { BOARD_MODES } from "../../model/view";
import { PACK_PAGE_SIZES } from "../../model/pack";

let _implPromise: Promise<typeof import("../impl/moodboardHandlers")> | null = null;
const _impl = () => (_implPromise ??= import("../impl/moodboardHandlers"));

const _p_board_setMode = z.object({
    mode: z.enum(BOARD_MODES),
  });
export type P_board_setMode = z.infer<typeof _p_board_setMode>;
register({
  name: "board.setMode",
  title: "Switch board mode",
  summary: "Toggle Board view between structured Kanban lanes and freeform Design Board",
  description:
    "Set the active Board view mode to `kanban` (grouped lane columns) or `moodboard` (freeform spatial design pinboard with images, PDFs, drawings, section frames, and color swatches).",
  kind: "mutate",
  params: _p_board_setMode,
  handler: async (args) => (await _impl()).h_board_setMode(args),
});

const _p_moodboard_placeCard = z.object({
    rowId: z.string().min(1),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    w: z.number().min(140).max(960).optional(),
    h: z.number().min(120).max(960).optional(),
    z: z.number().int().min(0).optional(),
    frame: z.enum(MOODBOARD_FRAMES).optional(),
    bgColor: z.string().nullable().optional(),
    pinned: z.boolean().optional(),
    hidden: z.boolean().optional(),
    imageFit: z.enum(MOODBOARD_IMAGE_FITS).optional(),
    imagePosition: z.enum(MOODBOARD_IMAGE_POSITIONS).optional(),
    aspectRatio: z.enum(MOODBOARD_ASPECT_RATIOS).optional(),
    caption: z.string().nullable().optional(),
    specKey: z.string().max(16).nullable().optional(),
    approval: z.enum(MOODBOARD_APPROVALS).nullable().optional(),
    bringToFront: z.boolean().optional(),
    sendToBack: z.boolean().optional(),
    bringForward: z.boolean().optional(),
    sendBackward: z.boolean().optional(),
  });
export type P_moodboard_placeCard = z.infer<typeof _p_moodboard_placeCard>;
register({
  name: "moodboard.placeCard",
  title: "Place or style design board card",
  summary: "Move, resize, restyle, or re-order a row card on the Design Board canvas",
  description:
    "Update coordinates `(x, y)`, size `(w, h)`, frame style (`card`, `frameless`, `polaroid`, `blueprint`), background tint, or z-index for a card on the Design Board.",
  kind: "mutate",
  params: _p_moodboard_placeCard,
  handler: async (args) => (await _impl()).h_moodboard_placeCard(args),
});

const _p_moodboard_addFrame = z.object({
    title: z.string().default("Section"),
    x: z.number().finite().default(40),
    y: z.number().finite().default(40),
    w: z.number().min(180).max(2400).default(440),
    h: z.number().min(140).max(2400).default(340),
    color: z.string().default("#3b82f6"),
  });
export type P_moodboard_addFrame = z.infer<typeof _p_moodboard_addFrame>;
register({
  name: "moodboard.addFrame",
  title: "Add design board section frame",
  summary: "Create a titled grouping frame on the Design Board canvas",
  description: "Add a labeled section frame (backdrop container) onto the Design Board canvas.",
  kind: "mutate",
  params: _p_moodboard_addFrame,
  handler: async (args) => (await _impl()).h_moodboard_addFrame(args),
});

const _p_moodboard_updateFrame = z.object({
    frameId: z.string().min(1),
    title: z.string().optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    w: z.number().min(180).max(2400).optional(),
    h: z.number().min(140).max(2400).optional(),
    color: z.string().optional(),
    z: z.number().int().min(0).optional(),
    bringToFront: z.boolean().optional(),
    sendToBack: z.boolean().optional(),
    bringForward: z.boolean().optional(),
    sendBackward: z.boolean().optional(),
  });
export type P_moodboard_updateFrame = z.infer<typeof _p_moodboard_updateFrame>;
register({
  name: "moodboard.updateFrame",
  title: "Update design board section frame",
  summary: "Move, resize, rename, or recolor a Design Board section frame",
  description: "Modify a Design Board section frame's title, position, size, or accent color.",
  kind: "mutate",
  params: _p_moodboard_updateFrame,
  handler: async (args) => (await _impl()).h_moodboard_updateFrame(args),
});

const _p_moodboard_removeFrame = z.object({
    frameId: z.string().min(1),
  });
export type P_moodboard_removeFrame = z.infer<typeof _p_moodboard_removeFrame>;
register({
  name: "moodboard.removeFrame",
  title: "Remove design board section frame",
  summary: "Delete a section frame from the Design Board canvas",
  description: "Remove a section frame without deleting any cards inside it.",
  kind: "mutate",
  params: _p_moodboard_removeFrame,
  handler: async (args) => (await _impl()).h_moodboard_removeFrame(args),
});

const _p_moodboard_addSwatch = z.object({
    label: z.string().default("New Swatch"),
    hex: z.string().min(1).default("#2E7D32"),
    spec: z.string().optional(),
    supplier: z.string().optional(),
    unitCost: z.number().min(0).optional(),
    unit: z.string().max(24).optional(),
    leadTimeWeeks: z.number().min(0).max(260).optional(),
    x: z.number().finite().default(80),
    y: z.number().finite().default(80),
  });
export type P_moodboard_addSwatch = z.infer<typeof _p_moodboard_addSwatch>;
register({
  name: "moodboard.addSwatch",
  title: "Add color swatch",
  summary: "Add a color palette swatch onto the Design Board canvas",
  description: "Place a named hex color swatch chip onto the Design Board canvas.",
  kind: "mutate",
  params: _p_moodboard_addSwatch,
  handler: async (args) => (await _impl()).h_moodboard_addSwatch(args),
});

const _p_moodboard_updateSwatch = z.object({
    swatchId: z.string().min(1),
    label: z.string().optional(),
    hex: z.string().optional(),
    spec: z.string().optional(),
    specKey: z.string().max(16).nullable().optional(),
    supplier: z.string().nullable().optional(),
    unitCost: z.number().min(0).nullable().optional(),
    unit: z.string().max(24).nullable().optional(),
    leadTimeWeeks: z.number().min(0).max(260).nullable().optional(),
    textureUrl: z.string().nullable().optional(),
    width: z.number().min(160).max(360).optional(),
    layout: z.enum(MOODBOARD_SWATCH_LAYOUTS).optional(),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    z: z.number().int().min(0).optional(),
    bringToFront: z.boolean().optional(),
    sendToBack: z.boolean().optional(),
    bringForward: z.boolean().optional(),
    sendBackward: z.boolean().optional(),
  });
export type P_moodboard_updateSwatch = z.infer<typeof _p_moodboard_updateSwatch>;
register({
  name: "moodboard.updateSwatch",
  title: "Update color swatch",
  summary: "Move, rename, or change the color of a Design Board swatch",
  description: "Modify an existing Design Board swatch position, label, or hex color.",
  kind: "mutate",
  params: _p_moodboard_updateSwatch,
  handler: async (args) => (await _impl()).h_moodboard_updateSwatch(args),
});

const _p_moodboard_removeSwatch = z.object({
    swatchId: z.string().min(1),
  });
export type P_moodboard_removeSwatch = z.infer<typeof _p_moodboard_removeSwatch>;
register({
  name: "moodboard.removeSwatch",
  title: "Remove color swatch",
  summary: "Delete a color swatch from the Design Board canvas",
  description: "Remove a color palette swatch from the active sheet's Design Board.",
  kind: "mutate",
  params: _p_moodboard_removeSwatch,
  handler: async (args) => (await _impl()).h_moodboard_removeSwatch(args),
});

const _p_moodboard_importPalette = z.object({
    swatches: z
      .array(
        z.object({
          hex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
          label: z.string().optional(),
          spec: z.string().optional(),
        }),
      )
      .min(1),
    replace: z.boolean().optional(),
  });
export type P_moodboard_importPalette = z.infer<typeof _p_moodboard_importPalette>;
register({
  name: "moodboard.importPalette",
  title: "Import material color palette",
  summary: "Merge or replace color swatches with hex codes and finish specs onto the Design Board",
  description: "Import a reusable set of color swatches (hex, label, and optional material/finish spec) onto the active Design Board in one undoable step.",
  kind: "mutate",
  params: _p_moodboard_importPalette,
  handler: async (args) => (await _impl()).h_moodboard_importPalette(args),
});

const _p_moodboard_setBackground = z.object({
    background: z.enum(MOODBOARD_BACKGROUNDS).optional(),
    snapToGrid: z.boolean().optional(),
  });
export type P_moodboard_setBackground = z.infer<typeof _p_moodboard_setBackground>;
register({
  name: "moodboard.setBackground",
  title: "Set design board canvas background",
  summary: "Choose canvas texture (dots, grid, plain, or cork) and snap-to-grid",
  description: "Configure Design Board backdrop style and grid snapping.",
  kind: "mutate",
  params: _p_moodboard_setBackground,
  handler: async (args) => (await _impl()).h_moodboard_setBackground(args),
});

const _p_moodboard_autoArrange = z.object({
    style: z.enum(["masonry", "grid", "compact"]).default("masonry"),
  });
export type P_moodboard_autoArrange = z.infer<typeof _p_moodboard_autoArrange>;
register({
  name: "moodboard.autoArrange",
  title: "Auto-arrange design board cards",
  summary: "Tidy Design Board cards into a masonry, uniform grid, or compact pinboard layout",
  description: "Recompute non-overlapping positions for all visible Design Board cards in a single undo step.",
  kind: "mutate",
  params: _p_moodboard_autoArrange,
  handler: async (args) => (await _impl()).h_moodboard_autoArrange(args),
});

const _p_moodboard_addFileCard = z.object({
    rowId: z.string().optional(),
    name: z.string().min(1),
    mime: z.string().optional(),
    bytes: z.number().int().nonnegative().optional(),
    dataUrl: z.string().min(1),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    caption: z.string().optional(),
    frame: z.enum(MOODBOARD_FRAMES).optional(),
    pdfPage: z.number().int().min(1).default(1),
  });
export type P_moodboard_addFileCard = z.infer<typeof _p_moodboard_addFileCard>;
register({
  name: "moodboard.addFileCard",
  title: "Pin file as design board card",
  summary: "Create a Design Board card (or update an existing row) from an image, PDF, drawing, or file",
  description:
    "Attach a dropped or picked file (image, PDF, CAD drawing, spec) to a new or existing row, generate a visual thumbnail when supported, and place the card on the Design Board canvas.",
  kind: "mutate",
  params: _p_moodboard_addFileCard,
  handler: async (args) => (await _impl()).h_moodboard_addFileCard(args),
});

register({
  name: "moodboard.summary",
  title: "Read design board summary",
  summary: "Return cards, frames, swatches, and canvas settings on the active Design Board",
  description: "Inspect placed cards, frames, swatches, and background configuration on the active sheet.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_moodboard_summary(),
});

const _p_moodboard_exportPdf = z.object({
    size: z.enum(PACK_PAGE_SIZES).default("A3 landscape"),
    title: z.string().optional(),
    titleBlock: z.boolean().optional(),
    perSection: z.boolean().optional(),
  });
export type P_moodboard_exportPdf = z.infer<typeof _p_moodboard_exportPdf>;
register({
  name: "moodboard.exportPdf",
  title: "Export Design Board as PDF…",
  summary: "Print the active Design Board canvas (or multi-sheet ID-01… set) to vector PDF",
  description:
    "Render cards, section frames, color swatches, and embedded images from the active Design Board into a scaled vector PDF document (base64-encoded). Pass `perSection: true` to emit one architectural sheet (`ID-01`, `ID-02`, …) per section frame.",
  kind: "read",
  params: _p_moodboard_exportPdf,
  handler: async (args) => (await _impl()).h_moodboard_exportPdf(args),
});

const _p_moodboard_exportSvg = z.object({
    size: z.enum(PACK_PAGE_SIZES).default("A3 landscape"),
    title: z.string().optional(),
    layered: z.boolean().optional(),
    titleBlock: z.boolean().optional(),
  });
export type P_moodboard_exportSvg = z.infer<typeof _p_moodboard_exportSvg>;
register({
  name: "moodboard.exportSvg",
  title: "Export Design Board as SVG…",
  summary: "Export the active Design Board canvas as an editable vector SVG",
  description:
    "Render the active Design Board canvas (cards, frames, swatches, and images) as a vector SVG document string.",
  kind: "read",
  params: _p_moodboard_exportSvg,
  handler: async (args) => (await _impl()).h_moodboard_exportSvg(args),
});

const _p_moodboard_exportPng = z.object({
    size: z.enum(PACK_PAGE_SIZES).default("A3 landscape"),
    title: z.string().optional(),
    scale: z.number().min(0.5).max(4).default(2),
    titleBlock: z.boolean().optional(),
  });
export type P_moodboard_exportPng = z.infer<typeof _p_moodboard_exportPng>;
register({
  name: "moodboard.exportPng",
  title: "Export Design Board as PNG…",
  summary: "Rasterise the active Design Board canvas to a high-DPI PNG image",
  description:
    "Render the active Design Board canvas to a PNG data URL. Needs the app running in a browser or webview; use moodboard.exportSvg headless.",
  kind: "read",
  params: _p_moodboard_exportPng,
  handler: async (args) => (await _impl()).h_moodboard_exportPng(args),
});

const _p_moodboard_exportPptx = z.object({
    size: z.enum(PACK_PAGE_SIZES).default("A3 landscape"),
    title: z.string().optional(),
  });
export type P_moodboard_exportPptx = z.infer<typeof _p_moodboard_exportPptx>;
register({
  name: "moodboard.exportPptx",
  title: "Export Design Board as PPTX…",
  summary: "Export the active Design Board canvas as an editable slide deck (.pptx)",
  description:
    "Render the active Design Board canvas into an editable OOXML slide deck (.pptx) with native cards, frames, swatches, connectors, and images (base64-encoded).",
  kind: "read",
  params: _p_moodboard_exportPptx,
  handler: async (args) => (await _impl()).h_moodboard_exportPptx(args),
});

const _p_moodboard_addConnector = z.object({
    fromRowId: z.string().min(1),
    toRowId: z.string().min(1),
    label: z.string().default(""),
    color: z.string().default("#64748b"),
    style: z.enum(MOODBOARD_CONNECTOR_STYLES).default("solid"),
    arrow: z.enum(MOODBOARD_CONNECTOR_ARROWS).default("end"),
  });
export type P_moodboard_addConnector = z.infer<typeof _p_moodboard_addConnector>;
register({
  name: "moodboard.addConnector",
  title: "Connect design board cards",
  summary: "Draw a connector arrow or line between two Design Board cards",
  description: "Connect two cards on the Design Board with optional label, color, dash style, and arrowhead style.",
  kind: "mutate",
  params: _p_moodboard_addConnector,
  handler: async (args) => (await _impl()).h_moodboard_addConnector(args),
});

const _p_moodboard_updateConnector = z.object({
    connectorId: z.string().min(1),
    label: z.string().optional(),
    color: z.string().optional(),
    style: z.enum(MOODBOARD_CONNECTOR_STYLES).optional(),
    arrow: z.enum(MOODBOARD_CONNECTOR_ARROWS).optional(),
  });
export type P_moodboard_updateConnector = z.infer<typeof _p_moodboard_updateConnector>;
register({
  name: "moodboard.updateConnector",
  title: "Update design board connector",
  summary: "Modify label, color, stroke style, or arrowheads of an existing Design Board connector",
  description: "Edit a card-to-card connector's label, stroke style, arrow mode, or color by id.",
  kind: "mutate",
  params: _p_moodboard_updateConnector,
  handler: async (args) => (await _impl()).h_moodboard_updateConnector(args),
});

const _p_moodboard_removeConnector = z.object({ connectorId: z.string().min(1) });
export type P_moodboard_removeConnector = z.infer<typeof _p_moodboard_removeConnector>;
register({
  name: "moodboard.removeConnector",
  title: "Remove design board connector",
  summary: "Delete a connector between two Design Board cards",
  description: "Remove a card-to-card connector by its id.",
  kind: "mutate",
  params: _p_moodboard_removeConnector,
  handler: async (args) => (await _impl()).h_moodboard_removeConnector(args),
});

const _p_moodboard_alignCards = z.object({
    rowIds: z.array(z.string().min(1)).default([]),
    shapeIds: z.array(z.string().min(1)).optional(),
    swatchIds: z.array(z.string().min(1)).optional(),
    pinIds: z.array(z.string().min(1)).optional(),
    edge: z.enum(MOODBOARD_ALIGN_EDGES),
  });
export type P_moodboard_alignCards = z.infer<typeof _p_moodboard_alignCards>;
register({
  name: "moodboard.alignCards",
  title: "Align selected design board cards",
  summary: "Align two or more Design Board items (cards, shapes, swatches, pins) along an edge or centerline",
  description: "Align selected cards/shapes/swatches/pins (`left`, `center`, `right`, `top`, `middle`, `bottom`) in one undo step.",
  kind: "mutate",
  params: _p_moodboard_alignCards,
  handler: async (args) => (await _impl()).h_moodboard_alignCards(args),
});

const _p_moodboard_distributeCards = z.object({
    rowIds: z.array(z.string().min(1)).default([]),
    shapeIds: z.array(z.string().min(1)).optional(),
    swatchIds: z.array(z.string().min(1)).optional(),
    pinIds: z.array(z.string().min(1)).optional(),
    axis: z.enum(["horizontal", "vertical"]),
  });
export type P_moodboard_distributeCards = z.infer<typeof _p_moodboard_distributeCards>;
register({
  name: "moodboard.distributeCards",
  title: "Distribute selected design board cards",
  summary: "Evenly space three or more Design Board items (cards, shapes, swatches, pins) horizontally or vertically",
  description: "Distribute selected cards/shapes/swatches/pins along `horizontal` or `vertical` axis in one undo step.",
  kind: "mutate",
  params: _p_moodboard_distributeCards,
  handler: async (args) => (await _impl()).h_moodboard_distributeCards(args),
});

const _p_moodboard_matchCardSize = z.object({
    rowIds: z.array(z.string().min(1)).min(2),
    axis: z.enum(["width", "height", "both"]),
  });
export type P_moodboard_matchCardSize = z.infer<typeof _p_moodboard_matchCardSize>;
register({
  name: "moodboard.matchCardSize",
  title: "Match selected card sizes",
  summary: "Match width, height, or both across two or more selected Design Board cards",
  description: "Match width, height, or both of selected cards to the first selected card.",
  kind: "mutate",
  params: _p_moodboard_matchCardSize,
  handler: async (args) => (await _impl()).h_moodboard_matchCardSize(args),
});

const _p_moodboard_addStroke = z.object({
    mode: z.enum(MOODBOARD_STROKE_MODES).default("pen"),
    color: z.string().default("#1f2937"),
    width: z.number().min(1).max(32).optional(),
    points: z.array(z.tuple([z.number().finite(), z.number().finite()])).min(2),
  });
export type P_moodboard_addStroke = z.infer<typeof _p_moodboard_addStroke>;
register({
  name: "moodboard.addStroke",
  title: "Add design board ink stroke",
  summary: "Draw a freehand pen or highlighter stroke on the Design Board canvas",
  description: "Append a synced freehand pen or highlighter polyline onto the Design Board canvas.",
  kind: "mutate",
  params: _p_moodboard_addStroke,
  handler: async (args) => (await _impl()).h_moodboard_addStroke(args),
});

const _p_moodboard_removeStroke = z.object({ strokeId: z.string().min(1) });
export type P_moodboard_removeStroke = z.infer<typeof _p_moodboard_removeStroke>;
register({
  name: "moodboard.removeStroke",
  title: "Remove design board ink stroke",
  summary: "Delete a freehand ink stroke from the Design Board canvas",
  description: "Remove a freehand pen or highlighter stroke by id.",
  kind: "mutate",
  params: _p_moodboard_removeStroke,
  handler: async (args) => (await _impl()).h_moodboard_removeStroke(args),
});

register({
  name: "moodboard.clearStrokes",
  title: "Clear all design board ink",
  summary: "Erase every freehand pen and highlighter stroke from the Design Board canvas",
  description: "Clear all freehand ink strokes on the active Design Board in one undo step.",
  kind: "mutate",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_moodboard_clearStrokes(),
});

const _p_moodboard_addShape = z.object({
    kind: z.enum(MOODBOARD_SHAPE_KINDS).default("rect"),
    x: z.number().default(96),
    y: z.number().default(96),
    w: z.number().min(40).max(1600).default(180),
    h: z.number().min(28).max(1600).default(96),
    text: z.string().default(""),
    color: z.string().default("#1f2937"),
    fill: z.string().nullable().default(null),
    fontSize: z.number().min(9).max(48).default(13),
    fontFamily: z.enum(MOODBOARD_FONT_FAMILIES).optional(),
    letterSpacing: z.number().min(0).max(8).optional(),
  });
export type P_moodboard_addShape = z.infer<typeof _p_moodboard_addShape>;
register({
  name: "moodboard.addShape",
  title: "Add design board canvas shape or label",
  summary: "Place a freeform shape (rect, circle, callout) or standalone text label on the Design Board",
  description: "Add a vector shape or standalone canvas text label without creating a schedule row.",
  kind: "mutate",
  params: _p_moodboard_addShape,
  handler: async (args) => (await _impl()).h_moodboard_addShape(args),
});

const _p_moodboard_updateShape = z.object({
    shapeId: z.string().min(1),
    kind: z.enum(MOODBOARD_SHAPE_KINDS).optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    w: z.number().min(40).max(1600).optional(),
    h: z.number().min(28).max(1600).optional(),
    text: z.string().optional(),
    color: z.string().optional(),
    fill: z.string().nullable().optional(),
    fontSize: z.number().min(9).max(48).optional(),
    fontFamily: z.enum(MOODBOARD_FONT_FAMILIES).optional(),
    letterSpacing: z.number().min(0).max(8).optional(),
    locked: z.boolean().optional(),
    hidden: z.boolean().optional(),
    z: z.number().int().min(0).optional(),
    bringToFront: z.boolean().optional(),
    sendToBack: z.boolean().optional(),
    bringForward: z.boolean().optional(),
    sendBackward: z.boolean().optional(),
  });
export type P_moodboard_updateShape = z.infer<typeof _p_moodboard_updateShape>;
register({
  name: "moodboard.updateShape",
  title: "Update design board shape",
  summary: "Move, resize, retext, or style a shape or standalone label on the Design Board",
  description: "Update geometry, text, kind, color, fill, or fontSize for an existing Design Board shape.",
  kind: "mutate",
  params: _p_moodboard_updateShape,
  handler: async (args) => (await _impl()).h_moodboard_updateShape(args),
});

const _p_moodboard_removeShape = z.object({ shapeId: z.string().min(1) });
export type P_moodboard_removeShape = z.infer<typeof _p_moodboard_removeShape>;
register({
  name: "moodboard.removeShape",
  title: "Remove design board shape",
  summary: "Delete a shape or standalone text label from the Design Board",
  description: "Remove a Design Board canvas shape or standalone label by id.",
  kind: "mutate",
  params: _p_moodboard_removeShape,
  handler: async (args) => (await _impl()).h_moodboard_removeShape(args),
});

const _p_moodboard_exportTemplate = z.object({ name: z.string().optional() });
export type P_moodboard_exportTemplate = z.infer<typeof _p_moodboard_exportTemplate>;
register({
  name: "moodboard.exportTemplate",
  title: "Export design board template (.ammb)",
  summary: "Save frames, palette swatches, shapes, strokes, and backdrop as a reusable .ammb template",
  description: "Exports the active Design Board layout structure (frames, swatches, shapes, ink strokes, backdrop) to .ammb JSON.",
  kind: "read",
  params: _p_moodboard_exportTemplate,
  handler: async (args) => (await _impl()).h_moodboard_exportTemplate(args),
});

const _p_moodboard_importTemplate = z.object({ json: z.string().min(1) });
export type P_moodboard_importTemplate = z.infer<typeof _p_moodboard_importTemplate>;
register({
  name: "moodboard.importTemplate",
  title: "Import design board template (.ammb)",
  summary: "Apply a saved .ammb Design Board template onto the active board",
  description: "Parses a .ammb template and applies its backdrop, frames, swatches, shapes, and strokes onto the active Design Board.",
  kind: "mutate",
  params: _p_moodboard_importTemplate,
  handler: async (args) => (await _impl()).h_moodboard_importTemplate(args),
});

const _p_moodboard_setExportHeader = z.object({
    clientName: z.string().optional(),
    subtitle: z.string().optional(),
    logoDataUrl: z.string().nullable().optional(),
  });
export type P_moodboard_setExportHeader = z.infer<typeof _p_moodboard_setExportHeader>;
register({
  name: "moodboard.setExportHeader",
  title: "Set design board export header",
  summary: "Configure client name, subtitle, and optional studio logo shown on exported PDF/SVG/PPTX sheets",
  description: "Stores optional export cover header details on the active Design Board.",
  kind: "mutate",
  params: _p_moodboard_setExportHeader,
  handler: async (args) => (await _impl()).h_moodboard_setExportHeader(args),
});

const _p_moodboard_alignSwatches = z.object({
    mode: z.enum(["column", "row", "align-left", "align-top"]).default("column"),
  });
export type P_moodboard_alignSwatches = z.infer<typeof _p_moodboard_alignSwatches>;
register({
  name: "moodboard.alignSwatches",
  title: "Align design board swatches",
  summary: "Arrange material & color swatches into a tidy column strip, horizontal row, or shared edge",
  description: "Re-aligns Design Board swatches along the requested axis/edge in a single undo step.",
  kind: "mutate",
  params: _p_moodboard_alignSwatches,
  handler: async (args) => (await _impl()).h_moodboard_alignSwatches(args),
});

const _p_moodboard_importClientFeedback = z.object({
    payload: z.string().min(1),
    reviewer: z.string().optional(),
  });
export type P_moodboard_importClientFeedback = z.infer<typeof _p_moodboard_importClientFeedback>;
register({
  name: "moodboard.importClientFeedback",
  title: "Import client review feedback (.json)",
  summary: "Apply client approval stamps and review notes exported from an interactive HTML handout",
  description:
    "Parses client review feedback JSON, updates card approval stamps (and matching Status dropdown cells), and posts any client review notes as row comments in one undo step.",
  kind: "mutate",
  params: _p_moodboard_importClientFeedback,
  handler: async (args) => (await _impl()).h_moodboard_importClientFeedback(args),
});

const _p_moodboard_setPresentationSlides = z.object({
    slides: z.array(
      z.object({
        id: z.enum(MOODBOARD_SLIDE_IDS),
        label: z.string().min(1),
        enabled: z.boolean().default(true),
        note: z.string().default(""),
      }),
    ),
  });
export type P_moodboard_setPresentationSlides = z.infer<typeof _p_moodboard_setPresentationSlides>;
register({
  name: "moodboard.setPresentationSlides",
  title: "Save presentation deck slides to project",
  summary: "Persist presentation slide order, labels, enabled toggles, and presenter notes in the project file",
  description: "Stores custom presentation deck slide configuration inside the active Design Board sheet so `.amseq` files keep their own deck structure.",
  kind: "mutate",
  params: _p_moodboard_setPresentationSlides,
  handler: async (args) => (await _impl()).h_moodboard_setPresentationSlides(args),
});

const _p_moodboard_autoKeySpecs = z.object({
    overwrite: z.boolean().default(false),
  });
export type P_moodboard_autoKeySpecs = z.infer<typeof _p_moodboard_autoKeySpecs>;
register({
  name: "moodboard.autoKeySpecs",
  title: "Auto-key design board spec bubbles",
  summary: "Number visible Design Board cards (01, 02…) and swatches (M-01, M-02…) for legends",
  description: "Assigns sequential architectural specification key bubbles to visible cards and material swatches in one undo step.",
  kind: "mutate",
  params: _p_moodboard_autoKeySpecs,
  handler: async (args) => (await _impl()).h_moodboard_autoKeySpecs(args),
});

const _p_moodboard_addPin = z.object({
    x: z.number().finite().default(180),
    y: z.number().finite().default(120),
    targetX: z.number().finite().optional(),
    targetY: z.number().finite().optional(),
    code: z.string().max(16).optional(),
    label: z.string().default(""),
    color: z.string().default("#2e7d32"),
  });
export type P_moodboard_addPin = z.infer<typeof _p_moodboard_addPin>;
register({
  name: "moodboard.addPin",
  title: "Add design board callout pin",
  summary: "Place a numbered leader-line callout pin on the Design Board canvas",
  description: "Adds a callout pin with a draggable key bubble and target pointer dot in one undo step.",
  kind: "mutate",
  params: _p_moodboard_addPin,
  handler: async (args) => (await _impl()).h_moodboard_addPin(args),
});

const _p_moodboard_updatePin = z.object({
    pinId: z.string().min(1),
    x: z.number().finite().optional(),
    y: z.number().finite().optional(),
    targetX: z.number().finite().optional(),
    targetY: z.number().finite().optional(),
    code: z.string().max(16).optional(),
    label: z.string().optional(),
    color: z.string().optional(),
    z: z.number().int().min(0).optional(),
    bringToFront: z.boolean().optional(),
    sendToBack: z.boolean().optional(),
    bringForward: z.boolean().optional(),
    sendBackward: z.boolean().optional(),
  });
export type P_moodboard_updatePin = z.infer<typeof _p_moodboard_updatePin>;
register({
  name: "moodboard.updatePin",
  title: "Update design board callout pin",
  summary: "Edit a Design Board callout pin key, label, or endpoint coordinates",
  description: "Updates the bubble code, label, color, or coordinates of an existing callout pin.",
  kind: "mutate",
  params: _p_moodboard_updatePin,
  handler: async (args) => (await _impl()).h_moodboard_updatePin(args),
});

const _p_moodboard_removePin = z.object({
    pinId: z.string().min(1),
  });
export type P_moodboard_removePin = z.infer<typeof _p_moodboard_removePin>;
register({
  name: "moodboard.removePin",
  title: "Remove design board callout pin",
  summary: "Delete a leader-line callout pin from the Design Board",
  description: "Removes a callout leader-line pin from the Design Board in one undo step.",
  kind: "mutate",
  params: _p_moodboard_removePin,
  handler: async (args) => (await _impl()).h_moodboard_removePin(args),
});

const _p_moodboard_createScheduleMilestones = z.object({
    rowIds: z.array(z.string()).optional(),
    durationDays: z.number().int().min(0).max(365).default(5),
  });
export type P_moodboard_createScheduleMilestones = z.infer<typeof _p_moodboard_createScheduleMilestones>;
register({
  name: "moodboard.createScheduleMilestones",
  title: "Sync design board items to schedule",
  summary: "Create submittal or milestone tasks on the Schedule sheet from Design Board cards",
  description:
    "Generates linked submittal/procurement rows on the project Schedule sheet for selected (or all visible) Design Board cards without duplicating existing items.",
  kind: "mutate",
  params: _p_moodboard_createScheduleMilestones,
  handler: async (args) => (await _impl()).h_moodboard_createScheduleMilestones(args),
});

const _p_moodboard_flagLongLeadOnSchedule = z.object({
    thresholdWeeks: z.number().min(1).max(260).default(6),
  });
export type P_moodboard_flagLongLeadOnSchedule = z.infer<typeof _p_moodboard_flagLongLeadOnSchedule>;
register({
  name: "moodboard.flagLongLeadOnSchedule",
  title: "Flag long-lead materials on schedule",
  summary: "Create or update procurement tasks on the Schedule sheet for long-lead Design Board swatches",
  description:
    "Scans Design Board swatches whose `leadTimeWeeks >= thresholdWeeks` (default 6) and creates or updates matching procurement rows on the schedule sheet with duration = leadTimeWeeks × 5 working days in one undo step.",
  kind: "mutate",
  params: _p_moodboard_flagLongLeadOnSchedule,
  handler: async (args) => (await _impl()).h_moodboard_flagLongLeadOnSchedule(args),
});

const _p_moodboard_arrangeSelection = z.object({
    rowIds: z.array(z.string()).default([]),
    shapeIds: z.array(z.string()).optional(),
    swatchIds: z.array(z.string()).optional(),
    pinIds: z.array(z.string()).optional(),
    columns: z.number().int().min(1).max(24).optional(),
    gap: z.number().min(0).max(200).optional(),
  });
export type P_moodboard_arrangeSelection = z.infer<typeof _p_moodboard_arrangeSelection>;
register({
  name: "moodboard.arrangeSelection",
  title: "Arrange selected items in a grid",
  summary: "Lay out 2+ selected Design Board items in a uniform Pin-Up grid or horizontal strip",
  description:
    "Repositions selected Design Board cards, shapes, swatches, and pins into clean rows and columns with uniform gutters anchored at the selection's top-left corner.",
  kind: "mutate",
  params: _p_moodboard_arrangeSelection,
  handler: async (args) => (await _impl()).h_moodboard_arrangeSelection(args),
});

const _p_moodboard_groupItems = z.object({
    rowIds: z.array(z.string()).optional(),
    shapeIds: z.array(z.string()).optional(),
    swatchIds: z.array(z.string()).optional(),
    pinIds: z.array(z.string()).optional(),
  });
export type P_moodboard_groupItems = z.infer<typeof _p_moodboard_groupItems>;
register({
  name: "moodboard.groupItems",
  title: "Group selected design board items",
  summary: "Lock selected Design Board items into a shared group",
  description:
    "Assigns a shared groupId across 2+ Design Board cards, shapes, swatches, or pins so they drag and nudge together in one undo step.",
  kind: "mutate",
  params: _p_moodboard_groupItems,
  handler: async (args) => (await _impl()).h_moodboard_groupItems(args),
});

const _p_moodboard_ungroupItems = z.object({
    groupIds: z.array(z.string()).optional(),
    rowIds: z.array(z.string()).optional(),
    shapeIds: z.array(z.string()).optional(),
    swatchIds: z.array(z.string()).optional(),
    pinIds: z.array(z.string()).optional(),
  });
export type P_moodboard_ungroupItems = z.infer<typeof _p_moodboard_ungroupItems>;
register({
  name: "moodboard.ungroupItems",
  title: "Ungroup design board items",
  summary: "Separate grouped Design Board items back into individual pieces",
  description: "Removes groupId links from the targeted group(s) or selected Design Board items.",
  kind: "mutate",
  params: _p_moodboard_ungroupItems,
  handler: async (args) => (await _impl()).h_moodboard_ungroupItems(args),
});

const _p_moodboard_fitFrame = z.object({
    frameId: z.string().min(1),
  });
export type P_moodboard_fitFrame = z.infer<typeof _p_moodboard_fitFrame>;
register({
  name: "moodboard.fitFrame",
  title: "Fit design board section to contents",
  summary: "Resize a Design Board section frame tightly around contained items",
  description: "Computes a compact bounding box around cards, shapes, swatches, and pins inside the section frame.",
  kind: "mutate",
  params: _p_moodboard_fitFrame,
  handler: async (args) => (await _impl()).h_moodboard_fitFrame(args),
});

const _p_moodboard_batchStyleCards = z.object({
    rowIds: z.array(z.string().min(1)).min(1),
    frame: z.enum(MOODBOARD_FRAMES).optional(),
    bgColor: z.string().nullable().optional(),
    approval: z.enum(MOODBOARD_APPROVALS).nullable().optional(),
  });
export type P_moodboard_batchStyleCards = z.infer<typeof _p_moodboard_batchStyleCards>;
register({
  name: "moodboard.batchStyleCards",
  title: "Batch style design board cards",
  summary: "Apply frame style, tint, or approval stamp across selected cards",
  description:
    "Updates frame style, tint color, or client approval stamp across multiple Design Board cards in a single undo step.",
  kind: "mutate",
  params: _p_moodboard_batchStyleCards,
  handler: async (args) => (await _impl()).h_moodboard_batchStyleCards(args),
});

const _p_moodboard_duplicateItems = z.object({
    rowIds: z.array(z.string()).optional(),
    shapeIds: z.array(z.string()).optional(),
    swatchIds: z.array(z.string()).optional(),
    pinIds: z.array(z.string()).optional(),
    offset: z.number().int().min(4).max(200).default(24),
  });
export type P_moodboard_duplicateItems = z.infer<typeof _p_moodboard_duplicateItems>;
register({
  name: "moodboard.duplicateItems",
  title: "Duplicate selected design board items",
  summary: "Clone selected Design Board cards, shapes, swatches, or pins in one step",
  description:
    "Duplicates selected Design Board rows/cards, shapes, swatches, and callout pins with a crisp canvas offset in one undo step.",
  kind: "mutate",
  params: _p_moodboard_duplicateItems,
  handler: async (args) => (await _impl()).h_moodboard_duplicateItems(args),
});

const _p_moodboard_exportFinishSchedule = z.object({
    format: z.enum(["csv", "xlsx"]).default("csv"),
  });
export type P_moodboard_exportFinishSchedule = z.infer<typeof _p_moodboard_exportFinishSchedule>;
register({
  name: "moodboard.exportFinishSchedule",
  title: "Export Finish / FF&E schedule…",
  summary: "Export Design Board cards, swatches, and callout pins as a Finish / FF&E specification schedule (CSV or XLSX)",
  description:
    "Compiles visible Design Board cards, material swatches, callout pins, spec keys, section frames, hex colors, approval stamps, and linked schedule dates into CSV or styled XLSX.",
  kind: "read",
  params: _p_moodboard_exportFinishSchedule,
  handler: async (args) => (await _impl()).h_moodboard_exportFinishSchedule(args),
});

register({
  name: "studio.getBrandKit",
  title: "Read Studio Brand Kit",
  summary: "Read workspace-level Studio Brand Kit (firm name, logo, accents, default page size)",
  description: "Returns the active Studio Brand Kit inherited across Design Board, PDF, PPTX, Pack, and HTML Handout exports.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_studio_getBrandKit(),
});

const _p_studio_setBrandKit = z.object({
    firmName: z.string().optional(),
    subtitle: z.string().optional(),
    logoDataUrl: z.string().optional(),
    primaryAccent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    secondaryAccent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    defaultPageSize: z.enum(PACK_PAGE_SIZES).optional(),
    titleBlockFooter: z.string().optional(),
  });
export type P_studio_setBrandKit = z.infer<typeof _p_studio_setBrandKit>;
register({
  name: "studio.setBrandKit",
  title: "Update Studio Brand Kit",
  summary: "Update workspace-level Studio Brand Kit defaults",
  description: "Sets firm name, subtitle, logo data URL, primary/secondary accent colors, default sheet size, or title-block footer.",
  kind: "mutate",
  params: _p_studio_setBrandKit,
  handler: async (args) => (await _impl()).h_studio_setBrandKit(args),
});

register({
  name: "materialLibrary.list",
  title: "List workspace materials",
  summary: "List reusable Material & Finish Library swatches across projects",
  description: "Returns all saved workspace Material & Finish Library entries.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_materialLibrary_list(),
});

const _p_materialLibrary_save = z.object({
    id: z.string().optional(),
    name: z.string().min(1),
    hex: z.string().min(1).default("#8b7355"),
    specKey: z.string().max(16).default(""),
    spec: z.string().default(""),
    manufacturer: z.string().default(""),
    category: z.string().default("Finish"),
    textureUrl: z.string().optional(),
    supplier: z.string().optional(),
    unitCost: z.number().min(0).optional(),
    unit: z.string().max(24).optional(),
    leadTimeWeeks: z.number().min(0).max(260).optional(),
  });
export type P_materialLibrary_save = z.infer<typeof _p_materialLibrary_save>;
register({
  name: "materialLibrary.save",
  title: "Save material to library",
  summary: "Add or update a swatch inside the workspace Material & Finish Library",
  description: "Saves a reusable finish/material swatch with name, hex color, spec key, specification, manufacturer, and category.",
  kind: "mutate",
  params: _p_materialLibrary_save,
  handler: async (args) => (await _impl()).h_materialLibrary_save(args),
});

const _p_materialLibrary_delete = z.object({ id: z.string().min(1) });
export type P_materialLibrary_delete = z.infer<typeof _p_materialLibrary_delete>;
register({
  name: "materialLibrary.delete",
  title: "Delete material from library",
  summary: "Remove a material swatch from the workspace Material & Finish Library",
  description: "Deletes the named material library entry by id.",
  kind: "mutate",
  params: _p_materialLibrary_delete,
  handler: async (args) => (await _impl()).h_materialLibrary_delete(args),
});

const _p_materialLibrary_dropToBoard = z.object({
    id: z.string().min(1),
    x: z.number().finite().default(80),
    y: z.number().finite().default(80),
    layout: z.enum(MOODBOARD_SWATCH_LAYOUTS).default("tall"),
  });
export type P_materialLibrary_dropToBoard = z.infer<typeof _p_materialLibrary_dropToBoard>;
register({
  name: "materialLibrary.dropToBoard",
  title: "Drop library material onto Design Board",
  summary: "Place a saved workspace material swatch onto the active Design Board",
  description: "Creates a Design Board swatch pre-filled with the library entry's name, hex color, spec key, spec notes, and texture.",
  kind: "mutate",
  params: _p_materialLibrary_dropToBoard,
  handler: async (args) => (await _impl()).h_materialLibrary_dropToBoard(args),
});

const _p_moodboard_saveRevision = z.object({
    name: z.string().min(1),
    note: z.string().optional(),
  });
export type P_moodboard_saveRevision = z.infer<typeof _p_moodboard_saveRevision>;
register({
  name: "moodboard.saveRevision",
  title: "Save Design Board revision",
  summary: "Freeze the current Design Board state as a named revision snapshot",
  description: "Captures current cards, frames, swatches, and callout pins into a named revision for side-by-side comparison or restore.",
  kind: "mutate",
  params: _p_moodboard_saveRevision,
  handler: async (args) => (await _impl()).h_moodboard_saveRevision(args),
});

const _p_moodboard_restoreRevision = z.object({ revisionId: z.string().min(1) });
export type P_moodboard_restoreRevision = z.infer<typeof _p_moodboard_restoreRevision>;
register({
  name: "moodboard.restoreRevision",
  title: "Restore Design Board revision",
  summary: "Restore a saved Design Board revision (undoable, preserves revision history)",
  description: "Replaces live cards, frames, swatches, and callout pins with the saved revision snapshot while preserving all revisions.",
  kind: "mutate",
  params: _p_moodboard_restoreRevision,
  handler: async (args) => (await _impl()).h_moodboard_restoreRevision(args),
});

const _p_moodboard_deleteRevision = z.object({ revisionId: z.string().min(1) });
export type P_moodboard_deleteRevision = z.infer<typeof _p_moodboard_deleteRevision>;
register({
  name: "moodboard.deleteRevision",
  title: "Delete Design Board revision",
  summary: "Remove a saved Design Board revision",
  description: "Deletes the specified revision snapshot from the active Design Board.",
  kind: "mutate",
  params: _p_moodboard_deleteRevision,
  handler: async (args) => (await _impl()).h_moodboard_deleteRevision(args),
});

const _p_moodboard_updateCardTransform = z.object({
    rowId: z.string().min(1),
    rotation: z.number().min(-15).max(15).nullable().optional(),
    cropZoom: z.number().min(1).max(3).nullable().optional(),
    cropX: z.number().min(0).max(100).nullable().optional(),
    cropY: z.number().min(0).max(100).nullable().optional(),
    richNote: z.boolean().nullable().optional(),
    aspectRatio: z.enum(MOODBOARD_ASPECT_RATIOS).optional(),
  });
export type P_moodboard_updateCardTransform = z.infer<typeof _p_moodboard_updateCardTransform>;
register({
  name: "moodboard.updateCardTransform",
  title: "Update Design Board card framing & rotation",
  summary: "Adjust a Design Board card's tilt angle, image crop zoom/focal point, or rich note mode",
  description: "Updates rotation (-15°..15°), cropZoom (1..3), cropX/cropY (0..100), and richNote mode on a Design Board card in one undo step.",
  kind: "mutate",
  params: _p_moodboard_updateCardTransform,
  handler: async (args) => (await _impl()).h_moodboard_updateCardTransform(args),
});

const _p_moodboard_exportMeetingRecap = z.object({
    format: z.enum(["md", "pdf"]).default("md"),
    reviewer: z.string().optional(),
    includeDeckNotes: z.boolean().default(true),
  });
export type P_moodboard_exportMeetingRecap = z.infer<typeof _p_moodboard_exportMeetingRecap>;
register({
  name: "moodboard.exportMeetingRecap",
  title: "Export meeting recap (Markdown or PDF)",
  summary: "Summarize Design Board approvals, comments, callout pins, and presenter notes into a shareable recap",
  description:
    "Generates a structured client review meeting recap listing Approved/Revise/Hold counts, decisions by deliverable, action items, callout pins, and presenter slide talking points as Markdown or an architectural 11×17 PDF.",
  kind: "read",
  params: _p_moodboard_exportMeetingRecap,
  handler: async (args) => (await _impl()).h_moodboard_exportMeetingRecap(args),
});

const _p_view_toggleTouchMode = z.object({
    enabled: z.boolean().optional(),
  });
export type P_view_toggleTouchMode = z.infer<typeof _p_view_toggleTouchMode>;
register({
  name: "view.toggleTouchMode",
  title: "Toggle Touch / iPad Studio Mode",
  summary: "Switch enlarged touch targets, swipeable presentation slides, and pinch-to-zoom Design Board controls",
  description: "Toggles or sets tablet/touch ergonomics mode persisted in local storage.",
  kind: "read",
  params: _p_view_toggleTouchMode,
  handler: async (args) => (await _impl()).h_view_toggleTouchMode(args),
});

register({
  name: "view.openPortfolio",
  title: "Open Studio Portfolio view…",
  summary: "Open the multi-file Studio Portfolio modal summarizing milestones, design approvals, and resource load",
  description: "Opens the Studio Portfolio overlay where multiple `.amsq` projects can be aggregated side by side.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_view_openPortfolio(),
});

register({
  name: "portfolio.summarizeCurrent",
  title: "Summarize active project portfolio metrics",
  summary: "Compute executive milestones, Design Board approval rollup, and resource load for the active project",
  description: "Runs the pure studio portfolio aggregator over the active project sheets and returns KPI metrics and Markdown summary.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_portfolio_summarizeCurrent(),
});

const _p_portfolio_exportPdf = z.object({
    summaryJson: z.string().optional(),
  });
export type P_portfolio_exportPdf = z.infer<typeof _p_portfolio_exportPdf>;
register({
  name: "portfolio.exportPdf",
  title: "Export Studio Portfolio PDF",
  summary: "Render an architectural 11×17 Studio Portfolio executive summary PDF with approval bars and Studio Brand Kit logo",
  description:
    "Accepts an optional serialized `StudioPortfolioSummary` JSON (`summaryJson`) or summarizes the active project, returning an 11×17 landscape PDF.",
  kind: "read",
  params: _p_portfolio_exportPdf,
  handler: async (args) => (await _impl()).h_portfolio_exportPdf(args),
});

register({
  name: "view.openSheetComposer",
  title: "Open Sheet Composer",
  summary: "Open the multi-page architectural Sheet Composer modal (ID-01, ID-02…)",
  description: "Opens the interactive Sheet Composer dialog to assemble Design Board, Finish Schedule, Milestones, and Studio Notes into numbered 11×17 / ARCH D sheets.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_view_openSheetComposer(),
});

const _p_moodboard_setComposedSheets = z.object({
    specs: z.array(MoodboardComposedSheetSchema).min(1),
  });
export type P_moodboard_setComposedSheets = z.infer<typeof _p_moodboard_setComposedSheets>;
register({
  name: "moodboard.setComposedSheets",
  title: "Save architectural sheet set",
  summary: "Persist composed Sheet Composer definitions (ID-01, ID-02…) on the active sheet",
  description: "Stores the ordered `composedSheets` array on `sheet.moodboard` in one undo step so Sheet Composer and Report Packs reuse the saved set.",
  kind: "mutate",
  params: _p_moodboard_setComposedSheets,
  handler: async (args) => (await _impl()).h_moodboard_setComposedSheets(args),
});

const _p_sheetComposer_exportPdf = z.object({
    specsJson: z.string().optional(),
    includeRevisions: z.boolean().optional(),
    qrUrl: z.string().nullable().optional(),
  });
export type P_sheetComposer_exportPdf = z.infer<typeof _p_sheetComposer_exportPdf>;
register({
  name: "sheetComposer.exportPdf",
  title: "Export architectural sheet set PDF",
  summary: "Render composed architectural sheets (ID-01, ID-02…) into a multi-page vector PDF",
  description:
    "Accepts optional `specsJson` (JSON array of `ComposedSheetSpec`) and returns a multi-page PDF stamped with the Studio Brand Kit title block.",
  kind: "read",
  params: _p_sheetComposer_exportPdf,
  handler: async (args) => (await _impl()).h_sheetComposer_exportPdf(args),
});

const _p_studio_proposePhaseSchedule = z.object({
    brief: z.string().min(1),
    startDate: z.string().optional(),
    apply: z.boolean().default(false),
  });
export type P_studio_proposePhaseSchedule = z.infer<typeof _p_studio_proposePhaseSchedule>;
register({
  name: "studio.proposePhaseSchedule",
  title: "Propose SD → DD → CD → CA phase schedule",
  summary: "Generate a structured architectural design-phase schedule proposal from a project brief",
  description: "Drafts an SD→DD→CD→CA task & milestone gate schedule from a brief. Set `apply: true` to create a new schedule sheet with those tasks in one undo step.",
  kind: "mutate",
  params: _p_studio_proposePhaseSchedule,
  handler: async (args) => (await _impl()).h_studio_proposePhaseSchedule(args),
});

register({
  name: "studio.auditDesignBoard",
  title: "Audit Design Board readiness",
  summary: "Check Design Board cards, swatches, pins, and linked documents for missing stamps, spec keys, or captions",
  description: "Evaluates Design Board presentation readiness (0–100 score) and returns actionable findings with a Markdown report.",
  kind: "read",
  params: NO_ARGS,
  handler: async () => (await _impl()).h_studio_auditDesignBoard(),
});

const _p_studio_draftPackNarrative = z.object({
    date: z.string().optional(),
  });
export type P_studio_draftPackNarrative = z.infer<typeof _p_studio_draftPackNarrative>;
register({
  name: "studio.draftPackNarrative",
  title: "Draft Report Pack cover narrative",
  summary: "Generate a client-ready executive cover narrative summarizing schedule progress and Design Board approvals",
  description: "Drafts a grounded Markdown cover narrative inheriting the workspace Studio Brand Kit firm name.",
  kind: "read",
  params: _p_studio_draftPackNarrative,
  handler: async (args) => (await _impl()).h_studio_draftPackNarrative(args),
});

const _p_moodboard_reorderZ = z.object({
    rowIds: z.array(z.string().min(1)).optional(),
    swatchIds: z.array(z.string().min(1)).optional(),
    shapeIds: z.array(z.string().min(1)).optional(),
    pinIds: z.array(z.string().min(1)).optional(),
    direction: z.enum(["front", "back", "forward", "backward"]),
  });
export type P_moodboard_reorderZ = z.infer<typeof _p_moodboard_reorderZ>;
register({
  name: "moodboard.reorderZ",
  title: "Reorder Design Board layer stacking",
  summary: "Bring forward, send backward, bring to front, or send to back one or more Design Board items",
  description: "Moves one or more selected cards, swatches, shapes, or pins together in the unified Design Board z-order stack.",
  kind: "mutate",
  params: _p_moodboard_reorderZ,
  handler: async (args) => (await _impl()).h_moodboard_reorderZ(args),
});
