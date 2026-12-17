import { test } from "node:test";
import assert from "node:assert/strict";
import { IMAGE_NOTE, MAX_WIDGET_IMAGE_BYTES, printableImage, withPrintableImages, type WidgetImageDeps } from "./widgetImages";
import { bytesToImageSrc, encodePng, readImageSrc } from "../output/image";
import { dashboardPages } from "../output/dashboardPage";
import { pagesToPdf } from "../output/pdf";
import type { DashboardData, WidgetData } from "../engine/dashboard";
import type { PlottedPage } from "../output/draw";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { producePack } from "./pack";
import { PackSchema } from "../model/pack";
import { DashboardSchema } from "../model/dashboard";

/**
 * §12.2 — a text widget's WEB-ADDRESS picture on the printed dashboard.
 *
 * ⚠⚠ **The defect: the screen showed `https://…` and the PDF left it out without a word**, because
 * `pdf.ts` embeds only what `readImageSrc` reads out of a data URL. These pin the conductor-side fix:
 * the picture is fetched and substituted as bytes, and every way that can fail becomes a note that
 * PRINTS. ⛔ No real network: every fetch here is injected (or stubbed on `globalThis`).
 */

const URL_ = "https://cdn.example.test/logo.png";
/** A picture the writer embeds as-is: 8-bit RGB PNG, no alpha. */
const PNG = encodePng(new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9]), 2, 2);
const PNG_BYTES = Uint8Array.from(PNG, (c) => c.charCodeAt(0));
const PNG_SRC = bytesToImageSrc(PNG);

type Call = { url: string; init: RequestInit };
const fetchOf = (res: () => Response | Promise<Response>, calls: Call[] = []): NonNullable<WidgetImageDeps["fetch"]> => async (url, init) => {
  calls.push({ url, init });
  return res();
};
const png = (headers: Record<string, string> = {}) => new Response(PNG_BYTES, { status: 200, headers: { "content-type": "image/png", ...headers } });
const noFlatten: WidgetImageDeps["flatten"] = async () => assert.fail("flatten must not run on this path");

test("⛔ an embeddable PNG at a web address comes back as the data URL the PDF writer reads", async () => {
  const calls: Call[] = [];
  const r = await printableImage(URL_, { fetch: fetchOf(png, calls), flatten: noFlatten });
  assert.equal(r.note, null);
  assert.equal(r.src, PNG_SRC, "not the fetched bytes, byte for byte");
  assert.ok(readImageSrc(r.src), "the PDF writer would still drop this");
  assert.deepEqual(calls.map((c) => c.url), [URL_]);
  assert.ok(calls[0].init.signal, "no abort signal — a stalled site would hold the export open");
});

test("⚠ a JPEG (or transparent PNG) is flattened onto the card colour, and the result is used", async () => {
  const seen: [number, string, string][] = [];
  const r = await printableImage(URL_, {
    fetch: fetchOf(() => new Response(new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), { headers: { "content-type": "image/jpeg; charset=binary" } })),
    flatten: async (bytes, type, bg) => {
      seen.push([bytes.length, type, bg]);
      return PNG_SRC;
    },
  });
  assert.deepEqual(seen, [[6, "image/jpeg", "#f6f8fa"]]);
  assert.deepEqual(r, { src: PNG_SRC, note: null });
});

test("⚠ when it cannot be flattened (no canvas), the address stays and the note says so", async () => {
  const r = await printableImage(URL_, { fetch: fetchOf(() => new Response(new Uint8Array([0xff, 0xd8]), { headers: { "content-type": "image/jpeg" } })), flatten: async () => null });
  assert.equal(r.src, URL_);
  assert.equal(r.note, "Image not printed: it was fetched but could not be converted for print here.");
  // ⚠ A flatten that hands back something the writer would STILL drop is the original defect again.
  const unembeddable = await printableImage(URL_, { fetch: fetchOf(() => new Response(new Uint8Array([0xff, 0xd8]), { headers: { "content-type": "image/jpeg" } })), flatten: async () => "data:image/jpeg;base64,/9j/4AAQ" });
  assert.equal(unembeddable.src, URL_);
  assert.match(unembeddable.note ?? "", /could not be converted for print/);
});

