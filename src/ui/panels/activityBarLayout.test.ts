/**
 * The rail as the component DRAWS it — the grouped order, the separators, the pinned
 * pair in its own area, one SVG icon per button (ruled 2026-10-03).
 *
 * ⚠ `model/railOrder.test.ts` proves the arithmetic. This proves `ActivityBar` USES it:
 * a component that went on mapping `resolveVisible` would pass every one of those tests
 * and still draw Settings in the middle of the rail with no separators at all.
 * Rendered to static markup — no effects run, so no drag, no tooltip, no store writes.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActivityBar } from "./ActivityBar";
import { VISIBLE_PANELS } from "../../panels/panels";
import { useWorkspaceStore } from "../../state/workspaceStore";
import { parseWorkspace, type Workspace } from "../../model/workspace";

/*
 * ⚠⚠ Static markup reads a zustand store through `useSyncExternalStore`'s SERVER
 * snapshot, which is the store's INITIAL state object — so a `setRailOrder` here is
 * invisible to the render, and the dragged-rail test first failed for a reason that
 * had nothing to do with the rail. The workspace a render should see is therefore put
 * on that initial object, for this file's process only.
 */
const initial = useWorkspaceStore.getInitialState() as { workspace: Workspace };
const render = (rail: { order?: string[]; hidden?: string[] } = {}) => {
  initial.workspace = parseWorkspace({ rail });
  return renderToStaticMarkup(createElement(ActivityBar, { active: null, onSelect: () => {} }));
};

/** The rail's two areas, each as its sequence of `panel:<id>` and `sep:<group>` tokens. */
function areas(html: string): { top: string[]; bottom: string[] } {
  const tokens = (from: number, to: number) =>
    [...html.slice(from, to).matchAll(/data-rail-separator="([^"]+)"|data-panel="([^"]+)"/g)].map((m) =>
      m[1] ? `sep:${m[1]}` : `panel:${m[2]}`,
    );
  const t = html.indexOf('data-rail-area="top"');
  const b = html.indexOf('data-rail-area="bottom"');
  assert.ok(t >= 0 && b > t, "the rail has no top area above a bottom area");
  return { top: tokens(t, b), bottom: tokens(b, html.length) };
}

const visible = new Set<string>(VISIBLE_PANELS.map((p) => p.id));
const panels = (ids: string[]) => ids.filter((id) => visible.has(id)).map((id) => `panel:${id}`);

test("⚠⚠ the shipped rail: grouped, a line between each group, Backups and Settings in the bottom area", () => {
  const { top, bottom } = areas(render());
  assert.deepEqual(top, [
    ...panels(["schedule", "detail", "views", "files", "rules", "automation"]),
    "sep:track",
    ...panels(["baselines", "lookahead", "quality", "recovery", "scenarios"]),
    "sep:resources",
    ...panels(["resources", "cost"]),
    "sep:output",
    ...panels(["reports", "dashboards", "packs"]),
    "sep:team",
    ...panels(["comments", "notifications", "history", "permissions", "assistant", "documents"]),
  ]);
  assert.deepEqual(bottom, panels(["backups", "settings"]));
});

test("⚠⚠ a rail dragged under the old build draws its own order, with Settings moved into the bottom area", () => {
  const { top, bottom } = areas(render({ order: ["settings", "cost", "schedule"] }));
  assert.deepEqual(top.slice(0, 3), ["panel:cost", "sep:plan", "panel:schedule"], "the dragged order was not drawn");
  assert.ok(!top.includes("panel:settings"), "Settings was drawn in the top area");
  assert.deepEqual(bottom, panels(["settings", "backups"]));
});

test("⚠ every rail button carries exactly one SVG icon, at the rail's one size — and no text glyph", () => {
  const html = render();
  const buttons = [...html.matchAll(/<button[^>]*data-panel="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)];
  assert.equal(buttons.length, VISIBLE_PANELS.length);
  for (const [, id, inner] of buttons) {
    assert.equal((inner.match(/<svg /g) ?? []).length, 1, `${id} has no single svg`);
    assert.match(inner, new RegExp(`^<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" data-rail-icon="${id}"`));
    assert.equal(inner.replace(/<[^>]*>/g, "").trim(), "", `${id} still draws text in its button`);
  }
});
