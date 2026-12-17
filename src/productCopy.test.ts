/**
 * Every string a user can read carries no engineering notation.
 *
 * ⚠⚠ **THIS REPLACES THREE NARROWER GUARDS BECAUSE THEY KEPT MISSING THE NEXT
 * INSTANCE.** On 2026-08-30 the same defect — a note written for the next
 * developer, displayed to a customer — was found three times in three places:
 *
 * 1. `PLANNED_SECTIONS.waitingOn` — 16 rows, 10 with `§`, longest 417 chars.
 * 2. `UNWIRED.why` and `.title` — found by DRIVING, because a `§` grep over
 *    `.tsx` could not see a data table in `.ts`.
 * 3. `SettingDef.unapplied` — found in use: the Agent section read
 *    strangely. Four rows repeating one 203-character paragraph with a `§`, two
 *    backticked identifiers and a roadmap number.
 *
 * ⚠⚠ **EACH GUARD I WROTE WAS SCOPED TO WHERE I HAD ALREADY FOUND THE BUG** —
 * one named `PLANNED_SECTIONS`, one named `UNWIRED`, one scanned `.tsx` while
 * the data lived in `.ts`. Three guards, none of which could catch the next one.
 *
 * ⛔ **SO THE DEFAULT IS INVERTED HERE.** This does not name the fields to
 * check. It walks the whole settings model and treats **every string as product
 * copy unless its field is explicitly declared engineering**. A field added
 * tomorrow is checked by default; forgetting to exempt something is a loud test
 * failure, while forgetting to include something — the failure that actually
 * happened, three times — is no longer possible.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PLANNED_SECTIONS, SETTINGS_TREE } from "./model/settingsTree";
import { HANDLED_ELSEWHERE, UNWIRED } from "./keys/defaults";
import { DETAIL_SECTIONS } from "./model/rowDetail";
import { PANELS } from "./panels/panels";
import "./conductor/actions";
import { conductor } from "./conductor/conductor";

/**
 * Fields that are NOT shown to a user, and why each is safe.
 *
 * ⚠ Every entry is a CLAIM that the field never reaches a screen, and the
 * claim is what a reviewer should check. `spec` is the one to watch: it IS
 * rendered, but only through `SpecRef`/`showSpecRefs`, which withholds it from
 * a shipped build — see `specRef.ts`. It is exempt because it is GATED, not
 * because it is hidden.
 */
const ENGINEERING_FIELDS = new Set([
  "id", "path", "value", "kind", "scope", "surface", "group",
  "note",   // the deliberate escape hatch — `waitingOn`/`why`'s twin
  "spec",   // rendered ONLY through the channel gate
  "min", "max", "step", "built",
  "stage",  // PANELS' visibility tier — a `Stage`, never rendered as prose
  "key",    // UNWIRED's chord, e.g. "Mod+G" — shown, but it is a keystroke
]);

