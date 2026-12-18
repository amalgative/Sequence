---
name: run-sequence
description: Launch and drive the Amalgative Sequence app to see a change working in the real product — the dev server plus a headless-Chromium driver, screenshots, and a console read. Use this whenever the task is to run, start, open, drive or screenshot Manage, to confirm a menu item or panel is reachable, to check that an action dispatches, or to verify anything about the running app rather than the test suite. Reach for it too when a change touches the shell, a menu, the grid, the Gantt canvas or a conductor action and you want evidence beyond green tests — this repo's own history is that driving finds defects the suite cannot.
---

# Running Manage

`npm test` proves the modules are right. It cannot tell you whether a person can reach
the feature, and this repo keeps finding the gap between those two things — `HANDOFF.md`
records **six real defects where "not one was caught by the suite or visible in the
feature"**, and `collabStore.ts` carries the note four times that *a unit test of a
correct component says nothing about whether anything reaches for it*.

So: launch it, click the thing, look at the screenshot.

## Launch

The port is **fixed at 1420** — `tauri.conf.json`'s `devUrl` points there, and
`vite.config.ts` fails rather than silently picking another. Override with `PORT` for a
throwaway server if 1420 is occupied by a session you do not want to disturb.

```bash
PORT=1420 npm run dev &                                    # background
timeout 60 bash -c 'until curl -sf http://localhost:1420 >/dev/null; do sleep 1; done'
```

⚠ **Poll the port; do not `sleep`.** A cold Vite start takes 10s+ and a warm one 200ms,
so any fixed wait is either flaky or wasted.

Stop it by killing the listener, not the npm wrapper — npm does not forward SIGTERM to
the server it spawned, so `kill $!` leaves the port held and the next run hits `EADDRINUSE`:

```bash
lsof -ti:1420 -sTCP:LISTEN | xargs -r kill
```

## Drive

Write the interaction as a steps file and hand it to the bundled driver. Everything
environment-shaped — locating Playwright, its CommonJS interop, a fresh context, console
capture, exit codes — is already handled:

```bash
node .claude/skills/run-sequence/scripts/drive.mjs /tmp/steps.mjs --shots /tmp/sequence-shots
```

```js
// /tmp/steps.mjs
export default async ({ page, shot, expect }) => {
  await page.click("text=File");
  await page.locator("text=Export").first().hover();   // submenus open on HOVER
  await page.waitForTimeout(300);
  await shot("export-menu");

  const item = page.locator("text=Schedule status for Build");
  expect(await item.count() > 0, "the menu item exists");
  await item.first().click();
  await page.waitForTimeout(800);
  await shot("after-click");

  const body = await page.locator("body").innerText();
  expect(body.includes("schemaVersion"), "the action returned a document");
};
```

`expect` is soft — it records and keeps going, so one run reports every problem rather
than stopping at the first. The driver exits non-zero if any expectation failed **or if
anything reached the console**, because a page can render its shell while everything
behind it throws.

**Look at the screenshot.** A blank frame is a failure to launch, and text assertions
pass happily against a page that is visually broken.

## What this app will mislead you about

- ⚠⚠ **A greyed menu item is an action that does not exist.** `MenuBar.tsx` lists items
  by action name and renders them disabled when nothing is registered — `file.exportCsv`
  and `file.exportIcs` are in the Export menu and registered nowhere. So "the item is
  there" proves nothing; check that it is **enabled**, and the cheapest check is that
  clicking it does something.
- ⚠⚠ **Canvas text is not in `innerText`.** The Gantt bars, their labels and the
  timescale are drawn, so no text assertion will ever find them. Screenshot instead.
- ⚠ **The demo sheet has no quantity bindings**, so anything §16.2-shaped exports empty.
  That is the correct answer, not a broken feature — and it is the case worth driving,
  because it is where a surface has to explain itself rather than show a confident zero.
- ⚠ **An `import()` of a store module in the page gives a SECOND INSTANCE.** Writes
  through it go nowhere and read exactly like a broken feature; this has cost time three
  times in one session. `window.__sqStore`, `__sqWorkspace` and `__sqCollab` are the safe
  handles. `outputStore` and `settingsStore` have no global — drive their panels instead.
  ⚠ `import('/src/conductor/actions.ts')` re-runs every `register()` and kills the page.
- ⚠ **A result panel is not a saved file.** Export actions here *return* their payload —
  `output.exportPdf` returns base64, `schedule.exportStatus` returns text — and the shell
  displays it. Do not read "no file appeared" as a bug without checking the pattern first.

## Verifying a conductor action specifically

Two things are worth separating, because they fail independently:

1. **Registered** — dispatchable from the command palette and by an agent. Cheap to check
   without a browser at all: `conductor.dispatch("<name>", …)` in a Node script.
2. **Reachable** — a person can find it. That needs the app: does the menu item render,
   is it enabled, does clicking it dispatch, does the result surface show anything.

Invariant 9 says nothing may be reachable only by clicking. The converse also matters and
is easier to miss: an action registered with no surface is a feature only an agent can
use, and this repo has shipped that shape more than once.
