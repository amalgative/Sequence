import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";

/**
 * ⚠⚠ **THE CHECKOFF REPORTS TWO STATES AND ONE OF THEM RE-CHECKS ITSELF.**
 *
 * The register used to say *"11 open"*, which reads as a backlog of eleven. Nine
 * of the eleven cannot be picked up by anybody today — four are recorded
 * decisions and five need a concept the product does not have. So an unshipped
 * row now declares **BUILDABLE NOW** or **NOT BUILDABLE**, and this file holds
 * the second half of that shut: **a not-buildable row carries a `blockedBy`
 * predicate that must read `true` while its blocker still stands, and the
 * generator refuses to run — naming the row — when one reads `false`.**
 *
 * ⛔⛔ **THE POINT IS THE NAMING, NOT THE NON-ZERO EXIT.** *"The register exits
 * non-zero on a bad `blockedBy`"* passes with the entire check deleted: every
 * other guard in `command-register.mjs` also exits 1, and so does a byte-drift.
 * This repository shipped five tests in one session that passed while measuring
 * nothing, so every assertion below names **WHICH ROW** and **WHICH STATE**, and
 * the negative half — that the other blocked rows are NOT named — is asserted
 * beside it. A message that listed all nine would satisfy a substring check and
 * tell a reader nothing.
 *
 * ⚠⚠ **AND A STATIC FLAG WOULD HAVE PASSED A "TWO COUNTS" TEST PERFECTLY.** A
 * hand-set `buildable: false` renders the same two numbers and is a fact nobody
 * ever re-checks; when a sheet learns to hold a calendar definition it goes on
 * saying "blocked" forever. That is why the *lifted blocker* case, and not the
 * count, is the test this file exists for.
 *
 * ## Why it drives the real binary, in an isolated working directory
 *
 * `command-register.mjs` is a script that reads live registries and calls
 * `process.exit`. Re-implementing its decision block here would test a copy —
 * the `tools/merge-key-control.mjs` lesson. So each case writes a probe copy of
 * the ACTUAL TOOL, with its `../src/` specifiers rewritten to absolute
 * `file:` URLs, and runs it with `cwd` set to a scratch directory.
 *
 * ⚠ `OUT` and the ledger path are **relative**, so they resolve against that
 * `cwd`: the probe writes its own `COMMAND_REGISTER.html` and
 * `register-ledger.json` into the scratch directory and **cannot touch the
 * repository's**. Verified: with an empty ledger every shipped row re-stamps
 * from `version.ts` rather than a clock, so the probe's page comes out
 * byte-identical to the committed one.
 *
 * ⚠ The scratch directory lives under `node_modules/`, which is in
 * `shared-ui-index.mjs`'s `SKIP` set and in `.gitignore`. A fixture directory at
 * the repo root vanishing mid-walk took `shared-ui-index --check` down once
 * already. It is also what lets `--import tsx` resolve: node walks up from
 * `cwd` and finds the repository's own `node_modules`.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const TOOL = join(REPO, "tools", "command-register.mjs");

/** ⚠ Read once, per case, from disk — so a mutation to the tool reaches every probe. */
const toolSource = () => readFileSync(TOOL, "utf8");

/**
 * ⚠ **The rows are named, never counted into.** `TRACKED[3]` would silently
 * re-aim at whatever moved into that slot; these ids are the tool's own primary
 * keys and appear on the page.
 */
/**
 * ⛔⛔ **EMPTY SINCE 2026-09-09, AND THAT IS THE FINDING RATHER THAN AN OMISSION.**
 *
 * This held `interchange-hosted-spreadsheet-import` and `interchange-xer-import`, the two rows the page
 * advertised as the only startable work in the product. **Both were wrong**, each blocked on a real
 * sample file this repository does not have. Both carry `blockedBy` predicates keyed on fixture
 * presence, so **dropping a real file into `test/fixtures/` lifts the blocker loudly.**
 *
 * ✅ **XER IMPORT SHIPPED 2026-09-17 and left this list — and the reason is worth keeping.** The
 * blocker cited here was `reconciliation/xer-scoping.md` §5: *"hours-per-day lives in `clndr_data`
 * … There is no element to read"*, hence *"do not write the importer to the spec in the meantime"*.
 * ⛔⛔ **That paragraph was false.** `day_hr_cnt` is an ordinary column on `CALENDAR` and `TASK`
 * names its calendar through `clndr_id`, so the arithmetic always had a source — and this repo's
 * own `io/export/xer.ts` had been WRITING that field the whole time. One half of the interchange
 * assumed the field existed while the other declared it did not; neither had read a real file.
 * ⚠ The blocker was dissolved by READING one, not by deciding to guess.
 *
 * ⚠⚠ **THE STRUCTURAL FAULT WAS THAT `buildable: true` WAS STATIC.** The tool refuses a static
 * `buildable: false` because *"it is a fact nobody ever re-checks"* — and never applied that
 * reasoning to the other side. A stale `false` hides work; **a stale `true` sends somebody to do
 * work a priced note forbids**, which is the worse direction.
 *
 * ⚠ Kept as a named empty list rather than deleted: the loop below would be VACUOUS, so the
 * emptiness is asserted directly instead. When a row genuinely becomes buildable, put it here.
 */
