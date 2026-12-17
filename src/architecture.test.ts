/**
 * `plan.md` §5's dependency rule — **enforced, at last.**
 *
 * ⚠⚠ **plan.md said "Enforced by lint, not by good intentions" and there was no
 * lint** — no script, no config, no test. Nothing had ever checked it, and the
 * sentence claiming otherwise is exactly the assurance that stops anyone
 * looking. Found 2026-08-22 by chasing an exclusivity claim in `collabStore.ts`.
 *
 * ⚠ **The rule here DOCUMENTS what the code does, then freezes it** (ruled by
 * the user). Reconciling 27 runtime crossings by moving code is a separate
 * decision; what this stops is a NEW crossing appearing without one.
 *
 * ⚠⚠ **Value imports only.** `import type` is erased at compile and creates no
 * runtime dependency — counting them turned 27 into 46 on the first pass, and
 * the difference is not a detail: a type crossing a boundary costs nothing at
 * run time and may be exactly how two layers agree on a shape.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

// ⚠ `fileURLToPath`, never `.pathname`: this repo's own path contains a SPACE.
const SRC = dirname(fileURLToPath(import.meta.url));

/**
 * What each directory may import at RUNTIME.
 *
 * ⚠ Measured, not aspired to. `plan.md`'s original named six of the seventeen
 * directories in `src/`, which is why it could never be applied mechanically —
 * `store`, `state`, `conductor`, `io`, `keys`, `ipc`, `theme`, `licensing`,
 * `platform` and `generated` appeared nowhere in it.
 */
/**
 * ⚠⚠ **`state` no longer reaches into `ui` at all** — 2026-08-22, when
 * `menus.ts` and `viewSurfaces.ts` moved to `model/`. They were React-free DATA
 * filed under `ui/`, so that crossing was a MISFILING rather than a dependency.
 * Tightened here deliberately: moving code and leaving the rule loose records
 * nothing.
 *
 * ⚠⚠ **`platform → ui` and `render → ui` are GONE — 2026-08-24, when
 * `src/ui/common/` became `src/common/`.** The library moved WHOLE, which is
 * the difference that made it work: an earlier session moved
 * `fileDialogRequest.ts` alone to `platform/` and two tests refused it —
 * `chooserDrift.test.ts` requires it BYTE-IDENTICAL to Editor's, and
 * `portable.test.ts` requires the folder never to import this application.
 * **The file was never misfiled; the whole FOLDER was.** `common/` is a
 * portable vendored component library that had no business under `ui/`, and
 * every layer may now depend on it because depending on a library is the right
 * direction.
 *
 * ⚠⚠ **That move closed TWO cycles, and both handoff documents promised THREE.**
 * `conductor → ui` was NOT this library: it was `isPanelEnabled`, `PANELS` and
 * `VISIBLE_PANELS` from `ui/panels/panels.ts`. ⚠ **The paragraph this one
 * replaces already said that correctly, and so did `plan.md` §5** — the count
 * in the documents was never split against the imports.
 *
 * ✅ **`panels/` — the panel REGISTRY, moved out of `ui/` later the same day**,
 * which closed `conductor↔ui` too and leaves `state↔store` as the only cycle in
 * the graph. React-free data importing only `version` and `licensing/core/stage`
 * — the shape `menus.ts` and `viewSurfaces.ts` had when they left `ui/`. ⚠ It
 * could not follow them into `model/`, which depends on nothing; the documents
 * read that as having NO home and left it. **A ruled-out home is not no home.**
 */
