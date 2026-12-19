import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, dirname, join, resolve } from "node:path";
import {
  LOCAL_ALIAS_FILE,
  SIBLING_REPOS,
  WORKSPACE_ROOT,
  isFamilyDir,
  locateSibling,
  normaliseRepoDir,
  parseSiblingAliases,
  presentSibling,
  resolveSiblingRepo,
  siblingAliases,
  workspaceDirs,
} from "./model/siblingRepo";

/**
 * ⚠⚠ **A GATE THAT NAMES A SIBLING DIRECTORY TURNS ITSELF OFF WHEN THAT DIRECTORY IS
 * SPELLED ANOTHER WAY, AND SAYS NOTHING.**
 *
 * ## ⚠⚠⚠ THIS FILE'S OWN ASSERTION WAS VACUOUS, AND THAT IS WHY IT NEVER FIRED
 *
 * It asserted *"every sibling a gate NAMES is a real directory"*, and it escaped early
 * when the workspace held no siblings — the honest answer on a bare clone. The escape was
 * `readdirSync(ROOT).filter((e) => e.name.startsWith("Amalgative"))`: **capital A, no
 * fold.** This Mac's checkouts are all lower-case — underscored, and `amalgative-support`.
 * The filter matched **none of them**, the bare-clone escape fired
 * on a full six-repo workspace, and this file passed having checked nothing — *while the
 * three gates it exists to police were dark.*
 *
 * Measured 2026-09-19, on this tree:
 *
 * | gate | state |
 * |---|---|
 * | `common/chooserDrift.test.ts` | **0 passed, 5 skipped — entirely dark** |
 * | `publishDrift.test.ts` | 1 passed, **4 skipped** |
 * | `sharedUiIndex.test.ts` | 4 passed, **1 skipped** |
 * | this file | ✔ green, checking nothing |
 *
 * ⚠⚠ **The sharpest one: `chooserDrift`'s test named *"the guard is actually comparing
 * something"* — its own anti-vacuity control — carried `{ skip: ABSENT }`. The guard was
 * disabled by exactly the condition it exists to catch.**
 *
 * ## ⚠⚠ Neither spelling is wrong, which is why "keep the names right" was never the fix
 *
 * The Linux host really does check out `~/Dev/Amalgative Redline`; this Mac really does
 * use an underscored lower-case folder; a plain clone of `amalgative/Redline` makes `Redline`.
 * All are live working checkouts. **A
 * gate hardcoding either is correct on one machine and blind on the other, and blind is
 * the failure that does not announce itself.**
 *
 * ▶ **So the invariant INVERTED.** It is no longer *"every name a gate uses exists"*; it
 * is ***no gate uses a name at all***. Resolution belongs to `model/siblingRepo.ts`, which
 * folds case, spaces and dashes and drops the family prefix — so `Amalgative Redline`,
 * `Amalgative-Redline` and `Redline` are one repo — and which three `.drift.test.ts` files
 * were already using correctly while the three above were not. The technique is Draft's
 * (Draft `a885256b`, `testing/siblingRepos.ts`); the mechanism is this repo's
 * own, because a fold beats the alias table Draft needed, and it was already here.
 *
 * ⚠⚠⚠ **"Assert that nothing matches" is vacuous in the OTHER direction** — an extractor
 * that has gone blind also matches nothing, and passes. So the pattern is proved against a
 * SYNTHETIC planted name it must find, and against the same name in PROSE, which it must
 * not. **The subject of that test is the extractor, not the tree.**
 *
 * ⚠ **It complements `selfRepoName.test.ts` and neither replaces the other.** That one
 * looks INWARD — no gate may resolve a path through this repo's own folder name. This one
 * looks OUTWARD. A sibling guard cannot see its own repo, which is why there are two.
 */

const HERE = fileURLToPath(new URL(".", import.meta.url));
const REPO = resolve(HERE, "..");
/** ⚠ Read from `siblingRepo.ts`, never re-derived: two `../` counts that must agree is
 *  the arithmetic bug that made the first version of this file pass vacuously. */
