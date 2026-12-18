# Does this suite mount React? — a decision paper

Written 2026-09-05 (session spanning 2026-09-04). **Research only; nothing built,
no dependency added.** Every figure below was measured, not recalled.

## The decision in one sentence

**Thirteen record rows are filed against one unmade choice**, and they will keep
accumulating at roughly the rate `ui/` is swept, because no test in this suite can
load a React component.

## What is actually filed against it

| file | rows | what they are |
|---|---|---|
| `ui/App.tsx` | 3 | shell wiring |
| `ui/MenuBar.tsx` | 2 | menu construction |
| `ui/OutputPreview.tsx` | 2 | preview chrome |
| `ui/CommandPalette.tsx` | 1 | |
| `ui/panels/CostPanel.tsx` | 1 | |
| `ui/panels/HistoryPanel.tsx` | 1 | |
| `output/png.ts` | **2** | ⚠ not React — needs `Image` + a 2D canvas |
| `store/sheetStore.ts` | **1** | ⚠ not React — needs `<input type="file">` |

⚠⚠ **Eleven are React; two are NOT, and the record now says so per row.** `png.ts`
and `sheetStore.ts:2858` need a DOM for different reasons than a component does,
and the `unmounted` status was widened to hold them — `mutation-sweep.mjs`'s own
docblock claimed all such rows were `ui/*.tsx` and had to be corrected.
⛔ **Plus `output.exportPng :3686`**, the record's oldest open row, which is the
same decision from a third direction.

## Why it is one decision and not thirteen tests

`ui/` holds **38 `.tsx` files and 35 of them are imported by no test at all**, so
a mutant inside one is never even parsed. Sweep thirteen measured the consequence:
**11 of 12 mutants across React files survived**, and the single kill was
`SettingsPanel.tsx`'s `andList` — a React-free export that a plain unit test
genuinely covers. **The gap is not thin assertions; it is that the modules are
never loaded.**

## ⛔⛔ THE FINDING THAT MATTERS MOST, AND IT IS CHEAP TO MISS

The runner is:

    node --import tsx --test 'src/**/*.test.ts'

**The glob is `*.test.ts`. There is not a single `.test.tsx` file in the tree —
and if somebody wrote one it would not run, and nothing would say so.** A test
file that is silently never executed is this repository's most-recorded failure
shape wearing new clothes: *a filter that refuses everything looks exactly like a
clean tree.*

▶▶ **Whatever is decided, the glob is part of it.** If React tests land as
`.tsx`, the glob must change in the same commit, and a control is needed that
fails when a test file exists but is not collected.

## What mounting would cost

No DOM library is present. Current devDeps: `@tauri-apps/cli`, `@types/node`,
`@types/react`, `@types/react-dom`, `@vitejs/plugin-react`, `@xmldom/xmldom`,
`tsx`, `typescript`, `vite`.

| option | what it adds | notes |
|---|---|---|
| **A. `happy-dom` + a render helper** | 1 dep | Fastest; no `@testing-library`. Mount, read the DOM, dispatch events by hand. Enough for all 11 React rows, which are logic-in-a-component rather than interaction. |
| **B. `happy-dom` + `@testing-library/react`** | 3 deps | Ergonomic queries and `act()` handling. More surface, and TL's API is a second thing to learn from the tests. |
| **C. Leave it, keep driving on `:96`** | 0 deps | What happens today. Catches things tests cannot — `layout.detailPane` and the grid work were both found by driving — but proves nothing per-commit and cannot kill a mutant. |

⚠ **`png.ts` is NOT solved by any of them.** It needs a working `Image` and a 2D
canvas context, which `happy-dom` does not implement. Its 2 rows and
`output.exportPng :3686` need either `node-canvas` (a native build) or an
injection seam on `pageToPng`. ⛔ **Do not fabricate a canvas**: the assertion
would be about the mock's arithmetic, not the product's — the record already
refuses that.
⚠ **`sheetStore.ts:2858` IS solved by A or B**: it needs only `<input
type="file">` to exist, not to work.

## What it would and would not buy

**Would**: kill the 11 React rows, and stop the next `ui/` sweep filing more.
Make menu construction, panel wiring and shell effects assertable per-commit
rather than per-drive.

**Would not**: replace driving. Every defect this repo records finding by driving
— the dock built before settings hydrated, a menu item registered but greyed, the
grid banding pixels — was about ORDER, REACHABILITY or APPEARANCE, and a mounted
component in a fake DOM answers none of those. ⚠⚠ **Mounting React makes more
things testable; it does not make the app driven.** Both are wanted.

## Recommendation

**Option A, and only if `ui/` is going to be swept again.** Thirteen rows do not
justify three dependencies on their own — but they are not the cost. The cost is
that `ui/` is 38 files the instrument cannot see at all, so every future sweep
there produces rows nobody can act on, and the record slowly fills with them.

⛔ **If the answer is "not now", the honest move is to say so IN the rows** —
they already carry it — and to stop sweeping `ui/` until it changes, rather than
generating more unactionable rows.

## The three questions this needs answered

1. **Is `ui/` going to be swept again?** If no, leave everything as it is; the
   thirteen rows are correctly parked and cost nothing.
2. **`happy-dom` or `@testing-library/react`?** A is fewer dependencies; B is
   easier to write. ⚠ This is a taste question with a maintenance tail.
3. **Is `png.ts` in scope, or does it stay parked?** It is a separate problem with
   a separate cost (a native canvas build), and bundling it into "mount React"
   would make a small decision look like a large one.
