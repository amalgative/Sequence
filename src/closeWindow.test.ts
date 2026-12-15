import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasUnsavedWork } from "./store/sheetStore";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8");

/**
 * ⛔⛔ **THE WINDOW COULD NOT BE CLOSED AT ALL IN `0.5.2 B`, ON EVERY PLATFORM.**
 *
 * Reported on the first macOS build — the window's close button did nothing, and
 * closing an unsaved file did nothing either — and it was never macOS-specific. It is the permission
 * model, so the PUBLISHED Windows and Linux builds have it too.
 *
 * ## THE MECHANISM, WHICH NO SINGLE FILE SHOWED
 *
 * `@tauri-apps/api`'s `onCloseRequested` ends with:
 *
 *     await handler(evt);
 *     if (!evt.isPreventDefault()) await this.destroy();
 *
 * So a handler that RETURNS to let the window close does not let it close — it routes into
 * `destroy()`. And `destroy` was not granted: the capability listed `core:default`, whose nine
 * entries include `core:window:default` and **no `allow-destroy`**. The call was denied, **the
 * rejection was swallowed inside Tauri's own async listener**, and the window silently stayed open.
 *
 * ⚠⚠ **NOTHING WAS RED.** It typechecks, it is the documented API, and the failure is a swallowed
 * promise inside a dependency, reachable only in a desktop build. **A permitted-LOOKING call can be
 * denied at runtime with nothing said** — that is the transferable lesson, not the specific fix.
 *
 * ⚠ And the reason it shipped: every drive of that handler used a document WITH unsaved changes.
 * **The clean close — the common case — had never once been run.** Redline hit the identical defect
 * on 2026-08-28 and recorded the same cause.
 *
 * ## ⚠ WHAT THIS FILE CAN AND CANNOT DO
 *
 * It cannot drive a window: there is no desktop runtime in the suite. It pins the two conditions
 * that were each individually false, so neither can quietly revert. **A desktop build must still
 * close a CLEAN document before `0.5.3 B` ships** — a test that could have caught this would have
 * had to run the real shell, and that is the honest limit of this guard.
 */

test("⛔⛔ `destroy` IS GRANTED — `core:default` does NOT include it", () => {
  const cap = JSON.parse(read("src-tauri/capabilities/default.json"));
  assert.ok(
    cap.permissions.includes("core:window:allow-destroy"),
    "without this the window cannot be closed at all — core:default grants 28 read-only window " +
      "permissions and no destroy, and the denial is silent",
  );

  /*
   * ⚠ THE CONTROL, and it is what makes the assertion above mean something. If `core:default`ever
   * started including destroy, the explicit grant would look redundant and someone would remove it.
   * Measured from the generated ACL manifest rather than assumed.
   */
  /*
   * ⚠⚠ THE GENERATED ACL IS NOT IN GIT — `src-tauri/.gitignore` excludes `/gen/schemas`, so a fresh
   * clone or worktree has none until a Tauri build runs. The first version of this control read it
   * unconditionally and failed the moment the 0.6.0 sprint worktree was created: a test that needs
   * a build artefact fails for everyone who has not built, and says something about permissions
   * while doing it.
   * ▶ The GRANT above is asserted always — `capabilities/default.json` IS tracked. This second
   * check needs the generated file and says so when it cannot run, rather than passing quietly.
   * ⚠ Reported, not silent: "could not check" and "checked and fine" must never look the same.
   */
  let manifest: string | null = null;
  try {
    manifest = read("src-tauri/gen/schemas/acl-manifests.json");
  } catch {
    manifest = null;
  }
  if (manifest === null) {
    // eslint-disable-next-line no-console
    console.log("# skipped: src-tauri/gen/schemas is generated and absent — run a Tauri build to check core:default");
    return;
  }
  const core = JSON.parse(manifest).core;
  const bundled: string[] = core?.default_permission?.permissions ?? [];
  assert.ok(bundled.length > 0, "the core default permission set could not be read — this guard is measuring nothing");
  assert.ok(
    !bundled.some((p) => /destroy|allow-close/i.test(p)),
    `core:default now bundles a close permission (${bundled.join(", ")}) — re-read this file's note before deleting the explicit grant`,
  );
});