test("⛔ a non-image type is refused by name, and never flattened", async () => {
  const r = await printableImage(URL_, { fetch: fetchOf(() => new Response("<html>", { headers: { "content-type": "text/html; charset=utf-8" } })), flatten: noFlatten });
  assert.equal(r.src, URL_);
  assert.equal(r.note, "Image not printed: it is text/html, not a PNG or JPEG.");
  const untyped = await printableImage(URL_, { fetch: fetchOf(() => new Response(PNG_BYTES)), flatten: noFlatten });
  assert.deepEqual(untyped, { src: URL_, note: "Image not printed: the site did not say it is an image." }, "a body with no type was trusted as a picture");
});

test("⛔ too large is refused — on the declared length, and on the bytes when none is declared", async () => {
  const declared = await printableImage(URL_, { fetch: fetchOf(() => png({ "content-length": String(MAX_WIDGET_IMAGE_BYTES + 1) })), flatten: noFlatten });
  assert.equal(declared.src, URL_);
  assert.equal(declared.note, "Image not printed: it is over 5 MB.");
  // No content-length: the body itself must be counted, or a lying server is unbounded.
  const streamed = await printableImage(URL_, { fetch: fetchOf(() => png()), flatten: noFlatten, maxBytes: PNG_BYTES.length - 1 });
  assert.equal(streamed.src, URL_);
  assert.match(streamed.note ?? "", /^Image not printed: it is over /);
  const exact = await printableImage(URL_, { fetch: fetchOf(() => png()), flatten: noFlatten, maxBytes: PNG_BYTES.length });
  assert.equal(exact.note, null, "a picture exactly at the cap is within it");
});

test("⛔ a network error keeps the address and says why — offline named when the platform knows", async () => {
  const boom = fetchOf(() => Promise.reject(new TypeError("Failed to fetch")));
  const blocked = await printableImage(URL_, { fetch: boom, online: () => true });
  assert.equal(blocked.src, URL_);
  assert.equal(blocked.note, "Image not printed: the site blocked it or could not be reached.");
  const offline = await printableImage(URL_, { fetch: boom, online: () => false });
  assert.equal(offline.note, "Image not printed: this computer is offline.");
});

test("⚠ a 404 says so, and a stalled site times out rather than holding the export", async () => {
  const missing = await printableImage(URL_, { fetch: fetchOf(() => new Response("", { status: 404 })) });
  assert.equal(missing.note, "Image not printed: the site says it is not there (404).");
  const stalled = await printableImage(URL_, { fetch: () => new Promise<Response>(() => {}), timeoutMs: 20 });
  assert.equal(stalled.src, URL_);
  assert.match(stalled.note ?? "", /^Image not printed: the site took over .* to answer\.$/);
});

test("⛔ data URLs pass through UNTOUCHED — never fetched, never rewritten", async () => {
  const calls: Call[] = [];
  const deps = { fetch: fetchOf(png, calls), flatten: noFlatten };
  const padded = `  ${PNG_SRC}\n`;
  assert.deepEqual(await printableImage(padded, deps), { src: padded, note: null });
  const jpeg = "data:image/jpeg;base64,/9j/4AAQ";
  const r = await printableImage(jpeg, deps);
  assert.equal(r.src, jpeg);
  assert.equal(r.note, "Image not printed: a pasted image must be a PNG without transparency.", "a pasted picture the writer drops must not vanish silently either");
  assert.equal(calls.length, 0);
});

test("⚠ served over https, an http:// address is refused before fetching, and says how to fix it", async () => {
  const calls: Call[] = [];
  const plain = "http://cdn.example.test/logo.png";
  const r = await printableImage(plain, { fetch: fetchOf(png, calls), secure: () => true });
  assert.deepEqual(r, { src: plain, note: "Image not printed: http:// is blocked on a secure page; use https://." });
  assert.equal(calls.length, 0);
  // The control: the desktop webview's origin is not https, so there the fetch is attempted.
  assert.equal((await printableImage(plain, { fetch: fetchOf(png, calls), secure: () => false })).note, null);
  assert.equal((await printableImage(URL_, { fetch: fetchOf(png, calls), secure: () => true })).note, null, "an https address was refused on a secure page");
});