/**
 * ⚠ **`render → specRef` and `ui → specRef` were ADDED on 2026-08-30, and a
 * widening deserves its reasoning written where the rule is.**
 *
 * `specRef.ts` gates spec clause references on `VERSION.channel`, and `Grid`
 * and `BoardView` carry seven of them in user-facing tooltips. **The guard
 * caught the first attempt and was right to**: the module started in `ui/`, and
 * `render → ui` was removed on 2026-08-24 for good reasons that have not
 * changed.
 *
 * ⚠⚠ **The INTERSECTION of what `render` and `ui` may import cannot reach
 * `version`** — `common`, `keys`, `model` and `theme` all import nothing — so
 * there was no existing home, and something had to move. It sits beside
 * `version.ts` as its own top-level leaf: **React-free, importing only
 * `version`, and therefore incapable of being in a cycle**, which is what this
 * rule exists to prevent. The React half stays in `ui/specRef.tsx`, where only
 * `ui` reaches it.
 *
 * ⚠ The rejected alternative was threading a presentational boolean through
 * `Grid`'s props, which buys nothing and puts build-channel logic into a
 * component signature.
 *
 * ⛔ **This is not a licence to add more.** A second widening is a sign the
 * layering has stopped describing the product, and the question to ask then is
 * about the layering, not about the entry.
 */
const ALLOWED: Record<string, readonly string[]> = {
  generated: [],
  common: [],                                  // ⚠⚠ the vendored library — `portable.test.ts` proves it imports NOTHING
  ipc: [],
  keys: [],
  theme: [],
  model: [],                                   // ⚠⚠ and NOTHING is exempt — see below
  i18n: ["model"],                             // ⚠ locale runtime store & lazy message bundles
  engine: ["model"],
  sync: ["model"],
  licensing: ["ipc", "version"],
  /**
   * ⚠ The VENDORED updater module — `amalgative-support/updater`, landed
   * 2026-08-30. **Empty, and measured rather than assumed**: every import inside
   * `src/updater/` is either relative within the module or `react`. It reaches
   * nothing of ours, which is what makes it portable, and `common: []` above
   * records the same property for the same reason.
   *
   * ⛔ **If this list ever needs an entry, that is a finding, not a fix** — a
   * vendored module reaching into its host's layers is the fork rotting in
   * place, and the answer is upstream.
   */
  updater: [],
  panels: ["licensing", "version"],            // ⚠ the panel REGISTRY — React-free data, see below
  io: ["model", "store"],                      // ⚠ `engine` REMOVED 2026-08-23 — type-only now
  platform: ["common", "io", "ipc"],           // ⚠ `ui` REMOVED 2026-08-24 — `ui/common/` moved to `common/`
  store: ["engine", "ipc", "model", "platform", "state"],
  output: ["engine", "ipc", "model", "theme"],   // ⚠ `render` REMOVED 2026-08-23 — see the cycle note
  // ⚠ `updater` ADDED 2026-09-14 — `state/updaterStore.ts` holds the VENDORED module's
  // `UpdateState` and calls its pure `shouldCheck`. ⚠ It does NOT import the host: that lives
  // in `ui/`, and `state → ui` would be a cycle. The host is injected at startup instead.
  state: ["engine", "i18n", "ipc", "keys", "model", "output", "sync", "updater"],   // ⚠ `store` REMOVED 2026-08-24 — the last cycle
  // ⚠ `ui` REMOVED 2026-08-24. ⚠ `specRef` ADDED 2026-08-30 — see below.
  render: ["common", "conductor", "engine", "i18n", "keys", "model", "output", "specRef", "state", "store", "sync", "theme"],
  conductor: ["engine", "io", "ipc", "keys", "licensing", "model", "output", "panels", "state", "store", "sync"],  // ⚠ `render` REMOVED 2026-08-23, `ui` 2026-08-24
  // ⚠ `updater` ADDED 2026-08-30 — `ui/UpdatesSettings.tsx` is the seam that
  // renders §18.2.1's Updates section, exactly as `ui` already reaches
  // `licensing` for the Licence one.
  ui: ["common", "conductor", "engine", "i18n", "ipc", "keys", "licensing", "model", "output", "panels", "platform", "render", "specRef", "state", "store", "theme", "updater", "version"],
};

/**
 * ⚠⚠ **`model` must depend on NOTHING, and these eight imports invert that.**
 * Called out rather than blessed (ruled by the user): `model` is the foundation
 * every other layer rests on, and a model that reaches up into `engine` is the
 * one crossing that makes the whole ordering meaningless.
 *
 * ⚠ **This list may SHRINK and must never GROW**, and both directions are
 * checked below. A stale exemption covering nothing is a hole nobody is
 * watching — the same reasoning that found nine dead exemptions across two
 * repos on 2026-08-19.
 */
