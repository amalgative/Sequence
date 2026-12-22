import { test } from "node:test";
import assert from "node:assert/strict";
import { loadBoardCardLayout, saveBoardCardLayout } from "./boardViewStore";

function installMemoryStorage() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => {
      data.set(k, String(v));
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
    clear: () => data.clear(),
  };
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  return storage;
}

test("loadBoardCardLayout and saveBoardCardLayout round-trip sizes, covers, and collapsed lanes", () => {
  const prev = (globalThis as { localStorage?: unknown }).localStorage;
  try {
    installMemoryStorage();
    saveBoardCardLayout("sht_alpha", {
      cardWidth: 310,
      cardHeights: { r1: 140, r2: 900 },
      showCovers: false,
      collapsedLanes: { Done: true, Active: false },
      collapsedSwimlanes: { "Team A": true },
    });

    const loaded = loadBoardCardLayout("sht_alpha");
    assert.deepEqual(loaded, {
      cardWidth: 310,
      cardHeights: { r1: 140, r2: 600 },
      showCovers: false,
      collapsedLanes: { Done: true },
      collapsedSwimlanes: { "Team A": true },
    });

    assert.equal(loadBoardCardLayout("sht_missing"), null);
  } finally {
    if (prev === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else Object.defineProperty(globalThis, "localStorage", { value: prev, configurable: true });
  }
});