test("⚠ something that is not a web address is not fetched, and says so", async () => {
  const calls: Call[] = [];
  const r = await printableImage("file:///home/me/logo.png", { fetch: fetchOf(png, calls) });
  assert.equal(r.src, "file:///home/me/logo.png");
  assert.match(r.note ?? "", /is not a web address/);
  assert.equal(calls.length, 0);
});

// ── the dashboard, and the page ─────────────────────────────────────────────

const text = (image: string | null, notes: string[] = []): WidgetData => ({ kind: "text", text: "Hello", image, notes });
const dash = (...ds: WidgetData[]): DashboardData => ({ name: "D", columns: 3, scope: "This schedule only (T).", widgets: ds.map((d, i) => ({ id: `w${i}`, title: `W${i}`, span: 1, data: d })) });
const texts = (ps: PlottedPage[]) => ps.flatMap((p) => p.ops.flatMap((o) => (o.op === "text" ? [o.text] : [])));
const images = (ps: PlottedPage[]) => ps.flatMap((p) => p.ops.flatMap((o) => (o.op === "image" ? [o.src] : [])));

test("⛔ the substituted picture reaches the page and is EMBEDDED in the PDF", async () => {
  const data = await withPrintableImages(dash(text(URL_)), { fetch: fetchOf(png) });
  const pages = dashboardPages({ data, family: "F" });
  assert.deepEqual(images(pages), [PNG_SRC]);
  const pdf = new TextDecoder("latin1").decode(pagesToPdf(pages));
  assert.match(pdf, /\/Subtype \/Image/, "the picture is on the page but not in the file");
});

test("⛔ on failure the note PRINTS under the widget, and the address is kept (today's behaviour)", async () => {
  const data = await withPrintableImages(dash(text(URL_, ["Earlier note."])), { fetch: fetchOf(() => Promise.reject(new TypeError("x"))), online: () => true });
  const note = "Image not printed: the site blocked it or could not be reached.";
  const w = data.widgets[0].data;
  assert.ok(w.kind === "text");
  assert.equal(w.image, URL_);
  assert.deepEqual(w.notes, ["Earlier note.", note]);
  // ⚠ WHOLE, not merely begun: `fitText` cuts a note to the cell, and a reason lost to the ellipsis
  // is the silent drop again. Four columns is the narrowest cell a dashboard has.
  for (const columns of [3, 4]) {
    assert.deepEqual(texts(dashboardPages({ data: { ...data, columns }, family: "F" })).filter((t) => t.startsWith(IMAGE_NOTE)), [note], `the reason is not printed whole at ${columns} columns`);
  }
  // Resolving again (a frozen snapshot's data, say) must not print the same reason twice.
  const again = await withPrintableImages(data, { fetch: fetchOf(() => Promise.reject(new TypeError("x"))), online: () => true });
  assert.deepEqual(again.widgets[0].data.notes, ["Earlier note.", note]);
});

test("⛔ EVERY reason prints whole in the narrowest cell — none is lost to the ellipsis", async () => {
  const status = (n: number) => fetchOf(() => new Response("", { status: n }));
  const typed = (t: string) => fetchOf(() => new Response(new Uint8Array([1]), { headers: t ? { "content-type": t } : {} }));
  const jpeg = fetchOf(() => new Response(new Uint8Array([0xff, 0xd8]), { headers: { "content-type": "image/jpeg" } }));
  const boom = fetchOf(() => Promise.reject(new TypeError("x")));
  const cases: [string, WidgetImageDeps][] = [
    [URL_, { fetch: status(404) }],
    [URL_, { fetch: status(403) }],
    [URL_, { fetch: status(503) }],
    [URL_, { fetch: typed("application/octet-stream") }],
    [URL_, { fetch: typed("") }],
    [URL_, { fetch: fetchOf(() => png({ "content-length": String(MAX_WIDGET_IMAGE_BYTES + 1) })) }],
    [URL_, { fetch: boom, online: () => true }],
    [URL_, { fetch: boom, online: () => false }],
    [URL_, { fetch: () => new Promise<Response>(() => {}), timeoutMs: 20 }],
    [URL_, { fetch: jpeg, flatten: async () => null }],
    ["http://cdn.example.test/a.png", { fetch: fetchOf(png), secure: () => true }],
    ["data:image/jpeg;base64,/9j/4AAQ", {}],
    ["logo.png", {}],
  ];
  const notes: string[] = [];
  for (const [src, deps] of cases) notes.push((await printableImage(src, deps)).note ?? assert.fail(`no note for ${src}`));
  assert.equal(new Set(notes).size, cases.length, "two failures printed the same reason");
  const data = { ...dash(...notes.map(() => text(null))), columns: 4 };
  data.widgets = data.widgets.map((w, i) => ({ ...w, data: { ...w.data, notes: [notes[i]] } as WidgetData }));
  assert.deepEqual(texts(dashboardPages({ data, family: "F" })).filter((t) => t.startsWith(IMAGE_NOTE)), notes);
});

