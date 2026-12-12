#!/usr/bin/env node
/**
 * WHICH SYMBOLS DOES NO TEST REACH — the cheap instrument, the one that works.
 *
 * ⚠⚠ **`NEXT_SESSION_PROMPT.md`'s "HOW TO AIM A SWEEP" records two instruments tried
 * on consecutive sweeps and only one of them worked.** A test-to-source RATIO said
 * `state/` would be the best-covered directory in the tree and it returned 39%, the
 * second-worst rate on record — a ratio measures how much test code EXISTS, never
 * what it asserts. **Counting which SYMBOLS no test reaches** named `ui/consent.ts`
 * — §3.1's consent prompt, three callers, no test importing it, both its mutants
 * removing the guard — **before a single mutant ran.** This file is that count.
 *
 * ⚠⚠ **AND IT IS CHEAP.** A mutation sweep costs `mutants × suite size`: one full
 * suite run per mutant, so `sync/`'s 77 is 20–30 minutes of sustained CPU and
 * `conductor/` would be hours. This runs in about a second and reads no test twice.
 * On 2026-09-02 the counting instruments out-produced the sweep decisively — the
 * 77-mutant sweep of `sync/` found ONE real gap; counting found four files no sweep
 * can reach, three of which held real gaps, plus `conductor/mcpBridge.ts`, the socket
 * an AI client drives 196 product actions through, with no test at all.
 *
 * ## ⛔⛔ WHY THIS EXISTS AS A FILE RATHER THAN A SCRATCHPAD SCRIPT
 *
 * The first version of this lived in `/tmp` and was LOST when the machine crashed
 * mid-session on 2026-09-02. This repository already has that failure on record in
 * the worst form: a survivor list that "existed only in a dead session's `/tmp`
 * scratchpad" while three documents claimed it was in `HANDOFF.md` with file and
 * line. **An instrument that is not committed is a finding the next session cannot
 * reproduce.**
 *
 * ## ⚠⚠ WHAT IT GETS WRONG IF YOU LET IT — the controls are not decoration
 *
 * The first version reported `sync/serverAdmin.ts` as having NO symbol reached by any
 * test. It is reached — through `export { httpOriginFrom } from "./serverAdmin"` in
 * `publish.ts`, which `publish.test.ts` imports. **A scan that does not follow
 * re-exports calls a tested module untested**, and that false positive is now
 * CONTROL 1 below: it must come back reached, or this tool refuses to report.
 * ⚠ `NEXT_SESSION_PROMPT.md`: *"your own script will be wrong — give every scan a
 * known positive and assert it finds it."* Five ad-hoc instruments failed in one
 * session on 2026-09-01 and two more on 09-02, every one caught by a control.
 *
 * ## ⚠ WHAT "UNREACHED" DOES AND DOES NOT MEAN
 *
 * A symbol is reported when **no test file names it anywhere** — not imported, not
 * mentioned. That is a strong signal and still not proof of a gap:
 *
 * - ⚠ **A sub-schema composed into a tested parent is genuinely covered.**
 *   `CommentPostOpSchema` is exercised through `CommentOpSchema`; it appears here
 *   only because nothing names it. Read the hit before acting on it.
 * - ⚠ **"Module reached" is not "symbol exercised", and this tool cannot see the
 *   difference.** `collabStore.ts` is imported by a test and its wire-format guard
 *   still had nothing touching it. **Ask what reaches the LINE.**
 * - ⚠ A React file nothing mounts will report unreached because it IS unreached —
 *   see the 11 `unmounted` rows in `MUTATION_SURVIVORS.json`, which are one open
 *   decision awaiting a ruling and not eleven tests somebody should write.
 *
 * ▶▶ **The hits worth acting on are whole modules on the path between a person and
 * a consequence**: a consent prompt, a credential store, a socket that runs actions.
 *
 * Usage:
 *   node tools/symbol-reach.mjs                    # the whole of src/
 *   node tools/symbol-reach.mjs src/conductor      # one or more path prefixes
 *   node tools/symbol-reach.mjs --all src/model    # include named-but-not-imported
 */
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";

const argv = process.argv.slice(2);
const SHOW_NAMED = argv.includes("--all");
const TARGETS = argv.filter((a) => !a.startsWith("--"));

