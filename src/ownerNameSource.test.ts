import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  EXEMPT_AFTER,
  FORMS,
  formMatcher,
  NOT_PUBLISHED,
  PINNED,
  scanOwnerName,
  UPSTREAM,
  // @ts-expect-error — untyped tool module, imported so the REAL scanner is tested
} from "../tools/ownerNameSource.mjs";

/**
 * ⛔⛔ THE OWNER'S NAME AND HOME PATH STAY OUT OF THE PUBLISHED SOURCE (decided 2026-10-10, for the
 * open-source release). Decisions stay, stated plainly with their dates; the name, the quoted words
 * and the home-directory paths went at source, and `tools/ownerNameSource.mjs` keeps them out.
 *
 * ⚠⚠ This file spells no watched form, for the guard's own reason: it is published. The real forms
 * are assembled from character codes in ONE place below (`REAL`), so a reader can see exactly what
 * is checked without the words appearing in the text a search would find; every other probe uses
 * invented names.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

type Hit = { file: string; line: number; what: string; context: string };
type Scan = { hits: Hit[]; files: string[]; excused: { file: string; count: number; reason: string }[]; badExemptions: string[] };
type Form = { kind: string; length?: number; sha256: string; what: string };

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const codes = (...c: number[]) => String.fromCharCode(...c);

/** The real forms, assembled — the given name (short and full), the user name, initial + surname. */
const REAL = {
  given: codes(76, 117, 107, 101),
  givenFull: codes(76, 117, 99, 97, 115),
  user: codes(108, 114, 111, 115, 101),
  initialSurname: codes(76, 46, 32, 82, 111, 115, 101),
};

test("⛔⛔ no watched form of the owner's name or home path in the published tree", () => {
  const { hits, files, badExemptions } = scanOwnerName(REPO) as Scan;
  // VACUITY CONTROL — a scan that read nothing passes. These are the files the ruling was about.
  for (const f of [
    "src/conductor/actions.ts", "src/model/permissions.test.ts", "spec.md", "plan.md", "keymap.md",
    "CHANGELOG.md", "COMMAND_REGISTER.html", "README.md", "index.html", "docs/hosting.md",
    "tools/command-register.mjs", "src-tauri/src/closeguard.rs", "src/licensing/sequenceHost.ts",
  ]) {
    assert.ok(files.includes(f), `${f} was not scanned — the walk no longer reaches the published tree`);
  }
  assert.ok(files.length > 500, `only ${files.length} files read`);
  assert.equal(
    hits.length,
    0,
    `${hits.length} occurrence(s) of the owner's name or home path in published text. State the decision ` +
      `and its date instead ("Decided 2026-10-01: …"); use invented names in test data and /home/me in ` +
      `paths. \`node tools/ownerNameSource.mjs\` lists every hit.\n` +
      hits.slice(0, 20).map((h) => `  ${h.file}:${h.line} ${h.what} — …${h.context}…`).join("\n"),
  );
  assert.deepEqual(badExemptions, [], "an exemption is stale, unreasoned, or names a path that is gone");
});

test("⛔ the real list matches each real form, in the shapes it turns up in — and not ordinary words", () => {
  const find = formMatcher();
  const hit = (s: string) => find(s).length;
  assert.equal(hit(`Ruled by ${REAL.given}, 2026-10-01.`), 1, "the given name");
  assert.equal(hit(`${REAL.given.toUpperCase()} OVERRULED IT`), 1, "the given name in capitals");
  assert.equal(hit(`${REAL.given}'s call`), 1, "the possessive");
  assert.equal(hit(`see ../${REAL.given}todo.md`), 1, "the given name run into a file name");
  assert.equal(hit(`takenBy: "${REAL.givenFull.toLowerCase()}"`), 1, "the full given name as test data");
  assert.equal(hit(`mail ${REAL.givenFull.toLowerCase()}jx@example.com`), 1, "an address starting with it");
  assert.equal(hit(`/var/home/${REAL.user}/Dev/x`), 1, "the user name in a home path");
  assert.equal(hit(`owner: "${REAL.initialSurname}"`), 1, "initial and surname");
  assert.equal(hit(`/${REAL.initialSurname.replace(".", "\\.")}/`), 1, "initial and surname, regex-escaped");
  // CONTROLS: ordinary words that share letters with the forms are not hits.
  for (const s of ["a rose by any other name", "Lucy and Luc", "luck", "L Rose", "/home/me/Dev", "Rose L."]) {
    assert.equal(hit(s), 0, `"${s}" read as a hit`);
  }
});

test("⛔ the watched list is pinned: four forms, each kind, by digest", () => {
  const forms = FORMS as Form[];
  assert.equal(forms.length, 4);
  assert.deepEqual(forms.map((f) => f.kind).sort(), ["initial", "prefix", "prefix", "word"]);
  for (const f of forms) assert.ok(f.what.trim(), "a form without a description");
  // A count cannot see one form swapped for another, so the list is pinned by the hash of its hashes.
  const digest = sha(forms.map((f) => `${f.kind}:${f.length ?? ""}:${f.sha256}`).sort().join("|"));
  assert.equal(digest, "a8b895cddfd984382ce445e7c3ba17cd1e229736bc6caf3676bc8cb4e596454d", "the watched list changed");
  // And every exemption table carries a reason per entry.
  for (const table of [NOT_PUBLISHED, UPSTREAM, PINNED] as Record<string, string>[]) {
    for (const [p, why] of Object.entries(table)) assert.ok(String(why).trim(), `${p} has no reason`);
  }
  for (const e of EXEMPT_AFTER as { file: string; reason: string }[]) assert.ok(e.reason.trim(), `${e.file} has no reason`);
});

