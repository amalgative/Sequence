import { test } from "node:test";
import assert from "node:assert/strict";
import { checkForUpdate } from "./checkForUpdate";
import { setShowUpdatePanel } from "./updatePanelSurface";
import { useUpdaterStore } from "../state/updaterStore";
import type { UpdaterHost, InstallSource } from "../updater/core/host";
import type { UpdateOutcome } from "../licensing/core/types";

/**
 * §5's *Check for updates*, DRIVEN — what the person who clicked it is told.
 *
 * ## ⛔⛔ THE TWO SURVIVORS THIS FILE EXISTS FOR (sweep 2026-09-17, 2 of 5)
 *
 * Both are one character, both change what a person is told, and neither could be seen by
 * anything in the suite — `updatePanelReachable.test.ts` pins that the panel is REACHABLE, and
 * `updaterWiring.test.ts` pins that a host is INJECTED. **Nothing asked what this function
 * returns.**
 *
 * ```
 * :33  source === "package"                → !==    the WRONG REMEDY, told confidently
 * :42  after.stage === "ready"             → !==    "an update is installing" when none exists
 * ```
 *
 * ⚠⚠ `:42` is the worse of the two. `found` is a three-way `||`, so inverting the last disjunct
 * makes it true for **every stage that is not `ready`** — `idle` included. A check that finds
 * nothing would open the panel and report `installing`, and the one stage where an update really
 * is waiting is the one it would call up-to-date.
 *
 * ⚠ `setHost` is the store's own documented test seam and `setShowUpdatePanel` is the shell's, so
 * this drives the REAL function through the real store rather than re-implementing its decisions.
 */

const HOST = (over: Partial<UpdaterHost> = {}): UpdaterHost => ({
  isSupported: () => true,
  check: async () => null,
  download: async () => {},
  installAndRestart: async () => {},
  ...over,
});

/** ⚠ Reset BETWEEN cases — the store is a module singleton and a left-over stage is a false pass. */
function withHost(host: UpdaterHost, run: () => Promise<void>): Promise<void> {
  useUpdaterStore.getState().reset();
  useUpdaterStore.getState().setHost(host);
  return run().finally(() => {
    useUpdaterStore.getState().reset();
    useUpdaterStore.getState().setHost(HOST({ isSupported: () => false }));
    setShowUpdatePanel(null);
  });
}

/** Count the times the panel was asked to open, which is the other half of every answer below. */
function countingPanel(): { opened: () => number } {
  let n = 0;
  setShowUpdatePanel(() => { n += 1; });
  return { opened: () => n };
}

test("⛔⛔ A PACKAGED BUILD IS SENT TO ITS PACKAGE MANAGER — and nothing else is", async () => {
  /*
   * ⚠⚠ Both directions, because one is not a test. `selfUpdates` is false for `package` AND for
   * `unknown`, so the mutant does not change WHETHER the check refuses — it swaps which of two
   * sentences each refusal gets. Asserting only the `package` case passes under `!==` as long as
   * some other source happens to be the one being tested.
   */
  const reasonFor = async (source: InstallSource): Promise<string | undefined> => {
    let out: UpdateOutcome | undefined;
    await withHost(HOST({ installSource: () => source }), async () => {
      out = await checkForUpdate();
    });
    assert.ok(out, "the check resolved");
    assert.equal(out.kind, "unavailable", `${source} must not be offered a self-update`);
    return out.kind === "unavailable" ? out.reason : undefined;
  };

  assert.match(
    (await reasonFor("package"))!,
    /package manager/i,
    "⛔ a .deb or .rpm was told the build cannot update itself — true, but the wrong remedy: the right one is `apt`/`dnf`",
  );
  assert.doesNotMatch(
    (await reasonFor("unknown"))!,
    /package manager/i,
    "⛔ a build of unknown provenance was sent to a package manager that may not own it",
  );
  assert.match((await reasonFor("unknown"))!, /cannot update itself/i, "and it says so plainly instead");
});

