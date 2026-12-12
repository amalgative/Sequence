/**
 * Other companies' product names in the SOURCE and the published documents — the half of the
 * trademark guard `bundle-audit.mjs` cannot see.
 *
 * ⚠⚠ **WHY THIS EXISTS (decided 2026-10-10: replace them everywhere).** Sequence is published as
 * source from 0.6.4. `bundle-audit.mjs` reads only the BUILT bundle, where comments are
 * stripped, so a product name in a comment, a test, `spec.md` or the changelog shipped in the
 * open-source snapshot with a clean audit. Its own header gives the reason it never read source —
 * "a source grep would fire on 307 explanatory comments and be switched off within a week" — and
 * that was right while the source was private. It is not private any more.
 *
 * ⚠⚠ **THE LIST IS NOT REPEATED HERE.** It is read out of `tools/bundle-audit.mjs` (or its
 * config's override) the same way `amalgative-support/site/verify.mjs` reads it, so the family's
 * one list — the one that MUST MATCH `site/check.mjs`'s `MARKS` — is what this watches. A second
 * copy here would be the two-lists-both-passing hole that file's header describes.
 *
 * ⚠ **Word boundaries, like `site/check.mjs` and unlike the bundle scan.** Source text is prose:
 * the substring scanner reads "b·revit·y" as a product name. A term that cannot match between
 * boundaries is reported as unwatched by the self-test, so the boundaries cannot quietly retire
 * a mark.
 *
 * ⚠ What is NOT scanned, and why — each entry is a decision, and `NOT_PUBLISHED` / `GUARD_FILES`
 * are where a reader looks to see whether a file is covered:
 *   - other people's text: dependency licences (`tools/notices-texts/`, `src/generated/notices.ts`)
 *     and anything under `node_modules/`;
 *   - build output and agent worktrees;
 *   - the guard's own files, which must carry the real names (`GUARD_FILES`);
 *   - the internal session documents, which are not part of the public snapshot;
 *   - `CHANGELOG.md` below `## Unreleased` — released history is left as it was written.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

/** Directories never walked, at any depth. */
export const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "build", "target", ".vite", "coverage", ".claude", ".devenv", "gen",
]);

/**
 * Files never read: the local artefacts `.gitignore` keeps out of the repository, so out of any
 * snapshot made from it.
 *
 * ⚠⚠ **Found by the guard's own mutation control, 2026-10-10.** `mutation-control.mjs` writes a
 * 20 MB `mutation-control.log` at the repo root, full of test output quoting the very marks this
 * scans for. Read, it made every later run hang past its timeout — a gate that a tool's own log
 * file can turn red is a gate people learn to re-run. A log is not published.
 */
export const SKIP_FILE = /\.log$|^\.env(\..*)?$|^\.DS_Store$/;

/**
 * Paths (repo-relative, `/`-separated) that are not part of the published source, each with its
 * reason. A directory entry ends in `/`.
 */
export const NOT_PUBLISHED = {
  "HANDOFF.md": "internal session document — not in the public snapshot",
  "NEXT_SESSION.md": "internal session document — not in the public snapshot",
  "NEXT_SESSION_LOCAL.md": "internal session document — not in the public snapshot",
  "NEXT_SESSION_PROMPT.md": "internal session document — not in the public snapshot",
  "PM_PROMPT.md": "internal session document — not in the public snapshot",
  "ROADMAP.md": "internal planning document — not in the public snapshot",
  "ROADMAP_NOTES.md": "internal planning document — not in the public snapshot",
  "handoff/": "internal session documents — not in the public snapshot",
  "reconciliation/": "internal cross-repo patches and notes — not in the public snapshot",
  "tools/notices-texts/": "third-party licence texts, verbatim — other people's words",
  "src/generated/notices.ts": "third-party licence texts, generated verbatim — other people's words",
};