/**
 * ⛔ CONTROL, end to end: a planted repository with INVENTED forms, so every rule the real scan relies
 * on is shown to FIRE — otherwise the green above could be a walk that read nothing, a skip list
 * that swallowed `src/`, or an exemption that silences everything.
 */
test("⛔ CONTROL: planted forms are reported, and only where they should be", () => {
  // ⚠ Under node_modules/, never in the tree the repo-root walkers read (`fixtureIsolation.test.ts`).
  const dir = mkdtempSync(join(REPO, "node_modules", ".owner-name-fixture-"));
  try {
    const put = (rel: string, body: string | Buffer) => {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), body);
    };
    const forms: Form[] = [
      { kind: "prefix", length: 4, sha256: sha("zork"), what: "given" },
      { kind: "word", sha256: sha("qvole"), what: "user" },
      { kind: "initial", sha256: sha("x.frobb"), what: "initial" },
    ];
    // Reported:
    put("src/a.ts", "// asked by Zork, 2026-01-01\n");
    put("src/a2.ts", "\n// Zorkmid's call\n");
    put("docs/x.md", "Clone into /home/qvole/Dev.\n");
    put("src/b.ts", 'const v = { owner: "X. Frobb" };\nassert.match(s, /X\\. Frobb/);\n');
    put("CHANGELOG.md", "## Unreleased\n\n## 0.1.0\n\n- zork asked for it\n");
    put("docs/zorkfile.md", "nothing in here\n");
    put("src/vend/ours.ts", "// a seam file of ours beside the vendored ones — zork\n");
    put("src/e.ts", "ported text — Zork said\nand Zork again\n");
    // Read, not reported:
    put("src/c.ts", "zor kmid, the qvoles, X Frobb, frobb\n");
    put("src/vend/v.ts", "// ⚠ VENDORED from elsewhere - DO NOT EDIT HERE.\n// zork\n");
    put("src/pin.ts", "// zork\n");
    put("src/e2.ts", "fixed — nobody\n");
    // Not read at all:
    for (const f of ["HANDOFF.md", "NEXT_SESSION_X.md", "ROADMAP_NOTES.md", "MUTATION_SURVIVORS.md", "PM_PROMPT.md", "RELEASE.md", "handoff/a.md", "reconciliation/b.md", ".claude/x.md", "node_modules/d/i.js", "mutation-control.log"]) {
      put(f, "zork\n");
    }
    put(".git", "gitdir: /home/qvole/main/.git/worktrees/x\n");
    put("src/bin.dat", Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(" zork ")]));

    const { hits, files, excused, badExemptions } = scanOwnerName(dir, {
      forms,
      upstream: { "src/vend/": "vendored here" },
      pinned: { "src/pin.ts": "byte-pinned", "src/gone.ts": "pinned and since removed" },
      exemptAfter: [
        { file: "src/e.ts", after: "ported text — ", reason: "upstream's words" },
        { file: "src/e.ts", after: "missing text ", reason: "stale" },
        { file: "src/e2.ts", after: "fixed — ", reason: "fixed since" },
      ],
    }) as Scan;
    assert.deepEqual(hits.map((h) => `${h.file}:${h.line}:${h.what}`).sort(), [
      "CHANGELOG.md:5:given",
      "docs/x.md:1:user",
      "docs/zorkfile.md:0:given",
      "src/a.ts:1:given",
      "src/a2.ts:2:given",
      "src/b.ts:1:initial",
      "src/b.ts:2:initial",
      "src/e.ts:2:given",
      "src/vend/ours.ts:1:given",
    ]);
    for (const f of ["src/c.ts", "src/vend/v.ts", "src/pin.ts", "src/e2.ts"]) assert.ok(files.includes(f), `${f} was not read`);
    for (const f of ["HANDOFF.md", "NEXT_SESSION_X.md", "ROADMAP_NOTES.md", "MUTATION_SURVIVORS.md", "PM_PROMPT.md", "RELEASE.md", "handoff/a.md", "reconciliation/b.md", ".claude/x.md", "node_modules/d/i.js", "mutation-control.log", ".git", "src/bin.dat"]) {
      assert.ok(!files.includes(f), `${f} was scanned`);
    }
    assert.deepEqual(excused.map((e) => `${e.file}:${e.count}:${e.reason}`).sort(), [
      "src/e.ts:1:EXEMPT_AFTER",
      "src/pin.ts:1:byte-pinned",
      "src/vend/v.ts:1:VENDORED",
    ]);
    assert.deepEqual(badExemptions.sort(), [
      'src/e.ts: "missing text " matches nothing any more',
      'src/e2.ts: "fixed — " is no longer followed by a watched form — the fix landed; delete the exemption',
      "src/gone.ts: pinned, but the file is gone",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
