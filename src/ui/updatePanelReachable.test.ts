import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setShowUpdatePanel, showUpdatePanel } from "./updatePanelSurface";
import { startScreenUpdateLabel } from "./startScreenUpdateOffer";
import { IDLE, indicatorLabel, type UpdateStage } from "../updater/core/policy";
import { DEFAULT_UPDATER_TEXT } from "../updater/defaultText";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), "utf8");

/**
 * §5's update panel — DOES A FOUND UPDATE HAVE ANYWHERE TO APPEAR?
 *
 * ## ⛔⛔ THE DEFECT THIS FILE EXISTS FOR, WHICH NOTHING ELSE COULD SEE
 *
 * Before 2026-09-14 the updater was wired end to end and was, from where a tester sits,
 * indistinguishable from not existing. The store learned a release was available. The interval
 * check kept finding it. `checkForUpdate` returned `{kind: "installing"}`. `UpdateStatusView.tsx`
 * was vendored, tested, and imported by NOTHING. The window looked exactly as it had a second
 * earlier, and every test was green — because each part was correct in isolation and no test
 * asked whether the parts were joined.
 *
 * ⚠⚠ **That is the shape of bug a per-module suite cannot have an opinion about.** So what is
 * pinned here is REACHABILITY: a route from "an update exists" to "a person can see it".
 */