/**
 * ⚠⚠ **EMPTY SINCE 2026-08-23 — `model` depends on NOTHING, as `plan.md` §5
 * always said it did.** It held SEVEN files that morning and was emptied in four
 * steps, and **not one departure was noticed by a human**: the stale-entry half
 * of this guard named every single one, because an exemption list is never
 * checked in the shrinking direction unless something checks it.
 *
 * ⚠⚠ **How seven became zero: split the crossings by WHAT IS IMPORTED, never
 * count files.** The count said "seven violations of the sharpest rule in the
 * codebase". The split said:
 *
 *   · FOUR imported a module with no dependencies of its own —
 *     `engine/schedule/duration.ts` and `engine/calendar/dates.ts`. The MODULE
 *     was misfiled; both are vocabulary and both are in `model/` now.
 *   · TWO imported a vocabulary CONSTANT — `EAC_FORMULAS`, `DURATION_TYPES`,
 *     `ACCRUALS`, closed lists of literal strings. The CONSTANT was misfiled.
 *   · ONE imported real behaviour — and `engine/bridge.ts`'s predecessor-cell
 *     section turned out to be string work over a cell that never scheduled.
 *
 * **Every one was a misfiling. There was no real inversion at all.** A count
 * measures how much; only the split says what.
 *
 * ⚠ **KEEP THIS LIST EMPTY.** It may not grow: an entry here is `model` reaching
 * up, and the exercise above is what that costs to undo. If a genuine need ever
 * appears, the question to ask first is whether the thing being reached for is
 * in the right directory — four times out of four, it was not.
 *
 * ⚠ It shrank in four steps on 2026-08-23.
 * `rowDetail.ts` left last, when the predecessor-cell functions it reached for
 * moved to `model/predecessorCell.ts` — **the one genuine inversion of the
 * seven.** It also held a type-only `TaskResult`, which is erased and never
 * counted.
 *
 * ⚠⚠ **The lesson of the whole exercise: split `model → engine` by WHAT IS
 * IMPORTED, not by counting files.** A count said "seven violations"; the split
 * said four misfiled MODULES, two misfiled CONSTANTS and one real inversion.
 *
 * ⚠ Earlier the same day, in two steps:
 * `costSettings.ts` and `dropdownValues.ts` left when the three VOCABULARY
 * CONSTANTS they reached up for — `EAC_FORMULAS`, `DURATION_TYPES`, `ACCRUALS` —
 * were declared in `model/` instead, which is where `plan.md` §5 says the
 * vocabulary lives.
 *
 * ⚠ **SHRANK 2026-08-23**: `model/scheduleStatusExport.ts` left this list when
 * `engine/schedule/duration.ts` moved to `model/duration.ts`. It took
 * `parseDuration` and a type-only `ScheduleResult`, and a type import is erased —
 * so once the value import moved, the file crossed nothing. **The stale-entry
 * half of the guard is what noticed**, not a human: it failed with "these no
 * longer import engine — delete them", which is the direction an exemption list
 * is never checked in unless something checks it.
 */
const MODEL_REACHES_UP: readonly string[] = [];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const full = join(dir, e);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.tsx?$/.test(e) && !/\.test\.tsx?$/.test(e)) out.push(full);
  }
  return out;
}

/** Every runtime cross-directory import, as `[fromLayer, toLayer, relPath]`. */
function crossings(): [string, string, string][] {
  const out: [string, string, string][] = [];
  for (const file of sourceFiles(SRC)) {
    const rel = file.slice(SRC.length + 1);
    const parts = rel.split(sep);
    if (parts.length < 2) continue;
    const from = parts[0];
    // ⚠ Same reason as `common/portable.test.ts`'s `importsOf`: an import
    // commented OUT inside a `/* */` block still starts its line with
    // `import`, so the `^` anchor does not save it.
    const text = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    for (const [, stmt, spec] of text.matchAll(/^(import[^;]*?)from "([^"]+)";/gm)) {
      if (!spec.startsWith(".")) continue;
      if (/\bimport\s+type\b/.test(stmt)) continue;
      const target = normalize(join(dirname(rel), spec)).split(sep);
      const to = target[0];
      if (to && to !== from && !to.startsWith(".")) out.push([from, to, rel]);
    }
  }
  return out;
}