/**
 * ⚠⚠ **THE GUARD ITSELF MUST NAME THE MARKS, so it is not scanned.** The watch list has to carry
 * the REAL product names: rewriting them to stand-ins would make every guard search for the
 * stand-ins, and `site/verify.mjs`'s comparison and the self-tests would fail (found by the Redline
 * session doing the same sweep, 2026-10-10). These files are published and deliberately keep the
 * names; nothing else may join them without the same reason.
 */
export const GUARD_FILES = {
  "tools/bundle-audit.mjs": "holds the family's watch list (`trademarks: [...]`), which must be the real names",
  "tools/trademarkSource.mjs": "this file — its exemptions must quote the marks they excuse",
};

/**
 * Exact text allowed to carry a mark, per file, each with a REASON — the source-side twin of
 * `bundle-audit.config.json`'s `allowStrings`, under the same three rules: the text must still be
 * in the file, it must contain a mark, and it must say why.
 */
export const EXEMPT = [];

/**
 * The family's mark list, read exactly as `site/verify.mjs` reads it: the config's `trademarks`
 * if it has one, else the literal `trademarks: [...]` in `bundle-audit.mjs`.
 */
export function readMarks(repoDir) {
  const cfgPath = join(repoDir, "tools", "bundle-audit.config.json");
  const override = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, "utf8")).trademarks : undefined;
  if (override) return override.map((t) => t.toLowerCase());
  const src = readFileSync(join(repoDir, "tools", "bundle-audit.mjs"), "utf8");
  const m = src.match(/trademarks:\s*\[([\s\S]*?)\]/);
  if (!m) throw new Error("no `trademarks` list found in tools/bundle-audit.mjs");
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1].toLowerCase());
}

/**
 * Marks watched in the SOURCE only — Sequence's own extra, NOT the family list and NOT compared
 * with `site/check.mjs` (decided 2026-10-10: the new names are watched).
 *
 * ⚠⚠ **Why a second list is not the two-lists hole the header warns about.** That hole is two
 * guards watching DIFFERENT copies of the same list. These are names that cannot be on the family
 * list at all, because `bundle-audit.mjs` matches SUBSTRINGS in a minified bundle — measured
 * 2026-10-10 against the three apps' built bundles, each one fired on text that is no product name:
 * minified identifiers, base64, an English word in a spelling dictionary. Here, between word
 * boundaries in prose, they are safe. Each carries the measurement that kept it off the family list.
 *
 * ⚠ The family list comes FIRST in the scanner, so a family phrase (`p6 xer`, `msp xml`) is matched
 * as itself before the short name inside it — `unwatchedMarks` proves that for every entry.
 */
export const SOURCE_ONLY_MARKS = {
  p6: "the scheduler's short name — 9 substring hits in Sequence's bundle, 142 in Redline's (minified identifiers)",
  msp: "the desktop scheduler's short name — 2 substring hits in Sequence's bundle, 47 in Redline's",
  jira: "an issue tracker — 1 substring hit in base64 in Draft's and in Redline's bundle",
  asana: "a work manager — 2 substring hits in Redline's spelling dictionary (the English word)",
};

/** Everything the source scan watches: the family's list, then `SOURCE_ONLY_MARKS`. */
export function sourceMarks(repoDir) {
  const family = readMarks(repoDir);
  return [...family, ...Object.keys(SOURCE_ONLY_MARKS).filter((m) => !family.includes(m))];
}

/** The scanner: whole words, any case. */
export function markScanner(marks) {
  return new RegExp(`\\b(${marks.join("|")})\\b`, "gi");
}

/**
 * Terms on the list the scanner does not match as THEMSELVES — "something matched" is not
 * "this term matched" (the `Revu-` lesson in `site/check.mjs`). Probed inside a sentence.
 */
export function unwatchedMarks(marks, scanner = markScanner(marks)) {
  const out = [];
  for (const t of marks) {
    const probe = `The schedule opened in ${t} without complaint.`;
    const found = [...probe.matchAll(scanner)].map((m) => m[0].toLowerCase());
    if (!found.includes(t)) out.push(t);
  }
  return out;
}

