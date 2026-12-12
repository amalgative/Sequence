/**
 * A dismissal must not be drawn like the thing it dismisses.
 *
 * ⚠⚠ **Written because the defect was found THREE times in two days and every
 * guard written for it was scoped to where it was found.** `Dialog`'s Cancel
 * and Confirm were both `.btn`; the vendored updater's `Later` was `.btn`
 * beside its `Install`; and then three more turned up in panels that use a
 * PRIVATE `btn` style object, which no CSS-reading and no class-name-reading
 * guard could ever have seen. **This one is named after the defect, not after
 * the file.**
 *
 * ⚠⚠ **IT USES THE REAL TSX PARSER, AND THAT IS NOT FASTIDIOUSNESS.** Finding
 * these took two hand-rolled source scanners and BOTH were blind:
 *   · a regex for `<button\b(.*?)>` stopped at the `>` in `onClick={() => …}`,
 *     so every button with an inline handler was invisible;
 *   · a brace-walker treated the apostrophe in a `//` comment's `store's` as an
 *     opening quote and ran to the end of the file — it reported TWO buttons in
 *     a file with twelve, while its control (button counts in two other files)
 *     passed.
 * **A source scanner that does not strip comments is reading documentation as
 * data**, and this repo has now hit that three separate ways. `typescript` is a
 * dependency; there is no reason to re-derive a worse parser.
 *
 * ### What it asserts, exactly
 *
 * For every `<button>` whose literal text is a dismissal, take the other
 * buttons rendered in the same JSX parent AT THE SAME TIME, and require that at
 * least one of them is styled differently. A group where every button carries
 * the dismissal's own styling is monochrome, and one of them is discarding what
 * the person did.
 *
 * ⚠ **"At the same time" is load-bearing and was got wrong first.** An earlier
 * version compared `ProfilesSettings`' `Delete` against the `Cancel` in the
 * OTHER branch of the same ternary and called it a defect. They are never on
 * screen together. Mutually exclusive branches are excluded by walking to the
 * two buttons' common ancestor and checking whether it is a conditional they
 * enter from opposite sides.
 *
 * ⛔ **THREE THINGS THIS CANNOT SEE, and they are why driving is still owed:**
 *  1. It compares styling as SOURCE TEXT. Two different expressions that
 *     evaluate to the same appearance read as distinct here. It proves the
 *     source distinguishes them, never that the screen does.
 *
 *     ⚠⚠ **THIS IS NOT HYPOTHETICAL — IT MEANS THIS GUARD WOULD NOT HAVE FOUND
 *     ONE OF THE THREE DEFECTS IT WAS WRITTEN AFTER.** `ViewsPanel`'s Convert
 *     was `style={destructive ? … : {...btn, color: "var(--text)", borderColor:
 *     "var(--border)"}}` beside a Cancel at `style={btn}` — different source,
 *     identical paint, because the else-branch set two properties back to the
 *     values `btn` already declared. Restoring that defect leaves this test
 *     GREEN; it was mutation-proved and the mutation did not fire.
 *
 *     ⚠ A no-op-override detector WAS considered and is deliberately NOT built.
 *     Measured across all 56 `.tsx` files: **64 property overrides of a spread
 *     module-local base, 4 of which restore the base's own value, and 0 of
 *     those 4 are defects** — a selected-state toggle that still differs on
 *     `borderColor`, and `minWidth: 0` restated three times on inputs. A gate
 *     with that yield is the partial-verb sweep again, which this repo already
 *     recorded as a dead end after 22 candidates and 0 real. **The population
 *     is the reason, and it is written here so nobody re-derives it.**
 *  2. It cannot follow a class into the cascade, so a `.tool` that one day
 *     gained the accent background would still pass this test — which is why
 *     the second test below asserts that relationship directly.
 *  3. A dismissal with a DYNAMIC label (`{done ? "Close" : "Cancel"}`) has no
 *     literal text and is not examined at all.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const src = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function tsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) tsxFiles(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/**
 * ⚠ Anything that reads as walking away from what is on screen. `Back` is
 * deliberately absent — it is navigation, and a wizard's Back beside its Next
 * is not a confirm pair.
 */
const DISMISSING = /^(cancel|close|later|dismiss|discard|not now|no thanks)$/i;

interface Btn {
  file: string;
  line: number;
  label: string;
  styling: string;
  node: ts.Node;
  parent: ts.Node | null;
}

