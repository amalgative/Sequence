import { test } from "node:test";
import assert from "node:assert/strict";
import { createTourStore, hasRecentHistory, seenFromBlob, type TourIo } from "./tourStore";
import { shouldAutoShow } from "../ui/tour";

/**
 * "Tour seen" survives a relaunch — and only a dismissal writes it.
 *
 * ⚠ Through an in-memory `TourIo`, never `configLoad`: this suite has no `localStorage` and no
 * Tauri, so a test through the real disk reads `null` whatever the store does — and would pass
 * against a store that never wrote anything (`permissionsRoundTrip.test.ts`).
 *
 * A "launch" here is a NEW store over the SAME disk, which is what a relaunch is.
 */

function disk(initial: { blob?: string | null; recent?: string | null } = {}) {
  const d = { blob: initial.blob ?? null, recent: initial.recent ?? null, saves: 0 };
  const io: TourIo = {
    load: async () => d.blob,
    save: async (json) => {
      d.saves++;
      d.blob = json;
    },
    loadRecent: async () => d.recent,
  };
  return { d, io };
}

const RECENT = JSON.stringify([{ path: "/p/a.amsq", name: "a.amsq", openedAt: 1 }]);
const offered = (s: { hydrated: boolean; seen: boolean }) =>
  shouldAutoShow({ hydrated: s.hydrated, seen: s.seen, devBuild: false, search: "" });

test("⚠⚠ shows once: a fresh profile offers it, a dismissal is written, the next launch does not", async () => {
  const { d, io } = disk();
  const launch1 = createTourStore(io);
  assert.equal(offered(launch1.getState()), false, "not before the disk has answered");
  await launch1.getState().hydrate();
  assert.equal(offered(launch1.getState()), true, "CONTROL: a first launch offers it");
  assert.equal(d.saves, 0, "merely hydrating writes nothing — quitting mid-tour shows it again");

  launch1.getState().markSeen(); // Skip, Esc or Done
  await Promise.resolve();
  assert.equal(d.saves, 1);
  assert.equal(seenFromBlob(d.blob), true, "the dismissal reached the disk");

  const launch2 = createTourStore(io);
  await launch2.getState().hydrate();
  assert.equal(launch2.getState().seen, true);
  assert.equal(offered(launch2.getState()), false, "the second launch does not show it");
});

test("⚠⚠ an install that already has schedules in Open Recent is not a first launch", async () => {
  const { d, io } = disk({ recent: RECENT });
  const s = createTourStore(io);
  await s.getState().hydrate();
  assert.equal(offered(s.getState()), false, "an upgrade is not shown a first-run tour");
  await Promise.resolve();
  assert.equal(seenFromBlob(d.blob), true, "and that is written down, so clearing the list later changes nothing");

  // CONTROL: an empty or junk recent list is no history.
  for (const recent of ["[]", "[{\"path\":3}]", "not json", null]) {
    const fresh = createTourStore(disk({ recent }).io);
    await fresh.getState().hydrate();
    assert.equal(offered(fresh.getState()), true, `recent ${String(recent)} is still a first launch`);
  }
});

test("a dismissal that lands while the disk is still being read is not undone by the read", async () => {
  let release!: (v: string | null) => void;
  const io: TourIo = {
    load: () => new Promise((r) => (release = r)),
    save: async () => {},
    loadRecent: async () => null,
  };
  const s = createTourStore(io);
  const reading = s.getState().hydrate();
  s.getState().markSeen();
  release(null);
  await reading;
  assert.equal(s.getState().seen, true);
});

test("a read that fails does not offer the tour on every launch", async () => {
  const io: TourIo = {
    load: async () => {
      throw new Error("EACCES");
    },
    save: async () => {
      throw new Error("EACCES");
    },
    loadRecent: async () => null,
  };
  const s = createTourStore(io);
  await s.getState().hydrate();
  assert.equal(s.getState().hydrated, true);
  assert.equal(offered(s.getState()), false);
  // markSeen with a failing write still closes it for this session, and does not throw.
  s.getState().markSeen();
  assert.equal(s.getState().seen, true);
});

test("the blob and recent-list readers", () => {
  assert.equal(seenFromBlob('{"seen":true}'), true);
  assert.equal(seenFromBlob('{"seen":"yes"}'), false, "only a real true");
  assert.equal(seenFromBlob("{"), false);
  assert.equal(seenFromBlob(null), false);
  assert.equal(hasRecentHistory(RECENT), true);
  assert.equal(hasRecentHistory("[]"), false);
  assert.equal(hasRecentHistory('{"path":"/a"}'), false, "not an array");
});