/** Every string in the model whose field is not declared engineering. */
function productCopy(): { where: string; field: string; text: string }[] {
  const out: { where: string; field: string; text: string }[] = [];
  const walk = (node: unknown, where: string) => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${where}[${i}]`));
    if (node === null || typeof node !== "object") return;
    for (const [field, v] of Object.entries(node as Record<string, unknown>)) {
      if (typeof v === "string") {
        if (!ENGINEERING_FIELDS.has(field)) out.push({ where, field, text: v });
      } else walk(v, `${where}.${field}`);
    }
  };
  walk(SETTINGS_TREE, "SETTINGS_TREE");
  walk(PLANNED_SECTIONS, "PLANNED_SECTIONS");
  walk(UNWIRED, "UNWIRED");
  walk(DETAIL_SECTIONS, "DETAIL_SECTIONS");
  walk(PANELS, "PANELS");
  return out;
}

/**
 * The IMPORT/EXPORT FIDELITY REPORT — a fourth source, and the one no walk of a
 * data structure could ever have reached.
 *
 * ⚠⚠ **Its strings are not in a table; they are ~53 arguments at call sites
 * across the importers and exporters.** `ReportBuilder.dropped(what, detail)`
 * is called from `csv.ts`, `xlsx.ts`, `ics.ts`, `scheduleXml.ts` and others, and
 * `App.tsx` renders every non-carried entry's `detail` verbatim to whoever ran
 * the import. §17.3 requires the report be shown before an import commits.
 *
 * ⚠⚠ **Found because Amalgative Draft 51 CORRECTED a claim they had already
 * sent me.** Their first version blamed a syntactic position; the corrected one
 * was the mechanism: *a guard that judges each literal alone cannot see a
 * sentence assembled from short fragments.* Sequence's other assembly point —
 * the Gantt's spoken selection announcement — turned out to be covered, because
 * `selectionSpeech.test.ts` asserts the finished utterance. This one was not
 * covered at all and had no test file of any kind. **Ten of its 53 fragments
 * were showing clause references and backticked identifiers to users.**
 *
 * ⚠ It parses with the real TypeScript API rather than a regex, and reads only
 * the RENDERED text: for a template literal it takes the literal spans and not
 * `getText()`, **because `getText()` includes the enclosing backticks and my
 * first measurement counted six of those as backticks a user reads.** Reporting
 * 16 when the answer was 10 is the same fault in the same hour as the one
 * Draft wrote to correct — read what a person reads, not what the source says.
 */
/**
 * The CONDUCTOR'S SUMMARIES — a fifth source, and the largest surface this
 * guard did not reach.
 *
 * ⚠⚠ **193 action descriptions render in the command palette and as menu
 * tooltips, and 169 of them carried engineering notation** — clause
 * references, backticked parameter names, `plan.md` decision ids — including
 * one of 1,029 characters opening with a clause number. This guard walked five
 * model tables and the conductor was not one of them, so the largest
 * person-facing text in the product was the one place nothing was looking.
 *
 * ⚠ Fixed by SPLITTING the field, as ruled, the same remedy `waitingOn`
 * got: `description` keeps every word for the agent, `summary` is the sentence
 * a person reads. **Only `summary` is checked here** — `description` is exempt
 * for the same reason `note` is, and the exemption is a claim that it never
 * reaches a screen. That claim is only true while the palette and the menu
 * read `summary`, which is what the wiring assertion below pins.
 */
function actionCopy(): { where: string; field: string; text: string }[] {
  return conductor.list().map((a) => ({ where: `action ${a.name}`, field: "summary", text: a.summary }));
}

const FIDELITY_METHODS = new Set(["carried", "approximated", "dropped", "preserved"]);

function fidelityCopy(): { where: string; field: string; text: string }[] {
  const root = resolve(dirname(fileURLToPath(import.meta.url)));
  const files: string[] = [];
  (function walk(dir: string) {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p);
    }
  })(join(root, "io"));

  const out: { where: string; field: string; text: string }[] = [];
  for (const file of files) {
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        FIDELITY_METHODS.has(node.expression.name.getText(sf))
      ) {
        const method = node.expression.name.getText(sf);
        for (const arg of node.arguments) {
          let text: string | null = null;
          if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) text = arg.text;
          // ⚠ Literal spans only — the backticks and the `${…}` are syntax.
          else if (ts.isTemplateExpression(arg))
            text = arg.head.text + arg.templateSpans.map((s) => s.literal.text).join(" ");
          if (text === null) continue;
          const line = sf.getLineAndCharacterOfPosition(arg.getStart(sf)).line + 1;
          out.push({ where: `${relative(root, file)}:${line}`, field: method, text });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

test("⛔ no user-facing string carries engineering notation", () => {
  const banned: [RegExp, string][] = [
    [/§/, "a spec clause reference"],
    [/`/, "a backticked identifier"],
    [/[⚠⛔]/, "a warning glyph"],
    [/\bROADMAP\b/, "a roadmap number"],
    [/\b(?:plan\.md|spec\.md|keymap\.md|ROADMAP\.md)\b/, "a repository filename"],
    // ⚠ plan.md DECISION IDS — `A8`, `D13`. Found in `blockedBy` LAST, in a
    // sweep explicitly for this family, because a decision id is not a `§` and
    // nothing was looking for one. Naming a defect family does not tell you
    // every notation it wears.
    [/(?:^|[\s(])[AD]\d{1,2}(?:[\s),.]|$)/, "a plan.md decision id"],
  ];
  const bad: string[] = [];
  // ⚠ The fidelity fragments are checked by the SAME list. A second guard with
  // its own copy of the banned patterns is how this family got three guards
  // that each missed the next instance.
  for (const { where, field, text } of [...productCopy(), ...fidelityCopy(), ...actionCopy()]) {
    for (const [re, what] of banned) {
      if (re.test(text)) bad.push(`${where}.${field} contains ${what}: ${text.slice(0, 70)}`);
    }
  }
  assert.deepEqual(bad, [], "these are shown to users — move the detail to `note`, or gate it with specRef()");
});

