import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useBoardViewStore } from "../state/boardViewStore";
import { createKanbanSheet } from "../model/factory";

const store = () => useSheetStore.getState();

async function call<T = Record<string, unknown>>(name: string, params: Record<string, unknown> = {}): Promise<T> {
  const r = await conductor.dispatch(name, params);
  assert.equal(r.ok, true, `${name} failed: ${(r as { error?: string }).error}`);
  const res = r.result as { error?: string };
  assert.equal(res?.error, undefined, `${name} returned error: ${res?.error}`);
  return r.result as T;
}

test("project.newFromPreset creates Mood Board & Design Studio and Blank Mood Board in moodboard mode", async () => {
  store().setSheet(createKanbanSheet("Reset"));
  const designRes = await call<{ created: string; view: string; scheduleEnabled: boolean }>("project.newFromPreset", {
    preset: "preset-mood-board-design",
    replaceUnsaved: true,
  });
  assert.equal(designRes.view, "board");
  assert.equal(designRes.scheduleEnabled, false);
  assert.equal(useBoardViewStore.getState().mode, "moodboard");
  assert.equal(store().sheet.moodboard?.frames.length, 4);
  assert.equal(store().sheet.moodboard?.swatches.length, 5);
  assert.equal(store().sheet.rows.length, 4);
  assert.equal(store().sheet.media?.length, 4);

  const blankRes = await call<{ view: string; scheduleEnabled: boolean }>("project.newFromPreset", {
    preset: "preset-mood-board-blank",
    replaceUnsaved: true,
  });
  assert.equal(blankRes.view, "board");
  assert.equal(blankRes.scheduleEnabled, false);
  assert.equal(useBoardViewStore.getState().mode, "moodboard");
  assert.equal(store().sheet.rows.length, 0);
});