test("⛔⛔ THE VENDORED STATUS VIEW IS RENDERED BY SOMETHING THAT THE SHELL RENDERS", () => {
  /*
   * The chain, each link asserted rather than assumed:
   *   App  ->  UpdatePanel  ->  UpdateStatusBody/Footer (vendored)
   * Break any one and the updater goes back to being invisible while staying green.
   */
  const panel = read("UpdatePanel.tsx");
  assert.match(panel, /from "\.\.\/updater\/ui\/UpdateStatusView"/, "the panel uses the VENDORED view, not a second implementation");
  assert.match(panel, /<UpdateStatusBody \{\.\.\.status\} \/>/);
  assert.match(panel, /<UpdateStatusFooter \{\.\.\.status\}/);

  const app = read("App.tsx");
  assert.match(
    app,
    /(?:import \{ UpdatePanel \} from "\.\/UpdatePanel"|import\("\.\/UpdatePanel"\))/,
    "App must import UpdatePanel (statically or lazily)",
  );
  assert.match(
    app,
    /updatePanelOpen && \(\s*(?:<Suspense[^>]*>\s*)?<UpdatePanel/,
    "App must actually render it, not merely import it",
  );
  assert.match(app, /prepareToRestart=\{prepareToRestart\}/);
});

test("⛔⛔ THE RESTART GOES THROUGH THE SAME UNSAVED-CHANGES QUESTION AS QUITTING", () => {
  /*
   * Installing an update EXITS THE APPLICATION. A lighter check here than the one the close
   * handler runs would make "Install and restart" the one button in the product that can discard
   * a schedule without asking — reached, by definition, by somebody who was not thinking about
   * their unsaved work at that moment.
   *
   * ⚠ And the browser answer is `false`, not `true`. A web build cannot install anything, so
   * "is it safe to exit" has no true answer there; returning false keeps the panel open rather
   * than navigating away from an unsaved schedule.
   */
  const app = read("App.tsx");
  const fn = app.slice(app.indexOf("const prepareToRestart"), app.indexOf("const prepareToRestart") + 900);
  assert.match(fn, /getState\(\)\.dirty/, "it asks the sheet store, the same source the close guard uses");
  assert.match(fn, /if \(!hasTauri\(\)\) return false/, "a browser build cannot install, so it refuses rather than assuming");
  /*
   * ⚠⚠ UPDATED 2026-09-16. This asserted `ask(` — Tauri's two-way prompt — which was right while
   * the close button was also two-way. Closing now offers Save / Don't save / Cancel, so an `ask()`
   * here would make the updater **the one door in the product that cannot keep your work**, against
   * this very file's requirement that the restart be as careful as quitting.
   * ▶ Both paths now raise the SAME dialog through one pending resolver.
   */
  assert.match(fn, /new Promise<boolean>\(\(resolve\) => setExitAsk\(\{ resolve \}\)\)/, "the shared dialog, not a second prompt");
  assert.doesNotMatch(fn, /ask\(/, "and never the two-way platform prompt again");

  const panel = read("UpdatePanel.tsx");
  assert.match(panel, /prepareToRestart\(\)\s*\.then\(\(ok\) => \(ok \? host\.installAndRestart\(\) : undefined\)\)/, "and a refusal must NOT install");
});

test("⛔⛔ THE PANEL IS OPENED BY A PERSON — THE SILENT CHECK MUST NOT PUT A MODAL ON SCREEN", () => {
  /*
   * `updates.md` §5: nothing happens without consent. The tempting implementation is to derive
   * the panel's visibility from `stage !== "idle"` — one line, no seam, and it means the 4-hourly
   * background check throws a dialog in front of somebody mid-edit the moment a release is
   * published. The stage drives the INDICATOR; a person drives the panel.
   */
  const app = read("App.tsx");
  assert.match(app, /useState\(false\)/, "the panel's visibility is component state");
  assert.doesNotMatch(app, /stage !== "idle"/, "visibility must not be derived from the updater stage");
  assert.match(app, /setShowUpdatePanel\(\(\) => setUpdatePanelOpen\(true\)\)/, "the shell publishes the opener");
  assert.match(app, /return \(\) => setShowUpdatePanel\(null\)/, "and withdraws it on unmount, so a stale closure cannot open a dead component");

  // ⚠ The explicit check opens it; that is a person asking, and it is the ONLY caller here.
  const check = read("checkForUpdate.ts");
  assert.match(check, /if \(found\) showUpdatePanel\(\)/);
});

test("⛔ the status-bar indicator is the other route, and it says nothing when there is nothing to say", () => {
  /*
   * ⚠ A permanent "no updates" badge is noise in a bar whose job is document state, and `error`
   * is silent too: a feed that cannot be reached is not something the person can act on from
   * here, and Settings ▸ Updates reports it to somebody who went looking.
   */
  const bar = read("StatusBar.tsx");
  assert.match(bar, /<UpdateIndicator \/>/, "rendered, not merely defined");
  assert.match(
    bar,
    /if \(stage !== "available" && stage !== "downloading" && stage !== "ready"\) return null/,
    "idle, checking, up-to-date and error all render nothing",
  );
  assert.match(bar, /onClick=\{\(\) => showUpdatePanel\(\)\}/);
  assert.match(bar, /<button/, "an action, so it must be reachable by keyboard like any other control");
});

test("⛔ the opener seam is a no-op before the shell mounts, and forgets on unmount", () => {
  /*
   * A test that renders a component without the shell, or a check that runs before `App` has
   * mounted, must not fail for want of a dialog — and after unmount the opener must be GONE, or
   * a later call would drive a component that no longer exists.
   */
  setShowUpdatePanel(null);
  assert.doesNotThrow(() => showUpdatePanel(), "unset is silence, not a throw");

  let opened = 0;
  setShowUpdatePanel(() => {
    opened += 1;
  });
  showUpdatePanel();
  showUpdatePanel();
  assert.equal(opened, 2);

  setShowUpdatePanel(null);
  showUpdatePanel();
  assert.equal(opened, 2, "withdrawn means withdrawn");
});

test("⛔⛔ the neutral and affirming buttons are DIFFERENT classes, which a contract check cannot see", () => {
  /*
   * The view's own docblock records this: an earlier fix made only the AFFIRMING class
   * host-supplied and left the dismissing button a literal `btn`. That is right in Draft, where
   * `.btn` is neutral. In Sequence `.btn` IS the accent fill — so "Later" rendered exactly as
   * emphatic as the button that installs software and restarts the application. Sequence's own
   * session found it, and satisfying a "these classes must exist" contract in full did not.
   *
   * ⚠ What matters is the RELATIONSHIP, so that is what is asserted: two classes, not one.
   */
  const panel = read("UpdatePanel.tsx");
  const affirming = /affirmingButtonClass: "([^"]+)"/.exec(panel)?.[1];
  const neutral = /neutralButtonClass: "([^"]+)"/.exec(panel)?.[1];
  assert.ok(affirming && neutral, "both classes are supplied by the host, never defaulted inside the module");
  assert.notEqual(affirming, neutral, "the dismissing action must recede; equal classes read as two equal choices");
  assert.equal(affirming, "btn", "Sequence's accent fill");
  assert.equal(neutral, "tool");
});