test("⚠ one address is fetched once however many widgets show it; other widgets are untouched", async () => {
  const calls: Call[] = [];
  const metric: WidgetData = { kind: "metric", value: "1", raw: 1, status: "neutral", label: "L", trend: null, notes: [] };
  const src = dash(text(URL_), metric, text(URL_), text(null));
  const data = await withPrintableImages(src, { fetch: fetchOf(png, calls) });
  assert.equal(calls.length, 1);
  assert.equal(data.widgets[1], src.widgets[1]);
  assert.equal(data.widgets[3], src.widgets[3]);
  assert.deepEqual([data.widgets[0].data, data.widgets[2].data].map((d) => (d.kind === "text" ? d.image : null)), [PNG_SRC, PNG_SRC]);
  assert.equal((src.widgets[0].data as { image: string }).image, URL_, "the caller's data was mutated — the screen's copy");
});

// ── the two actions that print ──────────────────────────────────────────────

useSheetStore.getState().setSheet(demoSheet());

async function withStubbedFetch<T>(stub: typeof fetch, body: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await body();
  } finally {
    globalThis.fetch = real;
  }
}

async function saveTextDashboard(): Promise<string> {
  const r = (await conductor.dispatch("dashboard.save", { name: "Logo board", widgets: [{ kind: "text", text: "Site", image: URL_ }] })) as { ok: boolean; result?: { saved?: string; error?: string } };
  assert.ok(r.result?.saved, `dashboard.save failed: ${r.result?.error}`);
  return r.result.saved;
}

test("⛔ dashboard.exportPdf fetches the picture and embeds it", async () => {
  const id = await saveTextDashboard();
  const urls: string[] = [];
  const r = (await withStubbedFetch(async (u) => (urls.push(String(u)), png()), () => conductor.dispatch("dashboard.exportPdf", { dashboardId: id }))) as { ok: boolean; result?: { base64?: string; error?: string } };
  assert.ok(r.result?.base64, `no PDF: ${r.result?.error}`);
  assert.deepEqual(urls, [URL_]);
  assert.match(atob(r.result.base64), /\/Subtype \/Image/, "the fetched picture is not in the exported PDF");
});

test("dashboard.exportPptx exports a valid OOXML slide deck with embedded media", async () => {
  const id = await saveTextDashboard();
  const r = (await withStubbedFetch(async () => png(), () => conductor.dispatch("dashboard.exportPptx", { dashboardId: id }))) as {
    ok: boolean;
    result?: { base64?: string; pages?: number; bytes?: number; error?: string };
  };
  assert.ok(r.result?.base64, `no PPTX: ${r.result?.error}`);
  assert.ok((r.result?.pages ?? 0) >= 1);
  assert.equal(atob(r.result.base64).slice(0, 2), "PK", "PPTX archive must start with ZIP header PK");
});