test("⛔⛔ no human surface renders an action's `description`", () => {
  /**
   * ⚠⚠ **THE EXEMPTION ABOVE IS A CLAIM, AND THIS IS THE CLAIM.**
   * `description` is excused from the notation check because it is the AGENT's
   * text and a person never sees it. That is only true while the palette and
   * the menu read `summary` — and it was FALSE until 2026-08-30, when both read
   * `description` and 169 of 193 carried notation.
   *
   * ⚠ **An exemption nobody checks is how this defect lived.** `spec` is exempt
   * because `showSpecRefs` gates it; this one is exempt because of two lines of
   * wiring, and two lines of wiring are exactly what a refactor changes without
   * noticing. So the wiring is asserted rather than trusted.
   *
   * ⚠ Comments are stripped first. This file's own docblocks discuss
   * `.description` at length, and a scanner that cannot tell code from prose
   * would read its own explanation as a violation — the fault this repo has now
   * hit in four separate instruments.
   */
  const surfaces = ["ui/CommandPalette.tsx", "ui/MenuBar.tsx"];
  const offenders: string[] = [];
  for (const rel of surfaces) {
    const text = readFileSync(join(resolve(dirname(fileURLToPath(import.meta.url))), rel), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "");
    // ⚠ Anchored on the shapes that actually render an ACTION's description —
    // `tool.description` and `…find(…)?.description`. A bare `.description`
    // would also match a column's or a view's, which are different fields.
    for (const m of text.matchAll(/\b(tool|action|a)\??\.(description)\b/g)) {
      offenders.push(`${rel} renders ${m[0]}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "a person-facing surface is rendering an action's agent-facing `description` again — " +
      "use `summary`, or the exemption in ENGINEERING_FIELDS above stops being true",
  );

  // ⚠ Control: the assertion must be able to see these files at all.
  const palette = readFileSync(
    join(resolve(dirname(fileURLToPath(import.meta.url))), "ui/CommandPalette.tsx"),
    "utf8",
  );
  assert.ok(palette.includes("tool.summary"), "CommandPalette does not read `summary` — this test has gone blind");
});

test("⚠ no user-facing string is longer than a person will read", () => {
  /**
   * ⚠ A CEILING, not a style preference. `waitingOn` reached 417 characters and
   * `unapplied` 230 — paragraphs of argument inside a list item. The number is
   * set from what the model actually holds today plus headroom, so it bites the
   * next 400-character essay and not the honest long sentence.
   */
  const over = productCopy()
    .filter(({ text }) => text.length > 200)
    .map(({ where, field, text }) => `${where}.${field} is ${text.length} chars`);
  assert.deepEqual(over, [], "move the detail to `note`");
});

test("⚠⚠ the guard is walking something, and every exemption still covers a real field", () => {
  /**
   * ⚠ Two controls, because this test's failure mode is silence. A walker that
   * matched nothing would pass every assertion above perfectly.
   */
  const all = productCopy();
  assert.ok(all.length > 100, `only found ${all.length} user-facing strings — the walker has gone blind`);
  assert.ok(all.some((s) => s.field === "hint"), "no hints found — the walker is not reaching settings");
  if (PLANNED_SECTIONS.length > 0) {
    assert.ok(all.some((s) => s.field === "waitingOn"), "not reaching PLANNED_SECTIONS");
  }
  assert.ok(all.some((s) => s.field === "why"), "not reaching UNWIRED");
  assert.ok(all.some((s) => s.field === "blockedBy"), "not reaching DETAIL_SECTIONS");
  assert.ok(all.some((s) => s.where.startsWith("PANELS")), "not reaching PANELS");

  /**
   * ⚠ The fidelity source needs its own controls: it reads the FILESYSTEM, so
   * it fails silently in a way the model walk cannot — a moved directory or a
   * renamed builder method yields zero fragments and a perfectly green suite.
   */
  /**
   * ⚠ The conductor source, with the control that matters: every action must
   * HAVE a summary. A missing one would be an empty string that passes every
   * notation check perfectly.
   */
  const acts = actionCopy();
  assert.ok(acts.length > 150, `only found ${acts.length} actions — the registry did not load`);
  const empty = acts.filter((a) => a.text.trim().length < 12).map((a) => a.where);
  assert.deepEqual(empty, [], "these actions have no usable summary, so the palette shows a blank line");
  const tooLong = acts.filter((a) => a.text.length > 130).map((a) => `${a.where} is ${a.text.length} chars`);
  assert.deepEqual(tooLong, [], "a palette row is one line — move the detail to `description`");

  const fid = fidelityCopy();
  assert.ok(fid.length > 30, `only found ${fid.length} fidelity fragments — the parse has gone blind`);
  assert.ok(fid.some((s) => s.field === "dropped"), "not reaching dropped() calls");
  assert.ok(fid.some((s) => s.field === "approximated"), "not reaching approximated() calls");
  assert.ok(
    fid.some((s) => s.where.includes("csv.ts")) && fid.some((s) => s.where.includes("scheduleXml.ts")),
    "not reaching both an exporter and an importer",
  );
  /**
   * ⛔ **The control for the extraction fault that produced a wrong number.**
   * `scheduleXml.ts` builds fidelity details with template literals. If this ever
   * reads `getText()` again, their enclosing backticks arrive as content and
   * every one of them reports as a backticked identifier.
   */
  assert.deepEqual(
    fid.filter((s) => s.text.startsWith("`") || s.text.includes("${")),
    [],
    "a template literal's own syntax is being read as text a user sees",
  );

  /**
   * ⛔ And the inverse: an exemption naming a field nothing has is a hole nobody
   * is watching — it goes on excusing a name while a real field slips in beside
   * it. Same rule `licensingVendorDrift`'s `LOCALLY_OWNED` list follows.
   */
  const seen = new Set<string>();
  const collect = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(collect);
    if (node === null || typeof node !== "object") return;
    for (const [f, v] of Object.entries(node as Record<string, unknown>)) {
      seen.add(f);
      if (typeof v !== "string") collect(v);
    }
  };
  [SETTINGS_TREE, PLANNED_SECTIONS, UNWIRED, DETAIL_SECTIONS, PANELS].forEach(collect);
  const stale = [...ENGINEERING_FIELDS].filter((f) => !seen.has(f));
  assert.deepEqual(stale, [], "these exemptions name fields nothing has — drop them or fix the name");
});

/**
 * ⛔ INTERNAL DOCUMENT REFERENCES — `ROADMAP 2.10`, `plan.md D11`, `spec.md §4.9`,
 * `§5.5`, `invariant 9`, `keymap.md`, `HANDOFF`, `updates.md`.
 *
 * ⚠⚠ **Decided 2026-10-02: the roadmap references in many feature descriptions
 * come out for the next release — and the ruling covered ALL internal refs,
 * not only the roadmap.** The guards above covered the person-facing
 * `summary` and exempted `description` as the agent's text. But `description` is
 * ALSO the "What it does" column of the published COMMAND_REGISTER.html, and the
 * zod `.describe()` texts reach every MCP client — 250-odd strings citing documents
 * no reader of them has been given.
 *
 * ⚠ Two walks, because each sees what the other cannot:
 * 1. the RUNTIME registry — every action's title, summary, description and every
 *    parameter description in its JSON Schema, plus the keymap tables the register
 *    renders; and
 * 2. a SOURCE scan of every string literal, template span and JSX text under
 *    `src/` — the refusal messages, tooltips and column descriptions that live at
 *    call sites rather than in any table (the same lesson `fidelityCopy` records).
 *
 * ⚠ Paper sizes are why the decision-id pattern is narrow: `A3 landscape` is a
 * page, `(A5)` and `plan.md A16` are decisions. Bare `D12` and `A13`–`A19` have
 * no other meaning here.
 */
const INTERNAL_REFS: [RegExp, string][] = [
  [/\bROADMAP/, "a roadmap reference"],
  [/\b(?:plan|spec|keymap|updates|HANDOFF)\.md\b/, "an internal document's filename"],
  [/\bHANDOFF\b/, "a handoff reference"],
  [/§/, "a spec clause mark"],
  [/\binvariants? \d/i, "a plan.md invariant number"],
  [/\((?:plan\.md )?[AD]\d{1,2}\)|\bD\d{1,2}\b|\bA(?:[5-9]|1\d)\b/, "a plan.md decision id"],
];

function internalRefs(text: string): string[] {
  return INTERNAL_REFS.filter(([re]) => re.test(text)).map(([, what]) => what);
}

/** Every `description` anywhere in a JSON Schema — the zod `.describe()` texts. */
function schemaDescriptions(node: unknown, where: string, out: { where: string; text: string }[]): void {
  if (Array.isArray(node)) return node.forEach((n, i) => schemaDescriptions(n, `${where}[${i}]`, out));
  if (node === null || typeof node !== "object") return;
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === "description" && typeof v === "string") out.push({ where, text: v });
    else schemaDescriptions(v, `${where}.${k}`, out);
  }
}

