#!/usr/bin/env node
/**
 * Bundle audit - what must NOT be in a release build.
 *
 * WARNING: this exists because it already happened. On 2026-08-18 `Amalgative
 * Editor` was found shipping 158 MB of third-party architectural drawings - a
 * real bid set and a named client's set - embedded in every build. They were
 * gitignored, so git was clean; they sat in `public/`, which Vite copies verbatim
 * into `dist/`, which `tauri.conf.json` embeds in the application. Nothing looked
 * wrong anywhere a person would have looked.
 *
 * Runs on the BUILT bundle, never on source. A source grep would fire on 307
 * explanatory comments in Draft alone and be switched off within a week.
 * ⚠ Since 2026-10-10 (Sequence is published as source from 0.6.4) the source and
 * the published documents ARE scanned, for the marks only, by
 * `tools/trademarkSource.mjs` — against THIS file's `trademarks` list, read the
 * way `site/verify.mjs` reads it, after the comments were rewritten to pass.
 *
 * Usage:  node tools/bundle-audit.mjs [--dist dist] [--config tools/bundle-audit.config.json]
 * Exit:   0 clean | 1 one or more checks failed
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, extname, basename, relative } from "node:path";

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const DIST = arg("dist", "dist");
const CONFIG_PATH = arg("config", "tools/bundle-audit.config.json");

const cfg = {
  /** Hard ceiling on the whole bundle. Catches the 2026-08-18 class generically. */
  maxBytes: 25 * 1024 * 1024,
  /** Extensions that have no business in a shipped bundle. */
  forbiddenExt: [".pdf", ".amed", ".amdr", ".dwg", ".dxf", ".rvt", ".skp", ".xlsx", ".zip"],
  /** Filenames allowed despite the rule above, each with a reason. */
  allowFiles: {},
  /** Chunks that are third-party. Excluded from the string scan, still sized. */
  vendorPatterns: ["pdf.worker", "manifold", "three", "vendor"],
  /**
   * Competitor / trademark terms, case-insensitive, matched as SUBSTRINGS.
   *
   * ⚠⚠ **THIS LIST MUST MATCH `site/check.mjs`'s `MARKS` IN `amalgative-support`.**
   * Until 2026-08-19 it did not, and neither list contained the other: the apps
   * watched `microstation`, `foxit` and `nitro pro` that the site did not, and
   * the site watched `Autodesk`, `Acrobat`, `Rhino`, `MS Project` and `Procore`
   * that the apps did not. **`Rhino 3DM` was therefore shipping in Draft's
   * bundle, twice, with no exemption and a clean audit** — not allowed by
   * anybody, just unwatched. The 2026-08-18 session audited the EXEMPTIONS in
   * both directions and never compared the list of marks itself; this is that
   * same hole one level up.
   *
   * ⚠ A mark added here that the site does not carry (or vice versa) re-opens
   * the gap silently, because both guards go on passing.
   *
   * ⚠⚠ **WIDENED 2026-10-10 (decided: the new names are watched) — English-word marks
   * are matched with `\b...\b` word boundaries (`tmRe` below), while keeping short
   * non-unique acronyms out of the bundle scan.** Measured
   * against Sequence's, Draft's and Redline's built bundles that day: `p6` hit 9
   * times in Sequence (minified identifiers, a capability key) and 142 in
   * Redline, `msp` 2 and 47, `jira` once in Draft's and Redline's base64, and
   * `asana` twice in Redline's dictionary. So the scheduler and its file format
   * are watched here only as the phrases `p6 xer` and `msp xml` (`primavera` and
   * `ms project` already cover the long names), and the bare short names are
   * watched in SOURCE only, word-bounded — `SOURCE_ONLY_MARKS` in
   * `tools/trademarkSource.mjs`, which is not this list and is not compared.
   * `excel`, `powerpoint` and `sharepoint` read 0 in Sequence's and Draft's
   * bundles and fire only inside Redline's spelling dictionary.
   */
  trademarks: [
    "autocad", "autodesk", "acrobat", "bluebeam", "revu", "revit", "sketchup",
    "rhino", "primavera", "navisworks", "solidworks", "microstation", "bricscad",
    "foxit", "nitro pro", "procore", "ms project", "microsoft project",
    "excel", "powerpoint", "google sheets", "google docs", "microsoft word",
    "smartsheet", "sharepoint", "figma", "trello", "powerproject", "msp xml", "p6 xer",
  ],
  /**
   * Exact substrings allowed to contain a trademark, each with a REASON.
   * A bare allowlist becomes a place to silence the check; the reason is what
   * makes each entry a decision somebody made and can be asked about.
   */
  allowStrings: {},
  ...(existsSync(CONFIG_PATH) ? JSON.parse(readFileSync(CONFIG_PATH, "utf8")) : {}),
};

