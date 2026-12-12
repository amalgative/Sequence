/**
 * The owner's personal name and home path in the PUBLISHED source — kept out, and kept out for good.
 *
 * ⛔⛔ **WHY THIS EXISTS (decided 2026-10-10, for the open-source release).** Sequence is published
 * as source from 0.6.4. Comments, tests and documents named the person who ruled on the product,
 * quoted his messages and carried his home directory in example paths. The ruling: the decisions
 * stay, stated plainly with their dates; his name, his words and his paths go — at source. This
 * guard keeps the name forms and the home path from coming back.
 *
 * ⚠⚠ **THE FORMS ARE NOT SPELLED HERE — ONLY THEIR SHA-256.** A guard that listed them in plain
 * text would publish exactly what it exists to keep out, and `trademarkSource.mjs`'s answer (the
 * guard's own file is exempt and keeps the real words) is right for product names and wrong for a
 * person's. So every word of every published file is lower-cased, split into runs of letters, and
 * each run's hash (memoised — a tree has tens of thousands of distinct words, not millions) is
 * compared with `FORMS`. A hash is not secrecy — a short word can be guessed from it — it is
 * only "not written in the published text", which is the whole requirement. The test proves the
 * real list matches the real forms without spelling them either (`src/ownerNameSource.test.ts`).
 *
 * The three ways a form is matched (`kind`):
 *   - `word`    a whole run of letters — the user name in a home path (`/home/<name>/…`);
 *   - `prefix`  the first N letters of a run — a given name, which also turns up run into another
 *               word (a possessive is split at the apostrophe anyway; a file name or an e-mail
 *               address is not);
 *   - `initial` a one-letter run, a full stop (optionally escaped, as in a regex) and the next run —
 *               an initial and a surname, which as two separate words are an English letter and an
 *               English noun.
 *
 * ⚠ What is NOT scanned, and why — each entry is a decision, with its reason beside it:
 *   - `NOT_PUBLISHED`: the internal session documents the public snapshot leaves out, other people's
 *     licence texts, and build output — the published tree is everything else, CHANGELOG.md's
 *     released sections included (history is reworded neutrally; what each release did is not);
 *   - `UPSTREAM`: files VENDORED from a sibling repository. A fix is made THERE and synced down,
 *     never here — so a hit under one of these paths is excused ONLY while the file still carries
 *     its `VENDORED` banner. Our own seam files sit beside vendored ones (`src/licensing/
 *     sequenceHost.ts`), and the banner check keeps the exemption from covering them;
 *   - `PINNED`: files byte-pinned to a sibling's copy by a drift gate or a hash pin, where an edit
 *     here turns the gate red by design;
 *   - `EXEMPT_AFTER`: one occurrence each, identified by the literal text right before it, in a file
 *     that is ours but where the text may not be changed here — each says why.
 *
 *     node tools/ownerNameSource.mjs      list every hit (exit 1 if there is one)
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

/** The forms watched, as SHA-256 of the lower-cased form. See the header for `kind`. */
export const FORMS = [
  { kind: "prefix", length: 4, sha256: "cccf52f3d03c5072ee64a136f74fc56b27e04f15ffe5d1d277d58ab18d94b327", what: "given name, short form" },
  { kind: "prefix", length: 5, sha256: "7cadab457ad8d811f134612436daaa5e5914b20dc2502865f714035b0f267680", what: "given name, full form (and the e-mail address that starts with it)" },
  { kind: "word", sha256: "d57ab2af82ebc3256081b244a13973741243c37e88347516af057d1d475ad21a", what: "user name — the home directory in example paths" },
  { kind: "initial", sha256: "8be3f14eaca8727c8c89dcb7bf1612189d407d66d85a026b96e33fe14309098d", what: "initial and surname" },
];

/** Directories never walked, at any depth: dependencies, VCS, build output, local tool state. */
export const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "target", ".vite", "coverage", "gen"]);

/**
 * Files never read: local artefacts `.gitignore` keeps out of the repository (a mutation-control log
 * quotes tests), and a worktree's `.git` FILE, which holds the absolute path of the main checkout.
 */
export const SKIP_FILE = /\.log$|^\.env(\..*)?$|^\.DS_Store$|^\.git$/;

/**
 * Not part of the published source. Repo-relative, `/`-separated; a trailing `/` is a directory, and
 * `*` matches within one path segment.
 */