function registryCopy(): { where: string; text: string; source: string }[] {
  const out: { where: string; text: string; source: string }[] = [];
  for (const a of conductor.manifest()) {
    out.push({ where: `${a.name}.title`, text: a.title, source: "action" });
    out.push({ where: `${a.name}.summary`, text: a.summary, source: "action" });
    out.push({ where: `${a.name}.description`, text: a.description, source: "action" });
    const params: { where: string; text: string }[] = [];
    schemaDescriptions(a.inputSchema, `${a.name}.params`, params);
    for (const p of params) out.push({ ...p, source: "param" });
  }
  for (const h of HANDLED_ELSEWHERE) {
    out.push({ where: `HANDLED_ELSEWHERE ${h.key}.title`, text: h.title, source: "keymap" });
    out.push({ where: `HANDLED_ELSEWHERE ${h.key}.where`, text: h.where, source: "keymap" });
  }
  for (const s of productCopy()) out.push({ where: `${s.where}.${s.field}`, text: s.text, source: "model" });
  return out;
}

/**
 * Where a clause reference is ALLOWED in source, and why each is safe.
 *
 * ⚠ `spec` is rendered only through `specRef`/`<SpecRef>`, whose gate is
 * `showSpecRefs(channel)`. `note` is the engineering escape hatch the tables above
 * already exempt. Everything else is checked.
 */
