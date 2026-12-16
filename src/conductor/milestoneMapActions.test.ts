/**
 * §6.5 / §6.6 through the CONDUCTOR — the door a person's drag and an agent's call both go through
 * (invariant 9). The pure layout is `output/milestoneMap.test.ts`; this is what the actions
 * guarantee on top of it: a marker moves DOWN only, a date change carries marker and picture with
 * it through the real store, the per-item cap downscales, and the printed map carries the picture.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { MAX_MEDIA_BYTES, MEDIA_EDGES, mediaSizeText } from "../model/milestoneMap";
import { bytesToImageSrc, encodePng, imageByteLength } from "../output/image";
import { prepareImage, type DecodedPicture } from "./milestoneMap";
import type { PlottedPage } from "../output/draw";
import { setAttachmentBlobFetcherForTests } from "./actions/mapReportPackActions";
import { useCollabStore } from "../state/collabStore";
import { useSettingsStore } from "../state/settingsStore";
import { useSecretsStore } from "../state/secretsStore";

const store = () => useSheetStore.getState();
const reset = () => store().setSheet(demoSheet());
const idOf = (n: string) => String(store().sheet.rows.find((r) => r.cells[store().sheet.columns[0].id] === n)!.id);

async function call<T = Record<string, unknown>>(name: string, params: Record<string, unknown> = {}): Promise<T> {
  const r = await conductor.dispatch(name, params);
  assert.equal(r.ok, true, `${name} did not dispatch: ${(r as { error?: string }).error}`);
  const res = r.result as { error?: string };
  assert.equal(res?.error, undefined, `${name} refused: ${res?.error}`);
  return r.result as T;
}

type Read = { markers: { rowId: string; x: number; y: number; start: string; auto: boolean }[]; media: { id: string; rowId: string; x: number; y: number }[] };
const read = () => call<Read>("map.read");
/** A refusal's words, whichever of the two shapes it came back in. */
const errorOf = (r: Awaited<ReturnType<typeof conductor.dispatch>>): string => (r.ok ? String((r.result as { error?: string } | null)?.error ?? "") : r.error);

/** A real, embeddable PNG — the one form the PDF writer prints. */
const PNG = bytesToImageSrc(encodePng(new Uint8Array(4 * 3 * 3).fill(120), 4, 3));

/**
 * A PNG whose HEADER says `width × height` and which carries `pad` bytes of an ancillary chunk —
 * the size a real encoder would produce, without building megabytes of pixels. `readPng` reads the
 * header and never inflates, so this is exactly what the cap and the stored size see.
 */
