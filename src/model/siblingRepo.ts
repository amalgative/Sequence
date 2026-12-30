import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, isAbsolute, join, resolve } from "node:path";

/**
 * Where a SIBLING REPO's file lives on this disk — the lookup every `.drift.test.ts` file
 * and every other cross-repo gate here depends on.
 *
 * ⚠⚠ **One copy, imported, because the duplicated version of this caused a silent
 * hole in the Server repo on 2026-08-11.** It had the same resolution written out in two
 * test files; only one was taught about directory naming, and the other went on skipping.
 * **A skipping drift test is GREEN**, so the suite reported everything passing while a
 * coupling had quietly stopped being compared. It was caught by reading the skip count,
 * not by a failure. The same two copies existed here; this is them merged before they
 * could diverge the same way.
 *
 * ⚠ Not a `.test.ts` file, deliberately: `npm test` globs `src/ ** / *.test.ts`, so
 * this is typechecked and imported but never run as a suite of its own.
 */

/**
 * ⚠⚠ **A sibling is named by its PRODUCT KEY and matched on a NORMALISED folder name.**
 *
 * Callers name a sibling by its key — `Redline/src/...`, `Draft/tools/...` — which is the
 * PUBLIC repository's name (`github.com/amalgative/Redline`) and so the folder a plain
 * `git clone` creates. A working checkout may sit somewhere else spelled another way:
 * `Amalgative Redline` on the Linux host, an underscored family-prefixed folder on the Mac,
 * `Amalgative-Redline` anywhere. A literal lookup finds nothing, the read returns `null`,
 * and every dependent test calls `t.skip`: **the suite reports GREEN with the coupling
 * never compared**, which is the one failure these guards exist to prevent and the one
 * they cannot report.
 *
 * So the fold: lower-case, runs of spaces and dashes to one underscore, and then the
 * family prefix (`amalgative` plus a separator) DROPPED. `Redline`, `Amalgative Redline`,
 * `Amalgative-Redline` and the underscored form all come to `redline`.
 *
 * ⚠⚠ **The prefix is dropped by RULE, never by listing names (2026-10-13).** The family's
 * private repositories are named `amalgative` + `_` + product, and this repository is
 * published: a table of those names here would publish them. The rule reaches every one of
 * them without spelling any — and it reaches a public clone's bare `Redline` too.
 *
 * ⚠ **It does not weaken the skip.** A genuinely absent checkout still matches nothing,
 * still skips, and still names the path it looked for — which is why nothing here
 * asserts a skip count.
 */
/**
 * ⚠⚠ **EXPORTED SINCE 2026-09-19, AND THE REASON IS A GATE THAT CANNOT IMPORT THIS
 * FILE.** `tools/shared-ui-index.mjs` is run by BARE node (`node tools/shared-ui-index.mjs
 * --check=structure`, straight out of `npm test`), so it cannot import a `.ts` module and
 * has to carry its own copy of this fold. Two copies of one rule is how the copy nobody
 * looks at goes stale — so `sharedUiIndex.test.ts` imports BOTH and asserts they agree on
 * a table of spellings. **One reads the other; neither is trusted to a comment.**
 */
export const normaliseRepoDir = (name: string): string =>
  name.toLowerCase().replace(/[\s-]+/g, "_").replace(/^amalgative_(?=.)/, "");

const normalise = normaliseRepoDir;

/** The workspace root — three levels up from `src/model/`. */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../");

/** This repository's own root — two levels up from `src/model/`. */
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../");

/** ⚠ Exported for the gates that must say WHERE they looked, and for the round-trip
 *  proof in `siblingRepoNames.test.ts`. */
export const WORKSPACE_ROOT = ROOT;