const GATED_PROPERTIES = new Set(["spec", "note"]);

function isGated(node: ts.Node, sf: ts.SourceFile): boolean {
  let n: ts.Node = node;
  // Climb through string assembly: "a" + "b", (…), `…${x}…`.
  while (
    n.parent &&
    (ts.isBinaryExpression(n.parent) ||
      ts.isParenthesizedExpression(n.parent) ||
      ts.isTemplateSpan(n.parent) ||
      ts.isTemplateExpression(n.parent))
  ) {
    n = n.parent;
  }
  const p = n.parent;
  if (!p) return false;
  if ((ts.isPropertyAssignment(p) || ts.isJsxAttribute(p)) && GATED_PROPERTIES.has(p.name.getText(sf))) return true;
  if (ts.isCallExpression(p) && p.expression.getText(sf) === "specRef" && p.arguments[0] === n) return true;
  if (ts.isJsxElement(p) && p.openingElement.tagName.getText(sf) === "SpecRef") return true;
  if (ts.isJsxExpression(p) && p.parent && ts.isJsxElement(p.parent) && p.parent.openingElement.tagName.getText(sf) === "SpecRef")
    return true;
  return false;
}

function sourceLiterals(): { where: string; text: string; gated: boolean }[] {
  const root = resolve(dirname(fileURLToPath(import.meta.url)));
  const files: string[] = [];
  (function walk(dir: string) {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p)) files.push(p);
    }
  })(root);
  const out: { where: string; text: string; gated: boolean }[] = [];
  for (const file of files) {
    const sf = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const visit = (node: ts.Node): void => {
      let text: string | null = null;
      // ⚠ `.text`, never `getText()` — the rendered characters, not the quotes,
      // and with `\u00a7` already decoded to the § a person would see.
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)) text = node.text;
      else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) text = node.text;
      if (text) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        const owner = ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) ? node.parent : node;
        out.push({ where: `${relative(root, file)}:${line}`, text, gated: isGated(owner, sf) });
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

