/**
 * Every rail panel has its own icon, drawn in the family style, at one size —
 * the ruling of 2026-10-03, and the reason `ui/railIcons.tsx` exists.
 *
 * ⚠ `RAIL_ICON_PATHS` is a `Record<PanelId, …>`, so a missing icon fails `tsc`. These
 * assertions hold the same line at RUN time, because the test runner strips types:
 * a mutant that deletes an icon compiles nowhere and still has to be caught here.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RAIL_ICON_PATHS, RAIL_ICON_SIZE, RailIcon } from "./railIcons";
import { PANELS, type PanelId } from "../panels/panels";

const markup = (id: PanelId) => renderToStaticMarkup(createElement(RailIcon, { id }));
/** The drawing itself — the markup inside the `<svg>`, without the wrapper every icon shares. */
const drawing = (id: PanelId) => markup(id).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
const SHAPES = /<(path|rect|circle|ellipse|line|polyline|polygon)\b[^>]*>/g;

test("⛔ every panel has an icon, and every icon is for a panel", () => {
  const missing = PANELS.filter((p) => !RAIL_ICON_PATHS[p.id]).map((p) => p.id);
  assert.deepEqual(missing, [], "these panels have no rail icon");
  const known = new Set<string>(PANELS.map((p) => p.id));
  assert.deepEqual(Object.keys(RAIL_ICON_PATHS).filter((k) => !known.has(k)), [], "an icon for a panel that does not exist");
});

test("⚠⚠ every icon is an SVG of the SAME box — the 24-unit viewBox at the rail's one size", () => {
  assert.equal(RAIL_ICON_SIZE, 18);
  for (const p of PANELS) {
    const m = markup(p.id);
    assert.match(m, /^<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"/, `${p.id}'s svg is not the rail's box`);
    assert.ok((drawing(p.id).match(SHAPES) ?? []).length > 0, `${p.id}'s icon draws nothing`);
  }
});

test("⚠ every stroke is the family's: no fill, currentColor, width 2, round caps and joins", () => {
  const off: string[] = [];
  for (const p of PANELS) {
    for (const shape of drawing(p.id).match(SHAPES) ?? []) {
      for (const attr of ['fill="none"', 'stroke="currentColor"', 'stroke-width="2"', 'stroke-linecap="round"', 'stroke-linejoin="round"']) {
        if (!shape.includes(attr)) off.push(`${p.id}: ${shape.slice(0, 40)}… lacks ${attr}`);
      }
    }
  }
  assert.deepEqual(off, []);
});

test("⚠ no two panels share a picture", () => {
  const seen = new Map<string, PanelId>();
  const same: string[] = [];
  for (const p of PANELS) {
    const d = drawing(p.id);
    const twin = seen.get(d);
    if (twin) same.push(`${p.id} draws the same icon as ${twin}`);
    seen.set(d, p.id);
  }
  assert.deepEqual(same, []);
});
