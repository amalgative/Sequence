#!/usr/bin/env node
/**
 * Third-party notices - generate `src/generated/notices.ts` for one app.
 *
 * ⚠⚠ **THIS IS A LICENCE OBLIGATION, NOT A COURTESY.** MIT, BSD-2/3-Clause and
 * Apache-2.0 all require the copyright notice and permission text to be
 * reproduced in a binary distribution. These apps ship pdf-lib, pdfjs-dist,
 * three, manifold-3d, rbush, dockview, React, Tauri, rusqlite, reqwest and their
 * transitive trees. Publishing a build without notices is a licence breach on
 * day one, quietly, for every one of them.
 *
 * ⚠ **It FAILS rather than warns when it cannot determine a licence.** A notices
 * screen that silently omits a dependency is worse than none: it looks like
 * compliance. The same run is therefore also the copyleft audit - anything
 * GPL/AGPL in a closed binary surfaces here.
 *
 * ⚠ **Runtime dependencies only** (`--omit=dev`). Vite, vitest and typescript do
 * not ship, so listing them would pad the screen with software the user does not
 * have.
 *
 * Usage:  node tools/notices.mjs [--npm-only] [--check]
 * Exit:   0 written / in sync | 1 a licence could not be determined, or drifted
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { isPlatformBinary, platformNeutralName, rustStdDrift, rustStdWarningLines } from "./noticesRules.mjs";
import { LICENSE_FILE, licenseFileNames, licenseParts, buildTextTable, PART_SEPARATOR } from "./noticesText.mjs";
import { applySupplies, missingTexts } from "./noticesSupply.mjs";

const NPM_ONLY = process.argv.includes("--npm-only");
const CHECK = process.argv.includes("--check");
const OUT = "src/generated/notices.ts";

/** Licences that are fine to ship in a closed binary, given attribution. */
const PERMISSIVE =
  /^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|0BSD|Unlicense|CC0-1\.0|Zlib|BlueOak-1\.0\.0|MPL-2\.0|Python-2\.0|WTFPL|CC-BY-4\.0|OFL-1\.1|Unicode-3\.0|Unicode-DFS-2016|CDLA-Permissive-1\.0|CDLA-Permissive-2\.0|Apache-2\.0 WITH LLVM-exception)$/;

/**
 * ⚠⚠ **Copyleft. `LGPL` must be matched EXPLICITLY.**
 *
 * The first version of this pattern read `(^|[^A-Za-z])(GPL-|AGPL-|…)`, and the
 * guard before `GPL-` is what broke it: in `LGPL-3.0-or-later` the `GPL-` is
 * preceded by an `L`, which is a letter, so neither alternative matched and two
 * LGPL packages fell through to "unrecognised" instead of "COPYLEFT". They were
 * still reported — the audit failed either way — but under the wrong heading,
 * which is how a real finding gets waved through as a formatting quirk.
 */
const COPYLEFT = /\b(LGPL|AGPL|GPL|SSPL|CDDL|EPL)-/i;

/**
 * ⚠ **`MIT/Apache-2.0` is a real and common spelling.** Older Rust crates and
 * some npm packages predate SPDX expressions and separate dual licences with a
 * slash rather than ` OR `. 29 of Draft's dependencies use it. Reading it as one
 * opaque licence name would fail every one of them.
 */
const OR_SEPARATOR = /\s+OR\s+|\s*\/\s*/;

/**
 * The licence text of the package in `dir`, as PARTS — every licence/copyright/notice file it ships,
 * in a fixed order (see `noticesText.mjs` for why all of them, and why the name pattern widened).
 */
function licenseText(dir) {
  if (!dir || !existsSync(dir)) return [];
  const files = [];
  for (const name of licenseFileNames(readdirSync(dir))) {
    try {
      if (!statSync(join(dir, name)).isFile()) continue;
      files.push({ name, body: readFileSync(join(dir, name), "utf8") });
    } catch {
      /* unreadable - the remaining files still count */
    }
  }
  return licenseParts(files);
}