test("⚠⚠ plan.md §5's dependency rule holds — the claim it was enforced was false until now", () => {
  const all = crossings();
  assert.ok(all.length > 50, `only ${all.length} imports scanned — the walk is not reading the tree`);

  const bad: string[] = [];
  for (const [from, to, rel] of all) {
    const allowed = ALLOWED[from];
    if (allowed === undefined) {
      bad.push(`${rel}: '${from}/' is not in the rule at all — add it to ALLOWED and to plan.md §5`);
      continue;
    }
    if (allowed.includes(to)) continue;
    if (from === "model" && to === "engine" && MODEL_REACHES_UP.includes(rel.split(sep).join("/"))) continue;
    bad.push(`${rel}: ${from} → ${to} is not permitted`);
  }
  assert.deepEqual(bad, [], `dependency rule violated:\n  ${bad.join("\n  ")}`);
});

test("⚠⚠ the model→engine exemption may SHRINK and never GROW — and no entry may go stale", () => {
  /**
   * Both directions, because a guard that only checks one is half a guard.
   * ⚠ The stale half is the one this repo keeps finding: an exemption covering
   * a file that no longer crosses is a hole nobody is watching, and it reads as
   * a debt still owed when it has already been paid.
   */
  const actual = new Set(
    crossings()
      .filter(([f, t]) => f === "model" && t === "engine")
      .map(([, , rel]) => rel.split(sep).join("/")),
  );
  const listed = new Set(MODEL_REACHES_UP);

  const grew = [...actual].filter((f) => !listed.has(f));
  assert.deepEqual(grew, [], `model reaches into engine from a NEW file — fix it or argue for it:\n  ${grew.join("\n  ")}`);

  const stale = [...listed].filter((f) => !actual.has(f));
  assert.deepEqual(stale, [], `these no longer import engine — delete them from MODEL_REACHES_UP:\n  ${stale.join("\n  ")}`);
});

/**
 * ⚠⚠ **The layer graph must be ACYCLIC — with one named, shrinking exception.**
 *
 * `plan.md` §5 states a LADDER: `model` at the bottom, then `engine`, then the
 * consumers. A ladder with a cycle in it is not a ladder, and the ALLOWED table
 * above documents reality rather than the ideal — so nothing was stopping a
 * cycle being recorded into it as if it were a decision. **One already had
 * been.**
 *
 * ⚠ Found 2026-08-23 while ruling on the 14 crossings §5 was SILENT about:
 * `render → output` (`layout.ts` takes `estimateTextWidth` as a default metric)
 * and `output → render` (`plot.ts` takes `progressLine` and `arrange`). Neither
 * direction is a module loop — the four files never import each other — but the
 * DIRECTORY graph has a cycle, and a directory cycle is what makes "which layer
 * is lower" unanswerable.
 *
 * ⚠⚠ **Called out, NOT blessed** — the `MODEL_REACHES_UP` treatment, which
 * emptied that list the same day. It may SHRINK and never GROW, and a STALE
 * entry fails too.
 *
 * ⚠ The fix is priced and is the same misfiling this repo keeps finding:
 * `render/gantt/progressLine.ts` and `render/grid/arrange.ts` are **React-free
 * and import only `model`/`engine`**, so moving them below `render/` kills the
 * `output → render` arm and leaves `render → output` as an ordinary one-way
 * edge. 15 import sites. ⚠ `arrange` being shared by the grid and the plot is a
 * FEATURE, not the defect — `model/row.ts` says the view and the page must not
 * disagree about what a level means. Only its DIRECTORY is wrong.
 */
