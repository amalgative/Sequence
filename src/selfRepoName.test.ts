import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, join, relative } from "node:path";

/**
 * No gate in this repo may resolve a path through THIS repo's own folder name.
 *
 * ⚠⚠ **A SIBLING GUARD CANNOT SEE ITS OWN REPO — BY CONSTRUCTION.** Proved in
 * the Draft repo on 2026-08-26, not argued: they pointed a gate's `ownRepo` at a
 * folder name that does not exist, and `printDrift` went RED while
 * `siblingRepoNames` stayed **GREEN**. A sibling guard looks at the FILESYSTEM,
 * and this defect is not on the filesystem — it is in the SOURCE. That green is
 * why this file exists, and why it is a lint over our own text rather than
 * another check of what sits beside us.
 *
 * ⚠ **Shape and origin.** Owed to the Redline session, which built it after
 * Draft proved the blind spot, and ported here 2026-08-27 rather than
 * reinvented. It was re-proved in this tree instead of assumed to travel: the
 * teeth-check below was run against a planted violation in a real file, not
 * only against the synthetic strings.
 *
 * ⚠ **It complements `siblingRepoNames.test.ts`, and neither replaces the
 * other.** That one catches a sibling rename AFTER it lands, by looking outward;
 * this one prevents the self-referential class BEFORE one, by looking inward.
 * On 2026-08-26 this checkout was itself renamed, and the suite held at 0
 * skipped only because every gate anchors on `import.meta.url` — a property
 * nothing was enforcing until now.
 *
 * ⚠ The failure it prevents is silent. One refactor to an absolute path and NO
 * test goes red to say so: the gate stops finding its target and SKIPS, and **a
 * skip reads as a pass in a summary**. That is the same shape as `unverifiable`
 * being reported as "nothing is wrong" — the family this codebase kept meeting
 * all through that day.
 *
 * ⚠⚠ **THIS TEST MUST NEVER WRITE ITS OWN REPO NAME AS A LITERAL** — it derives
 * it from `basename()` of the tree it runs in. Hardcoding it here would be
 * precisely the bug being linted, inside the linter, and it would keep passing
 * after a rename while every gate it protects had quietly broken. The last test
 * in this file enforces exactly that about this file.
 *
 * ⚠⚠ **IT CATCHES THE LITERAL ONLY, AND THAT LIMIT MUST STAY WRITTEN DOWN.** A
 * folder name assembled from a variable, read from config, or built by template
 * slips straight through — the string-versus-shape trap this project keeps
 * rediscovering. **This raises the floor. It does not close the class**, and
 * "we have a guard for that now" is how a partial guard becomes an assumed-total
 * one.
 */

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(HERE, "..");

/** This checkout's folder name, MEASURED. Never spelled out — see above. */
const OWN = basename(ROOT);

/**
 * Source trees whose path expressions we police.
 *
 * ⚠ `mcp-server` is ours and not in Redline's list — it is a separate source
 * tree in this repo that could grow a path expression. ⚠ `scripts` does not
 * exist here and is kept deliberately: the walk tolerates a missing tree, and
 * listing it means the day somebody adds one it is covered without anybody
 * remembering to come back.
 */
const SCANNED = ["src", "tools", "scripts", "mcp-server"];
const EXTENSIONS = [".ts", ".tsx", ".mjs", ".js"];
const SKIP_DIRS = new Set(["node_modules", "dist", "generated", ".git", "target", ".claude"]); // ⚠ .claude: agent worktrees are whole repo copies

/**
 * A file may opt out on a line by naming this marker, for the rare case where
 * the repo's own folder name genuinely belongs in a path — a runbook string
 * that is documentation rather than resolution, say.
 */
const OPT_OUT = "self-repo-name-ok";

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return; // a scanned tree may legitimately not exist
    }
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry)) continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (EXTENSIONS.some((e) => entry.endsWith(e))) out.push(full);
    }
  };
  for (const tree of SCANNED) walk(join(ROOT, tree));
  return out;
}