test("⛔⛔ THE GUARD IS RUST'S — no `onCloseRequested` is registered in the webview", () => {
  /*
   * ## WHY IT MOVED, AND WHY A SECOND GUARD WOULD BE WORSE THAN NONE
   *
   * Patching the JS handler works on macOS — measured on a Mac, the clean close exits the
   * process. It is UNPROVEN on Linux and Windows, where Draft measured the callback attaching,
   * reporting success, and **never being called**. `0.5.3 B` publishes exactly those two platforms.
   *
   * ⚠⚠ Keeping the JS registration as a belt-and-braces second guard is the tempting mistake: it
   * would put two answers behind one question, and on a platform where BOTH fire, whichever ran
   * first would decide — including "allow" racing "prevent".
   */
  const app = read("src/ui/App.tsx");
  const code = app.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /onCloseRequested/, "the webview must not register a close listener at all");

  const rs = read("src-tauri/src/lib.rs");
  assert.match(rs, /WindowEvent::CloseRequested/, "the runtime event is what decides");
  assert.match(rs, /api\.prevent_close\(\)/);
  assert.match(rs, /closeguard::set_unsaved/, "and the command the frontend feeds it with is registered");
  assert.ok(
    rs.indexOf("may_close_now()") > 0 && rs.indexOf("!closeguard::may_close_now()") > 0,
    "the decision must read the pushed state, not inspect a document",
  );
});