test("moodboard conductor actions add files/PDFs/drawings, frames, swatches, arrange, and undo cleanly", async () => {
  await call("project.newFromPreset", {
    preset: "preset-mood-board-blank",
    replaceUnsaved: true,
  });
  await call("board.setMode", { mode: "moodboard" });

  // Pin an SVG image
  const svgUrl = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#2e7d32"/></svg>')}`;
  const imgCard = await call<{ rowId: string; created: boolean; hasPreview: boolean }>("moodboard.addFileCard", {
    name: "concept-massing.svg",
    mime: "image/svg+xml",
    bytes: 120,
    dataUrl: svgUrl,
    x: 48,
    y: 48,
  });
  assert.equal(imgCard.created, true);
  assert.equal(imgCard.hasPreview, true);

  // Pin a CAD drawing & PDF without canvas (verifies attachment preservation + frame style inference)
  const dwgCard = await call<{ rowId: string; created: boolean }>("moodboard.addFileCard", {
    name: "level-01-core.dwg",
    mime: "application/octet-stream",
    bytes: 256,
    dataUrl: "data:application/octet-stream;base64,REVNRw==",
    x: 320,
    y: 48,
  });
  assert.equal(store().sheet.moodboard?.cards[dwgCard.rowId]?.frame, "blueprint");

  const pdfCard = await call<{ rowId: string }>("moodboard.addFileCard", {
    name: "acoustic-spec.pdf",
    mime: "application/pdf",
    bytes: 180,
    dataUrl: "data:application/pdf;base64,JVBERi0xLjQK",
    x: 160,
    y: 300,
  });
  assert.ok(store().sheet.attachments?.some((a) => a.rowId === pdfCard.rowId && a.name === "acoustic-spec.pdf"));

  // Frame, swatch, placeCard, background, autoArrange
  const frame = await call<{ frameId: string }>("moodboard.addFrame", { title: "Materials", x: 32, y: 32 });
  const swatch = await call<{ swatchId: string }>("moodboard.addSwatch", { label: "Moss", hex: "#2E7D32", x: 640, y: 64 });
  await call("moodboard.placeCard", { rowId: imgCard.rowId, frame: "polaroid", bgColor: "#faf8f3", bringToFront: true });
  await call("moodboard.setBackground", { background: "cork", snapToGrid: false });
  await call("moodboard.autoArrange", { style: "grid" });

  const sum = await call<{ background: string; snapToGrid: boolean; cardCount: number; frameCount: number; swatchCount: number }>(
    "moodboard.summary",
  );
  assert.equal(sum.background, "cork");
  assert.equal(sum.snapToGrid, false);
  assert.equal(sum.cardCount, 3);
  assert.equal(sum.frameCount, 1);
  assert.equal(sum.swatchCount, 1);

  await call("moodboard.removeFrame", { frameId: frame.frameId });
  await call("moodboard.removeSwatch", { swatchId: swatch.swatchId });
  assert.equal(store().sheet.moodboard?.frames.length, 0);
  assert.equal(store().sheet.moodboard?.swatches.length, 0);

  // Mood board exports (PDF & SVG) and Report Pack part kind: "moodboard"
  const svgExport = await call<{ board: string; document: string }>("moodboard.exportSvg", {
    size: "A3 landscape",
    title: "Concept Pinboard",
    layered: true,
  });
  assert.equal(svgExport.board, "Concept Pinboard");
  assert.match(svgExport.document, /<svg/);

  const pdfExport = await call<{ board: string; pages: number; base64: string }>("moodboard.exportPdf", {
    size: "A4 landscape",
    title: "Concept Pinboard",
  });
  assert.equal(pdfExport.pages, 1);
  assert.ok(pdfExport.base64.length > 100);

  const savedPack = await call<{ saved: string }>("pack.save", {
    name: "Studio Presentation Pack",
    cover: false,
    contents: false,
    parts: [{ kind: "moodboard", title: "Concept Pins" }],
  });
  const produced = await call<{ taken: string; pages: number; problems: string[] }>("pack.produce", {
    packId: savedPack.saved,
  });
  assert.equal(produced.pages, 1);
  assert.deepEqual(produced.problems, []);

  // Moodboard V3: connectors, align, distribute, PPTX export
  const conn = await call<{ connectorId: string }>("moodboard.addConnector", {
    fromRowId: imgCard.rowId,
    toRowId: dwgCard.rowId,
    label: "Detail",
    color: "#2e7d32",
    style: "dashed",
    arrow: "end",
  });
  assert.ok(conn.connectorId.startsWith("mbc_"));

  await call("moodboard.alignCards", { rowIds: [imgCard.rowId, dwgCard.rowId], edge: "top" });
  await call("moodboard.distributeCards", { rowIds: [imgCard.rowId, dwgCard.rowId, pdfCard.rowId], axis: "horizontal" });

  const pptxExport = await call<{ pages: number; base64: string }>("moodboard.exportPptx", {
    size: "A3 landscape",
    title: "Concept Pinboard",
  });
  assert.equal(pptxExport.pages, 1);
  assert.ok(pptxExport.base64.length > 100);

  await call("moodboard.updateConnector", {
    connectorId: conn.connectorId,
    label: "Revised",
    style: "dotted",
    arrow: "both",
    color: "#2e7d32",
  });
  const updatedConn = store().sheet.moodboard?.connectors.find((c) => c.id === conn.connectorId);
  assert.equal(updatedConn?.label, "Revised");
  assert.equal(updatedConn?.style, "dotted");
  assert.equal(updatedConn?.arrow, "both");

  await call("moodboard.placeCard", {
    rowId: imgCard.rowId,
    pinned: true,
    imageFit: "contain",
  });
  assert.equal(store().sheet.moodboard?.cards[imgCard.rowId]?.pinned, true);
  assert.equal(store().sheet.moodboard?.cards[imgCard.rowId]?.imageFit, "contain");

  await call("moodboard.removeConnector", { connectorId: conn.connectorId });
  assert.equal(store().sheet.moodboard?.connectors.length, 0);
});

test("interop Redline markups and Draft .amdpub pin directly to Mood Board when target='moodboard'", async () => {
  await call("project.newFromPreset", { preset: "preset-mood-board-blank", replaceUnsaved: true });

  const redlineRes = await call<{ imported: number; target: string }>("interop.importRedlineMarkups", {
    target: "moodboard",
    sourceDoc: "S-101.pdf",
    payload: JSON.stringify({
      markups: [
        { subject: "Verify footing depth", status: "Open", type: "Callout", author: "LR", page: 2 },
        { subject: "Rebar spacing ok", status: "Accepted", type: "Stamp", author: "KM", page: 3 },
      ],
    }),
  });
  assert.equal(redlineRes.imported, 2);
  assert.equal(redlineRes.target, "moodboard");
  assert.equal(useBoardViewStore.getState().mode, "moodboard");
  assert.ok((store().sheet.moodboard?.frames.length ?? 0) >= 2);
  const redlineCards = Object.values(store().sheet.moodboard?.cards ?? {});
  assert.equal(redlineCards.length, 2);
  assert.ok(redlineCards.some((c) => c.frame === "sticky"));

  const draftRes = await call<{ imported: number; target: string; sheetTags: number }>("interop.importDraftPublishList", {
    target: "moodboard",
    payload: JSON.stringify({
      format: "amalgative-draft-publish-list",
      version: 1,
      name: "Permit Drawing Set",
      entries: [
        { sheet: "Floor Plan", sheetId: "A-101", drawing: "plans/A-101_RevB.amdr", enabled: true },
        { sheet: "Elevations", sheetId: "A-201", drawing: "plans/A-201.amdr", enabled: true },
      ],
    }),
  });
  assert.equal(draftRes.imported, 2);
  assert.equal(draftRes.target, "moodboard");
  assert.equal(draftRes.sheetTags, 2);
  assert.equal(redlineRes.imported, 2);
  const takeoffRes = await call<{ imported: number; target: string; sheetTags: number }>("interop.importRedlineTakeoff", {
    target: "moodboard",
    sheetName: "Takeoff Quantities",
    payload: JSON.stringify({
      items: [{ subject: "Perforated Metal Screen", space: "West Facade", metric: "area", value: 1820, unit: "sqft", document: "A-301_RevC.pdf" }],
    }),
  });
  assert.equal(takeoffRes.imported, 1);
  assert.equal(takeoffRes.target, "moodboard");
  assert.equal(takeoffRes.sheetTags, 1);
  const allCards = Object.values(store().sheet.moodboard?.cards ?? {});
  assert.equal(allCards.length, 5);
  assert.ok(allCards.some((c) => c.frame === "blueprint"));
});