/**
 * Does this line use `name` as a PATH rather than as a label?
 *
 * ⚠⚠ **The distinction is the whole point, and it is the SHAPE, not the
 * string.** `version.ts`'s `product:`, the EULA's heading, *Help ▸ About* and
 * the file-chooser filter are live user-facing labels that MUST say the
 * product's name; the identical bytes inside `join(...)` are a path that must
 * not. **A check keyed on the string alone would demand the product rename
 * itself, which is how a guard gets deleted instead of fixed.** Measured in this
 * tree when the lint was ported: 18 lines carry the name, and every one of them
 * is a label.
 *
 * Two shapes count, both taken from real defects found in sibling repos:
 *   1. a WHOLE PATH SEGMENT beside a separator — `"…/Amalgative X"`, `"Amalgative X/src"`,
 *      `"C:\\…\\Amalgative X"`;
 *   2. a quoted argument to `join()` / `resolve()` in a call that climbs out of, or anchors on,
 *      a checkout — `".."`, `HERE`, `ROOT`, `REPO`, `__dirname`, `import.meta`, `process.cwd()`,
 *      `homedir()` — Draft's actual four bugs.
 *
 * ⛔⛔ **A ONE-WORD FOLDER NAME, measured 2026-10-13 in the public snapshot.** The open-source
 * repository is cloned into a folder named after the product's ONE WORD, and the old shapes —
 * "the name anywhere beside a `/`", "the name quoted anywhere on a line with a `join(`" — then
 * flagged five ordinary lines: an issues URL, the EULA's repository URL, a regex literal holding
 * an error sentence, a regex literal matching an artefact name, and a synthetic workspace's
 * folder in a test fixture; in a folder named like the artefacts, a release file name as well.
 * None of them resolves anything through this checkout. So, before the shapes are tried:
 *   - URLs are removed (except `file://`, which IS a path) — a URL names a web page;
 *   - regex literals are removed — a pattern is text matched, not a path walked;
 *   - the name must be a WHOLE segment: `Amalgative-X-0.5.0.AppImage` is not the folder `X`;
 *   - a `join()` with no climb and no anchor builds a path inside a fixture, not to a checkout.
 * `⚠⚠ nor through any name a checkout of this repository is given` below holds every name a
 * checkout really gets, so the next one-word collision is red HERE, not in a public clone.
 */