/**
 * ⚠⚠ **A MISSING BUNDLE FAILED LOUDLY; A STALE ONE PASSED QUIETLY.** This tool
 * only ever READ `dist/`, so `npm run audit` on an unbuilt tree was a true
 * statement about bytes nobody was shipping — and it reported "clean" in that
 * state on 2026-08-26. The Redline session found the same hole in their copy
 * and had two source files already newer than their bundle.
 *
 * ⚠⚠ **IT REFUSES RATHER THAN BUILDING, DELIBERATELY.** A tool that silently
 * ran a build would make `npm run audit` mean two different things depending on
 * the tree, and **a gate that does work is a gate whose result you cannot
 * reason about.** Their argument, and it is right.
 *
 * ⚠ Test files are excluded from the comparison because the bundler excludes
 * them too — a gate that fires on an edit which cannot reach `dist/` is noise,
 * and a noisy gate gets ignored, which is how this one would die.
 */
function newestMtime(dir, skip = () => false) {
  let newest = 0;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const f = join(d, name);
      const st = statSync(f);
      if (st.isDirectory()) { if (name !== "node_modules") walk(f); }
      else if (!skip(f)) newest = Math.max(newest, st.mtimeMs);
    }
  };
  walk(dir);
  return newest;
}

if (existsSync(DIST) && existsSync("src")) {
  const srcAt = newestMtime("src", (f) => /\.test\.tsx?$/.test(f));
  const distAt = newestMtime(DIST);
  if (srcAt > distAt) {
    console.error(
      `bundle-audit: ${DIST}/ is STALE - src/ is newer. Auditing it would report on ` +
        `bytes you are not shipping. Run the build, then audit.`,
    );
    process.exit(1);
  }
}

if (!existsSync(DIST)) {
  console.error(`bundle-audit: no ${DIST}/ - run the build first.`);
  process.exit(1);
}

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    statSync(p).isDirectory() ? walk(p) : files.push(p);
  }
})(DIST);

const failures = [];
const note = (check, detail) => failures.push({ check, detail });
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

/* -- 1. size ceiling ------------------------------------------------------ */
const total = files.reduce((n, f) => n + statSync(f).size, 0);
if (total > cfg.maxBytes) {
  const biggest = files
    .map((f) => [f, statSync(f).size])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([f, s]) => `      ${mb(s).padStart(9)}  ${relative(DIST, f)}`)
    .join("\n");
  note("size", `${mb(total)} exceeds the ${mb(cfg.maxBytes)} ceiling. Largest:\n${biggest}`);
}

/* -- 2. files that must not ship ------------------------------------------ */
for (const f of files) {
  const ext = extname(f).toLowerCase();
  if (!cfg.forbiddenExt.includes(ext)) continue;
  if (cfg.allowFiles[basename(f)]) continue;
  note(
    "file",
    `${relative(DIST, f)} (${mb(statSync(f).size)}) - ${ext} does not belong in a bundle. ` +
      `If it is a test fixture it belongs outside the repo; see release-hygiene.md section 1.`,
  );
}

/* -- 3. source maps ------------------------------------------------------- */
for (const f of files.filter((x) => x.endsWith(".map"))) {
  note("sourcemap", `${relative(DIST, f)} - ships your source. Disable sourcemaps for release builds.`);
}

/* -- 4. secrets ----------------------------------------------------------- */
const SECRET = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key PEM"],
  [/\bAMED_[A-Z_]*(SECRET|TOKEN|PRIVATE|PASSWORD)\b/, "an AMED_* secret name"],
  [/untrusted comment: minisign secret key/, "a minisign SECRET key"],
];
for (const f of files.filter((x) => /\.(js|mjs|cjs|json|html|css|txt)$/.test(x))) {
  const src = readFileSync(f, "utf8");
  for (const [re, what] of SECRET) {
    if (re.test(src)) note("secret", `${relative(DIST, f)} contains ${what}.`);
  }
}