function buttonsIn(file: string): Btn[] {
  const sf = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TSX,
  );
  const out: Btn[] = [];

  const visit = (node: ts.Node, enclosing: ts.Node | null): void => {
    let inner = enclosing;
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const open = ts.isJsxElement(node) ? node.openingElement : node;
      if (open.tagName.getText(sf) === "button") {
        const attr = (name: string): string | null => {
          for (const a of open.attributes.properties) {
            if (ts.isJsxAttribute(a) && a.name.getText(sf) === name) {
              return a.initializer ? a.initializer.getText(sf) : "true";
            }
          }
          return null;
        };
        let label = "";
        if (ts.isJsxElement(node)) {
          for (const c of node.children) if (ts.isJsxText(c)) label += c.text;
        }
        // ⚠ `(bare)` rather than "" — a button with NO styling is a real state
        // with a real appearance (`tokens.css`'s native-control rule), and two
        // bare buttons beside each other ARE identical. `RowDetailPanel`'s
        // Post and Cancel were exactly that.
        const styling =
          [attr("className") && `class=${attr("className")}`, attr("style") && `style=${attr("style")}`]
            .filter(Boolean)
            .join(" ")
            .replace(/\s+/g, " ")
            .trim() || "(bare)";
        out.push({
          file: relative(src, file),
          line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
          label: label.replace(/\s+/g, " ").trim(),
          styling,
          node,
          parent: enclosing,
        });
      }
      inner = node;
    }
    ts.forEachChild(node, (c) => visit(c, inner));
  };
  visit(sf, null);
  return out;
}

/** The chain of ancestors from `node` up to the source file, nearest first. */
function ancestry(node: ts.Node): ts.Node[] {
  const chain: ts.Node[] = [];
  for (let n: ts.Node | undefined = node; n; n = n.parent) chain.push(n);
  return chain;
}

/**
 * Whether two nodes can be on screen together.
 *
 * ⚠ False only when their nearest common ancestor is a conditional and they
 * enter it from opposite sides — a ternary's two branches, or the two arms of
 * `a ? x : y`. `&&` is NOT treated as exclusive: `{flag && <button/>}` beside a
 * sibling button renders both whenever `flag` holds, which is the case the
 * guard is for.
 */
function simultaneous(a: ts.Node, b: ts.Node): boolean {
  const chainA = ancestry(a);
  const chainB = ancestry(b);
  const setB = new Set(chainB);
  const lcaIndex = chainA.findIndex((n) => setB.has(n));
  if (lcaIndex < 0) return true;
  const lca = chainA[lcaIndex];
  if (!ts.isConditionalExpression(lca)) return true;
  const childA = chainA[lcaIndex - 1];
  const childB = chainB[chainB.indexOf(lca) - 1];
  if (!childA || !childB) return true;
  const side = (child: ts.Node): "t" | "f" | "?" =>
    child === lca.whenTrue ? "t" : child === lca.whenFalse ? "f" : "?";
  const sa = side(childA);
  const sb = side(childB);
  return !(sa !== "?" && sb !== "?" && sa !== sb);
}

const all = tsxFiles(join(src, "")).flatMap(buttonsIn);

test("⚠⚠ a dismissing action is never the only weight in its button group", () => {
  /**
   * ⚠⚠ **The blindness control, and it is not optional.** Both hand-rolled
   * predecessors of this test reported a clean tree while silently seeing a
   * fraction of the buttons. An instrument that finds nothing and an instrument
   * that finds no PROBLEM read identically from the outside.
   */
  assert.ok(all.length > 150, `found only ${all.length} <button> elements — this test has gone blind`);
  const dismissals = all.filter((b) => DISMISSING.test(b.label));
  assert.ok(
    dismissals.length >= 8,
    `found only ${dismissals.length} dismissing buttons — the label list or the parse has gone blind`,
  );
  /**
   * ⚠ A KNOWN POSITIVE, by construction: `Dialog`'s footer is the canonical
   * confirm pair and must be visible to this test as a two-button group. If it
   * stops being found, the grouping logic has broken and every silence below
   * means nothing.
   */
  const dialogCancel = dismissals.find((b) => b.file === "common/Dialog.tsx");
  assert.ok(dialogCancel, "common/Dialog.tsx's Cancel was not found — the parse or the label list is wrong");
  assert.ok(
    all.some((o) => o !== dialogCancel && o.parent === dialogCancel!.parent),
    "common/Dialog.tsx's Cancel was found with no sibling button — the grouping logic is broken",
  );

  const monochrome: string[] = [];
  for (const d of dismissals) {
    const siblings = all.filter(
      (o) => o !== d && o.parent === d.parent && simultaneous(o.node, d.node),
    );
    if (siblings.length === 0) continue; // a lone dismissal has nothing to be confused with
    if (siblings.every((s) => s.styling === d.styling)) {
      monochrome.push(
        `${d.file}:${d.line} "${d.label}" is styled ${d.styling} and so is every button beside it ` +
          `(${siblings.map((s) => `"${s.label || "«dynamic»"}"`).join(", ")})`,
      );
    }
  }

  assert.deepEqual(
    monochrome,
    [],
    "a dismissing action renders identically to the action beside it — the person cannot tell " +
      "the button that keeps their work from the one that throws it away. Give the affirming " +
      "action weight: `ui/buttonWeight.ts`'s `affirming` for an inline style, or `.btn` beside " +
      "`.tool` where the surface uses classes",
  );
});

