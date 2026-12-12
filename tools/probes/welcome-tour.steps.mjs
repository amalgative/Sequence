/**
 * PROBE — the first-run welcome tour (decided 2026-10-03: a skippable first-run welcome tour,
 * reopenable from Help).
 *
 *   PORT=1477 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/welcome-tour.steps.mjs --port 1477
 *
 * What a unit test cannot say, and this does, in the real page:
 *   1. a fresh profile, past the licence gate, gets the tour — on the start screen;
 *   2. every step's callout is FULLY INSIDE the window, its spotlight sits on the step's real target,
 *      and the callout does not cover that target; Next walks all six, opening the Worked example
 *      for the steps that need a schedule;
 *   3. Back goes back; Tab stays inside the callout;
 *   4. Skip tour closes it and a reload does NOT bring it back;
 *   5. Help ▸ Take the tour brings it back at step 1, and Esc skips it;
 *   6. in a 900×600 window every callout still fits, and Done closes it;
 *   7. with an update on offer the last step frames the status-bar indicator in the bottom-right
 *      corner, and its callout is still inside the window (the case that needs the clamp).
 *
 * ⚠ A dev build only offers the tour by itself when the URL says `?tour=first-run` (`src/ui/tour.ts`),
 * so every other probe's fresh context is left alone. This one asks, on a fresh page of its own.
 * ⚠ LOOK at the screenshots: "inside the window" is measured here, "points at the right thing" is a
 * judgement the numbers only support.
 */
import { menu } from "./sweep-lib.mjs";

/** The tour's steps, in `src/ui/tour.ts`'s order — a step added there and not here fails at the end ("Done"). */
const STEP_IDS = ["rail", "schedule", "progress", "lookahead", "output", "updates"];

/** What each step's spotlight must frame — `[selector, exact text?]`, all of them together. */
const WANT = {
  rail: [['[role="toolbar"][aria-label="Panels"]']],
  schedule: [['[role="grid"]'], ['[data-surface="timeline"]']],
  progress: [["[data-menu-title]", "Schedule"]],
  lookahead: [['[data-panel="lookahead"]']],
  output: [["[data-menu-title]", "Report"]],
  updates: [["[data-menu-title]", "Help"]],
};

