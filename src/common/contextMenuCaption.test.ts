/**
 * A context menu CAPTION is text, not an item (decided 2026-10-06 — the Gantt bar menu's
 * "No rule styles this bar" was a greyed item, and a greyed item reads as an action switched off).
 *
 * ⚠ Rendered to static markup through `ContextMenuRow` — the menu itself portals to
 * `document.body`, which a static render cannot follow. Each caption assertion sits beside an ITEM
 * control rendered the same way, so a row that lost its kind fails one side or the other.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ContextMenuRow, type ContextMenuItem } from "./ContextMenu";

const row = (item: Partial<ContextMenuItem>) =>
  renderToStaticMarkup(createElement(ContextMenuRow, { item: { label: "Words", onClick: () => {}, ...item }, onClose: () => {} }));

test("a caption is NOT a menu item — no menuitem role, no greyed state, its own dim class", () => {
  const caption = row({ label: "No rule styles this bar", caption: true });
  assert.ok(caption.includes("No rule styles this bar"), "the caption's words are drawn");
  assert.doesNotMatch(caption, /role="menuitem"/, "a caption is announced as a menu item");
  assert.doesNotMatch(caption, /aria-disabled/, "a caption is announced as a disabled item");
  assert.doesNotMatch(caption, /uisel-option/, "a caption takes the item's hover highlight");
  assert.match(caption, /class="context-menu-caption"/);
  assert.match(caption, /role="presentation"/);
});

test("control: an item — live or greyed — IS a menu item, so the caption test is reading the kind", () => {
  assert.match(row({ label: "Revert to rule" }), /role="menuitem"[^>]*class="uisel-option"/);
  const greyed = row({ label: "Unlink…", disabled: true, title: "No links." });
  assert.match(greyed, /role="menuitem"/);
  assert.match(greyed, /aria-disabled="true"/);
  assert.match(greyed, /class="uisel-option disabled"/);
});

test("the caption keeps a divider above it when asked", () => {
  assert.match(row({ caption: true, separatorBefore: true }), /border-top:1px solid var\(--border\)/);
  assert.doesNotMatch(row({ caption: true }), /border-top/, "control: no divider when not asked");
});
