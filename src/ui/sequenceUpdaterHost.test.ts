/**
 * `sequenceUpdaterHost.download` — the progress callback, driven through the REAL updater plugin.
 *
 * ## ⛔⛔ THE ROW THIS CLOSES SAID THERE WAS NO SEAM, AND THE SEAM WAS THE SAME ONE AS `nativeMenu.ts`'s
 *
 * `MUTATION_SURVIVORS.json` carried `} else if (ev.event === "Finished" && total !== null)` as open
 * from 2026-09-17 on the argument that *"this file holds a Tauri OBJECT instead, so the same trick
 * does not reach it"* — that `pending` is a handle `tauriCheck()` returns and nothing can inject
 * one. ▶▶ **Re-derived 2026-09-23, and the object is not opaque.** `@tauri-apps/plugin-updater`'s
 * `check()` is `invoke('plugin:updater|check')` followed by `new Update(metadata)`, and
 * `Update.download` is `new Channel()` plus `invoke('plugin:updater|download', { onEvent: channel })`.
 * Every one of those goes through `window.__TAURI_INTERNALS__` — `invoke`, and `transformCallback`
 * for the channel's id. **So the handle is BUILT by the real plugin from whatever the stubbed shell
 * answers, and the events arrive through the real `Channel`'s ordering logic.** Nothing here is a
 * re-implementation of the plugin, and nothing in `sequenceUpdaterHost.ts` was touched: the line
 * stays exactly as Redline wrote it, which is what the owner's 2026-09-17 ruling protects.
 * ⚠ The row's other two routes — a module mock (a gate-wide flag) or an injection point (breaks the
 * port) — were both real costs. This one costs neither, which is why it was worth re-deriving.
 *
 * ## ⚠⚠ WHY THE CHUNKS DO NOT ADD UP TO THE CONTENT LENGTH
 *
 * The `Finished` branch exists to SNAP the bar to 100%. If the `Progress` chunks already sum to
 * `contentLength`, the last `Progress` call has reported `(total, total)` itself and a `Finished`
 * that does nothing is indistinguishable from one that snaps — the fixture would sit OFF the
 * boundary this file's whole point is. So the chunks stop at 90 of 100, and only the `Finished`
 * branch can produce the final `(100, 100)`.
 * ▶ Measured 2026-09-23: with `===` inverted to `!==` the first test goes red on the missing
 * `[100, 100]` — a bar parked at 90% while the install proceeds, which reads as a hung update.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

type Cb = (raw: unknown) => void;
type Ev = { event: "Started"; data: { contentLength?: number } } | { event: "Progress"; data: { chunkLength: number } } | { event: "Finished" };

const g = globalThis as unknown as Record<string, unknown>;

/**
 * A shell that answers `check` with an update and streams `events` down the download channel.
 *
 * ⚠ Messages are delivered in the `{ index, message }` envelope the real `Channel` reorders on, so a
 * wrong index would be QUEUED by the plugin rather than delivered — the stub cannot deliver out of
 * order by accident and have it pass.
 */
function shell(events: Ev[]) {
  const callbacks = new Map<number, Cb>();
  const calls: { cmd: string; args: Record<string, unknown> }[] = [];
  let nextId = 1;
  g.window = globalThis;
  g.__TAURI_INTERNALS__ = {
    transformCallback: (cb: Cb) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    },
    unregisterCallback: (id: number) => callbacks.delete(id),
    invoke: async (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      if (cmd === "plugin:updater|check") {
        return { rid: 41, currentVersion: "0.6.1-beta", version: "9.9.9", body: "notes", rawJson: {} };
      }
      if (cmd === "plugin:updater|download") {
        const channel = args.onEvent as { id: number };
        const deliver = callbacks.get(channel.id);
        if (!deliver) throw new Error("the download channel was never registered with the shell");
        events.forEach((message, index) => deliver({ index, message }));
        return 42;
      }
      throw new Error(`unexpected command ${cmd}`);
    },
  };
  return calls;
}

function unshell() {
  delete g.__TAURI_INTERNALS__;
  delete g.window;
}

const { sequenceUpdaterHost } = await import("./sequenceUpdaterHost");

async function progressOf(events: Ev[]) {
  const calls = shell(events);
  try {
    const offer = await sequenceUpdaterHost.check();
    assert.equal(offer?.version, "9.9.9", "the control: the real plugin built the handle from the shell's answer");
    const seen: [number, number | null][] = [];
    await sequenceUpdaterHost.download((done, total) => seen.push([done, total]));
    const dl = calls.find((c) => c.cmd === "plugin:updater|download");
    assert.equal(dl?.args.rid, 41, "the control: `download` went through the real plugin, on the handle `check` returned");
    return seen;
  } finally {
    unshell();
  }
}

test("⛔⛔ `Finished` SNAPS THE BAR TO 100% — a download that stops at 90% reads as a hung update", async () => {
  const seen = await progressOf([
    { event: "Started", data: { contentLength: 100 } },
    { event: "Progress", data: { chunkLength: 40 } },
    { event: "Progress", data: { chunkLength: 50 } },
    { event: "Finished" },
  ]);
  assert.deepEqual(
    seen,
    [[40, 100], [90, 100], [100, 100]],
    "⛔ the last report must be (total, total), and only the `Finished` branch can produce it here",
  );
});

test("⚠ with NO content length, `Finished` reports nothing — there is no total to snap to", async () => {
  // ⚠ The other half of the same condition. `onProgress(null, null)` would be a bar told it is
  // complete at an unknown size, and the UI renders a null total as indeterminate, not as done.
  const seen = await progressOf([
    { event: "Started", data: {} },
    { event: "Progress", data: { chunkLength: 40 } },
    { event: "Progress", data: { chunkLength: 50 } },
    { event: "Finished" },
  ]);
  assert.deepEqual(seen, [[40, null], [90, null]], "an unsized download is counted, never declared finished");
});

test("⚠ KNOWN NEGATIVE: `download` before any `check` refuses rather than faking a download", async () => {
  // ⚠ Runs LAST on purpose: `pending` is module state, and a `check` that answers null clears it.
  shell([]);
  try {
    (g.__TAURI_INTERNALS__ as { invoke: unknown }).invoke = async () => null;
    assert.equal(await sequenceUpdaterHost.check(), null, "a shell with no update offers none");
    await assert.rejects(sequenceUpdaterHost.download(() => {}), /no update has been checked for/);
  } finally {
    unshell();
  }
});