const ROOT = WORKSPACE_ROOT;
/** This checkout's own directory name, MEASURED — never written down. */
const SELF = basename(REPO);

/**
 * ⚠⚠ **COMMENTS ARE BLANKED FIRST, AND THAT IS A REAL FIX RATHER THAN TIDINESS.** Draft
 * measured the cost on 2026-09-19: its extractor reported `printDrift.test.ts →
 * "Amalgative Draft"` as an offender when the sole occurrence was a JSDoc line
 * *describing the old shape*, inside backticks. That is `CLAUDE.md`'s *"a guard can be
 * defeated by prose"* in its **over**-reporting direction — it does not hide a defect, it
 * invents one, **and an invented defect standing beside three real ones is how the real
 * ones get dismissed together.** This very file is full of such prose.
 *
 * ⚠ Offsets are not preserved; nothing here needs them, only the names.
 */
const withoutComments = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");

/**
 * Every sibling-repo name a file uses **to build a path**, which is the offending shape.
 *
 * ⚠⚠ **A QUOTED REPO NAME IS NOT ITSELF THE DEFECT — IT IS A QUOTED REPO NAME INSIDE A
 * `join()` OR `resolve()`.** The correct call sites pass the canonical name straight to
 * the resolver — `siblingPath("Redline/tools/publish.mjs")` — and that literal
 * must stay legal, or the fix would be unspellable. What is illegal is joining a folder
 * name onto a root, because only that shape bakes one host's spelling into a path.
 *
 * ⚠ The test is `isFamilyDir`, on the FIRST PATH SEGMENT, so a lowercase underscored
 * family name in a `join()` is caught exactly as a capitalised `"Amalgative Redline"` is —
 * and so is a bare public `"Redline"`, which carries no prefix at all. Matching only the
 * capitalised prefixed form is precisely the hole that made this file vacuous.
 */