const LAYER_CYCLES_ALLOWED: readonly string[] = [
  /**
   * ⚠⚠ **EMPTY — was SIX.** `output↔render` and `conductor↔render` closed on
   * 2026-08-23; `platform↔ui` and `render↔ui` closed on 2026-08-24 when
   * `src/ui/common/` moved to `src/common/`, and `conductor↔ui` the same day
   * when `ui/panels/panels.ts` moved to `src/panels/`. The STALE half of this
   * test named each departure by name — an exemption list is never checked in
   * the shrinking direction unless something checks it.
   *
   * ⚠⚠ **AND THE TALLY ABOVE HAS NOW GONE STALE TWICE.** It said TWO for one
   * commit, because I removed the entry below and left the COUNT above it; it
   * then said ONE from 2026-08-24, when `state↔store` closed and emptied this
   * list, until 2026-08-28. **A tally beside a list is a second place to be
   * right; the list is the one the test reads.** Do not restore one.
   *
   * ⚠⚠ **THE `common/` MOVE CLOSED TWO, AND BOTH HANDOFF DOCUMENTS SAID THREE.**
   * They named `conductor↔ui` among them, and it is NOT a `common/` crossing:
   * the conductor's only imports of `ui/` were `isPanelEnabled`, `PANELS` and
   * `VISIBLE_PANELS` from `ui/panels/panels.ts`. **SPLIT BY WHAT IS IMPORTED,
   * NEVER COUNT** — "three cycles are `ui/common/`" was a count over cycle
   * NAMES; the split was `render → ui` = 8 imports of `common/` primitives,
   * `platform → ui` = 2 of `common/fileDialogRequest`, `conductor → ui` = 2 of
   * `ui/panels`. Only reading the specifiers says which are which.
   *
   * ⚠⚠ **`conductor↔ui` CLOSED SEPARATELY, later the same day — and the reason
   * it looked immovable was a RULED-OUT HOME MISTAKEN FOR NO HOME.** Three
   * documents said `panels.ts` "gates by LICENCE STAGE, so it cannot sit in
   * `model`" and stopped there. That rules out `model`; it does not rule out
   * everywhere. `panels.ts` is 143 lines of React-free registry whose only
   * imports are `version` and `licensing/core/stage` — the same shape as
   * `menus.ts` and `viewSurfaces.ts`, which left `ui/` on 2026-08-22. It has
   * its own directory now.
   *
   * ⚠ **`licensing/` was the cheap answer and was REFUSED**: it is already
   * permitted `version`, so the move would have cost nothing and closed the
   * cycle just the same — but filing the product's PANEL CATALOGUE under the
   * licence subsystem because ONE FIELD is a `Stage` is a misfiling by
   * incidental dependency, which is the exact thing 2026-08-23 spent a day
   * undoing. **A cycle closed by creating a misfiling is not closed.**
   */
  /**
   * ✅ **`state↔store` CLOSED 2026-08-24 — and the entry it replaces had the
   * PRICE wrong, in the way this file keeps catching.** It read: *"no move
   * closes it. Breaking it means a design change: an event seam, or inverting
   * who notifies whom. Priced at more than a move and NOT attempted."*
   *
   * ⚠⚠ **The first sentence was true and the conclusion did not follow.** No
   * move closes it — but it did not need a move OR an event seam. It needed two
   * arguments. **SPLIT THE BACK-ARM BY WHAT IS ACTUALLY IMPORTED**, which nobody
   * had:
   *
   *   · `commentsStore` reached for ONE SCALAR — `sheet.id`, for §13.1's
   *     mention grant. Now a parameter of `add`.
   *   · `collabStore` reached for the STORE OBJECT, to hand to
   *     `createSheetBridge`, to read derived columns, to subscribe for
   *     lifecycle, and for §13.3's restore. Now `ConnectOptions.store`.
   *
   * ⚠⚠ **The decisive fact was that `sync/bridge.ts` WAS ALREADY INVERTED** —
   * `createSheetBridge` takes a structural `StoreLike`, never the concrete
   * store. `collabStore` was importing `useSheetStore` only to pass it along.
   * ⚠ And `conductor/` already imported BOTH and called both entry points, so
   * there was a surface legitimately holding the two ends the whole time.
   *
   * ⚠ `store → state` STANDS and is correct: a sheet commit really does have to
   * reach the five satellites. Only the back-arm was ever the problem.
   *
   * ⚠⚠ **THE LADDER IS A LADDER.** `plan.md` §5 called itself one while the
   * graph had SIX cycles; this list held six on the morning of 2026-08-23 and is
   * empty now. **Keep it empty** — an entry here is two directories each
   * permitted to import the other, and the four steps above are what one costs
   * to undo.
   */
];