test("⛔⛔ RUST DEFAULTS TO LETTING THE WINDOW CLOSE", () => {
  /*
   * ⚠ A guard that refuses until told would turn a frontend that fails to start into an
   * application that cannot be quit — and the frontend is exactly the part that might not start.
   * The default is therefore "closeable", and the webview has to say otherwise.
   */
  /*
   * ⚠ Comments stripped — `//!` and `//` alike. The first version of the refusal below matched the
   * word "document" inside this module's OWN doc comment, which exists to say it inspects no
   * document. **Sixth time this session an assertion has read prose about the thing it guards.**
   */
  const g = read("src-tauri/src/closeguard.rs")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.match(g, /AtomicBool::new\(false\)/, "the default must be 'no unsaved work'");
  assert.match(g, /pub fn may_close_now\(\) -> bool \{\s*!UNSAVED\.load/, "and it answers from the pushed flag");
  // ⚠ Nothing in Rust may form its own opinion about the document — that is a second answer.
  assert.doesNotMatch(g, /read_to_string|File::open|sheet|document/i, "Rust must not inspect a document");
});

test("⛔⛔ THE FRONTEND PUSHES `dirty` ON EVERY CHANGE, AND ON MOUNT", () => {
  /*
   * ⚠ `getState()` first, THEN subscribe. The effect runs after the store may already be dirty — a
   * restored session, a file opened before this mounted — and a subscription alone only ever sees
   * the NEXT change. Without the initial push, the very first close after an opened-and-edited file
   * would be allowed.
   */
  const app = read("src/ui/App.tsx");
  const code = app.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  /*
   * ⚠ §15.4 (0.6.6): the question is "unsaved work OR changes not yet sent to the room", one
   * predicate, so both subscriptions push the same answer and neither can clear the other's reason.
   */
  assert.match(
    code,
    /const mustAsk = \(\) => hasUnsavedWork\(useSheetStore\.getState\(\)\) \|\| closeShouldMentionUnsent\(useCollabStore\.getState\(\)\);/,
    "the one predicate both stores push",
  );
  assert.match(code, /void setUnsaved\(mustAsk\(\)\)/, "the state at mount is pushed");
  assert.match(code, /useSheetStore\.subscribe\(\(st, prev\) =>/, "and every later change");
  assert.match(code, /useCollabStore\.subscribe\(\(c, p\) =>/, "and every change to what is waiting for the room");
  assert.ok(
    code.indexOf("void setUnsaved(mustAsk())") < code.indexOf("useSheetStore.subscribe"),
    "the initial push must come before the subscription, or the first dirty state is missed",
  );
  /*
   * ⚠⚠ Through `hasUnsavedWork`, NOT `.dirty`. `dirty` cannot see a cell being typed into, so a
   * subscription on it alone lets the window close over an open editor — see the test below.
   */
  assert.ok(!/setUnsaved\((st|prev)?\.?dirty\)/.test(code), "the raw `dirty` flag must not be what is pushed");

  // ⚠ The wrapper must be a no-op in a browser build rather than throwing: there is no shell there.
  const ipc = read("src/ipc/commands.ts");
  assert.match(ipc, /export async function setUnsaved[\s\S]{0,200}if \(!hasTauri\(\)\) return;/);
});

test("⛔⛔ THE PROMPT OFFERS THREE ANSWERS — Save, Don't save, Cancel", () => {
  /*
   * ## THE TWO-WAY QUESTION WAS THE DEFECT
   *
   * It was `ask("Close without saving?")` — yes or no. Decided 2026-09-15: answering yes
   * brings up the save dialog. A two-way prompt offers **no way to keep the work**: the
   * person who wants to save must cancel, find Save themselves and close again; the one who
   * misreads it loses their schedule. Tauri's `ask()` cannot express three answers, which is why
   * this is the app's own dialog — and it is also the only one a test can drive.
   */
  const dlg = read("src/ui/UnsavedCloseDialog.tsx");
  assert.match(dlg, />\s*Cancel\s*</);
  assert.match(dlg, /Don&apos;t save/);
  assert.match(dlg, />\s*\{busy \? "Saving…" : "Save"\}\s*</);

  // ⚠ The app's own dialog, not the platform's — three answers cannot come from `ask()`.
  const app = read("src/ui/App.tsx");
  const code = app.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /plugin-dialog/, "the close prompt must not go back to ask()");
  assert.match(code, /<UnsavedCloseDialog/);
});

test("⛔⛔ 'SAVED' IS THE `dirty` FLAG, NEVER THE RETURN OF `save()`", () => {
  /*
   * ⚠⚠ `save()` resolves whether or not anything was written. A CANCELLED Save-As is not an error
   * and deliberately leaves `dirty` true — `sheetStore`'s own words: *"telling someone their work
   * is saved when they cancelled is the worst possible lie for a file to tell."*
   *
   * So trusting the call to have worked closes the window on a cancelled save. Asking the store
   * afterwards covers three endings at once — saved, cancelled, failed — without this file having
   * to tell them apart.
   */
  const dlg = read("src/ui/UnsavedCloseDialog.tsx");
  assert.match(dlg, /await useSheetStore\.getState\(\)\.save\(\)/);
  assert.match(dlg, /const \{ dirty, ioError \} = useSheetStore\.getState\(\)/, "the store is asked afterwards");
  assert.match(dlg, /if \(!dirty\) \{\s*onDiscard\(\);/, "and only a clean sheet closes");

  // ⚠ A failed write has an error worth showing; a cancelled Save-As has none, and that person
  // pressed Cancel a moment ago.
  assert.match(dlg, /setError\(ioError\)/);
});

test("⛔⛔ THE DESTRUCTIVE BUTTON RECEDES, AND ESCAPE MEANS CANCEL", () => {
  /*
   * ⚠⚠ `tool`, never `btn`. This is the one button in the product that throws work away, and the
   * update panel's note records what happens when the two look alike: a footer that reads as two
   * equal choices when one of them is destructive.
   * ⚠ Focus lands on Save, so whoever presses Enter keeps their work.
   * ⚠ Escape means CANCEL — a dialog about losing work must never read the dismiss key as consent
   * to lose it. Capture phase, because a bubble listener never sees a real Escape here.
   */
  const dlg = read("src/ui/UnsavedCloseDialog.tsx");
  const dontSave = dlg.slice(dlg.indexOf("onClick={onDiscard}") - 200, dlg.indexOf("onClick={onDiscard}"));
  assert.match(dontSave, /className="tool"/, "Don't save must not wear the accent class");
  assert.match(dlg, /ref=\{saveRef\} className="btn"/, "Save is the affirming one");
  assert.match(dlg, /saveRef\.current\?\.focus\(\)/, "focus starts on Save");
  assert.match(dlg, /e\.key === "Escape" && !busy\) onStay\(\)/, "Escape cancels");
  assert.match(dlg, /addEventListener\("keydown", onKey, true\)/, "in the capture phase");
});

test("⛔⛔ RUST HAS ALREADY PREVENTED THE CLOSE — the dialog is the only way out", () => {
  /*
   * ⚠ The event only OPENS this. The window is already staying open because `closeguard.rs` called
   * `prevent_close()`, so every path that ends in a closed window runs through a button somebody
   * pressed. And the flag is cleared BEFORE `destroy()`: destroy raises another CloseRequested on
   * some platforms, and a guard still holding `unsaved` would prevent the close just approved.
   */
  const app = read("src/ui/App.tsx");
  const code = app.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(code, /listen\("close-requested", \(\) => \{/);
  assert.match(code, /setExitAsk\(\{/, "the event opens the one exit question");
  assert.ok(
    code.indexOf("await setUnsaved(false)") < code.indexOf("getCurrentWindow().destroy()"),
    "the flag must be cleared before destroy",
  );
});

test("⛔⛔ THE UPDATE RESTART ASKS THE SAME QUESTION AS THE CLOSE BUTTON", () => {
  /*
   * ## THE INCONSISTENCY THIS CLOSES, WHICH I CREATED AN HOUR EARLIER
   *
   * `prepareToRestart` was a two-way `ask("Install the update and close without saving?")`. That was
   * merely equal to the close button while the close button was also two-way. The moment closing
   * gained Save / Don't save / Cancel, **the updater became the one door in the product that cannot
   * keep your work** — and `UpdatePanel`'s own note has always required the restart to be *"exactly
   * as careful as quitting"*.
   *
   * ▶ One pending decision, held as a resolver, and whoever asked gets the answer. A second dialog
   * would be a second set of words for one question, and they would drift.
   */
  const app = read("src/ui/App.tsx");
  const code = app.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  assert.doesNotMatch(code, /plugin-dialog/, "no two-way platform prompt remains on any exit path");
  assert.match(code, /return await new Promise<boolean>\(\(resolve\) => setExitAsk\(\{ resolve \}\)\)/);

  // ⚠ Exactly ONE renderer of the dialog, or the two paths could show different words.
  assert.equal((code.match(/<UnsavedCloseDialog/g) ?? []).length, 1, "one dialog, two askers");

  // ⚠ And a clean sheet still needs no question at all — the restart proceeds without one.
  assert.match(code, /if \(!useSheetStore\.getState\(\)\.dirty\) return true;/);
});

test("⛔⛔ AN OPEN CELL EDITOR COUNTS AS UNSAVED WORK — `dirty` CANNOT SEE IT", () => {
  /*
   * `dirty` is set by `commit()`. Typing into a cell commits nothing — the draft is local state in
   * `Grid` — so a sheet with a half-typed cell and no other change reads CLEAN, and the close guard
   * reads exactly that flag. Every keystroke since the editor opened went out with the window.
   *
   * ⚠ This is the behaviour, not the wiring: the selector is called with the four combinations.
   */
  assert.equal(hasUnsavedWork({ dirty: false, pendingEdit: false }), false, "nothing to lose");
  assert.equal(hasUnsavedWork({ dirty: true, pendingEdit: false }), true, "committed changes");
  assert.equal(hasUnsavedWork({ dirty: false, pendingEdit: true }), true, "⛔ a draft alone must ask");
  assert.equal(hasUnsavedWork({ dirty: true, pendingEdit: true }), true, "both");
});

test("⛔⛔ THE DRAFT IS COMPARED WITH THE SEED, so opening a cell and changing nothing asks nothing", () => {
  /*
   * ⚠⚠ `editing` alone would raise the dialog for anybody who opened a cell, looked, and closed —
   * a false alarm on a clean sheet, which teaches people to dismiss the one that matters. The
   * comparison is against `editSeed`, the very text the editor opened with, so a value that formats
   * differently from how it is stored does not read as an edit.
   */
  const grid = read("src/render/grid/Grid.tsx");
  const code = grid.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(code, /setPendingEdit\(/, "the grid publishes it");
  assert.match(
    code,
    /const pending = editing && !!row && !!col && draft !== editSeed\(row, col\);/,
    "the draft is compared with the seed, not merely `editing`",
  );

  // ⚠ And the same helper the editor itself opens with, so the two cannot disagree.
  assert.match(code, /setDraft\(seed \?\? editSeed\(row, col\)\)/, "`editSeed` is what the editor opens with");
});

test("⛔⛔ THE DIALOG SAYS A SAVE WILL NOT INCLUDE THE OPEN EDITOR", () => {
  /*
   * The guard now stops the close, but `save()` still writes only the DOCUMENT — pressing Save keeps
   * the sheet and drops the half-typed cell. Committing the draft on somebody's behalf writes a value
   * they never confirmed; discarding it silently is the loss this guard exists to stop. So it says so,
   * and names the one action that keeps the text.
   */
  const dlg = read("src/ui/UnsavedCloseDialog.tsx");
  const code = dlg.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  assert.match(code, /pendingEdit && \(/, "the notice is conditional on there being one");
  assert.match(code, /Saving will not include it/, "it says a save will not include the draft");
  assert.match(code, /Cancel, then Enter/, "and names the way to keep it");

  /*
   * ⚠ A sheet that is CLEAN apart from an open editor must not be told it "has changes you have not
   * saved" — it has none. The dialog is open for a real reason either way and the reason has to be
   * the true one.
   */
  assert.match(code, /dirty\s*\?/, "the headline branches on `dirty`, not on being open");
});