/* -- 5. trademarks in OUR code -------------------------------------------- */
const isVendor = (f) => cfg.vendorPatterns.some((p) => basename(f).includes(p));
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tmRe = new RegExp(`\\b(?:${cfg.trademarks.map(escRe).join("|")})\\b`, "gi");
const allowed = Object.keys(cfg.allowStrings);

/**
 * Every range an exempted string occupies in this file.
 *
 * ⚠⚠ **AN EXEMPTION MUST COVER THE MARK, NOT MERELY SIT NEAR IT.** This check
 * used to build a ±60-character window around each mark and skip the hit if any
 * exempted string appeared ANYWHERE in that window. **So an exemption silenced
 * whatever the MINIFIER happened to park beside it**, and the verdict was a
 * function of bundler layout rather than of the code.
 *
 * Measured on the 2026-08-19 pre-change bundle: 37 mark occurrences really were
 * inside an exempted literal, and **2 were suppressed by adjacency alone** —
 * `revitpreview`, a CFB stream name that had no exemption and that nobody had
 * ever decided about, silenced by `"Revit 20"` from the version table 20
 * characters away; and the `Revit ` prefix of a diagnostic, silenced by
 * `"version not stated in the file"`.
 *
 * ⚠⚠ **That second one is the shape to remember: the exemption that silenced a
 * product name CONTAINS NO PRODUCT NAME.** It passed the stale-exemption check
 * below, because that check only asks whether the string is still present. Hence
 * the third rule, in 5c: an exemption that names no mark cannot excuse one.
 */
const exemptRanges = (text) => {
  const low = text.toLowerCase();
  const out = [];
  for (const a of allowed) {
    const al = a.toLowerCase();
    for (let i = low.indexOf(al); i >= 0; i = low.indexOf(al, i + 1)) out.push([i, i + al.length]);
  }
  return out;
};

/**
 * The files the mark scan actually reads — everything else is vendor or not text.
 *
 * ⚠⚠ **Hoisted so it can be COUNTED, and the count is checked below.** Inlined
 * in the `for`, an empty result meant the scan read nothing and the audit still
 * printed `clean` — the same shape as `verify.mjs` in amalgative-support passing
 * because it found no work to do, and as running this before a build.
 */
const scanned = files.filter((x) => /\.(js|mjs|cjs|html|css)$/.test(x) && !isVendor(x));