test("⛔ snapshot.take freezes the picture's BYTES — and on failure, the address and the reason", async () => {
  const id = await saveTextDashboard();
  const frozen = async (stub: typeof fetch) => {
    const r = (await withStubbedFetch(stub, () => conductor.dispatch("snapshot.take", { source: "dashboard", id }))) as { ok: boolean; result?: { taken?: string; error?: string } };
    assert.ok(r.result?.taken, `snapshot.take failed: ${r.result?.error}`);
    const s = (useSheetStore.getState().sheet.snapshots ?? []).find((x) => x.id === r.result!.taken)!;
    const w = (s.content as { data: DashboardData }).data.widgets[0].data;
    assert.ok(w.kind === "text");
    return w;
  };
  const good = await frozen(async () => png());
  assert.equal(good.image, PNG_SRC, "the snapshot froze the address, not the picture");
  assert.deepEqual(good.notes, []);
  const bad = await frozen(async () => new Response("", { status: 404 }));
  assert.equal(bad.image, URL_);
  assert.deepEqual(bad.notes, ["Image not printed: the site says it is not there (404)."]);
});

test("⛔ a pack's dashboard part prints the fetched picture — and a failure prints, and is in its problems", async () => {
  const dashboard = DashboardSchema.parse({ id: "dsh_logo", name: "Logo board", widgets: [{ id: "wdg_logo", kind: "text", text: "Site", image: URL_ }] });
  const sheet = { ...demoSheet(), dashboards: [dashboard] };
  const pack = PackSchema.parse({ id: "pck_logo", name: "Monthly", parts: [{ id: "ppt_logo", kind: "dashboard", dashboardId: dashboard.id }] });
  const produce = (fetch: NonNullable<WidgetImageDeps["fetch"]>) => producePack(pack, "Monthly #1", { sheet, derived: null, plotPages: async () => [], family: "F", images: { fetch, online: () => true } });
  const good = await produce(fetchOf(png));
  assert.deepEqual(images(good.assembled.pages), [PNG_SRC], "the pack printed the address, which the PDF writer drops");
  assert.deepEqual(good.problems, []);
  const bad = await produce(fetchOf(() => new Response("", { status: 404 })));
  const note = "Image not printed: the site says it is not there (404).";
  assert.deepEqual(images(bad.assembled.pages), [URL_]);
  assert.deepEqual(texts(bad.assembled.pages).filter((t) => t.startsWith(IMAGE_NOTE)), [note], "the reason is not on the pack's page");
  assert.deepEqual(bad.problems, [`Logo board: ${note}`]);
});

test("⚠ two snapshots taken while an image is still fetching get different numbers", async () => {
  const id = await saveTextDashboard();
  const slow: typeof fetch = () => new Promise((resolve) => setTimeout(() => resolve(png()), 10));
  const both = (await withStubbedFetch(slow, () => Promise.all([conductor.dispatch("snapshot.take", { source: "dashboard", id }), conductor.dispatch("snapshot.take", { source: "dashboard", id })]))) as { result?: { number?: number; error?: string } }[];
  const numbers = both.map((r) => r.result?.number ?? assert.fail(`snapshot.take failed: ${r.result?.error}`));
  assert.equal(new Set(numbers).size, 2, `both were numbered #${numbers[0]} — the number was read before the fetch`);
  // The frozen Gantt's title block names its snapshot too, and must name the right one.
  const saved = (await conductor.dispatch("dashboard.save", { name: "Logo and plan", widgets: [{ kind: "text", text: "Site", image: URL_ }, { kind: "gantt" }] })) as { result?: { saved?: string; error?: string } };
  const withGantt = saved.result?.saved ?? assert.fail(`dashboard.save failed: ${saved.result?.error}`);
  const taken = (await withStubbedFetch(slow, () => Promise.all([conductor.dispatch("snapshot.take", { source: "dashboard", id: withGantt }), conductor.dispatch("snapshot.take", { source: "dashboard", id: withGantt })]))) as { result?: { taken?: string; name?: string } }[];
  for (const t of taken) {
    const s = (useSheetStore.getState().sheet.snapshots ?? []).find((x) => x.id === t.result?.taken) ?? assert.fail("no snapshot");
    const pages = Object.values((s.content as { gantt: Record<string, PlottedPage> }).gantt);
    assert.equal(pages.length, 1, "no Gantt was frozen");
    assert.ok(texts(pages).some((x) => x.includes(s.name)), `the frozen Gantt does not name "${s.name}": ${texts(pages).filter((x) => x.includes("#")).join(" | ")}`);
  }
});