export const NOT_PUBLISHED = {
  "HANDOFF.md": "internal session document — not in the public snapshot",
  "NEXT_SESSION*.md": "internal session documents — not in the public snapshot",
  "PM_PROMPT.md": "internal session document — not in the public snapshot",
  "ROADMAP*.md": "internal planning documents — not in the public snapshot",
  "RELEASE.md": "internal release runbook — not in the public snapshot",
  "MUTATION_SURVIVORS.*": "internal mutation-testing record — not in the public snapshot",
  "handoff/": "internal session documents — not in the public snapshot",
  "reconciliation/": "internal cross-repo patches and notes — not in the public snapshot",
  ".claude/": "agent configuration and worktrees — not in the public snapshot",
  "tools/notices-texts/": "third-party licence texts, verbatim — other people's words",
  "src/generated/notices.ts": "third-party licence texts, generated verbatim — other people's words",
};

/**
 * VENDORED from a sibling repository — fixed upstream and synced down. A hit is excused only while
 * the file's first lines still carry a `VENDORED` banner.
 */
export const UPSTREAM = {
  "src/licensing/core/": "VENDORED from amalgative-support/licence — fix at source, then sync",
  "src/licensing/ui/": "VENDORED from amalgative-support/licence — fix at source, then sync",
  "src/licensing/eula.ts": "VENDORED from amalgative-support/licence — generated there",
  "src/updater/": "VENDORED from amalgative-support/updater — fix at source, then sync",
  "src-tauri/src/updater.rs": "VENDORED from amalgative-support/updater/rust — fix at source, then sync",
};

/** Byte-pinned to a sibling's copy: an edit here fails a drift gate by design. Each must exist. */
export const PINNED = {
  "src/common/fileDialogRequest.ts": "byte-identical to Redline's by `chooserDrift.test.ts` — fixed in Draft/Redline and copied down",
  "src/common/fileDialogAccept.ts": "byte-identical to Redline's by `chooserDrift.test.ts` — fixed in Draft/Redline and copied down",
  "src/common/fileDialogModel.ts": "byte-identical to Redline's by `chooserDrift.test.ts` — fixed in Draft/Redline and copied down",
  "src/common/fileDialogTyped.ts": "SHA-256-pinned to Draft's by `chooserDrift.test.ts` — fixed in Draft and copied down",
};

/**
 * One occurrence each, named by the exact text right before it. Stale entries (the text gone, or no
 * longer followed by a form) are reported, so an exemption retires when its fix lands.
 */
export const EXEMPT_AFTER = [];

const sha = (s) => createHash("sha256").update(s).digest("hex");

const globToRegExp = (p) =>
  new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")}${p.endsWith("/") ? "" : "$"}`);

const matcher = (table) => {
  const res = Object.keys(table).map(globToRegExp);
  return (rel) => res.some((re) => re.test(rel));
};
const notPublished = matcher(NOT_PUBLISHED);

/**
 * The matcher over `forms`: `(text) => [{ index, length, what }]`, one entry per occurrence. Words are
 * runs of ASCII letters, lower-cased; each distinct word is hashed once.
 */
export function formMatcher(forms = FORMS) {
  const words = new Map(forms.filter((f) => f.kind === "word").map((f) => [f.sha256, f]));
  const prefixes = forms.filter((f) => f.kind === "prefix");
  const initials = new Map(forms.filter((f) => f.kind === "initial").map((f) => [f.sha256, f]));
  const memo = new Map();
  const wordForm = (w) => {
    if (memo.has(w)) return memo.get(w);
    let hit = words.get(sha(w)) ?? null;
    for (const p of prefixes) {
      if (hit) break;
      if (w.length >= p.length && sha(w.slice(0, p.length)) === p.sha256) hit = p;
    }
    memo.set(w, hit);
    return hit;
  };
  return (text) => {
    const out = [];
    const re = /[A-Za-z]+/g;
    let prev = null;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const w = m[0].toLowerCase();
      const f = wordForm(w);
      if (f) out.push({ index: m.index, length: m[0].length, what: f.what });
      if (prev && prev.word.length === 1 && initials.size) {
        const between = text.slice(prev.end, m.index);
        if (/^\\?\.\s*$/.test(between)) {
          const g = initials.get(sha(`${prev.word}.${w}`));
          if (g) out.push({ index: prev.index, length: m.index + m[0].length - prev.index, what: g.what });
        }
      }
      prev = { word: w, index: m.index, end: m.index + m[0].length };
    }
    return out.sort((a, b) => a.index - b.index);
  };
}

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
        if (e.code === "ENOENT") continue; // listed, then removed by a parallel test's fixture
        throw e;
      }
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(name) || notPublished(`${rel}/`)) continue;
        walk(abs);
      } else if (!SKIP_FILE.test(name) && !notPublished(rel)) {
        out.push(rel);
      }
    }
  };
  walk(repoDir);
  return out.sort();
}

