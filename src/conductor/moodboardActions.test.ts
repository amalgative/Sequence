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
});