test("⛔ 'Later' closes the panel and LEAVES the indicator — dismissing is not refusing", () => {
  /*
   * Driven in a browser on 2026-09-14 and worth writing down, because it looks like a bug:
   * clicking Later closes the dialog and the status-bar badge stays. That is the design. The
   * store's `dismiss()` is INTENTIONALLY EMPTY — "later" means "not now", not "never", and an
   * update that has already been DOWNLOADED and is sitting on disk ready to install is the last
   * thing that should become invisible because a dialog was closed.
   *
   * ⚠ The indicator is what makes that safe: the offer stays available, without a modal, until
   * the person chooses. Take the indicator away and `dismiss()` being a no-op WOULD be a bug —
   * there would be no route back to a found update. The two are one design.
   */
  const store = read("../state/updaterStore.ts");
  assert.match(store, /dismiss\(\) \{\s*\/\* intentionally empty \*\/\s*\}/, "dismiss must stay a no-op, or Later starts hiding ready updates");

  const panel = read("UpdatePanel.tsx");
  assert.match(panel, /const later = \(\) => \{\s*dismiss\(\);\s*onClose\(\);\s*\}/);

  // ⚠ And the route back. If this indicator were ever made conditional on "not dismissed", the
  // comment above stops being true and a downloaded update becomes unreachable.
  const bar = read("StatusBar.tsx");
  assert.doesNotMatch(bar, /dismissed/, "the indicator must not take a dismissal into account");
});

test("⛔⛔ SETTINGS ▸ UPDATES READS THE LIVE STORE — it was asserting the opposite of the product", () => {
  /*
   * ## TWO SURFACES OF ONE PRODUCT, DISAGREEING
   *
   * `UpdatesSettings.tsx` passed `state={IDLE}` and `isSupported={false}` as literals, with a note
   * reading *"Sequence runs no update check — there is no feed to check against"*. Both were true
   * when written. Then the updater was wired and 0.5.2 B published signed manifests to
   * dl.amalgative.com — and this panel went on telling a tester **"this build cannot update
   * itself"** while the status-bar indicator and Help ▸ Check for Updates could find, download and
   * install one.
   *
   * ⚠⚠ Nothing in this repo was looking. It surfaced because Redline asked whether the PRIVACY
   * PAGE's claim about Sequence was still true. A justification outliving the thing it justified —
   * the same failure this session hit four times over in the version-naming rule.
   *
   * ⚠ `isSupported` is the load-bearing half. A hardcoded `false` is the safe-LOOKING answer and
   * it is not the honest one: right in a browser build, wrong in every signed desktop build, which
   * is the only place the question matters.
   */
  const src = read("UpdatesSettings.tsx");
  /*
   * ⚠ Comments stripped before the refusals below. The docblock QUOTES the old literals in order
   * to record what they used to claim, and a naive scan cannot tell a quotation from the code —
   * it went red on the note explaining the fix. Third time this session a guard tripped on prose
   * written about the very thing it guards.
   */
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(src, /import \{ useUpdaterStore \} from "\.\.\/state\/updaterStore"/);
  assert.match(src, /isSupported=\{supported\}/, "the host answers this, not a literal");
  assert.doesNotMatch(code, /isSupported=\{false\}/, "the hardcoded claim that this build cannot update itself");
  assert.doesNotMatch(code, /state=\{IDLE\}/, "the hardcoded idle state");
  assert.match(src, /state=\{updater\}/);

  // ⚠ Subscribed, not read once: an explicit check moves the store while this panel is open, and a
  // snapshot would leave Settings describing the moment it mounted.
  for (const field of ["stage", "version", "lastCheckedMs", "error"]) {
    assert.match(src, new RegExp(`useUpdaterStore\\(\\(s\\) => s\\.${field}\\)`), `${field} must come from the store`);
  }

  /*
   * ⚠⚠ AND THE PROSE STATES THE CURRENT TRUTH, not just the code. The old sentence was the part
   * that made the contradiction invisible: it explained why the literal was right, and went on
   * explaining it after it stopped being. It is still quoted in the file — deliberately, as the
   * record of what was claimed — so the check is that the LIVE claim is present and correct,
   * rather than that a phrase never appears. A file that may quote its own history cannot be
   * guarded by grepping for the history.
   */
  // ⚠ Updated 2026-10-01: the live claim was "Sequence runs no automatic update check", true until
  // `ui/silentUpdateCheck.ts` landed that day. The claim now names the check and its switch.
  assert.match(src, /`ui\/silentUpdateCheck\.ts`/, "the file must state what is true now — the silent check exists");
  assert.match(src, /`updates\.autoCheck` \(on by default\)/, "and the switch that governs it");
  assert.match(src, /Help ▸ Check for Updates… was the only\s+\* caller of `runCheck`/, "and record what the one route used to be, so the next reader can check it");
});

