import { test } from "node:test";
import assert from "node:assert/strict";
import { pageToPng } from "./png";
import type { PlottedPage } from "./draw";

const SAMPLE_PAGE: PlottedPage = {
  index: 1,
  total: 1,
  widthPx: 100,
  heightPx: 50,
  widthMm: 25,
  heightMm: 12.5,
  bleedPx: 0,
  ops: [{ op: "rect", x: 0, y: 0, w: 100, h: 50, fill: "#eeeeee" }],
};

function withDomMocks<T>(fn: (log: { width: number; height: number; fillStyles: string[] }) => Promise<T>): Promise<T> {
  const g = globalThis as unknown as {
    Image?: unknown;
    document?: unknown;
  };
  const prevImage = g.Image;
  const prevDoc = g.document;
  const log = { width: 0, height: 0, fillStyles: [] as string[] };

  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private _src = "";
    get src() {
      return this._src;
    }
    set src(v: string) {
      this._src = v;
      queueMicrotask(() => this.onload?.());
    }
  }

  const fakeCanvas = {
    set width(v: number) {
      log.width = v;
    },
    get width() {
      return log.width;
    },
    set height(v: number) {
      log.height = v;
    },
    get height() {
      return log.height;
    },
    getContext: () => {
      const ctx = {
        fillStyle: "",
        fillRect: () => {
          log.fillStyles.push(ctx.fillStyle);
        },
        drawImage: () => {},
      };
      return ctx;
    },
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" })),
  };

  g.Image = FakeImage;
  g.document = {
    createElement: (tag: string) => {
      assert.equal(tag, "canvas");
      return fakeCanvas;
    },
  };

  return fn(log).finally(() => {
    if (prevImage === undefined) delete g.Image;
    else g.Image = prevImage;
    if (prevDoc === undefined) delete g.document;
    else g.document = prevDoc;
  });
}

test("pageToPng defaults to scale 2 and #ffffff background, clamps tiny scales, and skips fill when background is null", async () => {
  await withDomMocks(async (log) => {
    const blob = await pageToPng(SAMPLE_PAGE);
    assert.equal(blob.type, "image/png");
    assert.equal(log.width, 200);
    assert.equal(log.height, 100);
    assert.deepEqual(log.fillStyles, ["#ffffff"]);

    log.fillStyles.length = 0;
    await pageToPng(SAMPLE_PAGE, { scale: 0.01, background: null });
    assert.equal(log.width, 10);
    assert.equal(log.height, 5);
    assert.deepEqual(log.fillStyles, []);
  });
});