const BUILDABLE = [] as readonly string[];
/** ⚠ The recorded DECISIONS, those blocked on a missing concept, and the two blocked on a FIXTURE. */
const NOT_BUILDABLE = [
  // `agent-ai-settings` shipped with `ai.enabled`/`ai.provider`/`ai.model`/`ai.baseUrl`/`ai.requireConfirm` + `AssistantPanel`.
  // `hammock-tasks` shipped in §4.11 and was stamped by `command-register.mjs`.
  "interchange-hosted-spreadsheet-import",
  "interface-layout-panel-visibility",
  // `network-diagram` shipped with `NetworkView` (`view.network`).
  // `output-default-page-size` shipped with `output.defaultPageSize` + `output.newTemplate`.
  // ⚠⚠ `per-row-calendar-column` WAS HERE UNTIL 2026-09-10, when §4.1's per-row calendars shipped
  // and the register stamped it (`CHECKED OFF 1 newly shipped`). A shipped row skips the blocker
  // validation entirely — `for (const x of tracked) { if (x.done) continue; }` — so it belongs in
  // neither bucket here. It is named rather than silently deleted, because a row vanishing from a
  // pinned list with no note reads as somebody trimming a failing test.
  // `progress-data-date-cadence` shipped with `progress.dataDateCadence` + `schedule.dataDateCadence`.
  // `scheduling-quality-project-override` shipped with multi-sheet projects & `project.*` settings scope.
  "sharing-external-comments",
] as const;
/** The one whose blocker is a statement about prose and cannot be a predicate. */
const ASSERTED = ["sharing-external-comments"] as const;
const CHECKED = NOT_BUILDABLE.filter((id) => !(ASSERTED as readonly string[]).includes(id));

type ProbeRun = { status: number | null; out: string; html: string | null };

/**
 * Run one copy of the tool. `edit` receives the tool's source and returns the
 * source to run, so a case says what it broke in one line.
 */