test("⚠⚠ the layer graph is ACYCLIC — a ladder with a cycle is not a ladder", () => {
  const pairs: string[] = [];
  for (const [from, tos] of Object.entries(ALLOWED)) {
    for (const to of tos) {
      if ((ALLOWED[to] ?? []).includes(from)) {
        pairs.push([from, to].sort().join("↔"));
      }
    }
  }
  const found = [...new Set(pairs)].sort();

  // ⚠ The instrument first: if ALLOWED were empty this would pass saying nothing.
  assert.ok(Object.keys(ALLOWED).length > 10, "ALLOWED is not populated — the check is blind");

  const unexpected = found.filter((p) => !LAYER_CYCLES_ALLOWED.includes(p));
  assert.deepEqual(unexpected, [], `new layer CYCLE — two directories each permitted to import the other:\n  ${unexpected.join("\n  ")}`);

  // ⚠ The stale half, which is the one this repo keeps finding: an exception
  // covering a cycle that no longer exists is a hole nobody is watching.
  const gone = LAYER_CYCLES_ALLOWED.filter((p) => !found.includes(p));
  assert.deepEqual(gone, [], `these cycles are gone — delete them from LAYER_CYCLES_ALLOWED:\n  ${gone.join("\n  ")}`);
});

test("⚠⚠ no STALE PERMISSION — every entry in ALLOWED is one some file actually uses", () => {
  /**
   * ⚠⚠ **The half `ALLOWED` was missing.** `MODEL_REACHES_UP` and
   * `LAYER_CYCLES_ALLOWED` both check the shrinking direction; the table they
   * hang off did not. **An over-permissive row is a hole nobody is watching** —
   * this repo's own words about exemptions, and it found nine dead ones across
   * two repos when that half was added there.
   *
   * ⚠⚠ It found two immediately, and one was MINE, twenty minutes old:
   * `conductor → render` went stale when `render/grid/arrange.ts` moved to
   * `model/` — `arrange` was the conductor's ONLY render import. **Closing
   * `output↔render` had silently closed `conductor↔render` too, and nothing
   * would have said so.** The other was `io → engine`, which is `import type`
   * only and therefore not a runtime crossing at all.
   *
   * ⚠ **A stale permission is not harmless.** The table exists to make a NEW
   * crossing require a decision; a row permitting something nothing does is a
   * decision already granted for a case nobody has argued.
   *
   * ⚠ Type-only imports are excluded here for the same reason they are excluded
   * everywhere in this file: `import type` is erased and creates no runtime
   * dependency. That is exactly why `io → engine` reads as stale while
   * `io/export/*.ts` still names `ScheduleResult`.
   */
  const used = new Set<string>();
  for (const [from, to] of crossings()) used.add(`${from}→${to}`);

  // ⚠ Instrument first: no crossings collected would make every entry look stale.
  assert.ok(used.size > 20, `only ${used.size} layer pairs seen — the walk is broken`);

  const stale: string[] = [];
  for (const [from, tos] of Object.entries(ALLOWED)) {
    for (const to of tos) if (!used.has(`${from}→${to}`)) stale.push(`${from} → ${to}`);
  }
  assert.deepEqual(stale, [], `ALLOWED grants these and nothing uses them — delete them:\n  ${stale.join("\n  ")}`);
});