/** Normalise the several shapes a package.json `license` field takes. */
function licenseOf(pkg) {
  if (typeof pkg.license === "string") return pkg.license;
  if (pkg.license?.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type ?? l).join(" OR ");
  return null;
}

/**
 * ⚠⚠ **THIS TOOL AUDITS THE DECLARED RUNTIME TREE, NOT THE BUNDLE.** For a
 * tree-shaken web app those differ a lot: Draft declares `manifold-3d`, which
 * pulls `@gltf-transform/functions` → `ndarray-pixels` → `sharp` → LGPL-licensed
 * libvips binaries — none of which reach `dist/`, because nothing imports that
 * path. Over-listing is the safe direction, but an LGPL entry nobody can act on
 * teaches people to ignore the report.
 *
 * So a package may be excluded WITH A REASON, and the exclusion is CHECKED: the
 * tool refuses an exclusion whose files are actually present in `dist/`. An
 * allowlist that cannot be wrong is not a control.
 */
const CONFIG_PATH = "tools/notices.config.json";
const config = existsSync(CONFIG_PATH) ? JSON.parse(readFileSync(CONFIG_PATH, "utf8")) : { exclude: {} };
const EXCLUDE = config.exclude ?? {};

function bundleMentions(name) {
  if (!existsSync("dist")) return false;
  const stack = ["dist"];
  const needle = name.replace(/^@[^/]+\//, "");
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(p);
      else if (/\.(js|mjs|cjs|html|css)$/.test(entry.name) && readFileSync(p, "utf8").includes(needle)) return true;
    }
  }
  return false;
}

const entries = new Map();
const problems = [];