function runProbe(edit: (src: string) => string = (s) => s): ProbeRun {
  const dir = mkdtempSync(join(REPO, "node_modules", ".command-register-probe-"));
  try {
    const probe = join(dir, "probe.mjs");
    const rewritten = edit(toolSource()).split('"../src/').join(`"${pathToFileURL(REPO + "/").href}src/`);
    assert.ok(
      !rewritten.includes('"../src/'),
      "every ../src specifier must be rewritten or the probe would read the wrong tree",
    );
    writeFileSync(probe, rewritten);
    const r = spawnSync("node", ["--import", "tsx", probe], {
      cwd: dir,
      encoding: "utf8",
      maxBuffer: 1e8,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const outPath = join(dir, "COMMAND_REGISTER.html");
    return {
      status: r.status,
      out: [r.stdout ?? "", r.stderr ?? ""].join("\n"),
      html: existsSync(outPath) ? readFileSync(outPath, "utf8") : null,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Replace the single-line `field:` of one TRACKED row, keyed on the row's id.
 *
 * ⛔ It **throws** when the anchor is not there. A rewrite that quietly matched
 * nothing would run the UNMUTATED tool and report a pass over a case that never
 * happened — the same defect `mutation-control.mjs` calls an anchor moved.
 */
function editRowField(src: string, id: string, field: string, replacement: string | null): string {
  const lines = src.split("\n");
  const at = lines.findIndex((l) => l.trim() === `id: "${id}",`);
  assert.notEqual(at, -1, `no TRACKED row with id "${id}"`);
  const fieldAt = lines.findIndex((l, i) => i > at && l.trim().startsWith(`${field}:`));
  assert.notEqual(fieldAt, -1, `row "${id}" has no ${field}`);
  const nextId = lines.findIndex((l, i) => i > at && l.trim().startsWith("id: "));
  assert.ok(
    nextId === -1 || fieldAt < nextId,
    `the ${field} found after "${id}" belongs to a later row — the anchor has moved`,
  );
  assert.ok(lines[fieldAt].trimEnd().endsWith(","), `row "${id}"'s ${field} must be one line to be re-aimed`);
  if (replacement === null) lines.splice(fieldAt, 1);
  else lines[fieldAt] = replacement;
  return lines.join("\n");
}

const blockedByFalse = (id: string) => (src: string) =>
  editRowField(src, id, "blockedBy", "    blockedBy: () => false,");
const controlFalse = (id: string) => (src: string) =>
  editRowField(src, id, "control", "    control: () => false,");
const declareNothing = (id: string) => (src: string) => editRowField(src, id, "blockedBy", null);

/** ⚠ Generated once and shared: each probe run imports the whole product. */
let cleanRun: ProbeRun | null = null;
function clean(): ProbeRun {
  if (cleanRun === null) cleanRun = runProbe();
  return cleanRun;
}

/** The one `<tr>` of the checkoff table that carries this id, as text. */
function checkoffRow(html: string, id: string): string {
  const rows = html
    .split("<tr")
    .filter((r) => r.includes(`<code class="when">${id}</code>`));
  assert.equal(rows.length, 1, `expected exactly one checkoff row for ${id}, found ${rows.length}`);
  return rows[0];
}

test("the register generates cleanly and reports the two buckets as 0 buildable now and 3 not buildable", () => {
  const r = clean();
  assert.equal(r.status, 0, `the unmutated tool must succeed. output:\n${r.out}`);
  const html = r.html;
  assert.ok(html, "the tool must have written a page");

  // ⚠ The rail tiles, by their LABEL — a bare "2" appears all over the page.
  assert.match(html, /<span class="n">0<\/span><span class="l">buildable now<\/span>/);
  assert.match(html, /<span class="n">3<\/span><span class="l">not buildable<\/span>/);
  // ⛔ And the old single number is gone, not merely joined by two new ones.
  assert.ok(!html.includes("tracked open"), 'the page must no longer report one "tracked open" count');
  assert.match(html, /0 buildable now, 3 not buildable, \d+ shipped/);
});

test("each tracked row is in the bucket ruled for it, named row by row", () => {
  const html = clean().html!;
  for (const id of BUILDABLE) {
    const row = checkoffRow(html, id);
    assert.match(row, /tag-buildable">buildable now</, `${id} must read BUILDABLE NOW`);
    assert.ok(!row.includes("not buildable"), `${id} must not read NOT BUILDABLE`);
  }
  // ⛔⛔ `BUILDABLE` is empty, so the loop above asserts NOTHING. State the emptiness directly, or
  // a row silently becoming buildable would pass a vacuous test. See `BUILDABLE`'s own docblock.
  if (BUILDABLE.length === 0) {
    assert.ok(
      !html.includes('tag-buildable">buildable now<'),
      "no row may read BUILDABLE NOW while BUILDABLE is empty — add it there, or fix its blockedBy",
    );
  }
  for (const id of NOT_BUILDABLE) {
    const row = checkoffRow(html, id);
    assert.match(row, /tag-gap">not buildable</, `${id} must read NOT BUILDABLE`);
    assert.ok(!row.includes("buildable now"), `${id} must not read BUILDABLE NOW`);
  }
  // ⚠ Two buckets, not three: no unshipped row may still print the old word.
  assert.ok(!html.includes('tag-gap">open<'), "there is no third display state");
});

/**
 * ⛔ **THE TRACKED ROWS SAY IT IN PLAIN ENGLISH** — decided 2026-10-02: rewrite them in plain
 * English. These rows used to open "§18.2.1 names…", "ROADMAPPED as spec.md §4.11 and
 * ROADMAP.md ## Beyond", "REFUSED … in spec.md §0.1", on a page that is published. Pinned row by
 * row, on the NEW wording, so a revert to the old shows up here by id rather than only as a
 * page-wide pattern failure in `productCopy.test.ts`.
 */
const PLAIN_WORDING: Record<string, RegExp> = {
  "sharing-external-comments": /Published links do not distinguish an external commenter from an internal one/,
  "interchange-hosted-spreadsheet-import": /A hosted-spreadsheet export is among the sources Sequence promises to read/,
  "progress-data-date-cadence": /A &quot;data-date cadence&quot; is planned for Scheduling/,
};
const DOCUMENT_REFERENCE = /§|&#167;|\bROADMAP|\b(?:spec|plan|keymap)\.md\b|\binvariant \d/;

test("⛔ each tracked row states its reason without citing an internal document", () => {
  const html = clean().html!;
  for (const [id, wording] of Object.entries(PLAIN_WORDING)) {
    assert.match(checkoffRow(html, id), wording, `${id} no longer carries its plain-English reason`);
  }
  for (const id of NOT_BUILDABLE) {
    const row = checkoffRow(html, id);
    assert.doesNotMatch(row, DOCUMENT_REFERENCE, `${id} cites an internal document on the published page`);
  }
  // ⚠ CONTROL: the pattern sees an entity-encoded section sign, which is how esc() writes it.
  assert.match("<td>&#167;4.11</td>", DOCUMENT_REFERENCE);
});

test("a checked blocker and an asserted one render distinguishably, row by row", () => {
  const html = clean().html!;
  for (const id of CHECKED) {
    const row = checkoffRow(html, id);
    assert.match(row, /tag-checked">checked</, `${id}'s blocker is a live predicate and must say CHECKED`);
    assert.ok(!row.includes("tag-asserted"), `${id} must not also claim to be merely asserted`);
    // ⚠ The predicate's own source is printed, so "checked" is not taken on trust.
    assert.match(row, /<code>\(\) =&gt;/, `${id} must show the predicate that was evaluated`);
  }
  for (const id of ASSERTED) {
    const row = checkoffRow(html, id);
    assert.match(row, /tag-asserted">asserted</, `${id}'s blocker is prose and must say ASSERTED`);
    assert.ok(
      !row.includes("tag-checked"),
      `${id} must not borrow a predicate's credibility — nothing checked it`,
    );
  }
  // A buildable row carries neither marker: there is no blocker to describe.
  for (const id of BUILDABLE) {
    const row = checkoffRow(html, id);
    assert.ok(!row.includes("tag-checked") && !row.includes("tag-asserted"), `${id} has no blocker`);
  }
});

/**
 * ⛔⛔ **THE REGRESSION GUARD, AND THE REASON THE WHOLE MECHANISM IS A PREDICATE
 * AND NOT A FLAG.** Two different rows are driven, because a check keyed on one
 * id would pass against a message that hardcoded it.
 *
 * ⚠⚠ **THE SECOND SUBJECT IS SYNTHETIC NOW, AND THAT IS A CORRECTION MADE THE DAY IT BIT.** It was
 * `per-row-calendar-column` — a LIVE row — until 2026-09-10, when that capability shipped and this
 * test went red for a reason with nothing to do with what it asserts. **A control whose subject
 * somebody can fix underneath it has a shelf life**, which this record wrote down on 2026-09-09
 * after `formatter-audit`'s controls decayed within the hour, and then walked into anyway.
 * ▶▶ A row that exists ONLY inside the probe cannot be shipped, refused or renamed by anybody, and
 * it makes the "not hardcoded" argument STRONGER rather than weaker: the tool's message cannot
 * possibly have an id baked in that did not exist when it was written.
 * ⚠ The live row stays as the other subject, because a synthetic row alone would not prove the
 * mechanism works against the real TRACKED data.
 */
const SYNTHETIC_ROW = "synthetic-probe-row";

/** ⚠ Injected at the head of `TRACKED`, so it is a real row to the tool and to nobody else. */
const withSyntheticRow = (src: string) => {
  const anchor = "const TRACKED = [\n";
  assert.ok(src.includes(anchor), "TRACKED's opening moved — the probe would run the unedited tool");
  return src.replace(
    anchor,
    anchor +
      `  {\n` +
      `    id: ${JSON.stringify(SYNTHETIC_ROW)},\n` +
      `    title: "A row that exists only inside this probe",\n` +
      `    why: "Injected by commandRegisterBlockers.test.ts. Never present in a real run.",\n` +
      `    closes: () => false,\n` +
      `    control: () => true,\n` +
      `    blockedBy: () => false,\n` +
      `  },\n`,
  );
};

test(`⚠ CONTROL — the synthetic row really does reach the tool as a TRACKED row`, () => {
  // ⛔ Without this, an injection that silently missed would make the case below "fail correctly"
  // for the wrong reason, or pass against a tool that never saw the row at all.
  const r = runProbe(withSyntheticRow);
  assert.equal(r.status, 1, `output:\n${r.out}`);
  assert.match(r.out, new RegExp(SYNTHETIC_ROW), "the tool never saw the injected row");
});

for (const id of ["interchange-hosted-spreadsheet-import", SYNTHETIC_ROW] as const) {
  test(`a blockedBy that reads false makes the register refuse to run and NAME ${id}`, () => {
    // ⚠ The synthetic row arrives with `blockedBy: () => false` already, so it needs injecting
    // rather than editing; the live row is edited in place as before.
    const r = runProbe(id === SYNTHETIC_ROW ? withSyntheticRow : blockedByFalse(id));
    assert.equal(r.status, 1, `the tool must exit 1. output:\n${r.out}`);
    assert.equal(r.html, null, "and must not have written a page whose counts would be wrong");

    // ⛔ WHICH ROW and WHICH STATE — not merely that something failed.
    assert.match(r.out, new RegExp(`· ${id} \\(".+"\\) is marked NOT BUILDABLE`));
    assert.match(r.out, new RegExp(`${id}[^\\n]*blockedBy now reads FALSE`));
    assert.match(r.out, /the blocker has LIFTED/);

    // ⛔ And nothing else is named. A message listing all nine would satisfy the
    // assertions above and point a reader at the wrong eight rows.
    for (const other of NOT_BUILDABLE) {
      if (other === id) continue;
      assert.ok(!r.out.includes(other), `${other} must not be named when it was ${id} that lifted`);
    }
  });
}

test("an unshipped row that declares no state at all is refused, by name", () => {
  const id = "interface-layout-panel-visibility";
  const r = runProbe(declareNothing(id));
  assert.equal(r.status, 1, `the tool must exit 1. output:\n${r.out}`);
  assert.equal(r.html, null);
  assert.match(r.out, new RegExp(`· ${id} \\(".+"\\) is OPEN and declares NO state`));
  assert.match(r.out, /exactly one of buildable \/ blockedBy \/ blockedReason/);
  for (const other of NOT_BUILDABLE) {
    if (other === id) continue;
    assert.ok(!r.out.includes(other), `${other} declares its state and must not be named`);
  }
});

/**
 * ⚠ The path that already worked, pinned. The new guard sits beside the
 * `control()` one and must not have displaced it — a `closes()` predicate that
 * cannot see its own subject is still the older and quieter failure.
 */
test("the existing control-predicate failure still refuses to run, and still names its row", () => {
  const id = "interchange-hosted-spreadsheet-import";
  const r = runProbe(controlFalse(id));
  assert.equal(r.status, 1, `the tool must exit 1. output:\n${r.out}`);
  assert.equal(r.html, null);
  assert.match(r.out, /CHECKOFF CONTROLS FAILED/);
  assert.match(r.out, new RegExp(`· ${id}: control reads false`));
  // ⛔ It must fail as a CONTROL failure, not get swept up by the new guard.
  assert.ok(!r.out.includes("A BLOCKER HAS LIFTED"), "a blind control is not a lifted blocker");
});

/**
 * ⚠ The committed page is what `npm test` byte-compares, so it is asserted here
 * too: a regenerated page that never got committed would leave this file green
 * and the gate red, which is the wrong way round for a reader to find out.
 */
test("the committed COMMAND_REGISTER.html carries the two counts, not one open count", () => {
  const html = readFileSync(join(REPO, "COMMAND_REGISTER.html"), "utf8");
  assert.match(html, /<span class="n">0<\/span><span class="l">buildable now<\/span>/);
  // ⚠ 10 → 9: `interchange-xer-import` shipped 2026-09-17 and left the tracked
  // buckets for the shipped one. The count is asserted, not derived, on purpose —
  // a number that moves silently is how a page stops describing the product.
  assert.match(html, /<span class="n">3<\/span><span class="l">not buildable<\/span>/);
  assert.ok(!html.includes("tracked open"));
});

/** ⚠ Belt and braces: no probe directory may outlive the run that made it. */
test("no probe directory is left behind in node_modules", () => {
  const nm = join(REPO, "node_modules");
  /*
   * ⚠⚠ **IF THIS FIRES, THE LIKELY CAUSE IS ANOTHER TREE.** `runProbe` removes
   * its directory in a `finally`, so ordinary failures clean up. What does not is
   * a process KILLED outright — and the mutation-sweep worktree
   * (`sequence-sweep-tooling`) symlinks its `node_modules` to THIS one, so a
   * sweep interrupted there leaves debris that fails the gate HERE, in a tree
   * where nothing ran. Measured 2026-09-17.
   * ▶ `rm -rf node_modules/.command-register-probe-*` and look for a killed run,
   * not for a bug in the helper.
   */
  const leftovers = readdirSync(nm).filter((n) => n.startsWith(".command-register-probe-"));
  assert.deepEqual(leftovers, [], "a fixture directory left in the tree breaks other gates");
});
