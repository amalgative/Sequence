/**
 * The view toolbar (filter, zoom, timescale, links, underlay, Resource load) fits a NARROW view.
 *
 * Found driving the 0.6.4 sweep (2026-10-06): in a 1024×700 window with a rail panel open — the
 * Look-ahead, say — the view is about 650 px wide, and the toolbar's one unbreakable row ran off its
 * right edge: the Resource load switch's label was outside the window and could not be read or
 * clicked. It now WRAPS onto a second line instead.
 *
 * ⚠ Rendered to static markup, so this reads the styles the component SETS — there is no layout
 * engine here to measure a wrap with. The sweep's screenshots at 1024×700 are where it is seen.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Toolbar } from "./Toolbar";

const html = renderToStaticMarkup(
  createElement(Toolbar, {
    shown: 8,
    matched: 8,
    total: 8,
    pxPerDay: 14,
    setPxPerDay: () => {},
    linkMode: "all",
    setLinkMode: () => {},
    scaleLabel: "month / week",
  }),
);

/** The `style` attribute of the first element matching `open`. */
const styleOf = (open: RegExp): string => {
  const m = html.match(open);
  assert.ok(m, `no element matching ${open}`);
  return (m![0].match(/style="([^"]*)"/) ?? [, ""])[1]!;
};

test("the toolbar row wraps rather than running off the view's right edge", () => {
  const tabs = styleOf(/<div[^>]*data-ribbon-tabs="true"[^>]*>/);
  const tray = styleOf(/<div[^>]*data-ribbon-tray="true"[^>]*>/);
  assert.match(tabs, /flex-wrap:\s*wrap/, `the toolbar's tab strip does not wrap: ${tabs}`);
  assert.match(tray, /flex-wrap:\s*wrap/, `the toolbar's tray does not wrap: ${tray}`);
  assert.ok(html.includes("Resource load"), "control: the Resource load switch is in this toolbar");
});
