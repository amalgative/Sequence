/**
 * Defect 5 of 2026-09-28: in the Milestone Map's automatic layout, a milestone's picture covered
 * the labels of its neighbours — the layout reserved room for labels only, and the thumbnail (up to
 * 22 mm tall, drawn above its marker) reached up into the lanes where the next milestones were put.
 *
 *   node .claude/skills/run-sequence/scripts/drive.mjs .claude/skills/run-sequence/probes/mapPictureOverlap.mjs --port <N>
 *
 * The map is inline SVG, so this measures the DRAWN picture against the DRAWN text of every other
 * marker, attached the way a person attaches it: select the marker, Attach picture…, choose a file.
 */
import { passGate, milestoneChainXml, tempFile, importThroughMenu, solidPng } from "./_common.mjs";
import { writeFileSync } from "node:fs";

const WITH_PICTURE = "Frame topped out";

export default async ({ page, shot, expect }) => {
  await passGate(page);
  await importThroughMenu(page, /Schedule XML/, tempFile("chain.xml", milestoneChainXml()));
  const close = page.getByRole("button", { name: "✕", exact: true });
  if (await close.count()) await close.last().click();

  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: "Milestone map" }).first().click();
  await page.waitForTimeout(1200);

  // Select the marker by clicking its diamond, as a person would.
  const id = await page.evaluate((n) => {
    const st = globalThis.__sqStore.getState();
    return st.sheet.rows.find((r) => r.cells[st.sheet.columns[0].id] === n).id;
  }, WITH_PICTURE);
  const diamond = page.locator(`svg[data-map-page] polygon[data-from="marker:${id}"]`).first();
  expect((await diamond.count()) === 1, "control: the marker is on the map");
  await diamond.click({ force: true });
  await page.waitForTimeout(400);

  const png = tempFile("model.png", "");
  writeFileSync(png, solidPng(240, 200));
  const chooser = page.waitForEvent("filechooser", { timeout: 5000 });
  // ⚠ The map's own bar, not the row-detail panel's button of the same name further down.
  await page.locator("[data-map-selection]").getByRole("button", { name: "Attach picture…" }).click();
  await (await chooser).setFiles(png);
  await page.waitForTimeout(1200);
  await shot("map-with-picture");

  const r = await page.evaluate((id) => {
    const svg = document.querySelector("svg[data-map-page]");
    const pics = [...svg.querySelectorAll('image[data-from^="media:"]')].map((e) => e.getBoundingClientRect());
    const labels = [...svg.querySelectorAll('text[data-from^="marker:"]')]
      .filter((t) => t.getAttribute("data-from") !== `marker:${id}`)
      .map((t) => ({ text: t.textContent, r: t.getBoundingClientRect() }));
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return { pictures: pics.length, labels: labels.length, covered: labels.filter((l) => pics.some((p) => hit(p, l.r))).map((l) => l.text) };
  }, id);
  expect(r.pictures === 1, `control: the picture is drawn on the map (${r.pictures})`);
  expect(r.labels >= 8, `control: the other markers' labels are drawn (${r.labels})`);
  expect(r.covered.length === 0, `no other marker's label is under the picture (covered: ${JSON.stringify(r.covered)})`);
};
