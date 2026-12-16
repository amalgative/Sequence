import { test } from "node:test";
import assert from "node:assert/strict";
import { startPwaInstall, usePwaInstallStore } from "./pwaInstall";

test("startPwaInstall captures beforeinstallprompt, handles promptInstall and appinstalled, and handles launchQueue", async () => {
  const origWindow = globalThis.window;
  const listeners = new Map<string, Set<(e: Event) => void>>();
  let launchConsumer: ((params: { files?: Array<{ getFile: () => Promise<File> }> }) => void) | null = null;
  const opened: Array<{ name: string; bytes: Uint8Array }> = [];

  const fakeWin = {
    addEventListener(type: string, fn: (e: Event) => void) {
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(fn);
    },
    removeEventListener(type: string, fn: (e: Event) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt: Event) {
      for (const fn of listeners.get(evt.type) ?? []) fn(evt);
      return true;
    },
    launchQueue: {
      setConsumer(fn: typeof launchConsumer) {
        launchConsumer = fn;
      },
    },
  };

  Object.defineProperty(globalThis, "window", { value: fakeWin, configurable: true });
  usePwaInstallStore.getState()._resetForTest();

  const stop = startPwaInstall({
    onOpenWebFile: (name, bytes) => {
      opened.push({ name, bytes });
    },
  });

  try {
    assert.equal(usePwaInstallStore.getState().canInstall, false);
    assert.equal(await usePwaInstallStore.getState().promptInstall(), "unavailable");

    let prompted = false;
    let prevented = false;
    const bipEvent = {
      type: "beforeinstallprompt",
      preventDefault() {
        prevented = true;
      },
      async prompt() {
        prompted = true;
      },
      userChoice: Promise.resolve({ outcome: "accepted" as const }),
    } as unknown as Event;

    fakeWin.dispatchEvent(bipEvent);
    assert.equal(prevented, true);
    assert.equal(usePwaInstallStore.getState().canInstall, true);

    const outcome = await usePwaInstallStore.getState().promptInstall();
    assert.equal(prompted, true);
    assert.equal(outcome, "accepted");
    assert.equal(usePwaInstallStore.getState().canInstall, false);

    fakeWin.dispatchEvent(bipEvent);
    assert.equal(usePwaInstallStore.getState().canInstall, true);
    fakeWin.dispatchEvent({ type: "appinstalled" } as Event);
    assert.equal(usePwaInstallStore.getState().canInstall, false);

    const consumer = launchConsumer as ((params: { files?: Array<{ getFile: () => Promise<File> }> }) => void) | null;
    assert.ok(consumer);
    const payload = new Uint8Array([1, 2, 3, 4]);
    consumer({
      files: [
        {
          getFile: async () =>
            ({
              name: "launch.amsq",
              arrayBuffer: async () => payload.buffer,
            }) as File,
        },
      ],
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(opened.length, 1);
    assert.equal(opened[0]!.name, "launch.amsq");
    assert.deepStrictEqual(Array.from(opened[0]!.bytes), [1, 2, 3, 4]);
  } finally {
    stop();
    usePwaInstallStore.getState()._resetForTest();
    Object.defineProperty(globalThis, "window", { value: origWindow, configurable: true });
  }
});