const isVendored = (text) => /\bVENDORED\b/.test(text.split("\n").slice(0, 5).join("\n"));

/**
 * Scan the published tree. Returns every hit not excused, every file read, what each exemption
 * excused, and every exemption that is stale.
 */
export function scanOwnerName(
  repoDir,
  { forms = FORMS, upstream = UPSTREAM, pinned = PINNED, exemptAfter = EXEMPT_AFTER } = {},
) {
  const find = formMatcher(forms);
  const isUpstream = matcher(upstream);
  const hits = [];
  const excused = [];
  const files = [];
  const texts = new Map();
  for (const rel of publishedFiles(repoDir)) {
    // The PATH is published too — a file named after somebody is a hit in the listing.
    for (const h of find(rel)) hits.push({ file: rel, line: 0, what: h.what, context: rel });
    let buf;
    try {
      buf = readFileSync(join(repoDir, rel));
    } catch (e) {
      if (e.code === "ENOENT") continue;
      throw e;
    }
    if (buf.subarray(0, 8192).includes(0)) continue; // binary
    const text = buf.toString("utf8");
    files.push(rel);
    texts.set(rel, text);
    const found = find(text);
    if (found.length === 0) continue;
    if (rel in pinned) {
      excused.push({ file: rel, count: found.length, reason: pinned[rel] });
      continue;
    }
    if (isUpstream(rel) && isVendored(text)) {
      excused.push({ file: rel, count: found.length, reason: "VENDORED" });
      continue;
    }
    const allowed = new Set();
    for (const e of exemptAfter.filter((x) => x.file === rel)) {
      for (let i = text.indexOf(e.after); i >= 0; i = text.indexOf(e.after, i + 1)) allowed.add(i + e.after.length);
    }
    // Line numbers counted forward, one newline at a time — one pass per file, however many hits.
    let line = 1;
    let nl = text.indexOf("\n");
    for (const h of found) {
      if (allowed.has(h.index)) {
        excused.push({ file: rel, count: 1, reason: "EXEMPT_AFTER" });
        continue;
      }
      while (nl >= 0 && nl < h.index) {
        line++;
        nl = text.indexOf("\n", nl + 1);
      }
      const context = text.slice(Math.max(0, h.index - 40), h.index + h.length + 40).replace(/\s+/g, " ");
      hits.push({ file: rel, line, what: h.what, context });
    }
  }
  const badExemptions = [];
  for (const [p, reason] of Object.entries(pinned)) {
    if (!String(reason).trim()) badExemptions.push(`${p}: pinned with no reason`);
    if (!existsSync(join(repoDir, p))) badExemptions.push(`${p}: pinned, but the file is gone`);
  }
  for (const [p, reason] of Object.entries(upstream)) {
    if (!String(reason).trim()) badExemptions.push(`${p}: upstream with no reason`);
    if (!existsSync(join(repoDir, p))) badExemptions.push(`${p}: upstream, but the path is gone`);
  }
  for (const e of exemptAfter) {
    if (!String(e.reason ?? "").trim()) badExemptions.push(`${e.file}: "${e.after}" has no reason`);
    const text = texts.get(e.file) ?? "";
    const at = text.indexOf(e.after);
    if (at < 0) {
      badExemptions.push(`${e.file}: "${e.after}" matches nothing any more`);
      continue;
    }
    const start = at + e.after.length;
    if (!find(text.slice(start, start + 200)).some((h) => h.index === 0)) {
      badExemptions.push(`${e.file}: "${e.after}" is no longer followed by a watched form — the fix landed; delete the exemption`);
    }
  }
  return { hits, files, excused, badExemptions };
}

/* CLI: `node tools/ownerNameSource.mjs` lists every hit. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { hits, files, excused, badExemptions } = scanOwnerName(process.cwd());
  for (const h of hits) console.log(`${h.file}:${h.line}: ${h.what} — …${h.context}…`);
  for (const b of badExemptions) console.log(`exemption: ${b}`);
  const n = excused.reduce((a, e) => a + e.count, 0);
  console.log(`${hits.length} hit(s), ${badExemptions.length} bad exemption(s), ${files.length} files scanned, ${n} excused`);
  process.exit(hits.length || badExemptions.length ? 1 : 0);
}
