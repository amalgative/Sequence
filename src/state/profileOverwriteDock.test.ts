/**
 * §D11's `overwrite` — WHICH profile's dock layout survives an overwrite.
 *
 * ⚠⚠ **The survivor record called this one reachable "only with the dock bridge
 * running", and that was wrong for an interesting reason.** `overwrite` reads
 * `previous` — the profile being overwritten — and hands it to
 * `workspaceSnapshot` as the fallback for anything the LIVE DOCK cannot report.
 * Headless, `captureDock()` returns `null`, so the fallback is **always** taken:
 * the argument is not bypassed, it is the ONLY thing consulted.
 * ▶▶ **What actually hid the mutant was the FIXTURE.** Two profiles saved without
 * arranging their docks both carry the shipped default, so `find(p => p.id ===
 * id)` and `find(p => p.id !== id)` return objects that are DIFFERENT profiles
 * with IDENTICAL docks — and every assertion agrees. **Give the two profiles
 * different docks and the two readings come apart immediately.**
 * ⚠ This is the repository's own recurring lesson — *"suspect the fixture"* —
 * arriving as a note that said a whole route was blocked when it was not.
 *
 * ⛔ The defect it guards: overwriting one profile inherits ANOTHER profile's
 * dock layout. Both profiles still exist, both still open, and the one you just
 * saved comes back arranged like its neighbour.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useProfilesStore } from "./profilesStore";
import { useWorkspaceStore } from "./workspaceStore";
import type { DockLayout } from "../model/workspace";

/** Three distinguishable dock layouts — the point of the fixture. */
const DOCK_A: DockLayout = { panels: ["schedule"], active: "schedule", detailHeight: 0.26 };
const DOCK_B: DockLayout = { panels: ["schedule", "detail"], active: "detail", detailHeight: 0.5 };
const DOCK_LIVE: DockLayout = { panels: ["detail"], active: "detail", detailHeight: 0.9 };

const setLiveDock = (dock: DockLayout) => {
  const ws = useWorkspaceStore.getState().workspace;
  useWorkspaceStore.getState().setWorkspace({ ...ws, dock });
};

const dockOf = (id: string) =>
  useProfilesStore.getState().profiles.find((p) => p.id === id)!.workspace!.dock;

function twoProfilesWithDifferentDocks() {
  useProfilesStore.setState({ profiles: [], activeProfileId: null });
  useWorkspaceStore.getState().reset();

  setLiveDock(DOCK_A);
  const a = useProfilesStore.getState().saveCurrent("Estimating");
  setLiveDock(DOCK_B);
  const b = useProfilesStore.getState().saveCurrent("Site review");

  // ⚠⚠ The control the old note was missing. If these two ever became equal the
  // guard below would pass under both readings and prove nothing.
  assert.notDeepEqual(dockOf(a.id), dockOf(b.id), "the two profiles must differ, or this file is vacuous");
  assert.deepEqual(dockOf(a.id), DOCK_A);
  assert.deepEqual(dockOf(b.id), DOCK_B);
  return { a, b };
}

test("⚠ headless, the dock reports nothing — so the FALLBACK is the only path", () => {
  // Establishing the premise the assertions below depend on: with no dock
  // mounted, `captureDock()` is null, `isApplicableDock` never runs, and the
  // saved layout comes entirely from the argument. If a dock bridge were ever
  // installed in this suite, these tests would be measuring something else.
  const { a } = twoProfilesWithDifferentDocks();
  setLiveDock(DOCK_LIVE);
  useProfilesStore.getState().overwrite(a.id);
  assert.notDeepEqual(dockOf(a.id), DOCK_LIVE, "the live workspace dock was captured — a dock bridge is running");
});

test("⛔⛔ overwriting a profile keeps ITS OWN dock, not a neighbour's", async () => {
  // ⚠ `previous` is looked up by id. Inverted, `find(p => p.id !== id)` returns
  // the FIRST OTHER profile, so overwriting "Estimating" silently adopts "Site
  // review"'s layout — a plausible arrangement of real panels, which is exactly
  // why nobody would read it as a bug.
  const { a, b } = twoProfilesWithDifferentDocks();
  setLiveDock(DOCK_LIVE);

  useProfilesStore.getState().overwrite(a.id);

  assert.deepEqual(dockOf(a.id), DOCK_A, "the overwritten profile inherited another profile's dock");
  assert.deepEqual(dockOf(b.id), DOCK_B, "overwriting one profile disturbed the other");
});

test("⚠ and the same holds overwriting the OTHER one — the lookup is not order-luck", () => {
  // ⚠ Overwriting the FIRST profile is the easy case for an inverted `find`,
  // which returns the second. Overwriting the SECOND makes it return the first,
  // so this is the same rule approached from the other end rather than a repeat.
  const { a, b } = twoProfilesWithDifferentDocks();
  setLiveDock(DOCK_LIVE);

  useProfilesStore.getState().overwrite(b.id);

  assert.deepEqual(dockOf(b.id), DOCK_B, "the overwritten profile inherited another profile's dock");
  assert.deepEqual(dockOf(a.id), DOCK_A, "overwriting one profile disturbed the other");
});