test("⚠ the neutral and affirming CLASSES still differ in appearance", () => {
  /**
   * ⚠⚠ **The test above cannot see this, and that is exactly how the vendored
   * updater's bug survived a conforming host.** `Dialog` renders `tool` beside
   * `btn` — two different strings, so the source-text comparison is satisfied
   * — and they would still be the same button if `.tool` ever gained the accent
   * background. **A list of names cannot promise an appearance; what these
   * surfaces depend on is a RELATIONSHIP**, so the relationship is asserted
   * where it actually lives.
   *
   * ⚠ Comments are stripped before reading. `tokens.css` carries a long note
   * ABOUT `.btn-primary` above the rules here, and `updaterClasses.test.ts` was
   * BROKEN when written by reading that prose as a definition.
   */
  const css = readFileSync(join(src, "theme/tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  const ruleFor = (cls: string): string => {
    // ⚠ Anchored at both ends: without `(?![\w-])`, `.btn` matches inside
    // `.btn-primary` and a compound rule would answer for the base one.
    const m = css.match(new RegExp(`\\.${cls}(?![\\w-])\\s*\\{([^}]*)\\}`));
    assert.ok(m, `no \`.${cls}\` rule in tokens.css — this test has gone blind`);
    return m![1];
  };
  const backgroundOf = (rule: string): string => {
    const m = rule.match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/);
    assert.ok(m, `no background declared — cannot compare weights`);
    return m![1].trim();
  };

  const neutral = backgroundOf(ruleFor("tool"));
  const affirming = backgroundOf(ruleFor("btn"));
  assert.notEqual(
    neutral,
    affirming,
    "`.tool` and `.btn` now paint the same background, so every Cancel/Confirm pair in the " +
      "product renders as two identical buttons. They are the neutral and affirming weights " +
      "and the difference between them is the whole point",
  );
});

test("⚠ no host maps the chooser's neutral and affirming classes to the same thing", () => {
  /**
   * ⚠ The third route to the same defect, and neither test above reaches it.
   * `common/FileChooser` is host-agnostic on purpose — it renders
   * `{neutralButtonClass}` and `{affirmingButtonClass}`, which are two distinct
   * STRINGS whatever they are set to, so the source-text comparison always
   * passes. The distinction only exists if the host supplies two different
   * values, and the host is `ui/FileDialog.tsx`.
   */
  const hosts = tsxFiles(join(src, "")).filter((f) =>
    readFileSync(f, "utf8").includes("neutralButtonClass"),
  );
  const mappings: Array<[string, string, string]> = [];
  for (const f of hosts) {
    const text = readFileSync(f, "utf8");
    const n = text.match(/neutralButtonClass=(?:"([^"]*)"|\{([^}]*)\})/);
    const a = text.match(/affirmingButtonClass=(?:"([^"]*)"|\{([^}]*)\})/);
    if (n && a) mappings.push([relative(src, f), (n[1] ?? n[2]).trim(), (a[1] ?? a[2]).trim()]);
  }
  assert.ok(mappings.length > 0, "no host passes both chooser button classes — this test has gone blind");
  assert.deepEqual(
    mappings.filter(([, n, a]) => n === a),
    [],
    "a host maps the file chooser's neutral and affirming buttons to the same class, so its " +
      "Cancel and its Save render identically",
  );
});
