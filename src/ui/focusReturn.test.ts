/**
 * Focus after a click on the chrome — `focusReturn.ts`. The rule is decided without a DOM, so it
 * is tested with plain objects; the second test pins that the toolbar, its More menu and the menu
 * bar actually ASK it, because a right rule nobody calls is the defect this was found as.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { focusBackTo, type FocusScene } from "./focusReturn";

type El = { name: string; chrome?: boolean; gone?: boolean };
const body: El = { name: "body" };
const grid: El = { name: "grid" };
const button: El = { name: "Add row", chrome: true };
const panelInput: El = { name: "search input" };
const scene = (patch: Partial<FocusScene<El>>): FocusScene<El> => ({
  active: body,
  isBody: (e) => e === body,
  inChrome: (e) => !!e.chrome,
  remembered: null,
  isAttached: (e) => !e.gone,
  grid,
  ...patch,
});
const to = (s: Partial<FocusScene<El>>) => focusBackTo(scene(s))?.name ?? "stay";

test("⛔ focus left ON the button that was clicked goes back to where it was — so Space does not press it again", () => {
  const cell: El = { name: "a grid cell" };
  assert.equal(to({ active: button, remembered: cell }), "a grid cell");
  assert.equal(to({ active: button, remembered: null }), "grid", "nothing remembered: the grid");
});

test("⛔ focus dropped to <body> (a menu that unmounted) goes back too", () => {
  assert.equal(to({ active: body, remembered: null }), "grid");
  assert.equal(to({ active: null, remembered: null }), "grid", "nothing focused at all");
});

test("⚠ focus that something the action OPENED has taken is left alone", () => {
  assert.equal(to({ active: panelInput, remembered: grid }), "stay");
});

test("⚠ a remembered element that has gone, or was chrome or <body>, is not returned to", () => {
  assert.equal(to({ active: button, remembered: { name: "old", gone: true } }), "grid");
  assert.equal(to({ active: body, remembered: { name: "More tools", chrome: true } }), "grid");
  assert.equal(to({ active: body, remembered: body }), "grid");
  assert.equal(to({ active: body, remembered: null, grid: null }), "stay", "no grid on screen: nowhere to send it");
});

test("⛔ the toolbar, its More menu and the menu bar all give focus back — and a KEYBOARD press keeps it", () => {
  const parse = (file: string) => {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    return ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  };
  /** The source text of the named `const` in a file — parsed, so comments are not read as code. */
  const constText = (sf: ts.SourceFile, name: string): string => {
    let out = "";
    const walk = (n: ts.Node) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer) out = n.initializer.getText(sf);
      n.forEachChild(walk);
    };
    walk(sf);
    assert.ok(out, `no const ${name} in ${sf.fileName}`);
    return out.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  };
  const attrs = (sf: ts.SourceFile, attr: string): string[] => {
    const out: string[] = [];
    const walk = (n: ts.Node) => {
      if (ts.isJsxAttribute(n) && n.name.getText(sf) === attr && n.initializer) out.push(n.initializer.getText(sf));
      n.forEachChild(walk);
    };
    walk(sf);
    return out;
  };

  const toolbar = parse("./AppToolbar.tsx");
  const run = constText(toolbar, "run");
  assert.match(run, /byPointer && giveBack\(\)/, "a toolbar button does not give focus back");
  assert.ok((run.match(/done\(\)/g) ?? []).length >= 3, "a refused or declined toolbar action keeps focus on the button");
  // ⚠ `e.detail` is passed on as the CLICK COUNT too (2026-10-07) — Copy formatting's double-click.
  assert.ok(attrs(toolbar, "onClick").some((a) => /run\(item, e\.detail > 0[,)]/.test(a)), "a button does not tell a pointer click from a key press");
  assert.ok(attrs(toolbar, "onClose").some((a) => /giveBack\(\)/.test(a)), "the More menu does not give focus back when it closes");
  assert.ok(attrs(toolbar, "onPointerDownCapture").some((a) => /focusWorthRemembering/.test(a)), "the toolbar never remembers where focus was");

  // Hidden while it held focus: the effect on `hidden` sends focus back from <body>.
  let hideEffect = "";
  const findEffect = (n: ts.Node) => {
    if (ts.isCallExpression(n) && n.expression.getText(toolbar) === "useEffect" && /\[hidden\]\s*$/.test(n.arguments[1]?.getText(toolbar) ?? "")) {
      const body = n.arguments[0]!.getText(toolbar);
      if (/giveFocusBack\(/.test(body)) hideEffect = body;
    }
    n.forEachChild(findEffect);
  };
  findEffect(toolbar);
  assert.match(hideEffect, /hidden && !wasHidden\.current && document\.activeElement === document\.body\) giveFocusBack\(/, "hiding the toolbar with focus in it leaves focus on <body>");

  const menu = parse("./MenuBar.tsx");
  assert.match(constText(menu, "run"), /finally\s*\{\s*giveFocusBack\(/, "a menu item does not give focus back");
  assert.ok(attrs(menu, "onMouseDown").some((a) => /focusWorthRemembering/.test(a)), "the menu bar never remembers where focus was");
});