/** `CHANGELOG.md` from the top to the first released heading — the part still being written. */
export function changelogUnreleased(text) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^## Unreleased\b/.test(l));
  if (start < 0) return text;
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  return lines.slice(0, end < 0 ? lines.length : end).join("\n");
}

const isNotPublished = (rel) =>
  rel in GUARD_FILES ||
  Object.keys(NOT_PUBLISHED).some((p) => (p.endsWith("/") ? rel.startsWith(p) : rel === p));

/** Every published text file under `repoDir`, repo-relative with `/`. */
export function publishedFiles(repoDir) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name);
      const rel = relative(repoDir, abs).split(sep).join("/");
      let st;
      try {
        st = statSync(abs);
      } catch (e) {
        // ⚠ Listed, then removed before the stat — another test's fixture finishing in parallel.
        // Gone is not published.
        if (e.code === "ENOENT") continue;
        throw e;
      }
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(name) || isNotPublished(`${rel}/`)) continue;
        walk(abs);
      } else if (!SKIP_FILE.test(name) && !isNotPublished(rel)) {
        out.push(rel);
      }
    }
  };
  walk(repoDir);
  return out.sort();
}

/**
 * Scan the published tree. Returns every hit not covered by an exemption, the number of files
 * read, and every exemption that is stale, unreasoned or names no mark.
 */
export function scanSource(repoDir, { marks = sourceMarks(repoDir), exempt = EXEMPT } = {}) {
  const scanner = markScanner(marks);
  const hits = [];
  let scanned = 0;
  const texts = new Map();
  for (const rel of publishedFiles(repoDir)) {
    let buf;
    try {
      buf = readFileSync(join(repoDir, rel));
    } catch (e) {
      if (e.code === "ENOENT") continue;
      throw e;
    }
    if (buf.subarray(0, 8192).includes(0)) continue; // binary
    let text = buf.toString("utf8");
    if (rel === "CHANGELOG.md") text = changelogUnreleased(text);
    texts.set(rel, text);
    scanned++;
    const ranges = [];
    for (const e of exempt.filter((x) => x.file === rel)) {
      for (let i = text.indexOf(e.text); i >= 0; i = text.indexOf(e.text, i + 1)) {
        ranges.push([i, i + e.text.length]);
      }
    }
    // Line numbers counted forward, one newline at a time, never re-searched from the top or from
    // the hit — a file with thousands of hits on long lines must cost one pass, not thousands.
    let line = 1;
    let nl = text.indexOf("\n");
    for (const m of text.matchAll(scanner)) {
      const start = m.index;
      const end = start + m[0].length;
      if (ranges.some(([rs, re]) => rs <= start && re >= end)) continue;
      while (nl >= 0 && nl < start) {
        line++;
        nl = text.indexOf("\n", nl + 1);
      }
      hits.push({ file: rel, line, mark: m[0], context: text.slice(Math.max(0, start - 40), end + 40).replace(/\s+/g, " ") });
    }
  }
  const badExemptions = [];
  for (const e of exempt) {
    if (!e.reason || !String(e.reason).trim()) badExemptions.push(`${e.file}: "${e.text}" has no reason`);
    if (!marks.some((t) => e.text.toLowerCase().includes(t))) badExemptions.push(`${e.file}: "${e.text}" names no mark`);
    if (!(texts.get(e.file) ?? "").includes(e.text)) badExemptions.push(`${e.file}: "${e.text}" matches nothing any more`);
  }
  return { hits, scanned, files: [...texts.keys()], badExemptions };
}

/* CLI: `node tools/trademarkSource.mjs` lists every hit. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { hits, scanned, badExemptions } = scanSource(process.cwd());
  for (const h of hits) console.log(`${h.file}:${h.line}: ${h.mark} — …${h.context}…`);
  for (const b of badExemptions) console.log(`exemption: ${b}`);
  console.log(`${hits.length} hit(s), ${badExemptions.length} bad exemption(s), ${scanned} files scanned`);
  process.exit(hits.length || badExemptions.length ? 1 : 0);
}