test("⛔⛔ NOTHING FOUND MEANS UP-TO-DATE AND NO PANEL — the stage is not `ready`, which is the point", async () => {
  /*
   * ⛔ THE CASE THAT KILLS `:42`. `check()` resolving null leaves the stage `idle`. Under the
   * mutant `idle !== "ready"` is TRUE, so a check that found nothing would return `installing`
   * and put a modal in front of somebody who asked a question and got an answer about nothing.
   */
  const panel = countingPanel();
  let out: UpdateOutcome | undefined;
  await withHost(HOST({ installSource: () => "appimage", check: async () => null }), async () => {
    out = await checkForUpdate();
  });
  assert.equal(out!.kind, "up-to-date", "⛔ reported an update where the host offered none");
  assert.equal(panel.opened(), 0, "⛔ and opened the panel over nothing");
});

test("⛔⛔ A REAL OFFER REPORTS `installing` AND OPENS THE PANEL — it does NOT install", async () => {
  const panel = countingPanel();
  let out: UpdateOutcome | undefined;
  let stage: string | undefined;
  await withHost(
    HOST({ installSource: () => "appimage", check: async () => ({ version: "0.9.9", notes: "n", bytes: null }) }),
    async () => {
      out = await checkForUpdate();
      // ⛔ READ INSIDE THE CALLBACK. `withHost` resets the store on the way out, so a stage
      // asserted after it has awaited is always `idle` — a check that can only ever pass.
      stage = useUpdaterStore.getState().stage;
    },
  );
  assert.equal(out!.kind, "installing", "an available release must be reported as found");
  assert.equal(panel.opened(), 1, "⛔ found and invisible is the defect updatePanelReachable.test.ts was written for");
  /*
   * ⚠ `updates.md` §5: nothing auto-installs. `installing` names a flow that has STARTED, and the
   * install itself is a later click — so the host must not have been asked to do it here.
   */
  assert.equal(stage, "available", "the check found it and stopped — it did not download or install");
});

test("⛔⛔ A FINISHED DOWNLOAD IS STILL A FOUND UPDATE — the disjunct the mutant inverted", async () => {
  /*
   * The in-flight guard in `runCheck` returns early on `ready`, deliberately: Draft's defect was
   * that Help ▸ Check for Updates… threw away a finished download. So the stage survives the
   * check, and `found` has to recognise it. ⛔ Under the mutant this is the ONE stage that reports
   * up-to-date — an update sitting downloaded on disk, announced as nothing to do.
   */
  const panel = countingPanel();
  let out: UpdateOutcome | undefined;
  let stage: string | undefined;
  await withHost(HOST({ installSource: () => "appimage" }), async () => {
    useUpdaterStore.setState({ stage: "ready", version: "0.9.9" });
    out = await checkForUpdate();
    stage = useUpdaterStore.getState().stage; // ⛔ inside — see the note in the case above
  });
  assert.equal(out!.kind, "installing", "⛔ a downloaded, ready update was reported as up-to-date");
  assert.equal(panel.opened(), 1, "and the panel showing it must open");
  assert.equal(stage, "ready", "⚠ the control: the check did not discard the finished download");
});

test("⚠ an unsupported build refuses before it asks anything at all", async () => {
  // ⚠ The control on every case above: they all rely on `isSupported` being true, so the false
  // branch must be shown to short-circuit — otherwise the web build offers what it cannot do.
  const panel = countingPanel();
  let asked = 0;
  let out: UpdateOutcome | undefined;
  await withHost(HOST({ isSupported: () => false, check: async () => { asked += 1; return null; } }), async () => {
    out = await checkForUpdate();
  });
  assert.equal(out!.kind, "unavailable");
  assert.equal(asked, 0, "it must not reach the network to say no");
  assert.equal(panel.opened(), 0);
});
