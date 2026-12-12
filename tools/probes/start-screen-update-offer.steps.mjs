/**
 * PROBE — the start screen's update button (decided 2026-10-01: the update offer is a blue
 * button next to New / Open on the start screen when there is a new version).
 *
 *   PORT=1477 npm run dev &      # any free port
 *   node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/start-screen-update-offer.steps.mjs --port 1477
 *
 * What a unit test cannot say, and this does, in the real page:
 *   1. with NO offer the button is ABSENT;
 *   2. with an offer it is VISIBLE, in the row beside New / Open, ON TOP (the element at its
 *      centre is the button), and filled with the ACCENT colour — not the danger colour;
 *   3. CLICKING it opens the update panel (`[data-update-panel]`); while downloading it reads
 *      "Downloading 0.6.4… 40%";
 *   4. when the offer goes, the button goes.
 *
 * ⚠ The offer is put in the store through `window.__sqUpdater` — the app's OWN store instance
 * (dev builds only). An `import()` of the store module would give a second instance and the probe
 * would read a working feature as broken. A browser build has no updater host, so nothing else
 * moves `stage` while this runs.
 */
export default async ({ page, shot, expect }) => {
  const offer = page.locator("[data-update-offer]");
  // (Sequence is open source from 0.6.4: no licence screen at start-up to get past.)
  await page.waitForSelector('[data-surface="start-screen"]', { timeout: 30000 });

  const store = await page.evaluate(() => typeof globalThis.__sqUpdater?.setState === "function");
  expect(store, "the app's own updater store is reachable (dev build)");

  // 1 — nothing offered, nothing shown.
  await page.evaluate(() => globalThis.__sqUpdater.setState({ stage: "idle", version: null }));
  await page.waitForTimeout(200);
  expect((await offer.count()) === 0, "no offer → no button");
  await shot("no-offer");

  // 2 — an offer.
  await page.evaluate(() => globalThis.__sqUpdater.setState({ stage: "available", version: "0.6.4" }));
  await offer.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  expect((await offer.count()) === 1 && (await offer.isVisible()), "an offer → the button is visible");
  expect((await offer.innerText()).trim() === "Update to 0.6.4", `labelled "${(await offer.innerText().catch(() => "")).trim()}"`);

  const geo = await page.evaluate(() => {
    const b = document.querySelector("[data-update-offer]");
    const open = [...document.querySelectorAll('[data-surface="start-screen"] button')].find((x) => x.textContent?.trim() === "Open…");
    if (!b || !open) return null;
    const r = b.getBoundingClientRect();
    const o = open.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const css = getComputedStyle(document.documentElement);
    const probe = document.createElement("div");
    probe.style.color = css.getPropertyValue("--accent");
    document.body.append(probe);
    const accent = getComputedStyle(probe).color;
    probe.style.color = css.getPropertyValue("--danger");
    const danger = getComputedStyle(probe).color;
    probe.remove();
    return {
      onTop: top === b || b.contains(top),
      sameRow: Math.abs(r.y + r.height / 2 - (o.y + o.height / 2)) < 4 && b.parentElement === open.parentElement,
      bg: getComputedStyle(b).backgroundColor,
      accent,
      danger,
      size: [Math.round(r.width), Math.round(r.height)],
    };
  });
  expect(geo !== null, "the button and Open… are both on the start screen");
  if (geo) {
    expect(geo.onTop, "ON TOP — the element at its centre is the button");
    expect(geo.sameRow, "in the same row as New / Open");
    expect(geo.bg === geo.accent, `accent-filled: background ${geo.bg}, accent ${geo.accent}`);
    expect(geo.bg !== geo.danger, "not the danger colour — nothing has failed");
    expect(geo.size[0] > 40 && geo.size[1] >= 20, `a real button, ${geo.size[0]}×${geo.size[1]}`);
  }
  await shot("offer");

  // 3 — clickable, and it opens the SAME panel the status-bar indicator opens.
  await offer.click({ timeout: 3000 }).catch(() => {});
  const panel = await page.waitForSelector("[data-update-panel]", { timeout: 3000 }).catch(() => null);
  expect(panel !== null, "clicking it opens the update panel");
  await shot("panel");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  // 3b — downloading: version AND percent (2026-10-01), the status bar's rounding.
  await page.evaluate(() => globalThis.__sqUpdater.setState({ stage: "downloading", version: "0.6.4", bytesDone: 40, bytesTotal: 100 }));
  await page.waitForTimeout(200);
  const dl = (await offer.innerText().catch(() => "")).trim();
  expect(dl === "Downloading 0.6.4… 40%", `downloading reads "${dl}"`);
  await shot("downloading");

  // 4 — the offer goes, the button goes.
  await page.evaluate(() => globalThis.__sqUpdater.setState({ stage: "idle", version: null }));
  await page.waitForTimeout(200);
  expect((await offer.count()) === 0, "offer withdrawn → button gone");
};