export default async ({ page, shot, expect }) => {
  const port = new URL(page.url()).port;
  const url = `http://localhost:${port}/?tour=first-run`;
  await page.goto(url, { waitUntil: "domcontentloaded" });

  // (Sequence is open source from 0.6.4: no licence screen at start-up — the tour is the first thing
  // a fresh profile meets.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });

  // 1 — the tour opens by itself, on the start screen.
  const callout = page.locator("[data-tour-callout]");
  await callout.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  expect((await callout.count()) === 1, "a fresh profile past the licence gate gets the tour");
  expect((await page.locator('[data-surface="start-screen"]').count()) === 1, "it opens over the start screen");
  const aria = await callout.evaluate((el) => ({
    role: el.getAttribute("role"),
    modal: el.getAttribute("aria-modal"),
    label: document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.textContent ?? "",
    desc: document.getElementById(el.getAttribute("aria-describedby") ?? "")?.textContent ?? "",
  }));
  expect(aria.role === "dialog" && aria.modal === "true", "it is an ARIA modal dialog");
  expect(aria.label.length > 0 && aria.desc.length > 0, `labelled "${aria.label}" and described`);
  const focusedNext = await page.evaluate(() => document.activeElement?.hasAttribute("data-tour-next") ?? false);
  expect(focusedNext, "focus starts on Next");

  // 2 — every step: inside the window, on its target, not covering it.
  for (let i = 0; i < STEP_IDS.length; i++) {
    await page.waitForFunction((id) => document.querySelector("[data-tour-callout]")?.getAttribute("data-tour-step") === id, STEP_IDS[i], { timeout: 5000 }).catch(() => {});
    // The spotlight follows its target every frame; let a freshly opened schedule settle.
    await page.waitForTimeout(i === 1 ? 1500 : 400);
    const want = WANT[STEP_IDS[i]];
    const g = await page.evaluate((want) => {
      const c = document.querySelector("[data-tour-callout]");
      const s = document.querySelector("[data-tour-spotlight]");
      if (!c) return null;
      const r = c.getBoundingClientRect();
      const sr = s?.getBoundingClientRect() ?? null;
      // What the spotlight SHOULD frame: the step's target(s), found here independently of the app.
      const rects = want.map(([sel, text]) =>
        [...document.querySelectorAll(sel)].find((e) => (text ? e.textContent.trim() === text : true) && e.getBoundingClientRect().width > 0)?.getBoundingClientRect(),
      );
      let frames = null;
      if (sr && rects.every(Boolean)) {
        const l = Math.min(...rects.map((x) => x.left)), t = Math.min(...rects.map((x) => x.top));
        const rr = Math.max(...rects.map((x) => x.right)), b = Math.max(...rects.map((x) => x.bottom));
        // Padded by 4 and kept on screen, so within 6px of the target on every side.
        const off = [Math.abs(sr.left - Math.max(1, l - 4)), Math.abs(sr.top - Math.max(1, t - 4)), Math.abs(sr.right - Math.min(innerWidth - 1, rr + 4)), Math.abs(sr.bottom - Math.min(innerHeight - 1, b + 4))];
        frames = Math.max(...off) <= 6;
      }
      const overlap = sr && r.left < sr.right && r.right > sr.left && r.top < sr.bottom && r.bottom > sr.top;
      return {
        step: c.getAttribute("data-tour-step"),
        title: c.querySelector("strong")?.textContent,
        inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
        spot: sr ? [Math.round(sr.left), Math.round(sr.top), Math.round(sr.width), Math.round(sr.height)] : null,
        frames,
        overlap,
        doc: !!globalThis.__sqStore?.getState().documentOpen,
      };
    }, want);
    if (!g) {
      expect(false, `step ${i + 1}: no callout`);
      break;
    }
    expect(g.step === STEP_IDS[i], `step ${i + 1} is "${STEP_IDS[i]}" (have "${g.step}", "${g.title}")`);
    expect(g.inside, `step ${i + 1}: callout ${g.box} is fully inside the window`);
    expect(g.spot !== null, `step ${i + 1}: a target is highlighted (${g.spot})`);
    expect(!g.overlap, `step ${i + 1}: the callout does not cover its target`);
    expect(g.frames === true, `step ${i + 1}: the spotlight ${g.spot} frames ${want.map((w) => w.join(" ")).join(" + ")}`);
    if (i === 0) expect(!g.doc, "step 1 opens nothing — the start screen is still there");
    if (i === 1) expect(g.doc, "step 2 opened the Worked example so there is a schedule to point at");
    await shot(`step-${i + 1}-${STEP_IDS[i]}`);

    if (i === 2) {
      // 3 — Back, then forward again; and Tab stays inside the callout.
      await page.locator("[data-tour-back]").click();
      const back = await callout.getAttribute("data-tour-step");
      expect(back === STEP_IDS[1], `Back goes to step 2 (have ${back})`);
      await page.locator("[data-tour-next]").click();
      for (let t = 0; t < 5; t++) await page.keyboard.press("Tab");
      const inCallout = await page.evaluate(() => !!document.activeElement?.closest("[data-tour-callout]"));
      expect(inCallout, "five Tabs later, focus is still inside the callout");
      await page.keyboard.press("Shift+Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("[data-tour-callout]")), "Shift+Tab too");
    }
    if (i < STEP_IDS.length - 1) await page.locator("[data-tour-next]").click();
  }
  const done = await page.locator("[data-tour-next]").innerText().catch(() => "");
  expect(done.trim() === "Done", `the last step's button reads Done (have "${done.trim()}")`);

  // 4 — Skip, then reload: no tour.
  await page.locator("[data-tour-skip]").click();
  await page.waitForTimeout(300);
  expect((await callout.count()) === 0, "Skip tour closes it");
  const stored = await page.evaluate(() => localStorage.getItem("amalgative-welcome-tour"));
  expect(stored === '{"seen":true}', `"seen" was written (${stored})`);
  await shot("skipped");

  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });
  await page.waitForTimeout(2000);
  expect((await callout.count()) === 0, "after a reload — same first-run URL — the tour does not come back");
  await shot("reloaded-no-tour");

  // 5 — Help ▸ Take the tour brings it back; Esc skips it.
  await menu(page, "Help", "Take the tour");
  await callout.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  expect((await callout.count()) === 1, "Help ▸ Take the tour reopens it");
  expect((await callout.getAttribute("data-tour-step")) === STEP_IDS[0], "at the first step");
  await shot("help-reopened");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  expect((await callout.count()) === 0, "Esc skips it");
  expect((await page.locator('[data-surface="start-screen"]').count()) === 1, "and Esc closed nothing else");

  // 6 — a small window: every callout still fits, whatever it had to flip to.
  await page.setViewportSize({ width: 900, height: 600 });
  await menu(page, "Help", "Take the tour");
  await callout.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  for (let i = 0; i < STEP_IDS.length; i++) {
    await page.waitForFunction((id) => document.querySelector("[data-tour-callout]")?.getAttribute("data-tour-step") === id, STEP_IDS[i], { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(i === 1 ? 1500 : 400);
    const box = await callout.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, at: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
    });
    expect(box.inside, `900×600, step ${i + 1}: callout ${box.at} is fully inside the window`);
    await shot(`small-${i + 1}-${STEP_IDS[i]}`);
    if (i < STEP_IDS.length - 1) await page.locator("[data-tour-next]").click();
  }
  await page.locator("[data-tour-next]").click(); // Done
  await page.waitForTimeout(300);
  expect((await callout.count()) === 0, "Done closes it");

  // 7 — an update on offer: the last step points at the status-bar indicator, in the bottom-right
  // corner, where a callout centred on its target would hang off the right edge. ⚠ This is the case
  // that needs the clamp — with the clamp removed, every check above still passed.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.evaluate(() => globalThis.__sqUpdater.setState({ stage: "available", version: "0.6.4" }));
  await page.locator("[data-update-indicator]").waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  await menu(page, "Help", "Take the tour");
  await callout.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  for (let i = 0; i < STEP_IDS.length - 1; i++) {
    await page.locator("[data-tour-next]").click();
    await page.waitForTimeout(i === 0 ? 1500 : 150);
  }
  await page.waitForTimeout(400);
  const upd = await page.evaluate(() => {
    const c = document.querySelector("[data-tour-callout]")?.getBoundingClientRect();
    const sp = document.querySelector("[data-tour-spotlight]")?.getBoundingClientRect();
    const ind = document.querySelector("[data-update-indicator]")?.getBoundingClientRect();
    if (!c || !sp || !ind) return null;
    return {
      step: document.querySelector("[data-tour-callout]").getAttribute("data-tour-step"),
      inside: c.left >= 0 && c.top >= 0 && c.right <= innerWidth && c.bottom <= innerHeight,
      box: [Math.round(c.left), Math.round(c.top), Math.round(c.right), Math.round(c.bottom)],
      frames: Math.abs(sp.left - (ind.left - 4)) <= 6 && Math.abs(sp.top - (ind.top - 4)) <= 6,
      above: c.bottom <= ind.top,
    };
  });
  expect(upd !== null, "the last step, the callout, its spotlight and the indicator are all on screen");
  if (upd) {
    expect(upd.step === "updates", `it is the updates step (${upd.step})`);
    expect(upd.frames, "with an update on offer, the spotlight frames the status-bar indicator");
    expect(upd.inside, `the callout ${upd.box} is fully inside the window, though its target is in the corner`);
    expect(upd.above, "and it sits above the indicator, not over it");
  }
  await shot("update-indicator");
  await page.keyboard.press("Escape");
};