function sizedPng(width: number, height: number, pad: number): string {
  const base = encodePng(new Uint8Array(3), 1, 1);
  const be = (v: number) => String.fromCharCode((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const withSize = base.slice(0, 16) + be(width) + be(height) + base.slice(24);
  const iend = withSize.length - 12;
  const chunk = be(pad) + "tEXt" + "x".repeat(pad) + "\0\0\0\0";
  return bytesToImageSrc(withSize.slice(0, iend) + chunk + withSize.slice(iend));
}

/** A decoder standing in for a canvas: it records which long edges were asked for. */
function fakeDecoder(width: number, height: number, bytesAt: (w: number, h: number) => number, asked: number[]) {
  return async (): Promise<DecodedPicture> => ({
    width,
    height,
    close: () => {},
    encode: async (edge) => {
      asked.push(edge);
      const k = Math.min(1, edge / Math.max(width, height));
      const w = Math.round(width * k);
      const h = Math.round(height * k);
      return sizedPng(w, h, bytesAt(w, h));
    },
  });
}

// ── §6.5: a marker moves DOWN, never in time ────────────────────────────────

test("⛔⛔ map.placeMarker moves a marker up or down only — its x stays its date's, and an x or a date is REFUSED", async () => {
  reset();
  const done = idOf("Substructure complete");
  const before = (await read()).markers.find((m) => m.rowId === done)!;
  assert.ok(before, "control: the milestone is on the map");

  const placed = await call("map.placeMarker", { rowId: done, y: 0.15 });
  assert.equal(placed.created, true, "the first placement makes the map, and says so");
  const after = (await read()).markers.find((m) => m.rowId === done)!;
  assert.equal(after.y, 0.15);
  assert.equal(after.auto, false);
  assert.equal(after.x, before.x, "moving it down moved it in time");
  assert.equal(after.start, before.start, "moving it down changed its date");

  // ⛔ No x and no date, ever — the date is the schedule's.
  for (const extra of [{ x: 10 }, { date: "2031-01-01" }, { start: "2031-01-01" }]) {
    const r = await conductor.dispatch("map.placeMarker", { rowId: done, y: 0.9, ...extra });
    const refused = errorOf(r) !== "";
    assert.ok(refused, `placeMarker accepted ${JSON.stringify(extra)}`);
  }
  const still = (await read()).markers.find((m) => m.rowId === done)!;
  assert.equal(still.y, 0.15, "a refused call still moved the marker");
  assert.equal(store().derived!.tasks.get(done)!.start, before.start, "the schedule itself moved");
});

test("⚠ a row the map does not place is refused by name — a task is not a marker", async () => {
  reset();
  const r = await conductor.dispatch("map.placeMarker", { rowId: idOf("Excavate"), y: 0.5 });
  assert.match(errorOf(r), /Excavate is not on this map/);
});

test("⛔⛔ change a task's duration and the milestone AND its picture move right on the map — not up or down", async () => {
  reset();
  const done = idOf("Substructure complete");
  const attached = await call("media.attach", { rowId: done, src: PNG, name: "slab.png" });
  assert.ok(attached.attached, "control: the picture attached");
  await call("map.placeMarker", { rowId: done, y: 0.3 });
  const r0 = await read();

  const dur = store().sheet.columns.find((c) => c.system === "duration")!.id;
  store().setCell(idOf("Excavate") as never, dur as never, "10d");
  const r1 = await read();

  const m0 = r0.markers.find((m) => m.rowId === done)!;
  const m1 = r1.markers.find((m) => m.rowId === done)!;
  const p0 = r0.media.find((m) => m.rowId === done)!;
  const p1 = r1.media.find((m) => m.rowId === done)!;
  assert.ok(p0 && p1, "the picture is not on the map");
  assert.notEqual(m1.start, m0.start, "control: the milestone's date moved");
  assert.ok(m1.x > m0.x, `the marker did not move later: ${m0.x} → ${m1.x}`);
  assert.equal(m1.y, 0.3, "the date change moved the marker up or down");
  assert.ok(Math.abs(p1.x - p0.x - (m1.x - m0.x)) < 1e-6, "the picture did not move with its row");
  assert.equal(p1.y, p0.y);
});

// ── §6.6: the per-item cap, and what it does to an over-size file ────────────

test("⛔ the cap is about 10 MB per item", () => {
  assert.equal(MAX_MEDIA_BYTES, 10 * 1024 * 1024);
});

test("⚠ a small picture's size reads in KB — the attach note said “0.00 MB” for a picture the panel lists in KB", async () => {
  assert.equal(mediaSizeText(80), "1 KB", "a picture that exists never reads as nothing");
  assert.equal(mediaSizeText(130 * 1024), "130 KB");
  assert.equal(mediaSizeText(1024 * 1024 - 1), "1024 KB", "just under a megabyte is still KB");
  assert.equal(mediaSizeText(1024 * 1024), "1.0 MB");
  assert.equal(mediaSizeText(MAX_MEDIA_BYTES), "10.0 MB", "the cap reads as it always did");
  reset();
  const r = await call<{ note: string; bytes: number }>("media.attach", { rowId: idOf("Excavate"), src: PNG, name: "tiny.png" });
  assert.ok(r.bytes < 1024 * 1024, "control: the picture is under a megabyte");
  assert.match(r.note, /^Attached to Excavate \(4 × 3, 1 KB\)\.$/);
});

test("⛔ an embeddable PNG AT the cap is stored byte for byte; one byte over, with no canvas, is refused in words", async () => {
  const size = imageByteLength(PNG);
  const kept = await prepareImage(PNG, { maxBytes: size, decode: async () => null });
  assert.ok(!("error" in kept), `refused at exactly the cap: ${"error" in kept ? kept.error : ""}`);
  assert.equal(kept.src, PNG, "an image that already fits was re-encoded");
  assert.equal(kept.original, null);

  const over = await prepareImage(PNG, { maxBytes: size - 1, decode: async () => null });
  assert.ok("error" in over, "an over-cap picture was stored with no way to shrink it");
  // ⚠ KB or MB: this cap is a few bytes, and a size under a megabyte reads in KB (`mediaSizeText`).
  assert.match(over.error, /over the \d+(\.\d)? (KB|MB) a picture may take in the file/);
});

test("⛔⛔ an OVER-SIZE picture is DOWNSCALED to the first edge that fits — never refused for size", async () => {
  // A 6000 × 4000 photo whose encodings shrink with area, like a real encoder's.
  const bytesAt = (w: number, h: number) => Math.round(w * h * 0.05);
  const fits = bytesAt(1448, 965) + 0; // what the fake produces at the 1448 edge, as padding
  const cap = imageByteLength(sizedPng(1448, 965, fits)); // ⚠ EXACTLY the size at 1448: `>` keeps it, `>=` would not
  const asked: number[] = [];
  const out = await prepareImage("data:image/jpeg;base64,/9j/AA==", { maxBytes: cap, decode: fakeDecoder(6000, 4000, bytesAt, asked) });
  assert.ok(!("error" in out), `an over-size picture was refused: ${"error" in out ? out.error : ""}`);
  assert.deepEqual(asked.slice(0, 4), [4096, 2896, 2048, 1448], "the edges were not tried largest first");
  assert.equal(out.width, 1448, "not stored at the largest edge that fits");
  assert.equal(out.height, 965);
  assert.ok(out.bytes <= cap);
  assert.deepEqual(out.original, { type: "image/jpeg", bytes: 4, width: 6000, height: 4000 }, "the size it was reduced FROM is not recorded");
  assert.equal(asked[asked.length - 1], 480, "no thumbnail was made");
  assert.ok(out.thumb.startsWith("data:image/png;base64,"));
});

test("⚠ a small picture is never UPSCALED to the largest edge", async () => {
  const asked: number[] = [];
  const out = await prepareImage("data:image/jpeg;base64,/9j/AA==", { decode: fakeDecoder(300, 200, () => 10, asked) });
  assert.ok(!("error" in out));
  assert.deepEqual(asked, [300], "a 300-pixel picture was encoded at a larger edge");
  assert.equal(out.width, 300);
  assert.equal(out.thumb, "", "a picture smaller than a thumbnail needs no thumbnail");
  assert.ok(MEDIA_EDGES[0] > 300);
});

test("⛔ headless, media.attach refuses an over-cap PNG it cannot shrink, and stores nothing", async () => {
  reset();
  const big = sizedPng(64, 64, MAX_MEDIA_BYTES + 16);
  const r = await conductor.dispatch("media.attach", { rowId: idOf("Substructure complete"), src: big });
  assert.match(errorOf(r), /over the 10\.0 MB/);
  assert.equal(store().sheet.media.length, 0);
});

// ── output: the printed map, and the pack ────────────────────────────────────

const pdfText = (b64: string) => Buffer.from(b64, "base64").toString("latin1");

test("⛔ map.exportPdf prints the picture — an image XObject the page actually draws", async () => {
  reset();
  await call("media.attach", { rowId: idOf("Substructure complete"), src: PNG });
  const out = await call<{ base64: string }>("map.exportPdf");
  const pdf = pdfText(out.base64);
  assert.match(pdf, /\/Subtype \/Image/);
  assert.match(pdf, /\/Width 4 \/Height 3/, "the embedded image is not the attached picture");
  assert.match(pdf, /\/Im0 Do/);
  const svg = await call<{ document: string }>("map.exportSvg");
  assert.ok(svg.document.includes(PNG), "the SVG does not carry the picture");
});

test("⛔ a pack's Milestone Map part prints the map as it looks — picture included — and a missing map is refused at save", async () => {
  reset();
  const done = idOf("Substructure complete");
  await call("media.attach", { rowId: done, src: PNG });
  await call("map.placeMarker", { rowId: done, y: 0.4 });
  const refused = await conductor.dispatch("pack.save", { name: "Board", parts: [{ kind: "milestoneMap", mapId: "mmp_gone" }] });
  assert.match(errorOf(refused), /no milestone map mmp_gone/);

  const saved = await call<{ saved: string }>("pack.save", { name: "Board", cover: false, contents: false, parts: [{ kind: "milestoneMap" }] });
  const produced = await call<{ taken: string; problems: string[] }>("pack.produce", { packId: saved.saved });
  assert.deepEqual(produced.problems, []);
  const snap = store().sheet.snapshots.find((s) => s.id === produced.taken)!;
  const pages = (snap.content as { pages: PlottedPage[] }).pages;
  const ops = pages.flatMap((p) => p.ops);
  assert.ok(ops.some((o) => o.op === "image" && o.src === PNG), "the pack's map has no picture");
  assert.ok(ops.some((o) => o.from === `marker:${done}`), "the pack's page is not the milestone map");
});

// ── §6.6: PDF pages (pdf.js), and the Gantt's underlay ────────────────────────

const PDF_URL = "data:application/pdf;base64,JVBERi0xLjQK";

test("⛔⛔ a PDF is rendered at the CHOSEN page and stored as a picture — the page is recorded, the PDF is not kept", async () => {
  const asked: number[] = [];
  const out = await prepareImage(PDF_URL, { decodePdf: async (_bytes, page) => (asked.push(page), fakeDecoder(4096, 2896, () => 100, [])()) }, { page: 3 });
  assert.ok(!("error" in out), `a PDF page was refused: ${"error" in out ? out.error : ""}`);
  assert.deepEqual(asked, [3], "not the page asked for");
  assert.equal(out.original?.type, "application/pdf");
  assert.equal(out.original?.page, 3, "which page it was is not recorded");
  assert.ok(out.src.startsWith("data:image/png;base64,"), "what is stored is not a picture");
  assert.ok(!out.src.includes("JVBERi0"), "the PDF's own bytes were kept");
  // Default page is 1.
  const first: number[] = [];
  await prepareImage(PDF_URL, { decodePdf: async (_b, page) => (first.push(page), fakeDecoder(100, 80, () => 10, [])()) });
  assert.deepEqual(first, [1]);
});

test("⚠ a PDF page that does not exist, a broken PDF, and no canvas are each said as what they are", async () => {
  const { PdfPageError } = await import("../io/pdfPages");
  const missing = await prepareImage(PDF_URL, { decodePdf: async () => { throw new PdfPageError("That PDF has 2 pages; there is no page 9."); } }, { page: 9 });
  assert.ok("error" in missing && /there is no page 9/.test(missing.error));
  const broken = await prepareImage(PDF_URL, { decodePdf: async () => { throw new Error("Invalid PDF structure"); } });
  assert.ok("error" in broken && /could not be read — it may be damaged/.test(broken.error));
  const headless = await prepareImage(PDF_URL, { decodePdf: async () => null });
  assert.ok("error" in headless && /needs a canvas/.test(headless.error));
});

test("⛔⛔ the Gantt underlay is a VIEW property: set on the live view, carried by a saved view through the file, restored by applying it", async () => {
  reset();
  const { serialize, deserialize } = await import("../io/amsq");
  const set = await call<{ underlay: string }>("view.setUnderlay", { src: PNG, name: "Site plan", x: 0.2, y: 0.1, scale: 0.5, opacity: 0.3 });
  assert.equal(store().view.underlays.length, 1);
  assert.equal(store().view.underlays[0].opacity, 0.3);
  assert.equal(store().sheet.views.length, 0, "control: no view saved yet");
  assert.deepEqual(JSON.parse(serialize(store().sheet)).sheet.media ?? [], [], "control: the underlay is not SHEET data");

  await call("view.setUnderlay", { underlayId: set.underlay, opacity: 0.6 });
  assert.equal(store().view.underlays[0].opacity, 0.6, "changing it did not change it");
  await call("view.save", { name: "With plan" });
  const reopened = deserialize(serialize(store().sheet));
  const saved = reopened.views.find((v) => v.name === "With plan")!;
  assert.equal(saved.underlays.length, 1, "the saved view did not carry the underlay through the file");
  assert.equal(saved.underlays[0].opacity, 0.6);

  await call("view.removeUnderlay", { underlayId: set.underlay });
  assert.equal(store().view.underlays.length, 0);
  store().setSheet(reopened);
  store().applyView(saved.id);
  assert.equal(store().view.underlays.length, 1, "applying the saved view did not restore its underlay");
  assert.equal(store().view.underlays[0].name, "Site plan");
});

test("⛔ the printed programme carries the view's underlay — readyPlotContext hands it to the plotter", async () => {
  reset();
  await call("view.setUnderlay", { src: PNG, name: "Plan" });
  const svg = await call<{ documents: string[] }>("output.exportSvg", {});
  assert.ok(svg.documents.some((d) => d.includes('data-from="underlay:')), "the exported Gantt has no underlay");
  store().setUnderlays([]);
  const bare = await call<{ documents: string[] }>("output.exportSvg", {});
  assert.ok(!bare.documents.some((d) => d.includes('data-from="underlay:')), "control: gone when the view has none");
});

test("map.exportSvg layered mode and map.exportPptx produce editable vector/slide exports", async () => {
  reset();
  const layered = await call<{ document: string }>("map.exportSvg", { layered: true });
  assert.ok(layered.document.includes('inkscape:groupmode="layer"'));
  assert.ok(layered.document.includes('data-layer="bars"'));
  assert.ok(layered.document.includes('data-layer="timescale"'));

  const pptx = await call<{ pages: number; bytes: number; base64: string }>("map.exportPptx", {});
  assert.equal(pptx.pages, 1);
  assert.ok(pptx.bytes > 1000);
  const bytes = Buffer.from(pptx.base64, "base64");
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
});

test("media.updatePlacement repositions, resizes, and resets Gantt picture overrides with Undo", async () => {
  reset();
  const attached = await call<{ attached: string }>("media.attach", { rowId: idOf("Excavate"), src: PNG });
  const updated = await call<{ updated: string; ganttOffsetX: number; ganttHeight: number }>("media.updatePlacement", {
    mediaId: attached.attached,
    ganttOffsetX: 30,
    ganttOffsetY: -4,
    ganttHeight: 38,
  });
  assert.equal(updated.updated, attached.attached);
  assert.equal(store().sheet.media[0]!.ganttOffsetX, 30);
  assert.equal(store().sheet.media[0]!.ganttHeight, 38);

  store().undo();
  assert.equal(store().sheet.media[0]!.ganttOffsetX, undefined);

  await call("media.updatePlacement", { mediaId: attached.attached, ganttOffsetX: 12 });
  await call("media.updatePlacement", { mediaId: attached.attached, reset: true });
  assert.equal(store().sheet.media[0]!.ganttOffsetX, undefined);
});

test("row.attachFile offloads above cloud maxInlineBytes threshold and falls back inline on error or below threshold", async () => {
  reset();
  const rowId = idOf("Excavate");
  const prevUrl = useSettingsStore.getState().settings.collab.serverUrl;
  useSettingsStore.getState().update((s) => ({ ...s, collab: { ...s.collab, serverUrl: "wss://sync.example.com" } }));
  useSecretsStore.getState().setKey("collab.sessionToken", "ams_test_tok");
  useCollabStore.getState().setServerInfo({
    name: "amalgative-server",
    version: "0.2.5",
    rooms: 1,
    capabilities: { cloud: { blobOffload: { enabled: true, maxInlineBytes: 10, endpoint: "/blobs", provider: "r2" } } },
  });

  try {
    // 1. Below threshold -> stays inline, never calls uploader
    let calls = 0;
    setAttachmentBlobFetcherForTests(async () => {
      calls++;
      return new Response("{}", { status: 201 });
    });
    const small = await call<{ offloaded?: boolean; attached: string }>("row.attachFile", {
      rowId,
      name: "tiny.txt",
      mime: "text/plain",
      dataUrl: `data:text/plain;base64,${Buffer.from("12345").toString("base64")}`,
    });
    assert.equal(small.offloaded, false);
    assert.equal(calls, 0);
    assert.ok(store().sheet.attachments?.find((a) => a.id === small.attached)?.dataUrl);

    // 2. Above threshold -> uploads to /blobs and stores blobRef without inline dataUrl
    setAttachmentBlobFetcherForTests(async (url) => {
      calls++;
      assert.equal(url, "https://sync.example.com/blobs");
      return new Response(JSON.stringify({ url: "https://cdn.example.com/blobs/xyz", sha256: "abc", provider: "r2" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    });
    const large = await call<{ offloaded?: boolean; attached: string; note?: string; blobRef?: { url: string } }>("row.attachFile", {
      rowId,
      name: "spec-drawing.pdf",
      mime: "application/pdf",
      dataUrl: `data:application/pdf;base64,${Buffer.from("payload longer than 10 bytes").toString("base64")}`,
    });
    assert.equal(large.offloaded, true);
    assert.equal(calls, 1);
    assert.equal(large.blobRef?.url, "https://cdn.example.com/blobs/xyz");
    assert.match(large.note ?? "", /offloaded to cloud storage/);
    const storedLarge = store().sheet.attachments?.find((a) => a.id === large.attached);
    assert.equal(storedLarge?.dataUrl, undefined);
    assert.equal(storedLarge?.blobRef?.url, "https://cdn.example.com/blobs/xyz");

    // 3. Upload failure -> graceful inline fallback with offloadFallback message
    setAttachmentBlobFetcherForTests(async () => new Response("error", { status: 503 }));
    const fallback = await call<{ offloaded?: boolean; attached: string; offloadFallback?: string }>("row.attachFile", {
      rowId,
      name: "backup.bin",
      mime: "application/octet-stream",
      dataUrl: `data:application/octet-stream;base64,${Buffer.from("more than 10 bytes here").toString("base64")}`,
    });
    assert.equal(fallback.offloaded, false);
    assert.match(fallback.offloadFallback ?? "", /503/);
    assert.ok(store().sheet.attachments?.find((a) => a.id === fallback.attached)?.dataUrl);
  } finally {
    setAttachmentBlobFetcherForTests(null);
    useCollabStore.getState().setServerInfo(null);
    useSecretsStore.getState().setKey("collab.sessionToken", "");
    useSettingsStore.getState().update((s) => ({ ...s, collab: { ...s.collab, serverUrl: prevUrl } }));
  }
});