test("⛔⛔ THE START SCREEN'S UPDATE BUTTON — decided 2026-10-01: a BLUE button beside New / Open", () => {
  /*
   * The status-bar offer was small and grey; with no document open the start screen is the whole
   * window, so the offer goes there as a button of the same weight as New / Open. ⚠ Rendered,
   * accent-filled (`.btn`), and opening the SAME panel — never installing by itself.
   */
  const start = read("StartScreen.tsx");
  assert.match(start, /useUpdaterStore\(\(s\) => startScreenUpdateLabel\(s\)\)/, "it reads THE updater store — no second poll");
  assert.match(start, /\{updateLabel !== null && \(/, "absent when there is nothing to offer");
  assert.match(start, /<button type="button" className="btn" data-update-offer onClick=\{\(\) => showUpdatePanel\(\)\}>/);
  assert.ok(
    start.indexOf("data-update-offer") > start.indexOf('run("file.openDemo")') &&
      start.indexOf("data-update-offer") < start.indexOf('{t("start.recent")}</span>'),
    "in the row of primary buttons, not somewhere below the recent list",
  );
  assert.doesNotMatch(start, /startDownload|installAndRestart/, "the start screen never downloads or installs by itself — the panel asks");
});

test("⚠ the start-screen label follows the status-bar indicator's stages exactly", () => {
  // Shown for exactly the stages the indicator shows for; silent for the rest.
  const at = (stage: UpdateStage, version: string | null, bytesDone = 0, bytesTotal: number | null = null) =>
    startScreenUpdateLabel({ stage, version, bytesDone, bytesTotal });
  assert.equal(at("available", "0.6.4"), "Update to 0.6.4");
  assert.equal(at("available", null), "Update available");
  assert.equal(at("ready", "0.6.4"), "Restart to update");
  for (const s of ["idle", "checking", "error"] as const) assert.equal(at(s, "0.6.4"), null, s);
  // ⛔ Decided 2026-10-01: version AND percent done, on all three apps.
  assert.equal(at("downloading", "0.6.4", 40, 100), "Downloading 0.6.4… 40%");
  assert.equal(at("downloading", null, 40, 100), "Downloading update… 40%");
  assert.equal(at("downloading", "0.6.4", 0, null), "Downloading 0.6.4…", "no total: no percent");
  assert.equal(at("downloading", "0.6.4", 5, 0), "Downloading 0.6.4…", "a zero total is never NaN%");
  assert.equal(at("downloading", "0.6.4", 120, 100), "Downloading 0.6.4… 100%", "capped");
});

test("⚠ the button's percent is the status bar's percent — same rounding, every step", () => {
  for (const [done, total] of [[0, 3], [1, 3], [2, 3], [1, 200], [199, 200], [3, 3], [5, 1000]] as const) {
    const state = { ...IDLE, stage: "downloading" as const, version: "0.6.4", bytesDone: done, bytesTotal: total };
    const bar = indicatorLabel(state, DEFAULT_UPDATER_TEXT)!.match(/(\d+)%/)?.[1];
    const button = startScreenUpdateLabel(state)!.match(/(\d+)%/)?.[1];
    assert.ok(bar !== undefined, `the bar shows a percent at ${done}/${total}`);
    assert.equal(button, bar, `${done}/${total}`);
  }
});