const files = execSync("find src -name '*.ts' -o -name '*.tsx'", { encoding: "utf8" })
  .trim().split("\n").filter(Boolean);
const isTest = (f) => /\.test\.tsx?$/.test(f);
const sources = files.filter((f) => !isTest(f));
const tests = files.filter(isTest);

const key = (f) => f.replace(/\.(ts|tsx)$/, "");

/** Resolve a relative specifier to a module key, trying the extensions this tree uses. */
const resolveSpec = (from, spec) => {
  if (!spec.startsWith(".")) return null;
  const base = path.normalize(path.join(path.dirname(from), spec)).replace(/\.(ts|tsx)$/, "");
  for (const ext of [".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    if (existsSync(base + ext)) return ext.startsWith("/") ? `${base}/index` : base;
  }
  return base;
};

/**
 * Where a file was VENDORED from, or null if it is this repo's own.
 *
 * ⚠⚠ **VENDORED is not FORKED, and the difference decides who writes the test.**
 * A vendored file says *"DO NOT EDIT HERE — fix it there and re-run sync.mjs"*: its
 * tests belong in `amalgative-support`, and drift is caught by `sync.mjs --check`
 * plus `src/licensingVendorDrift.test.ts`. A FORKED file says *"Sequence extends
 * rather than rewrites"* — that one is ours, and `conductor/mcpBridge.ts` is exactly
 * such a file, tested here on 2026-09-02. **Both controls below pin that line.**
 *
 * ⚠ Read from the file's OWN banner, never a hand-kept list — the same rule
 * `licensingVendorDrift.test.ts` states in its header: *"a hand-written list is a
 * second source of truth"*, and the banner names its own origin.
 *
 * ⛔ **Without this, 11 of the 13 whole-module hits on 2026-09-02 were somebody
 * else's source**, and the honest reading of the tree — that nothing actionable is
 * unreached outside `conductor/` and `model/` — had to be re-derived by hand.
 */
function vendoredFrom(file) {
  const head = readFileSync(file, "utf8").slice(0, 400);
  const m = /^\/\/[^\n]*\bVENDORED from\s+(\S+)/m.exec(head);
  return m ? m[1] : null;
}

/**
 * Does this file render REACT — i.e. is it unreachable here for the reason nothing
 * in this suite mounts a component?
 *
 * ⚠⚠ **This is an OPEN DECISION, not a gap somebody forgot.** Nothing
 * renders a component today, so 16,241 lines of `ui/` and the whole of `render/`'s
 * view layer are unmeasurable by any instrument here; the `unmounted` rows in
 * `MUTATION_SURVIVORS.json` are that ONE decision rather than that many missing
 * tests. Listing these beside real work makes the real work harder to see.
 *
 * ⛔ **A React detector is on this repo's list of instruments that have already
 * failed**: one on 2026-09-01 "missed `<div`". So this looks for a JSX tag OR a
 * react import OR a `.tsx` extension.
 *
 * ⚠⚠ **THE THREE PATHS ARE REDUNDANT, AND THE CONTROLS PIN THE OUTCOME RATHER THAN
 * EACH PATH — measured, not assumed.** Disabling any ONE of them still classifies
 * every control correctly, because a panel is usually caught by all three at once;
 * disabling the function ENTIRELY is caught. So these controls prove the
 * classification is right and that the detector has not died — they do not prove
 * each path is load-bearing, and this comment says so rather than implying more.
 * ⚠ `BaselinesPanel.tsx` is included because it imports no react at all, which is
 * the case a react-import-only detector would miss.
 */
function isReactFile(file) {
  if (/\.tsx$/.test(file)) return true;
  const src = readFileSync(file, "utf8");
  return /from ["']react["']/.test(src) || /<[A-Za-z][\w.]*[\s/>]/.test(src.replace(/^\s*(\/\/|\*).*$/gm, ""));
}

const DECL = /^export\s+(?:async\s+)?(function|const|let|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm;
const REEXPORT = /export\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
const STAR = /export\s*\*\s*from\s*["']([^"']+)["']/g;
const IMPORT = /import\s+([\s\S]*?)\s+from\s+["']([^"']+)["']/g;

const owns = new Map();      // module -> Map(name -> kind)
const reexports = new Map(); // module -> Map(exposedName -> {from, original})
const stars = new Map();     // module -> [module]

for (const f of sources) {
  const src = readFileSync(f, "utf8");
  const m = key(f);
  const o = new Map();
  let x;
  while ((x = DECL.exec(src))) o.set(x[2], x[1]);
  owns.set(m, o);

  const r = new Map();
  while ((x = REEXPORT.exec(src))) {
    const target = resolveSpec(f, x[2]);
    for (const part of x[1].split(",")) {
      const t = part.trim().replace(/^type\s+/, "");
      if (!t) continue;
      const [orig, alias] = t.split(/\s+as\s+/).map((s) => s.trim());
      r.set(alias ?? orig, { from: target, original: orig });
    }
  }
  reexports.set(m, r);

  const s = [];
  while ((x = STAR.exec(src))) s.push(resolveSpec(f, x[1]));
  stars.set(m, s);
}

/**
 * Where `name` exposed by `mod` is actually DEFINED, following re-export chains.
 *
 * ⚠ This is the whole correction over the first version. Without it a module that is
 * only ever imported through a neighbour's `export { … } from` reads as untested.
 */
function origin(mod, name, depth = 0) {
  if (depth > 12) return null;
  if (owns.get(mod)?.has(name)) return { mod, name };
  const re = reexports.get(mod)?.get(name);
  if (re) return origin(re.from, re.original, depth + 1);
  for (const s of stars.get(mod) ?? []) {
    const hit = origin(s, name, depth + 1);
    if (hit) return hit;
  }
  return null;
}

const reached = new Set();
const allTestText = tests.map((f) => readFileSync(f, "utf8")).join("\n");

for (const f of tests) {
  const src = readFileSync(f, "utf8");
  let m;
  while ((m = IMPORT.exec(src))) {
    const target = resolveSpec(f, m[2]);
    if (!target) continue;
    const braces = m[1].match(/\{([\s\S]*)\}/);
    if (!braces) continue;
    for (const part of braces[1].split(",")) {
      const t = part.trim().replace(/^type\s+/, "");
      if (!t) continue;
      const name = t.split(/\s+as\s+/)[0].trim();
      const def = origin(target, name);
      reached.add(def ? `${def.mod}::${def.name}` : `${target}::${name}`);
    }
  }
}

/**
 * ⛔ **CONTROLS. This tool refuses to print a report if any of them fails**, because
 * a scan that has silently stopped resolving anything reports a clean tree and a
 * tree with no tests identically.
 */
const CONTROLS = [
  ["src/sync/serverAdmin::httpOriginFrom", true,
    "reached ONLY through a re-export in publish.ts — the false positive this tool was rewritten to fix"],
  ["src/sync/lww::beats", true, "imported directly by client.test.ts — a plain positive"],
  ["src/conductor/mcpBridge::startMcpBridge", true,
    "was 3-of-3 unreached on 2026-09-02 and is now tested — proves the scan follows new tests"],
  ["src/sync/serverAdmin::zzNoSuchSymbol__control", false, "a symbol that does not exist"],
];
/**
 * ⛔ **The VENDORED/FORKED line, pinned in both directions.** Reporting a vendored
 * file as work would send somebody to write tests against another repo's source;
 * treating a FORKED file as vendored would push real work upstream and lose it.
 */
const VENDOR_CONTROLS = [
  ["src/licensing/core/gate.ts", true, "carries a `VENDORED from amalgative-support` banner — fix it there"],
  ["src/conductor/mcpBridge.ts", false, "FORKED, not vendored: Sequence extends it, and it is tested HERE"],
  ["src/sync/transport.ts", false, "this repo's own, no banner at all"],
];
/** ⛔ The React line, pinned. A detector that missed `<div` already cost a session. */
const REACT_CONTROLS = [
  ["src/ui/panels/QualityPanel.tsx", true, "a panel component — the `unmounted` class"],
  ["src/ui/panels/BaselinesPanel.tsx", true, "a component that imports NO react — an import-only detector misses it"],
  ["src/state/surface.ts", false, "a four-line predicate with no JSX anywhere"],
  ["src/sync/transport.ts", false, "plain TypeScript that mentions no component"],
];
let failed = 0;
for (const [k, want, why] of CONTROLS) {
  if (reached.has(k) !== want) {
    console.error(`CONTROL FAILED: ${k} reached=${reached.has(k)}, expected ${want}\n  ${why}`);
    failed++;
  }
}
for (const [f, want, why] of VENDOR_CONTROLS) {
  const got = vendoredFrom(f) !== null;
  if (got !== want) {
    console.error(`CONTROL FAILED: ${f} vendored=${got}, expected ${want}\n  ${why}`);
    failed++;
  }
}
for (const [f, want, why] of REACT_CONTROLS) {
  if (isReactFile(f) !== want) {
    console.error(`CONTROL FAILED: ${f} react=${isReactFile(f)}, expected ${want}\n  ${why}`);
    failed++;
  }
}
if (failed) {
  console.error(`\n⛔ ${failed} control(s) failed — the scan is not measuring what it claims. No report.`);
  process.exit(1);
}
console.log(`controls ok (${CONTROLS.length + VENDOR_CONTROLS.length + REACT_CONTROLS.length}) · ${sources.length} source files · ${tests.length} test files\n`);

const inTarget = (f) => TARGETS.length === 0 || TARGETS.some((t) => f.startsWith(t));
const rows = [];
for (const f of sources.filter(inTarget)) {
  const m = key(f);
  const o = owns.get(m);
  if (!o) continue;
  const values = [...o.entries()].filter(([, kind]) => kind !== "type" && kind !== "interface");
  if (values.length === 0) continue;
  const un = values.filter(([n]) => !reached.has(`${m}::${n}`));
  const named = (n) => new RegExp(`\\b${n}\\b`).test(allTestText);
  const invisible = un.filter(([n]) => !named(n)).map(([n]) => n);
  const namedOnly = un.filter(([n]) => named(n)).map(([n]) => n);
  if (invisible.length || (SHOW_NAMED && namedOnly.length)) {
    rows.push({ f, total: values.length, invisible, namedOnly, whole: invisible.length === values.length,
                vendored: vendoredFrom(f), react: isReactFile(f) });
  }
}
rows.sort((a, b) => Number(b.whole) - Number(a.whole) || b.invisible.length - a.invisible.length);

const ours = rows.filter((r) => !r.vendored && !r.react);
const unmounted = rows.filter((r) => !r.vendored && r.react);
const vendored = rows.filter((r) => r.vendored);
const whole = ours.filter((r) => r.whole);
if (whole.length) {
  console.log("=== ⛔ WHOLE MODULES NO TEST NAMES — look here first ===\n");
  for (const r of whole) console.log(`${r.f}  (all ${r.total} value exports)\n    ${r.invisible.join(", ")}`);
  console.log("");
}
console.log("=== value exports no test names ===\n");
for (const r of ours.filter((x) => !x.whole)) {
  console.log(`${r.f}  (${r.invisible.length} of ${r.total})`);
  if (r.invisible.length) console.log(`    ${r.invisible.join(", ")}`);
  if (SHOW_NAMED && r.namedOnly.length) console.log(`    named-but-not-imported: ${r.namedOnly.join(", ")}`);
}
console.log(`\n▶▶ ${ours.length} ACTIONABLE files (this repo's own, non-React); ${whole.length} where the WHOLE module is unnamed.`);
console.log("⚠ A sub-schema composed into a tested parent is covered — read the hit before acting on it.");

if (unmounted.length) {
  const w = unmounted.filter((r) => r.whole).length;
  console.log(`\n=== ${unmounted.length} REACT files also have unnamed exports — BLOCKED, not missing ===`);
  console.log("⛔ Nothing in this suite mounts a component, so these are unreachable by every");
  console.log("   instrument here. That is ONE open decision — see the `unmounted` rows");
  console.log(`   in MUTATION_SURVIVORS.json — and not ${unmounted.length} tests somebody forgot. (${w} whole modules.)`);
}

if (vendored.length) {
  const wholeVendored = vendored.filter((r) => r.whole).length;
  console.log(`\n=== ${vendored.length} VENDORED files also have unnamed exports — NOT work for this repo ===`);
  console.log("⛔ These carry a `VENDORED from … — DO NOT EDIT HERE` banner. Their tests belong in the");
  console.log("   source repo; drift is caught by `sync.mjs --check` and `src/licensingVendorDrift.test.ts`.");
  console.log(`   (${wholeVendored} of them are whole modules, which is why they are listed rather than hidden.)`);
  for (const r of vendored) console.log(`   ${r.f}  ← ${r.vendored}`);
}