export function usesNameAsPath(line: string, name: string): boolean {
  if (line.includes(OPT_OUT) || !line.includes(name)) return false;
  const quoted = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const text = line
    // A URL names a web page, not a folder on this disk — except `file://`, which is a path.
    .replace(/\b(?!file:)[a-z][a-z0-9+.-]*:\/\/[^\s"'`)]*/gi, " ")
    // Scheme-less GitHub URLs and `amalgative/<repo>` slugs refer to GitHub, not a local folder.
    .replace(/\bgithub(?:\\\\?\.|\.)com\/[^\s"'`),`]+/gi, " ")
    .replace(new RegExp(`\\bamalgative(?:\\\\\\/|/)${quoted}(?![A-Za-z0-9_/-])`, "g"), " ")
    // A regex literal (after `=`, `(`, `,`, `:`, an operator, `=>` or `return`) is matched text.
    .replace(
      /(^|[=(,:!&|?{};[]|=>|\breturn)(\s*)\/(?![/*])((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+)\/[dgimsuvy]*/g,
      "$1$2 ",
    );
  // A whole segment: nothing that continues a file or folder name on either side (a dot only
  // when an extension follows, so a sentence's full stop still ends it). Before the name a SPACE
  // continues it too: `…/Amalgative X/src` is the two-word folder, not the one-word one.
  const START = "(?<![A-Za-z0-9_. -])";
  const END = "(?![A-Za-z0-9_-]|\\.[A-Za-z0-9])";
  // ⚠ A `//` or `/*` COMMENT MARKER is not a path separator. Without the look-arounds a checkout
  // in a folder whose name is an ordinary English word (measured 2026-10-10 on a snapshot
  // extracted outside git) flagged every comment that OPENS with that word: `// <word> runner is…`.
  if (new RegExp(`(?:(?<!/)/(?![/*])|\\\\)${quoted}${END}|${START}${quoted}/(?![/*])`).test(text)) return true;
  const call = /\b(join|resolve)\s*\(/.test(text);
  const anchored = /["'`]\.\.["'`/\\]|\b(?:HERE|ROOT|REPO|__dirname|homedir\(\)|process\.cwd\(\)|import\.meta)\b/.test(text);
  return call && anchored && new RegExp(`["'\`]${quoted}["'\`]`).test(text);
}

test("⚠⚠ no gate resolves a path through THIS repo's own folder name", () => {
  const offenders: string[] = [];
  for (const file of sourceFiles()) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (usesNameAsPath(line, OWN)) offenders.push(`${relative(ROOT, file)}:${i + 1}  ${line.trim()}`);
      });
  }
  assert.deepEqual(
    offenders,
    [],
    `These resolve a path through this repo's OWN folder name ("${OWN}"), so renaming ` +
      `this checkout breaks them silently — the gate stops finding its target and SKIPS, ` +
      `and no sibling guard can see it, because a sibling guard cannot see its own repo:\n  ` +
      offenders.join("\n  ") +
      `\n\nAnchor on \`import.meta.url\` instead, so the anchor moves with the checkout. ` +
      `If a line genuinely needs the name, mark it \`${OPT_OUT}\`.`,
  );
});

/**
 * ⛔⛔ **THE SAME SCAN, AGAINST THE NAME **GITHUB** CHECKS OUT AS — AND IT IS WHY THIS FILE COULD
 * NOT PROTECT CI.**
 *
 * `OWN` is `basename(ROOT)`, which is the LOCAL folder name — spaced and capitalised on a
 * developer's machine. On a GitHub runner the checkout is `…/work/<repo>/<repo>`, so it is the
 * REPOSITORY slug instead. **The two are different strings, so a line naming the slug is invisible to the
 * local run and fails in CI** — measured twice on 2026-09-14, runs 34902219699 and 34902876643,
 * each costing a push, a three-minute gate and a skipped deploy to learn one line.
 *
 * ▶▶ The slug is READ from the git remote, never spelled out — the same rule the file already
 * holds itself to for `OWN`, and the reason `⚠⚠ THIS file derives the repo name` exists below.
 * ⚠ A checkout with no remote (a bare clone, a worktree in CI for a fork) simply has nothing to
 * check, and says so rather than inventing a name.
 */
test("⚠⚠ nor through the name GITHUB checks out as — the local folder name is not the only one", () => {
  const url = (() => {
    const r = spawnSync("git", ["remote", "get-url", "origin"], { cwd: ROOT, encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : "";
  })();
  const slug = /([^/:]+?)(?:\.git)?$/.exec(url)?.[1] ?? "";
  if (!slug) {
    // ⚠ Not a silent skip: say it, so a run that checked nothing cannot read as a run that passed.
    console.log("# no git remote — the GitHub checkout name cannot be derived, nothing checked");
    return;
  }
  if (slug === OWN) {
    /**
     * ⛔⛔ **ON A RUNNER THE TWO NAMES COINCIDE, AND THAT IS THE NORMAL CASE — NOT A FAULT.**
     * GitHub checks out to `…/work/<repo>/<repo>`, so `basename(ROOT)` IS the slug and the test
     * above has already scanned this exact string. A first draft ASSERTED they differ and failed
     * every CI run on it: an assertion about the ENVIRONMENT dressed as one about the code.
     * ⚠ Reported rather than silently returned, so a run that checked nothing cannot read as a
     * run that passed — this repo's own "read the skip count, not the fail count" rule.
     */
    console.log(`# the checkout folder is already the remote's name ("${slug}") — covered by the test above`);
    return;
  }

  const offenders: string[] = [];
  for (const file of sourceFiles()) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (usesNameAsPath(line, slug)) offenders.push(`${relative(ROOT, file)}:${i + 1}  ${line.trim()}`);
      });
  }
  assert.deepEqual(
    offenders,
    [],
    `These name the repository as GitHub checks it out ("${slug}"), which is NOT this folder's ` +
      `name — so they pass here and fail in CI:\n  ` +
      offenders.join("\n  ") +
      `\n\nSame remedies: anchor on \`import.meta.url\`, or mark the line \`${OPT_OUT}\` ON THE LINE ` +
      `(the check is per-line — a comment above it does nothing).`,
  );
});

/**
 * ⚠ The teeth-check, per Draft's standard: prove the detector FIRES rather than
 * trusting that an empty offender list means clean. **An assertion never shown
 * to fail is not evidence of anything** — this repo's whole vacuous-pass history
 * is that mistake in different costumes.
 */
test("⚠ the detector actually fires — a clean list is not proof of a working check", () => {
  const N = "Amalgative Example";
  assert.ok(usesNameAsPath(`const D = join(HERE, "..", "${N}", "src");`, N), "join() arg missed");
  assert.ok(usesNameAsPath(`const D = \`\${workspace}${N}/src/ui/\`;`, N), "path separator missed");
  assert.ok(usesNameAsPath(`const D = "/var/home/x/Dev/${N}";`, N), "absolute path missed");

  // ...and does NOT fire on the labels, which must keep saying the name.
  assert.ok(!usesNameAsPath(`  product: "${N}",`, N), "flagged a user-facing label");
  assert.ok(!usesNameAsPath(`      { action: "help.about", label: "About ${N}" },`, N), "flagged a menu item");
  assert.ok(!usesNameAsPath(`<h4>${N}</h4>`, N), "flagged UI text");
  assert.ok(!usesNameAsPath(`const D = join(HERE, "..", "${N}"); // ${OPT_OUT}`, N), "opt-out ignored");
  // ...nor on a comment that merely OPENS or closes beside the name — `//` is not a separator.
  assert.ok(!usesNameAsPath(`  // ${N} runner is GREEN and \`npm test\` is RED`, N), "flagged a line comment opening with the name");
  assert.ok(!usesNameAsPath(`  /* ${N} owns this copy */`, N), "flagged a block comment opening with the name");
  assert.ok(!usesNameAsPath(`  const x = 1; // ${N} //`, N), "flagged the name between comment markers");
  // ...while a path INSIDE a comment still counts, and so does a path right after one.
  assert.ok(usesNameAsPath(`  // see ../${N}/src for the original`, N), "a commented path missed");
  assert.ok(usesNameAsPath(`const D = "/x/${N}"; // the sibling`, N), "a path followed by a comment missed");
  assert.ok(usesNameAsPath(`  run: ls /${N}`, N), "a root-level path after a space missed — the look-behind is only for `//`");

  // ⛔ A ONE-WORD folder name — the public clone's — and the lines that must NOT count for it.
  const W = "Example";
  assert.ok(!usesNameAsPath(`assert.equal(u, "https://github.com/amalgative/${W}/issues/new");`, W), "flagged a URL");
  assert.ok(!usesNameAsPath(`  publicRepo: "https://github.com/amalgative/${W}",`, W), "flagged a URL at the end of a string");
  assert.ok(!usesNameAsPath(`  hint: "Checks github.com/amalgative/${W}/releases",`, W), "flagged a scheme-less GitHub URL");
  assert.ok(!usesNameAsPath(`  const TARGET_REPO = "amalgative/${W}";`, W), "flagged an amalgative GitHub slug");
  assert.ok(usesNameAsPath(`  const D = "amalgative/${W}/src";`, W), "a path continuing past the slug missed");
  assert.ok(!usesNameAsPath(`assert.throws(() => f(doc), /newer version of ${W}/);`, W), "flagged a regex literal's sentence");
  assert.ok(!usesNameAsPath(`keys.some((k) => /Amalgative-${W}/.test(k)),`, W), "flagged a regex literal");
  assert.ok(!usesNameAsPath(`keys.some((k) => /Amalgative-${W}/.test(k)),`, `Amalgative-${W}`), "flagged a regex literal (the artefact-style name)");
  assert.ok(!usesNameAsPath(`["s/0.5.0/Amalgative-${W}-0.5.0-amd64.AppImage"]`, `Amalgative-${W}`), "flagged a file name that only STARTS with the name");
  assert.ok(!usesNameAsPath(`["s/0.5.0/${W}.AppImage"]`, W), "flagged a file name with an extension");
  assert.ok(!usesNameAsPath(`const repo = join(ws, "${W}");`, W), "flagged a fixture folder inside a scratch workspace");
  assert.ok(!usesNameAsPath(`const p = "/x/Amalgative ${W}/src";`, W), "flagged the two-word folder as the one-word one");
  // ...while real paths through it still count.
  assert.ok(usesNameAsPath(`const D = join(ROOT, "..", "${W}");`, W), "a sibling-style join missed");
  assert.ok(usesNameAsPath(`const D = resolve(HERE, "${W}", "src");`, W), "an anchored resolve missed");
  assert.ok(usesNameAsPath(`const D = new URL("file:///x/Dev/${W}/src");`, W), "a file:// URL is a path, and was missed");
  assert.ok(usesNameAsPath(`const D = "C:\\\\Dev\\\\${W}";`, W), "a Windows path missed");
  assert.ok(usesNameAsPath(`const D = new URL("../../${W}/src/x.ts", import.meta.url);`, W), "a relative sibling URL missed");
  assert.ok(usesNameAsPath(`const D = "/x/${W}.";`, W), "a full stop after the name hid a path");
});

/**
 * Every folder name a checkout of this repository really gets, DERIVED from `package.json`'s `name`
 * (`<family>-<product>`) — never spelled here, see the last test: the private checkout's spaced
 * name, the release artefacts' hyphenated one, the private slug, and the public clone's ONE WORD,
 * which is what `git clone` of the open-source repository creates.
 */
function checkoutNames(): string[] {
  const pkg: string = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).name;
  const words = pkg.split("-");
  const title = words.map((w) => w[0].toUpperCase() + w.slice(1));
  return [...new Set([title.join(" "), title.join("-"), words.join("_"), title[title.length - 1]])];
}

test("⚠⚠ nor through any name a checkout of this repository is given — the public clone's one word included", () => {
  const names = checkoutNames();
  assert.equal(names.length, 4, `package.json's name gave ${JSON.stringify(names)} — expected four distinct checkout names`);
  const offenders: string[] = [];
  for (const file of sourceFiles()) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        for (const n of names) if (usesNameAsPath(line, n)) offenders.push(`"${n}"  ${relative(ROOT, file)}:${i + 1}  ${line.trim()}`);
      });
  }
  assert.deepEqual(
    offenders,
    [],
    "These resolve a path through a name this repository is checked out under, so a checkout under " +
      "that name goes red here (the public clone's folder is the product's one word):\n  " +
      offenders.join("\n  "),
  );
});

/**
 * ⚠⚠ The control that keeps the whole file honest. If nothing is scanned, the
 * offender list is empty and the first test passes for the worst possible
 * reason. ⚠ Not pinned to a count — a count rots the moment a file is added —
 * but to a floor far below the real number.
 */
test("⚠⚠ the scan is actually reading files — an empty scan passes vacuously", () => {
  const files = sourceFiles();
  assert.ok(files.length > 200, `scanned only ${files.length} source files — the walk is not reaching the tree`);
  assert.ok(OWN.length > 0 && OWN !== "." && OWN !== "/", `own folder name resolved to "${OWN}"`);
  // ⚠ And it must be reaching EVERY listed tree that exists, not just the first.
  for (const tree of SCANNED) {
    let exists = true;
    try {
      statSync(join(ROOT, tree));
    } catch {
      exists = false;
    }
    if (exists) assert.ok(files.some((f) => relative(ROOT, f).startsWith(tree)), `${tree}/ exists but nothing in it was scanned`);
  }
});

/**
 * ⚠⚠ See the header: a linter that hardcodes the name it lints for IS the bug it
 * exists to catch, and it would stay green through the very rename that breaks
 * everything it protects.
 */
test("⚠⚠ THIS file derives the repo name and never spells it out", () => {
  const self = readFileSync(join(HERE, "selfRepoName.test.ts"), "utf8");
  assert.ok(
    !self.includes(OWN),
    `selfRepoName.test.ts contains the literal "${OWN}". Derive it from basename() — ` +
      `hardcoding it here reproduces the exact defect this file lints for, inside the linter.`,
  );
});