const hits = new Map();
for (const f of scanned) {
  const src = readFileSync(f, "utf8");
  const ranges = exemptRanges(src);
  for (const m of src.matchAll(tmRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (ranges.some(([rs, re]) => rs <= start && re >= end)) continue;
    const ctx = src.slice(Math.max(0, start - 60), end + 60).replace(/\s+/g, " ").trim();
    const key = `${relative(DIST, f)} ${ctx}`;
    if (!hits.has(key)) hits.set(key, { file: relative(DIST, f), ctx });
  }
}
for (const h of hits.values()) {
  note(
    "trademark",
    `${h.file}: "...${h.ctx}..."\n      -> if this is a format identifier or a truthful interop ` +
      `statement, add the exact string to allowStrings WITH A REASON.`,
  );
}

/* -- 5b. exemptions that have outlived their use --------------------------- *
 *
 * ⚠⚠ **The other direction, and the half that was missing.** An allowStrings
 * entry whose string is no longer in the bundle is a hole nobody is watching:
 * the next mention lands inside it silently and the audit still reports clean.
 *
 * This is the rule `amalgative-support/site/check.mjs` already applies to its
 * own MARK_EXEMPT, and it is the half that caught four trademark files there.
 * It was absent here, and on 2026-08-18 both of Sequence's exemptions were found
 * to be covering nothing — by hand, after the labels they excused had already
 * been removed.
 *
 * ⚠ Scanned over the SAME text the check above scans, vendor chunks excluded.
 * An exemption is for OUR string; one that only matches inside a dependency is
 * not doing the job it was written for. */
{
  const ourText = files
    .filter((x) => /\.(js|mjs|cjs|html|css)$/.test(x) && !isVendor(x))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  for (const [str, reason] of Object.entries(cfg.allowStrings)) {
    if (!reason || !String(reason).trim()) {
      note("trademark", `allowStrings["${str}"] has no reason — every exemption is a decision somebody must be able to defend.`);
    }
    if (!ourText.includes(str)) {
      note(
        "trademark",
        `allowStrings["${str}"] matches nothing in the bundle any more.\n` +
          `      -> the string it excused is gone, so the exemption is now a hole. Remove it.`,
      );
    }
  }
}

/* -- 5c. an exemption that names no mark cannot excuse one ----------------- *
 *
 * ⚠⚠ **The third direction, and the one the other two could not see.** 5b asks
 * whether an exemption still matches SOMETHING; it never asked whether the thing
 * it excuses is a trademark at all. `"version not stated in the file"` contains
 * no product name, matched happily, and was silencing the word `Revit` thirty
 * characters to its left under the old ±60 window.
 *
 * An exemption is a decision to allow a MARK. One that carries no mark is
 * either dead weight or a silencer pointed at something nobody named. */
{
  for (const str of Object.keys(cfg.allowStrings)) {
    if (!cfg.trademarks.some((t) => str.toLowerCase().includes(t))) {
      note(
        "trademark",
        `allowStrings["${str}"] contains no term from the trademarks list.\n` +
          `      -> an exemption excuses a MARK; this one names none, so it can only be silencing ` +
          `something it was never written for. Remove it, or add the term it is really about.`,
      );
    }
  }
}

/* -- 5d. every mark must actually be matchable by the scanner -------------- *
 *
 * ⚠⚠ **The direction 5, 5b and 5c cannot see: whether the SCANNER can match the
 * marks at all.** All three of those reason about exemptions. Nothing asked
 * whether a term on the list does anything, so a mark could sit there looking
 * watched and match nothing — which is exactly the state `Rhino 3DM` shipped in,
 * one level up: not allowed by anybody, just unwatched.
 *
 * ⚠⚠ **"Something matched" is NOT "this term matched".** `check.mjs`'s first
 * version in `amalgative-support` asserted only that the regex FIRED against a
 * probe, and a planted `Revu-` PASSED because a shorter alternative matched
 * elsewhere in the probe. The guard written to stop guards checking nothing was
 * itself checking nothing. Hence the match must BE the term.
 *
 * Two outcomes, because they have different fixes:
 *
 *   unwatched  the scanner does not match the term at all — the term is wrong
 *   shadowed   a different entry matches instead — the LIST is wrong, and the
 *              longer term is dead while the shorter one silently stands in
 *
 * ⚠ The terms are interpolated raw into the RegExp above, so a regex
 * metacharacter makes a mark mean something other than itself — `nitro.` would
 * watch `nitrox` too, and no probe can see that because the term still matches
 * itself. That is checked separately rather than inferred. */
{
  const META = /[\\^$.|?*+()[\]{}]/;
  for (const t of cfg.trademarks) {
    if (META.test(t)) {
      note(
        "trademark",
        `trademarks["${t}"] contains a regex metacharacter.\n` +
          `      -> the list is interpolated straight into the scanner, so this term does not mean ` +
          `itself. Write it literally, or escape it here and in site/check.mjs.`,
      );
      continue;
    }
    // A probe of the bare term: anything else around it could be matched by a
    // DIFFERENT entry, which is the trap the site-side guard fell into.
    // ⚠ Probed against `tmRe` — the SCANNER ITSELF, not a fresh regex built the
    // same way. A rebuilt copy only ever proves the list is consistent with
    // itself, and the `unwatched` branch below could then never fire: every
    // literal term matches itself. Pointed at the real scanner, the guard
    // follows it — add `\b` to `tmRe`, as `site/check.mjs` has, and a term with
    // a trailing hyphen becomes unwatched and is reported.
    // ⚠ `matchAll` does not advance `tmRe.lastIndex`, so reusing it is safe.
    const found = [...t.matchAll(tmRe)].map((m) => m[0].toLowerCase());
    if (!found.length) {
      note(
        "trademark",
        `trademarks["${t}"] is UNWATCHED — the scanner matches nothing in it.\n` +
          `      -> it is on the list and doing nothing, which reads as watched and is not.`,
      );
    } else if (!found.includes(t.toLowerCase())) {
      note(
        "trademark",
        `trademarks["${t}"] is SHADOWED by "${found[0]}" — that matches instead.\n` +
          `      -> the longer term is dead. Remove the shorter entry, or accept that only the ` +
          `shorter one is ever reported.`,
      );
    }
  }
}

/* -- 5e. the mark scan must have read something ---------------------------- *
 *
 * ⚠⚠ **A scan of zero files finds zero marks and is indistinguishable from a
 * clean bundle.** `dist/` exists (checked at the top) but could hold only vendor
 * chunks, or the extension list could stop matching what the bundler emits — and
 * either way every trademark rule above passes by having nothing to look at. */
if (!scanned.length) {
  note(
    "trademark",
    `the mark scan read 0 files, so every trademark rule passed by having nothing to look at.\n` +
      `      -> ${files.length} file(s) in ${DIST}/, all vendor or non-text. Check the build output ` +
      `and the vendorPatterns list.`,
  );
}

/* -- 6. circular static ESM chunk imports --------------------------------- *
 *
 * Cross-chunk static ESM cycles (`a.js` <-> `b.js`) throw a TDZ ReferenceError
 * when the browser evaluates modules, crashing the web and desktop bundles before
 * React mounts (measured in 0.8.0/0.8.1 from manual `conductor-actions` splits).
 */
{
  const STATIC_IMPORT = /\bimport(?:\s*\{[^}]*\}|\s*\*[^"']+|\s+[\w$,{}\s*]+)?\s*(?:from\s*)?["']\.\/([^"']+\.js)["']/g;
  const assetJs = files
    .filter((f) => f.startsWith(join(DIST, "assets")) && extname(f) === ".js")
    .map((f) => basename(f));
  if (!assetJs.length) {
    note("chunk-cycle", `no JS chunks found under ${join(DIST, "assets")} — cycle check would be vacuous.`);
  } else {
    const edges = new Map();
    for (const name of assetJs) {
      const code = readFileSync(join(DIST, "assets", name), "utf8");
      edges.set(name, [...new Set([...code.matchAll(STATIC_IMPORT)].map((m) => m[1]))]);
    }
    const visiting = new Set();
    const visited = new Set();
    const dfs = (u, stack) => {
      visiting.add(u);
      for (const v of edges.get(u) ?? []) {
        if (!edges.has(v)) continue;
        if (visiting.has(v)) {
          const cycle = [...stack.slice(stack.indexOf(v)), v];
          note("chunk-cycle", `circular static ESM import: ${cycle.join(" -> ")}`);
        } else if (!visited.has(v)) {
          dfs(v, [...stack, v]);
        }
      }
      visiting.delete(u);
      visited.add(u);
    };
    for (const name of assetJs) {
      if (!visited.has(name)) dfs(name, [name]);
    }
  }
}

/* -- report --------------------------------------------------------------- */
const byCheck = new Map();
for (const f of failures) byCheck.set(f.check, [...(byCheck.get(f.check) ?? []), f.detail]);

if (!failures.length) {
  // ⚠ States what was CHECKED, not that everything is well. The site-side
  // `check.mjs` said "no third-party product names" while watching 18 named
  // competitors — a guard claiming a scope it does not have, in its own success
  // line. This one reports the breadth so a reader can see it, and so a scan
  // that quietly narrowed to nothing is visible instead of reassuring.
  console.log(
    `bundle-audit: clean - ${files.length} files, ${mb(total)} (ceiling ${mb(cfg.maxBytes)}); ` +
      `${scanned.length} scanned for ${cfg.trademarks.length} watched marks`,
  );
  process.exit(0);
}
console.error(`\nbundle-audit FAILED - ${failures.length} finding(s) in ${DIST}/\n`);
for (const [check, details] of byCheck) {
  console.error(`  ${check.toUpperCase()} (${details.length})`);
  for (const d of details) console.error(`    * ${d}`);
  console.error("");
}
console.error("A release must not ship these. See release-hygiene.md.\n");
process.exit(1);