function siblingNamesNamedIn(src: string): string[] {
  const out = new Set<string>();
  for (const line of withoutComments(src).split("\n")) {
    if (!/\b(join|resolve)\s*\(/.test(line)) continue;
    for (const m of line.matchAll(/["'`]([^"'`\n]+)["'`]/g)) {
      const name = m[1];
      if (!isFamilyDir(name.split("/")[0]!)) continue;
      if (name === SELF) continue; /* a path into THIS repo is selfRepoName's job */
      out.add(name);
    }
  }
  return [...out];
}

const relativeToRepo = (p: string) => p.slice(REPO.length + 1).split("\\").join("/");

/** Files that can go DARK: every gate, plus the one tool a gate drives. */
function gateSources(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules") continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".test.ts")) out.push(p);
    }
  };
  walk(HERE);
  /**
   * ⚠⚠ **`tools/shared-ui-index.mjs` IS IN SCOPE, AND LEAVING IT OUT WOULD HAVE MISSED
   * HALF OF ONE DEFECT.** `sharedUiIndex.test.ts` does not resolve Redline itself — it
   * shells out to this tool, whose `ORIGIN_REPOS` table mapped the repo to the folder
   * name `"Amalgative Redline"`. So the gate had TWO hardcoded spellings, one in the test
   * and one in the tool, and fixing only the test would have turned a silent skip into a
   * silent `repo-absent` row. A scan of test files alone cannot see that.
   */
  out.push(join(REPO, "tools", "shared-ui-index.mjs"));
  return out.sort();
}

/**
 * ⚠⚠ **AN EXEMPTION LIST WITH REASONS, CHECKED IN THE SHRINKING DIRECTION** — the shape
 * this repo already uses for `MODEL_REACHES_UP` and `publishDrift`'s `lacks`. A short list
 * with no reasons is the defect; **a stale exemption is a hole nobody is watching.**
 */
const EXEMPT: readonly { file: string; name: string; why: string }[] = [
  {
    file: "tools/release-doc.mjs",
    name: "amalgative-support",
    why:
      "not a gate and it cannot go dark: it REFUSES by name (`cannotRun`) with a printed " +
      "instruction and an AMALGATIVE_REGISTRY override, rather than skipping. A release " +
      "tool that stops loudly is not the failure class this file polices",
  },
  {
    file: "src/appIcons.test.ts",
    // ⚠ Was the `-small.svg`; the favicon test joins the FULL mark since the 2026-10-01 ruling.
    name: "amalgative-sequence.svg",
    why:
      "a FILE inside THIS repository, not a sibling directory: it is joined onto " +
      "`src-tauri/icons/source`, and it is named after the brand asset it is a copy of. " +
      "⚠ The pattern cannot tell a brand FILE from a repo DIRECTORY because both start " +
      "`amalgative`; a directory never carries a `.svg` extension, but a sibling path such " +
      "as `amalgative-support/brand/x.svg` does, so an extension rule would open a real hole",
  },
];

test("⚠⚠ the extractor still WORKS — proved on a synthetic planted name, and on prose", () => {
  /* ⚠ The subject here is the PATTERN, not the tree: "nothing matched" is the answer a
   * blind extractor gives too, so it must first be shown to match something. */
  assert.deepEqual(
    siblingNamesNamedIn('const X = join(ROOT, "Amalgative Zzz", "src");'),
    ["Amalgative Zzz"],
    "the hardcoded-name pattern no longer matches one — it has gone blind",
  );
  /* ⚠⚠ The fold is the half that was missing, and it is the half that let this file pass
   * vacuously on a workspace whose every checkout is lowercase. */
  assert.deepEqual(
    siblingNamesNamedIn('const X = join(ROOT, "amalgative-zzz", "src");'),
    ["amalgative-zzz"],
    "a LOWERCASE sibling name in a join() was not matched — this is the original hole",
  );
  /* ⚠⚠ And a PUBLIC name carries no prefix at all — the 2026-10-13 half. `join(ROOT,
   * "Redline")` bakes one host's spelling in exactly as the prefixed form did. */
  assert.deepEqual(
    siblingNamesNamedIn('const X = join(ROOT, "Redline", "src");'),
    ["Redline"],
    "a bare PUBLIC sibling name in a join() was not matched — a public-name gate can go dark unseen",
  );
  /* ⚠ Draft's 2026-09-19 false positive: a name in prose must NOT be read as a path. */
  assert.deepEqual(
    siblingNamesNamedIn('/* it used to join(ROOT, "Amalgative Zzz") */ const X = 1;'),
    [],
    "a name mentioned only in PROSE was read as a real path — that invents a defect",
  );
  /* ⚠ And the legal shape must stay legal, or the fix itself would be unspellable. */
  assert.deepEqual(
    siblingNamesNamedIn('const P = siblingPath("Redline/tools/publish.mjs");'),
    [],
    "passing the canonical name to the RESOLVER is the fix, not the defect",
  );
});

test("⚠⚠ no gate hardcodes a sibling spelling — resolution goes through siblingRepo.ts", () => {
  const sources = gateSources();
  // VACUITY CONTROL. A sweep that reads no files reports the tree clean for ever.
  assert.ok(sources.length > 20, `only ${sources.length} gate sources found — the walk is broken`);
  assert.ok(
    sources.some((p) => p.endsWith("chooserDrift.test.ts")),
    "the walk did not reach src/common/ — the gate that was dark is not being scanned",
  );

  const exempt = new Set(EXEMPT.map((e) => `${e.file} → ${e.name}`));
  const offenders: string[] = [];
  for (const p of sources) {
    const rel = relativeToRepo(p);
    for (const name of siblingNamesNamedIn(readFileSync(p, "utf8"))) {
      const entry = `${rel} → ${name}`;
      if (!exempt.has(entry)) offenders.push(entry);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "these build a sibling path from a LITERAL directory name. That name is right on one " +
      "host and blind on the other — the Linux checkout is `Amalgative Redline`, a plain " +
      "clone's is `Redline` — and a gate that cannot find its sibling SKIPS, which reads " +
      "as green. Use `siblingPath` / `resolveSiblingRepo` from `model/siblingRepo.ts`, which " +
      "folds case, spaces and dashes:\n  " +
      offenders.join("\n  "),
  );
});

/**
 * ⚠ The shrinking half. An exemption that no longer describes the tree is worse than no
 * exemption: it reads as considered when it is merely old.
 */
test("⚠ every exemption still describes a real line — a stale one is a hole nobody watches", () => {
  for (const e of EXEMPT) {
    const p = join(REPO, e.file);
    assert.ok(existsSync(p), `${e.file} is exempted but is not in the tree — delete the entry`);
    assert.ok(
      siblingNamesNamedIn(readFileSync(p, "utf8")).includes(e.name),
      `${e.file} no longer names "${e.name}" in a join()/resolve() — it was fixed, or moved. ` +
        "Delete the exemption rather than leaving it to look considered.",
    );
  }
});

/**
 * Every repo name handed to the RESOLVER as a literal, from `siblingPath("x/...")` and
 * `resolveSiblingRepo("x")` — the first path segment only.
 *
 * ⚠⚠ **AND ONE STEP OF INDIRECTION (2026-10-13), BECAUSE THE MUTATION PROOF FOUND THE GAP.**
 * Both quantities drift tests write `const BUILD_DOC = "<key>/src/…"` and hand the CONSTANT
 * to `sibling` / `readSibling` — local aliases of the resolver — so their key was invisible
 * here: a control that put an undeclared key into `BUILD_DOC` stayed GREEN. A constant
 * holding a string literal, passed by name to the resolver or one of those aliases, is now
 * read through. A name COMPOSED at run time (`protocol.drift` builds one from a list) is
 * still beyond it.
 */
function resolverArgsIn(src: string): string[] {
  const code = withoutComments(src);
  const out = new Set<string>();
  for (const m of code.matchAll(/\b(?:siblingPath|resolveSiblingRepo)\s*\(\s*["'`]([^"'`\n]+)["'`]/g)) {
    const first = m[1]!.split("/")[0]!;
    if (!first.startsWith("${")) out.add(first); /* composed at run time — beyond a text scan */
  }
  const consts = new Map(
    [...code.matchAll(/\bconst\s+(\w+)\s*=\s*["'`]([^"'`\n$]+)["'`]/g)].map((m) => [m[1]!, m[2]!] as const),
  );
  for (const m of code.matchAll(/\b(?:siblingPath|resolveSiblingRepo|sibling|readSibling)\s*\(\s*(\w+)\s*\)/g)) {
    const literal = consts.get(m[1]!);
    if (literal !== undefined) out.add(literal.split("/")[0]!);
  }
  return [...out];
}

test("⚠⚠ the resolver-argument extractor reads a literal, a template, and a constant passed by name", () => {
  /* ⚠ The subject is the EXTRACTOR: "every argument is declared" passes for ever once it sees none.
   * ⚠ The planted names are DECLARED keys on purpose — this file is itself scanned, and its own
   * string literals are code to that scan. */
  assert.deepEqual(resolverArgsIn('const P = siblingPath("Draft/tools/x.mjs");'), ["Draft"]);
  assert.deepEqual(resolverArgsIn("const P = siblingPath(`Draft/src/${F}`);"), ["Draft"]);
  assert.deepEqual(resolverArgsIn('const DOC = "Server/src/io/a.ts";\nconst t = readSibling(DOC);'), ["Server"]);
  assert.deepEqual(resolverArgsIn('const DOC = "Server/src/io/a.ts";\nconst p = sibling(DOC);'), ["Server"]);
  assert.deepEqual(resolverArgsIn("const P = siblingPath(`${repo}/${rest}`);"), [], "a composed name is not a literal");
  /* ⚠ And a constant nobody hands to the resolver is not a sibling name. */
  assert.deepEqual(resolverArgsIn('const OWN = "Zzz/src/io/a.ts";\nconst t = readFileSync(OWN);'), []);
});

/**
 * ⚠⚠⚠ **THIS TEST EXISTS BECAUSE THE MUTATION PROOF FOUND THE HOLE IT CLOSES, and the
 * hole was in the first version of this very commit.**
 *
 * Routing a gate through `siblingPath` was supposed to end the class. It does not, by
 * itself: `siblingPath("Amalgative Redline XX/src/ui/common")` is a perfectly legal call
 * that resolves to nothing. **Probed 2026-09-19 by planting exactly that in
 * `chooserDrift.test.ts`: five tests went back to SKIPPING, and every gate in this file
 * still passed** — including the one asserting the skip was honest, because it asked
 * whether the CANONICAL name resolves rather than whether the name the file actually
 * USED does. The literal simply moved from a `join()` into a resolver argument.
 *
 * ▶ So the argument must be a repo this repository has declared it depends on.
 * **`SIBLING_REPOS` is load-bearing here rather than documentation** — a name absent from
 * it is a typo or an undeclared dependency, and both make a gate skip in silence.
 *
 * ⚠ It cannot see a name built from a variable — `sync/protocol.drift.test.ts` composes
 * one from its own candidate list — which is the string-versus-shape limit this repo keeps
 * rediscovering. **It raises the floor; it does not close the class.**
 */
test("⚠⚠⚠ every repo name handed to the resolver is one SIBLING_REPOS declares", () => {
  const declared = new Set(SIBLING_REPOS.map((s) => normaliseRepoDir(s.repo)));
  const seen: string[] = [];
  const undeclared: string[] = [];
  for (const p of gateSources()) {
    for (const name of resolverArgsIn(readFileSync(p, "utf8"))) {
      seen.push(name);
      if (!declared.has(normaliseRepoDir(name))) undeclared.push(`${relativeToRepo(p)} → "${name}"`);
    }
  }
  // VACUITY CONTROL. If nothing is extracted this passes for ever, which is the exact
  // failure mode it was written to close.
  assert.ok(seen.length >= 3, `only ${seen.length} resolver arguments found — the extractor is blind`);
  assert.deepEqual(
    undeclared,
    [],
    "these hand a name to the resolver that SIBLING_REPOS does not declare. A name that " +
      "folds to no checkout resolves to nothing and the gate SKIPS, which reads as green — " +
      "routing through the helper does not help if the argument is wrong. Either fix the " +
      `spelling or declare the dependency in \`model/siblingRepo.ts\`:\n  ${undeclared.join("\n  ")}`,
  );
});

/**
 * ⚠⚠ **AND THE SHARED RESOLVER MUST ACTUALLY RESOLVE.** Routing every gate through a tidy
 * helper that returns `null` is the original defect with better manners, and it would be
 * invisible to the test above. This is the round trip: every Amalgative checkout beside us
 * must be findable BY ITS OWN CANONICAL NAME.
 *
 * ⚠ `.git` or `src`, never the bare directory. On 2026-08-26 a vite server holding a stale
 * cwd recreated the pre-rename path within seconds, and that empty husk satisfied a name
 * check while the gate it guarded went dark. **A build cache is enough to forge a
 * repository to a name check**, and the window is still open.
 */
test("⚠⚠ the resolver finds every Amalgative checkout beside us, by its canonical name", () => {
  const siblings = workspaceDirs().filter((d) => isFamilyDir(d) && d !== SELF);
  // A bare clone has no siblings at all, and skipping is honest there.
  if (siblings.length === 0) return;

  const aliases = siblingAliases();
  const unresolved: string[] = [];
  for (const dir of siblings) {
    const key = normaliseRepoDir(dir);
    /* An alias decides where its key points, on purpose — the alias test below checks it. */
    if (aliases.has(key)) continue;
    const got = resolveSiblingRepo(key);
    if (got !== join(ROOT, dir)) unresolved.push(`${dir} → ${got ?? "null"}`);
  }
  assert.deepEqual(
    unresolved,
    [],
    "these checkouts are beside us but the resolver does not round-trip them, so every gate " +
      "that needs one is silently skipping. Two folders folding to ONE key (a plain clone's " +
      "`Redline` beside an `Amalgative Redline`) is the usual cause: choose one in " +
      `sibling-repos.local.json:\n  ${unresolved.join("\n  ")}`,
  );
});

/**
 * ⚠⚠ **A SIBLING THIS REPO DEPENDS ON MAY LEGITIMATELY BE ABSENT — the quantities app HAS
 * NO CHECKOUT ON EVERY MACHINE, AND EIGHT TESTS SKIP HONESTLY BECAUSE OF IT.** So this
 * does NOT demand presence. It demands that a sibling which IS on this disk is one
 * `SIBLING_REPOS` can name — the distinction between *"not here"* and *"here under a name
 * we cannot find"* being the whole subject of this file.
 */
test("⚠ SIBLING_REPOS names what the gates need, and finds each one that is present", () => {
  assert.ok(SIBLING_REPOS.length > 0, "SIBLING_REPOS is empty — this checks nothing");
  const names = SIBLING_REPOS.map((s) => normaliseRepoDir(s.repo));
  assert.equal(new Set(names).size, names.length, "a repo is listed twice in SIBLING_REPOS");

  const onDisk = new Map(
    workspaceDirs()
      .filter((d) => d !== SELF)
      .sort()
      .reverse() /* so the FIRST folder in sorted order wins the key, as `locateSibling` picks */
      .map((d) => [normaliseRepoDir(d), d] as const),
  );
  const aliases = siblingAliases();
  const broken: string[] = [];
  for (const { repo, gates } of SIBLING_REPOS) {
    if (aliases.has(normaliseRepoDir(repo))) {
      if (resolveSiblingRepo(repo) === null) broken.push(`${repo} (aliased; needed by ${gates})`);
      continue;
    }
    const dir = onDisk.get(normaliseRepoDir(repo));
    if (dir === undefined) continue; /* genuinely absent — an honest skip for `gates` */
    if (resolveSiblingRepo(repo) !== join(ROOT, dir)) broken.push(`${repo} (needed by ${gates})`);
  }
  assert.deepEqual(
    broken,
    [],
    `these siblings ARE checked out beside us and the resolver still cannot find them — ` +
      `every gate listed is skipping rather than passing:\n  ${broken.join("\n  ")}`,
  );
});

/* ── the fold, the family test and the local alias map — pure, so they run everywhere ── */

/**
 * ⚠⚠ **THE FOLD DROPS THE FAMILY PREFIX, AND EVERY PUBLIC-NAME GATE DEPENDS ON IT.** The
 * gates name siblings by their public repository (`Redline`); this host's checkouts are
 * `Amalgative Redline`. Without the drop the two never meet, and every gate here SKIPS on
 * the machine that has every sibling — green, and comparing nothing.
 *
 * ⚠ The underscored rows use a made-up product, `Zzz`: the real underscored names are the
 * family's private repositories, and this file is published.
 */
test("⚠⚠ the fold makes one key of a host's folder, a plain clone's folder and the gate's name", () => {
  for (const spelling of ["Redline", "redline", "Amalgative Redline", "Amalgative-Redline", "AMALGATIVE  REDLINE"]) {
    assert.equal(normaliseRepoDir(spelling), "redline", `"${spelling}" did not fold to the key \`redline\``);
  }
  assert.equal(normaliseRepoDir("Amalgative_Zzz"), "zzz", "an underscored family folder kept its prefix");
  assert.equal(normaliseRepoDir("amalgative-support"), "support");
  // ⚠ The prefix goes only when a product FOLLOWS it — a bare family word is not emptied.
  assert.equal(normaliseRepoDir("Amalgative "), "amalgative_");
  assert.equal(normaliseRepoDir("amalgative.com"), "amalgative.com", "a dotted name is not a family checkout");
  // ⚠ And it does not fold DIFFERENT products together, which would resolve the wrong tree.
  assert.notEqual(normaliseRepoDir("Amalgative Redline"), normaliseRepoDir("Amalgative Draft"));
  // ⚠ Only a LEADING prefix goes: a product whose name merely contains the word keeps it.
  assert.equal(normaliseRepoDir("Zzz Amalgative Redline"), "zzz_amalgative_redline");
});

test("⚠⚠ isFamilyDir knows a public clone's bare folder as well as a prefixed one", () => {
  assert.ok(isFamilyDir("Redline"), "a plain clone's `Redline` was not seen as family — the bare-clone escape fires beside it");
  assert.ok(isFamilyDir("Draft"));
  assert.ok(isFamilyDir("Server"));
  assert.ok(isFamilyDir("Amalgative Zzz"), "a prefixed folder was not seen as family");
  assert.ok(isFamilyDir("amalgative-zzz"));
  assert.ok(!isFamilyDir("Test files"), "an unrelated folder was taken for a family checkout");
  assert.ok(!isFamilyDir("amalgative.com"), "the website folder was taken for a family checkout");
  assert.ok(!isFamilyDir("Amalgative"), "the bare family word is not a checkout of any product");
});

test("⚠⚠ locateSibling: an alias WINS, a relative one lands under the root, and the fold is the fallback", () => {
  const root = "/ws";
  const entries = ["Test files", "Amalgative Redline", "Amalgative Zzz"];
  assert.deepEqual(locateSibling("Redline", entries, new Map(), root), { path: "/ws/Amalgative Redline", via: "folder" });
  assert.deepEqual(locateSibling("Amalgative-Redline", entries, new Map(), root), { path: "/ws/Amalgative Redline", via: "folder" });
  assert.equal(locateSibling("Draft", entries, new Map(), root), null, "an absent sibling must come back null, not a guess");
  // ⚠⚠ The alias beats a folder that folds to the same key — somebody wrote it down on purpose.
  const aliases = parseSiblingAliases('{ "redline": "elsewhere/Redline", "Quantities": "/abs/Zzz" }');
  assert.deepEqual(locateSibling("Redline", entries, aliases, root), { path: "/ws/elsewhere/Redline", via: "alias" });
  // ⚠ Keys fold like folder names, and an absolute path is kept as written.
  assert.deepEqual(locateSibling("quantities", entries, aliases, root), { path: "/abs/Zzz", via: "alias" });
  assert.deepEqual(locateSibling("Amalgative Quantities", entries, aliases, root), { path: "/abs/Zzz", via: "alias" });
});

test("⚠⚠ an ALIAS is only somebody's word — present when its path exists, absent when it does not", () => {
  const nowhere = () => false;
  assert.equal(presentSibling(null, nowhere), null);
  assert.equal(presentSibling({ path: "/ws/A", via: "folder" }, nowhere), "/ws/A", "a folder hit came from a real entry");
  assert.equal(presentSibling({ path: "/ws/B", via: "alias" }, () => true), "/ws/B");
  assert.equal(
    presentSibling({ path: "/ws/B", via: "alias" }, nowhere),
    null,
    "an alias to a path that is not there read as PRESENT — its gates would fail on ENOENT, or worse, read nothing",
  );
});

test("⚠ locateSibling: two folders on one key resolve the same way whatever order they are listed in", () => {
  const a = locateSibling("Redline", ["Redline", "Amalgative Redline"], new Map(), "/ws");
  const b = locateSibling("Redline", ["Amalgative Redline", "Redline"], new Map(), "/ws");
  assert.deepEqual(a, b, "the answer depended on directory listing order");
  assert.deepEqual(a, { path: "/ws/Amalgative Redline", via: "folder" });
});

test("⛔ a malformed alias map THROWS — a map that is silently ignored makes its gates skip", () => {
  assert.throws(() => parseSiblingAliases("{ quantities: x }"), /not JSON/);
  assert.throws(() => parseSiblingAliases('["quantities"]'), /expected an object/);
  assert.throws(() => parseSiblingAliases("null"), /expected an object/);
  assert.throws(() => parseSiblingAliases('{ "quantities": 3 }'), /must map to a path/);
  assert.throws(() => parseSiblingAliases('{ "quantities": "  " }'), /must map to a path/);
  assert.throws(() => parseSiblingAliases('{ "Redline": "a", "Amalgative Redline": "b" }'), /given twice/);
  // ⚠ And the shapes it accepts: `$` keys are comments, the rest fold.
  assert.deepEqual([...parseSiblingAliases('{ "$comment": "x", "Server": "S" }')], [["server", "S"]]);
});

/**
 * ⚠ The committed example is a SHAPE someone copies. If it stopped parsing, or named a key
 * no gate reads, the copy would throw or do nothing — so it is held to the parser and to
 * `SIBLING_REPOS` here, not trusted to stay right.
 */
test("⚠ sibling-repos.example.json parses, and maps only keys SIBLING_REPOS declares", () => {
  const example = parseSiblingAliases(readFileSync(join(REPO, "sibling-repos.example.json"), "utf8"));
  assert.ok(example.size > 0, "the example maps nothing — it shows nobody the shape");
  const declared = new Set(SIBLING_REPOS.map((s) => normaliseRepoDir(s.repo)));
  for (const key of example.keys()) assert.ok(declared.has(key), `the example maps "${key}", which no gate reads`);
  assert.equal(basename(LOCAL_ALIAS_FILE), "sibling-repos.local.json");
  assert.match(
    readFileSync(join(REPO, ".gitignore"), "utf8"),
    /^sibling-repos\.local\.json$/m,
    "the local alias map is not ignored — one machine's folder names would be committed, and published",
  );
});

/**
 * ⚠⚠ **AN ALIAS THAT POINTS NOWHERE IS A GATE SKIPPING ON PURPOSE-BUILT CONFIGURATION.** It
 * is checked by name here, unconditionally — on a machine with no map there is nothing to
 * check and this passes; on one with a map, every entry must be a declared sibling and a
 * real checkout (`.git` or `src`, never a bare directory: a build cache can forge one).
 */
test("⚠⚠ every alias in sibling-repos.local.json names a declared sibling and a real checkout", () => {
  const declared = new Set(SIBLING_REPOS.map((s) => normaliseRepoDir(s.repo)));
  const bad: string[] = [];
  for (const [key, raw] of siblingAliases()) {
    const hit = locateSibling(key, [], siblingAliases(), ROOT)!;
    if (!declared.has(key)) bad.push(`"${key}" is not a sibling any gate reads`);
    else if (!existsSync(join(hit.path, ".git")) && !existsSync(join(hit.path, "src"))) {
      bad.push(`"${key}" → ${raw} (${hit.path}) is not a checkout — its gates are SKIPPING`);
    }
  }
  assert.deepEqual(bad, [], `${LOCAL_ALIAS_FILE}:\n  ${bad.join("\n  ")}`);
});

/**
 * ⚠⚠ **PROVES THE PATH ARITHMETIC WITHOUT NEEDING ANY SIBLING.** The early return above
 * cannot tell *"bare clone"* from *"`ROOT` points at the wrong level"*, and those two must
 * not look alike — **they looked alike once already, and this file passed while checking
 * nothing.** This repo's own directory is always beside itself, whatever it is called and
 * wherever it is checked out, so this holds in CI too.
 */
test("⚠⚠ ROOT resolves to the directory this repo sits IN", () => {
  assert.notEqual(SELF, "", "could not derive this repo's own directory name");
  assert.ok(
    workspaceDirs().includes(SELF),
    `the workspace root does not contain this repo ("${SELF}"), so it points at the wrong ` +
      "level and every check here early-returns on every machine — testing NOTHING.",
  );
  assert.equal(dirname(REPO), ROOT, "REPO and ROOT disagree about where the workspace is");
});

test("workspaceDirs keeps directories and symlinks to directories, excluding files and symlinks to files", () => {
  const base = mkdtempSync(join(REPO, "node_modules", ".test-sibling-dirs-"));
  try {
    const realDir = join(base, "real-dir");
    const targetDir = join(base, "target-dir");
    const realFile = join(base, "plain-file.txt");
    mkdirSync(realDir);
    mkdirSync(targetDir);
    writeFileSync(realFile, "hi");
    symlinkSync(targetDir, join(base, "link-to-dir"));
    symlinkSync(realFile, join(base, "link-to-file"));
    symlinkSync(join(base, "does-not-exist"), join(base, "broken-link"));

    const found = workspaceDirs(base).sort();
    assert.deepEqual(found, ["link-to-dir", "real-dir", "target-dir"]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