/**
 * **The siblings this repo's gates actually read, by their KEY.**
 *
 * ⚠⚠ **THIS IS NOT A TABLE OF FOLDER NAMES.** Resolution is the fold above (or a local
 * alias, below), and nothing here lists a folder. This lists WHICH SIBLINGS THE GATES
 * NEED, which is a fact about this repository and changes only when a gate is added or
 * removed.
 *
 * ⚠ It exists so `siblingRepoNames.test.ts` can ask a question no filesystem scan can: not
 * *"does this directory resolve"* but *"is every sibling we depend on one we can find"*.
 *
 * ⚠⚠ **A KEY IS THE PUBLIC REPOSITORY'S NAME, OR — FOR A PRODUCT NOT YET PUBLISHED — A
 * GENERIC ONE.** `quantities` is the unreleased app that authors the quantity link and
 * vendors the schedule status. Its folder on a working machine folds to its own product
 * name, not to `quantities`, so that machine maps it in `sibling-repos.local.json`
 * (below); a checkout made for the purpose — `couplings.yml` makes one — is simply called
 * `quantities`.
 *
 * ⚠⚠ **PRESENCE IS NOT REQUIRED, and that is why each entry says what it costs.** A
 * sibling with no checkout skips its gates HONESTLY — an absent repo and a misspelled one
 * are the two states this whole family of gates exists to keep apart.
 */
export const SIBLING_REPOS: readonly { repo: string; gates: string }[] = [
  { repo: "Redline", gates: "common/chooserDrift, publishDrift, sharedUiIndex, draftSequenceDrift" },
  { repo: "Draft", gates: "publishDrift, common/chooserDrift (fileDialogTyped.ts), model/quantityLink.drift, model/scheduleStatus.drift, draftSequenceDrift" },
  { repo: "Record", gates: "recordBridgeDrift" },
  { repo: "amalgative-support", gates: "licensingVendorDrift (resolved from each file's own banner)" },
  { repo: "Server", gates: "sync/protocol.drift, serverRemoteMcpDrift" },
];

const DECLARED = new Set(SIBLING_REPOS.map((s) => normalise(s.repo)));

/**
 * Whether a folder in the workspace root is a FAMILY checkout: it carries the family
 * prefix, or it is a declared sibling under its bare public name (`Redline`, `Draft`).
 *
 * ⚠⚠ **A prefix test alone went blind on 2026-10-13**, the day the public names arrived:
 * a plain `git clone` of `amalgative/Redline` makes a folder called `Redline`, and a
 * prefix-only "are there siblings here?" answered *no* beside it — taking the bare-clone
 * escape on a workspace that HAS siblings. Hence the declared half.
 */
export function isFamilyDir(name: string): boolean {
  return /^amalgative[\s_-]/i.test(name) || DECLARED.has(normalise(name));
}

/* ── the local alias file ──────────────────────────────────────────────────────────────── */

/**
 * ⚠⚠ **`sibling-repos.local.json` — ONE MACHINE'S MAP, UNTRACKED, AND ONLY WHERE THE FOLD
 * CANNOT REACH.** Beside `package.json`; `.gitignore` keeps it out of every commit, and so
 * out of the public copy. `sibling-repos.example.json` is the committed shape:
 *
 *     { "quantities": "Folder Name" }
 *
 * Keys are sibling keys (folded like folder names); values are paths, absolute or relative
 * to the WORKSPACE root — the folder this checkout sits in. Keys starting with `$` are
 * comments and ignored.
 *
 * ⚠ **Why a file at all, against this module's long-standing "encode the RULE, never a
 * table".** The rule still does nearly all the work. What it cannot do is reach a sibling
 * whose folder carries a name this published repository must not print — an unreleased
 * product's. That name has to come from somewhere, and the only honest place is the one
 * machine that has the checkout. **An alias WINS over the fold**, because somebody wrote it
 * down on purpose.
 *
 * ⛔ **A malformed file THROWS — at import, so every dependent test file fails to load.** A
 * map that is silently ignored makes its gates skip, which reads as green; one that cannot
 * be read is red. An alias whose path does not exist is caught separately, by
 * `siblingRepoNames.test.ts`, by name.
 */
export const LOCAL_ALIAS_FILE = join(REPO, "sibling-repos.local.json");

/** Parse the alias file's text into folded key → path-as-written. Throws on any other shape. */
export function parseSiblingAliases(text: string, from = LOCAL_ALIAS_FILE): Map<string, string> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`${from}: not JSON (${(e as Error).message}) — fix it or delete it; a map nobody can read would make its gates skip`);
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error(`${from}: expected an object of sibling key → path`);
  }
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(data)) {
    if (key.startsWith("$")) continue;
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`${from}: "${key}" must map to a path (a non-empty string)`);
    }
    const k = normalise(key);
    if (out.has(k)) throw new Error(`${from}: "${key}" is given twice (keys fold like folder names)`);
    out.set(k, value);
  }
  return out;
}