test("moodboard.matchCardSize, moodboard.addStroke, moodboard.removeStroke, and moodboard.clearStrokes", async () => {
  await call("project.newFromPreset", { preset: "preset-mood-board-blank", replaceUnsaved: true });
  const c1 = await call<{ rowId: string }>("moodboard.addFileCard", { name: "a.svg", mime: "image/svg+xml", bytes: 40, dataUrl: "data:image/svg+xml,<svg/>", x: 40, y: 40 });
  const c2 = await call<{ rowId: string }>("moodboard.addFileCard", { name: "b.svg", mime: "image/svg+xml", bytes: 40, dataUrl: "data:image/svg+xml,<svg/>", x: 360, y: 40 });
  await call("moodboard.placeCard", { rowId: c1.rowId, w: 310, h: 250 });
  await call("moodboard.placeCard", { rowId: c2.rowId, w: 200, h: 160 });

  await call("moodboard.matchCardSize", { rowIds: [c1.rowId, c2.rowId], axis: "both" });
  assert.equal(store().sheet.moodboard?.cards[c2.rowId]?.w, 310);
  assert.equal(store().sheet.moodboard?.cards[c2.rowId]?.h, 250);

  const s1 = await call<{ strokeId: string }>("moodboard.addStroke", {
    mode: "pen",
    color: "#1f2937",
    points: [[10, 20], [110, 80]],
  });
  await call("moodboard.addStroke", {
    mode: "highlighter",
    color: "#facc15",
    points: [[40, 120], [220, 120]],
  });
  assert.equal(store().sheet.moodboard?.strokes?.length, 2);

  await call("moodboard.removeStroke", { strokeId: s1.strokeId });
  assert.equal(store().sheet.moodboard?.strokes?.length, 1);

  const cleared = await call<{ cleared: number }>("moodboard.clearStrokes", {});
  assert.equal(cleared.cleared, 1);
  assert.equal(store().sheet.moodboard?.strokes?.length, 0);
});

test("moodboard shapes, labels, and .ammb template export/import round-trip cleanly", async () => {
  await call("project.newFromPreset", { preset: "preset-mood-board-blank", replaceUnsaved: true });
  const rect = await call<{ shapeId: string; kind: string }>("moodboard.addShape", {
    kind: "rect",
    x: 64,
    y: 64,
    text: "Zone A",
  });
  const label = await call<{ shapeId: string; kind: string }>("moodboard.addShape", {
    kind: "text",
    x: 80,
    y: 200,
    text: "Heading",
  });
  assert.equal(rect.kind, "rect");
  assert.equal(label.kind, "text");
  assert.equal(store().sheet.moodboard?.shapes?.length, 2);

  await call("moodboard.updateShape", { shapeId: rect.shapeId, kind: "callout", text: "Zone A1" });
  assert.equal(store().sheet.moodboard?.shapes?.find((s) => s.id === rect.shapeId)?.text, "Zone A1");

  const exported = await call<{ filename: string; json: string }>("moodboard.exportTemplate", { name: "Concept Layout" });
  assert.equal(exported.filename, "concept-layout.ammb");

  await call("moodboard.removeShape", { shapeId: label.shapeId });
  assert.equal(store().sheet.moodboard?.shapes?.length, 1);

  const imported = await call<{ name: string; shapes: number }>("moodboard.importTemplate", { json: exported.json });
  assert.equal(imported.name, "Concept Layout");
  assert.equal(imported.shapes, 2);
  assert.equal(store().sheet.moodboard?.shapes?.length, 2);

  // V7 lock / hide shapes & cards
  const shapeId = store().sheet.moodboard!.shapes![0]!.id;
  await call("moodboard.updateShape", { shapeId, locked: true, hidden: true });
  assert.equal(store().sheet.moodboard?.shapes?.[0]?.locked, true);
  assert.equal(store().sheet.moodboard?.shapes?.[0]?.hidden, true);
});
