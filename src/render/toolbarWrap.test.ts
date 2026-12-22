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
import { readFileSync } from "node:fs";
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

test("the toolbar row wraps on desktop and scrolls horizontally on narrow panes via tokens.css", () => {
  assert.match(html, /<div[^>]*data-ribbon-tabs="true"[^>]*>/, "tab strip present");
  assert.match(html, /<div[^>]*data-ribbon-tray="true"[^>]*>/, "tray present");
  assert.doesNotMatch(html, /data-ribbon-tabs="true"[^>]*flex-wrap:\s*wrap/, "no inline flex-wrap overriding narrow media query on tabs");
  assert.doesNotMatch(html, /data-ribbon-tray="true"[^>]*flex-wrap:\s*wrap/, "no inline flex-wrap overriding narrow media query on tray");

  const css = readFileSync("src/theme/tokens.css", "utf8");
  assert.match(css, /\[data-ribbon-tabs="true"\]\s*\{[^}]*flex-wrap:\s*wrap/, "desktop tabs wrap");
  assert.match(css, /\[data-ribbon-tray="true"\]\s*\{[^}]*flex-wrap:\s*wrap/, "desktop tray wraps");
  assert.match(css, /@media\s*\(max-width:\s*1180px\)[\s\S]*\[data-ribbon-tray="true"\]\s*\{[^}]*flex-wrap:\s*nowrap[^}]*overflow-x:\s*auto/, "narrow tray stays single-row scrollable");
  assert.ok(html.includes("Resource load"), "control: the Resource load switch is in this toolbar");
});