let aliasCache: Map<string, string> | null = null;

/** The aliases in force on this machine — empty when there is no alias file. */
export function siblingAliases(): ReadonlyMap<string, string> {
  if (aliasCache === null) {
    aliasCache = existsSync(LOCAL_ALIAS_FILE)
      ? parseSiblingAliases(readFileSync(LOCAL_ALIAS_FILE, "utf8"))
      : new Map();
  }
  return aliasCache;
}

/* ── resolution ────────────────────────────────────────────────────────────────────────── */

/**
 * **The pure core: where `repo` would be, given the workspace's entries and the aliases.**
 * `via: "alias"` paths may not exist — the caller asks; `via: "folder"` came from a real
 * entry. `null` when neither knows the key.
 *
 * ⚠ Entries are searched in SORTED order, so when two folders fold to one key (a public
 * `Redline` clone beside an older `Amalgative Redline`) the answer does not depend on the
 * order the filesystem lists them in. `siblingRepoNames.test.ts` flags that layout: one of
 * the two is not reachable by its own key, and an alias is how to choose.
 */
export function locateSibling(
  repo: string,
  entries: readonly string[],
  aliases: ReadonlyMap<string, string>,
  root: string,
): { path: string; via: "alias" | "folder" } | null {
  const want = normalise(repo);
  const alias = aliases.get(want);
  if (alias !== undefined) return { path: isAbsolute(alias) ? alias : resolve(root, alias), via: "alias" };
  const dir = [...entries].sort().find((entry) => normalise(entry) === want);
  return dir === undefined ? null : { path: resolve(root, dir), via: "folder" };
}

let rootEntries: string[] | null = null;

function entries(): string[] {
  if (rootEntries === null) {
    try {
      rootEntries = readdirSync(ROOT);
    } catch {
      rootEntries = [];
    }
  }
  return rootEntries;
}

/**
 * The absolute path a sibling file would have, given a key-qualified relative path such
 * as `Redline/tools/publish.mjs`.
 *
 * ⚠ Always returns a string, including when the repo is absent — callers interpolate
 * it into their `t.skip` message, and a skip that cannot say where it looked is a skip
 * nobody ever fixes.
 */
export function siblingPath(relative: string): string {
  const slash = relative.indexOf("/");
  const repo = slash < 0 ? relative : relative.slice(0, slash);
  const rest = slash < 0 ? "" : relative.slice(slash + 1);
  const hit = locateSibling(repo, entries(), siblingAliases(), ROOT);
  return resolve(hit?.path ?? resolve(ROOT, repo), rest);
}

/**
 * Whether the sibling is REALLY there, as opposed to where it would be.
 *
 * ⚠⚠ **`siblingPath` cannot answer this and must not be asked to.** It always returns a
 * string — deliberately, so a skip can name the path it looked for — so
 * `existsSync(siblingPath(x))` is the question, never `siblingPath(x) !== null`. This is
 * the same split Draft drew between `siblingPathOrCanonical` and `resolveSibling`
 * (Draft `a885256b`); the names differ because the resolution here folds a name rather
 * than trying a list of them.
 */
export function resolveSiblingRepo(repo: string): string | null {
  return presentSibling(locateSibling(repo, entries(), siblingAliases(), ROOT));
}

/**
 * A located sibling's path if it is really there, else `null`. A FOLDER hit came from a real
 * entry; an ALIAS hit is only somebody's word, so it is checked — an alias to a moved checkout
 * must read as absent (and be named by `siblingRepoNames.test.ts`), never as present.
 */
export function presentSibling(
  hit: ReturnType<typeof locateSibling>,
  exists: (p: string) => boolean = existsSync,
): string | null {
  if (hit === null) return null;
  return hit.via === "folder" || exists(hit.path) ? hit.path : null;
}

/**
 * Every directory in the workspace root, uncached — the round-trip proof needs a fresh
 * read. ⚠ A symlink to a directory counts: a checkout linked into the workspace is a
 * checkout, and `locateSibling` already resolves through one.
 */
export function workspaceDirs(root: string = ROOT): string[] {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory() || (e.isSymbolicLink() && isDir(join(root, e.name))))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}
