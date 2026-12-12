/**
 * The clipboard half of *Copy Gantt as image* — and its fallback, which must never be silent.
 *
 * ⚠ The clipboard is injected (`ClipboardEnv`), so each refusal a browser can give is driven here:
 * no clipboard at all, a clipboard without `write`, and a write that is refused.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { writePngToClipboard, type ClipboardEnv } from "./png";

class FakeItem {
  constructor(readonly items: Record<string, Blob | Promise<Blob>>) {}
}

const png = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });

test("a clipboard that takes it: copied, with the image handed over as image/png", async () => {
  const written: unknown[][] = [];
  const env: ClipboardEnv = { clipboard: { write: async (items) => void written.push(items) }, ClipboardItem: FakeItem };
  const pending = Promise.resolve(png());
  assert.deepEqual(await writePngToClipboard(pending, env), { copied: true });
  assert.equal(written.length, 1);
  const item = written[0][0] as FakeItem;
  assert.deepEqual(Object.keys(item.items), ["image/png"]);
  // ⚠ The PROMISE is what is handed over — the write must not wait for the drawing.
  assert.equal(item.items["image/png"], pending);
});

test("the write starts BEFORE the image is drawn — inside the click's allowance", async () => {
  let wrote = false;
  const env: ClipboardEnv = { clipboard: { write: async () => void (wrote = true) }, ClipboardItem: FakeItem };
  let finish: (b: Blob) => void = () => {};
  const drawing = new Promise<Blob>((r) => (finish = r));
  const outcome = writePngToClipboard(drawing, env);
  assert.equal(wrote, true, "the clipboard was written while the image was still being drawn");
  finish(png());
  assert.deepEqual(await outcome, { copied: true });
});

test("no clipboard: not copied, and the reason is said", async () => {
  const none = await writePngToClipboard(png(), { clipboard: null, ClipboardItem: FakeItem });
  assert.equal(none.copied, false);
  // ⚠ THIS sentence, not merely "something about a clipboard": a missing clipboard that fell
  // through to `write()` would also fail, with a TypeError's text as the reason.
  assert.match(!none.copied ? none.reason : "", /does not let a page put an image on the clipboard/);
  const noItem = await writePngToClipboard(png(), { clipboard: { write: async () => {} }, ClipboardItem: null });
  assert.equal(noItem.copied, false, "a clipboard with no ClipboardItem cannot take an image");
  assert.match(!noItem.copied ? noItem.reason : "", /does not let a page put an image on the clipboard/);
});

test("a refused write: not copied, with a reason a person can act on — never a throw", async () => {
  const denied: ClipboardEnv = {
    clipboard: { write: async () => { throw Object.assign(new Error("Write permission denied."), { name: "NotAllowedError" }); } },
    ClipboardItem: FakeItem,
  };
  const r = await writePngToClipboard(png(), denied);
  assert.equal(r.copied, false);
  assert.match(!r.copied ? r.reason : "", /refused clipboard access/);
  const broken: ClipboardEnv = { clipboard: { write: async () => { throw new Error("Type image/png not supported"); } }, ClipboardItem: FakeItem };
  const b = await writePngToClipboard(png(), broken);
  assert.match(!b.copied ? b.reason : "", /not supported/, "any other failure carries its own message");
});

test("with no env given it reads the BROWSER's own clipboard — used when there, a sentence when not, never a throw", async () => {
  // Mutation sweep 2026-10-06: `browserClipboard()` had no test — every test above injects its env.
  const g = globalThis as { ClipboardItem?: unknown; navigator?: { clipboard?: unknown } };
  // Node has no ClipboardItem and no navigator.clipboard: exactly a browser that cannot.
  assert.equal(typeof g.ClipboardItem, "undefined", "control: no ClipboardItem in this runtime");
  const none = await writePngToClipboard(png());
  assert.match(!none.copied ? none.reason : "", /does not let a page put an image on the clipboard/);
  // Both present: the browser's own objects are the ones written through.
  const written: unknown[][] = [];
  g.ClipboardItem = FakeItem;
  const nav = g.navigator as object;
  Object.defineProperty(nav, "clipboard", { value: { write: async (items: unknown[]) => void written.push(items) }, configurable: true });
  try {
    assert.deepEqual(await writePngToClipboard(png()), { copied: true });
    assert.ok(written[0]?.[0] instanceof FakeItem, "the item was built with the browser's ClipboardItem");
  } finally {
    delete g.ClipboardItem;
    delete (nav as { clipboard?: unknown }).clipboard;
  }
});