test("⛔⛔ no action, parameter or register row names an internal document", () => {
  const all = registryCopy();
  // ⚠ Controls first: a walker that reached nothing would pass perfectly.
  const actions = all.filter((s) => s.source === "action" && s.where.endsWith(".description"));
  const params = all.filter((s) => s.source === "param");
  assert.ok(actions.length > 150, `only ${actions.length} action descriptions — the registry did not load`);
  assert.ok(params.length > 120, `only ${params.length} parameter descriptions — the JSON Schema walk has gone blind`);
  assert.ok(all.some((s) => s.source === "keymap"), "not reaching HANDLED_ELSEWHERE");
  assert.ok(all.some((s) => s.source === "model"), "not reaching the settings and panel tables");

  const bad = all.flatMap(({ where, text }) =>
    internalRefs(text).map((what) => `${where} contains ${what}: ${text.slice(0, 90)}`),
  );
  assert.deepEqual(
    bad,
    [],
    "these reach the palette, the published register or an agent — say the plain-English point instead",
  );
});

test("⛔⛔ no string in src/ that reaches a person names an internal document", () => {
  const all = sourceLiterals();
  assert.ok(all.length > 10_000, `only ${all.length} literals — the source walk has gone blind`);
  // ⚠ The control that matters: the scan must SEE clause marks, or it would pass
  // on a tree full of them. The gated ones are still there, and must be found.
  const gated = all.filter((s) => s.gated && internalRefs(s.text).length > 0);
  assert.ok(gated.length > 50, `only ${gated.length} gated references seen — the scan cannot see a §`);

  const bad = all
    .filter((s) => !s.gated)
    .flatMap(({ where, text }) => internalRefs(text).map((what) => `${where} contains ${what}: ${text.trim().slice(0, 90)}`));
  assert.deepEqual(
    bad,
    [],
    "a refusal, tooltip, label or description names an internal document — rewrite it, " +
      "or if it is a clause reference for a dev build, pass it through specRef()",
  );
});

/**
 * ⛔ THE PUBLISHED REGISTER ITSELF — decided 2026-10-02: rewrite it in plain English.
 *
 * ⚠ The walks above check the strings the register is BUILT from. They cannot see what
 * `tools/command-register.mjs` writes on its own account — its intro, its tracked-gap rows,
 * and the panel table's old section column — and those carried more references than every
 * action description together. So the generated page is read as a page.
 *
 * ⚠ It reads the COMMITTED `COMMAND_REGISTER.html`, which `npm test`'s
 * `command-register --check` has already proved byte-identical to a fresh generation, so
 * this is the page that ships — not a copy that might differ from it.
 *
 * ⚠ Entities are decoded first: `esc()` writes § as `&#167;`, and a scan of the raw bytes
 * for `§` would pass a page full of them.
 */
function registerText(): string {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  return readFileSync(join(root, "COMMAND_REGISTER.html"), "utf8")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

test("⛔⛔ the published COMMAND_REGISTER.html names no internal document", () => {
  const page = registerText();
  // ⚠ Controls: the page is the real, full register, and decoding really happened.
  assert.ok(page.length > 150_000, `the register is only ${page.length} chars — this is not the real page`);
  assert.ok((page.match(/<td class="desc">/g) ?? []).length > 300, "too few description cells — not the real page");
  assert.ok(!/&#\d+;/.test(page), "entities survived decoding, so an encoded § would be invisible");

  const bad = page.split("\n").flatMap((line, i) =>
    internalRefs(line).map((what) => `COMMAND_REGISTER.html:${i + 1} contains ${what}: ${line.trim().slice(0, 100)}`),
  );
  assert.deepEqual(bad, [], "the published register cites an internal document — rewrite it in tools/command-register.mjs");
});