/* -- npm ------------------------------------------------------------------ */
let tree;
try {
  tree = JSON.parse(
    execFileSync("npm", ["ls", "--all", "--json", "--omit=dev", "--long"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
} catch (e) {
  // `npm ls` exits non-zero on peer-dep warnings but still prints usable JSON.
  try {
    tree = JSON.parse(e.stdout);
  } catch {
    console.error("notices: could not read the npm dependency tree");
    process.exit(1);
  }
}

/**
 * ⚠⚠ **A PER-PLATFORM BINARY IS LISTED UNDER A PLATFORM-NEUTRAL NAME** (2026-10-02).
 * `@napi-rs/canvas` installs exactly ONE of eleven optional binaries — `-linux-x64-gnu` here,
 * `-darwin-arm64` on a Mac — so the census depended on the machine that ran it: the committed file
 * named the Linux one and gate.yml's macOS job failed `notices:check` on every run. Each build ships
 * the binary for ITS platform under the parent's licence, so the honest, machine-independent entry
 * is `@napi-rs/canvas-<platform>`. A dependency counts as one when package-lock marks it OPTIONAL
 * with an `os` or `cpu` restriction AND it is named `<parent>-…` under that parent — nothing else
 * is renamed. ⚠ Two installed at once (the stray `-musl` beside `-gnu`) now collapse to one entry
 * instead of making the file look stale.
 */
const LOCK = existsSync("package-lock.json") ? JSON.parse(readFileSync("package-lock.json", "utf8")).packages ?? {} : {};
// ⚠ The rule lives in `noticesRules.mjs` so it is tested — this script cannot be imported by a test.

(function walk(node, parent) {
  for (const [rawName, dep] of Object.entries(node.dependencies ?? {})) {
    const name = platformNeutralName(rawName, parent, isPlatformBinary(LOCK, rawName));
    if (dep.version && !entries.has(`${name}@${dep.version}`)) {
      const lic = licenseOf(dep) ?? licenseOf(dep.path && existsSync(join(dep.path, "package.json")) ? JSON.parse(readFileSync(join(dep.path, "package.json"), "utf8")) : {});
      entries.set(`${name}@${dep.version}`, {
        name,
        version: dep.version,
        license: lic,
        parts: licenseText(dep.path),
        source: "npm",
      });
    }
    walk(dep, rawName);
  }
})(tree);

/* -- vendored assets ------------------------------------------------------ */
/**
 * ⚠⚠ **A VENDORED FILE IS INVISIBLE TO `npm ls` AND `cargo metadata`, AND SHIPS
 * ANYWAY.** This module's own premise is that a notices screen which silently
 * omits something is worse than none, because it looks like compliance — and
 * until 2026-08-19 it had exactly that hole: a font committed into the repo and
 * embedded into every plotted PDF would have appeared in no census at all.
 *
 * ⚠ The manifest is not merely a list to read: every file under each declared
 * ROOT must be CLAIMED by an entry, or this fails. A manifest that only records
 * what somebody remembered to add is the same hole one level up — the next asset
 * dropped into `public/fonts/` would ship unrecorded and nothing would say so.
 */
const VENDORED_PATH = "tools/vendored.json";
if (existsSync(VENDORED_PATH)) {
  const vendored = JSON.parse(readFileSync(VENDORED_PATH, "utf8"));
  const claimed = new Set();

  for (const a of vendored.assets ?? []) {
    for (const f of a.files ?? []) claimed.add(f);
    if (!a.name || !a.version) {
      problems.push(`${VENDORED_PATH}: an asset is missing a name or version`);
      continue;
    }
    if (!a.license) {
      problems.push(`${a.name}: vendored with no licence stated`);
      continue;
    }
    // ⚠ The TEXT is required, not just the identifier. OFL, MIT, BSD and
    // Apache-2.0 all require the notice itself to be reproduced; naming the
    // licence and omitting its text satisfies none of them.
    // `licenseFiles` (several, each under its own heading) or `licenseFile` (one).
    const licenseFiles = Array.isArray(a.licenseFiles) ? a.licenseFiles : a.licenseFile ? [a.licenseFile] : [];
    const absent = licenseFiles.filter((f) => !existsSync(f));
    if (!licenseFiles.length || absent.length) {
      problems.push(`${a.name}: licence text missing — expected at ${absent.join(", ") || "(unset)"}`);
      continue;
    }
    for (const f of a.files ?? []) {
      if (!existsSync(f)) problems.push(`${a.name}: claims ${f}, which is not in the tree`);
    }
    const body = licenseParts(licenseFiles.map((f) => ({ name: f.slice(f.lastIndexOf("/") + 1), body: readFileSync(f, "utf8") })));
    entries.set(`${a.name}@${a.version}`, {
      name: a.name,
      version: a.version,
      license: a.license,
      // ⚠ Where the text came from, ON the screen, when the entry says — it is not the artefact's own file.
      parts: a.source && a.read ? [`[${a.source}. Read ${a.read}.]`, ...body] : body,
      source: "vendored",
      ...(a.source && a.read ? { supplied: `${a.source}, read ${a.read}` } : {}),
    });
  }

  for (const root of vendored.roots ?? []) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const rel = `${root}/${entry.name}`;
      // A licence file is the attribution, not a thing needing attribution.
      if (LICENSE_FILE.test(entry.name.replace(/^.*?-(?=LICEN[CS]E)/i, "")) ||
          /LICEN[CS]E/i.test(entry.name)) continue;
      if (!claimed.has(rel)) {
        problems.push(
          `${rel} ships but no ${VENDORED_PATH} entry claims it — ` +
            `add it with its licence, or the build distributes it unattributed`,
        );
      }
    }
  }
}

/* -- cargo ---------------------------------------------------------------- */
if (!NPM_ONLY) {
  let meta;
  try {
    meta = JSON.parse(
      execFileSync("cargo", ["metadata", "--format-version", "1"], {
        cwd: "src-tauri",
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      }),
    );
  } catch {
    console.error(
      "notices: `cargo metadata` failed.\n" +
        "  The Rust dependencies ship in the binary and their notices are required.\n" +
        "  Run this inside the app's build container, or pass --npm-only and\n" +
        "  understand that the result is INCOMPLETE and must not be shipped.",
    );
    process.exit(1);
  }
  // ⚠ The std entry is vendored (tools/vendored.json) at one toolchain's version; say so when this
  // machine's rustc is another. A warning, not a problem — see noticesRules.mjs#rustStdDrift.
  if (existsSync(VENDORED_PATH)) {
    let rustc = "";
    try {
      rustc = execFileSync("rustc", ["--version"], { cwd: "src-tauri", encoding: "utf8" });
    } catch {
      /* rustStdDrift reports an unreadable version */
    }
    const lines = rustStdWarningLines(rustStdDrift(rustc, JSON.parse(readFileSync(VENDORED_PATH, "utf8"))), { githubActions: process.env.GITHUB_ACTIONS === "true" });
    for (const line of lines) (line.startsWith("::") ? console.log : console.error)(line);
  }
  const root = meta.workspace_members ?? [];
  for (const p of meta.packages ?? []) {
    if (root.includes(p.id)) continue; // our own crate
    const key = `${p.name}@${p.version}`;
    if (entries.has(key)) continue;
    entries.set(key, {
      name: p.name,
      version: p.version,
      license: p.license ?? null,
      parts: licenseText(p.manifest_path ? dirname(p.manifest_path) : null),
      source: "cargo",
    });
  }
}

/* -- supplied texts ------------------------------------------------------- */
/**
 * ⚠⚠ A package that ships NO licence file still has to have its licence reproduced. Its text is
 * fetched from the project's own repository at that version and committed (`tools/notices-texts/`,
 * recorded in `tools/notices.config.json`'s `supply` with URL, ref and sha256); see
 * `noticesSupply.mjs` for the rules. After the trees, because a supply must be refused when the
 * package has started shipping its own text.
 */
{
  const sha256 = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
  const out = applySupplies(entries, config, { exists: existsSync, read: (f) => readFileSync(f, "utf8"), sha256 });
  // (With --npm-only every crate's supply would look stale — the cargo tree was never read.)
  if (!NPM_ONLY) for (const w of out.warnings) console.error(`notices: ⚠ ${w}`);
  problems.push(...out.problems);
  // ⛔ Every entry ends with a text, or the run fails. 58 entries had none until 2026-10-07.
  // (An EXCLUDED package is dropped below and owes nothing here.)
  problems.push(...missingTexts(new Map([...entries].filter(([, e]) => !EXCLUDE[e.name]))));
}

/* -- audit ---------------------------------------------------------------- */
for (const [name, reason] of Object.entries(EXCLUDE)) {
  if (bundleMentions(name)) {
    problems.push(`${name} is EXCLUDED ("${reason}") but appears in dist/ — the exclusion is wrong`);
  }
}

/**
 * ⚠⚠ **OR IS A CHOICE; AND IS A CONJUNCTION.** `r-efi` is
 * `MIT OR Apache-2.0 OR LGPL-2.1-or-later` — you may take the MIT branch, so it
 * is not a copyleft problem at all. A check that flagged any expression merely
 * CONTAINING a copyleft name reported it as one, which is a false positive of
 * the worst kind here: it is indistinguishable from the real finding it exists
 * to surface, and two of them would be enough to train somebody to skim the
 * report.
 *
 * So: split on OR into branches, split each branch on AND into terms. The
 * package is acceptable if ANY branch has ALL terms permissive. Only when no
 * branch qualifies does a copyleft term actually bind.
 */
function classify(expr) {
  const branches = expr.split(OR_SEPARATOR).map((b) => b.trim().replace(/^[()]+|[()]+$/g, ""));
  const ok = branches.some((b) =>
    b
      .split(/\s+AND\s+/i)
      .every((term) => PERMISSIVE.test(term.trim().replace(/[()]/g, ""))),
  );
  if (ok) return "ok";
  return COPYLEFT.test(expr) ? "copyleft" : "unknown";
}

for (const e of [...entries.values()]) {
  if (EXCLUDE[e.name]) {
    entries.delete(`${e.name}@${e.version}`);
    continue;
  }
  if (!e.license) {
    problems.push(`${e.name}@${e.version} (${e.source}): no licence declared`);
    continue;
  }
  const verdict = classify(e.license);
  if (verdict === "copyleft")
    problems.push(`⚠ COPYLEFT with no permissive alternative — ${e.name}@${e.version}: ${e.license}`);
  else if (verdict === "unknown")
    problems.push(`${e.name}@${e.version}: unrecognised licence "${e.license}" — add it to PERMISSIVE or check it`);
}

if (problems.length) {
  console.error(`\nnotices FAILED — ${problems.length} dependency licence(s) need a decision\n`);
  for (const p of problems.sort()) console.error(`  * ${p}`);
  console.error("\nA build must not ship without notices for everything in it.\n");
  process.exit(1);
}

/* -- emit ----------------------------------------------------------------- */
const list = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

/**
 * ⚠⚠ **Licence texts are DEDUPLICATED, and the ratio is why.** Draft's 456
 * texts are only 134 distinct documents — every MIT-licensed crate ships the
 * same permission text with a different copyright line, and hundreds of Rust
 * crates ship byte-identical Apache-2.0 files. Inlined naively that is 3.2 MB,
 * which would nearly DOUBLE a 3.9 MB bundle to satisfy an attribution
 * requirement. Deduplicated it is ~520 KB.
 *
 * ⚠ Dedup is by EXACT text, so a differing copyright line makes a distinct
 * entry — which is the part MIT actually requires be reproduced. Nothing is
 * summarised, normalised or truncated.
 *
 * ⚠ Since 2026-10-07 by PART (one licence file's body), not whole text: every
 * licence file is now reproduced, and Apache-2.0 + a crate's own MIT line made
 * ~200 near-identical whole texts. `noticesText.mjs#buildTextTable` has the numbers.
 */
const { parts, texts } = buildTextTable(list);

const body = `// GENERATED by tools/notices.mjs — do not edit.
// Third-party notices. Regenerate with: npm run notices
//
// ⚠ Reproducing these is a LICENCE OBLIGATION under MIT, BSD and Apache-2.0,
// not a courtesy. See Help ▸ Acknowledgements.
//
// ⚠ IMPORT THIS LAZILY — \`await import("./generated/notices")\` — so Vite gives
// it its own chunk. It is large by nature and nothing needs it until somebody
// opens the Acknowledgements screen.

export interface Notice {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  /** Index into LICENSE_TEXTS. Never null: tools/notices.mjs fails when an entry has no text. */
  readonly textIndex: number | null;
  readonly source: "npm" | "cargo" | "vendored";
  /**
   * Where a SUPPLIED text came from and when it was read — present only when the text is not the
   * artefact's own file. The text itself opens with the same provenance, so the screen shows it.
   */
  readonly supplied?: string;
}

/**
 * The distinct licence-file bodies (and the headings between them), each stored once.
 * ⚠ A text is assembled from PARTS so a dual-licensed crate's Apache-2.0 body is not stored 200 times.
 */
const PARTS: readonly string[] = ${JSON.stringify(parts)};

/** Each distinct licence text, as the PARTS it is made of. */
const TEXTS: readonly (readonly number[])[] = ${JSON.stringify(texts)};

/** The distinct licence documents, referenced by \`Notice.textIndex\`. */
export const LICENSE_TEXTS: readonly string[] = TEXTS.map((ix) => ix.map((i) => PARTS[i]).join(${JSON.stringify(PART_SEPARATOR)}));

export const NOTICES: readonly Notice[] = ${JSON.stringify(
  list.map((e) => ({
    name: e.name,
    version: e.version,
    license: e.license,
    textIndex: e.textIndex ?? null,
    source: e.source,
    ...(e.supplied ? { supplied: e.supplied } : {}),
  })),
  null,
  1,
)};

export const NOTICE_COUNT = ${list.length};
`;

if (CHECK) {
  if (existsSync(OUT) && readFileSync(OUT, "utf8") === body) {
    console.log(`notices: in sync — ${list.length} dependencies`);
    process.exit(0);
  }
  console.error(`\nnotices: ${OUT} is stale. Run: npm run notices\n`);
  process.exit(1);
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, body);
const withText = list.filter((e) => e.textIndex !== null).length;
console.log(
  `notices: ${list.length} dependencies (${list.filter((e) => e.source === "npm").length} npm, ` +
    `${list.filter((e) => e.source === "cargo").length} cargo, ` +
    `${list.filter((e) => e.source === "vendored").length} vendored), ${withText} with licence text ` +
    `(${list.filter((e) => e.supplied).length} supplied), ${texts.length} distinct texts from ${parts.length} parts`,
);
