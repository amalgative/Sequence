import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = join(REPO, "tools", "surface.mjs");

/**
 * `surface --check`'s **DRIFT REPORT** — not whether it fails, but what it says when it does.
 *
 * ## ⛔⛔ WHY THIS FILE EXISTS (2026-09-09)
 *
 * The first sweep of `tools/` left three survivors in `surface.mjs`, and **all three are in the
 * report rather than the verdict** — they corrupt what the alarm SAYS while leaving exit 1 intact.
 * Nothing that reads only an exit code can see them, and until now nothing read anything else.
 *
 * ▶▶ **The content is the point, and the tool says so itself:** *"the DIFF is printed, not just the
 * fact of one… what changed is the whole point, because an action rename is a break for anything
 * driving Sequence (invariant 9) while an addition is not."* A report that cannot tell an addition
 * from a removal turns a breaking change into a routine one.
 *
 * ## ⚠ How this drives it without touching the real tree
 *
 * `surface.mjs` reads `surface.json` from **cwd**, but imports the live census from `../src/`
 * relative to the TOOL. So running it from a scratch directory holding a doctored `surface.json`
 * diffs the REAL product surface against a recorded census of my choosing — which is exactly the
 * shape of a real drift, in both directions, without writing to the repository.
 */

function checkAgainst(recorded: unknown | null): { status: number | null; out: string } {
  const dir = mkdtempSync(join(REPO, "node_modules", ".surface-alarm-"));
  try {
    if (recorded !== null) {
      writeFileSync(join(dir, "surface.json"), JSON.stringify(recorded, null, 2) + "\n");
    }
    const r = spawnSync("node", ["--import", "tsx", TOOL, "--check"], { cwd: dir, encoding: "utf8" });
    return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The committed census, as the object the tool would compare against. */
const committed = () => JSON.parse(readFileSync(join(REPO, "surface.json"), "utf8"));

test("⚠ CONTROL — the committed census still matches the live surface", () => {
  // ⛔⛔ LOAD-BEARING. Every case below asserts an alarm; if the harness itself produced a census
  // that never matches, they would all "fire correctly" for the wrong reason and prove nothing.
  const { status, out } = checkAgainst(committed());
  assert.equal(status, 0, `a faithful census must be in sync. output:\n${out}`);
  assert.match(out, /surface: in sync/, "and it must say so");
});

test("⛔ a REMOVED action is reported with a minus, not merely as 'drifted'", () => {
  // ⚠ An action present in the record and absent from the product is a REMOVAL — invariant 9's
  // breaking case, and the one a reader must be able to tell from an addition at a glance.
  const census = committed();
  census.actions = [...census.actions, "zz.fabricatedActionThatDoesNotExist"];
  const { status, out } = checkAgainst(census);
  assert.equal(status, 1, `a drifted census must fail. output:\n${out}`);
  assert.match(out, /DRIFTED/);
  assert.match(
    out,
    /^\s*-\s+action zz\.fabricatedActionThatDoesNotExist$/m,
    `a removal must be reported with a leading minus. output:\n${out}`,
  );
});

test("⛔ an ADDED action is reported with a plus — the direction must be distinguishable", () => {
  const census = committed();
  const dropped = census.actions[0];
  census.actions = census.actions.slice(1);
  const { status, out } = checkAgainst(census);
  assert.equal(status, 1, `a drifted census must fail. output:\n${out}`);
  assert.match(out, new RegExp(`^\\s*\\+\\s+action ${dropped.replace(/\./g, "\\.")}$`, "m"), out);
  // ⚠ And NOT as a removal, or the two directions are the same message wearing different signs.
  assert.doesNotMatch(out, new RegExp(`^\\s*-\\s+action ${dropped.replace(/\./g, "\\.")}$`, "m"));
});

test("⛔⛔ a moved WIRE SCHEMA is called out by name, with both versions", () => {
  // ⚠⚠ This is where the sweep's `:87` and `:89` survivors live. `wire` is read as
  // `before && JSON.parse(before).formats?.wire`; flip that `&&` to `||` and `wire` becomes the
  // WHOLE FILE rather than the version, and the line still prints — a garbage report that a
  // verdict-only test cannot see. The wire schema is the compatibility boundary between clients,
  // so "it changed, from X to Y" is the one sentence that matters here.
  const census = committed();
  const was = census.formats.wire;
  // ⚠ A STRING, not a number — `wire` is a semver like "1.0.0". The first draft of this fixture
  // used `was - 1`, which is NaN, which serialises to `null`: the tool then printed
  // `~ wire schema null -> 1.0.0` and the test failed on ITS OWN fixture rather than on the tool.
  const older = "0.0.1-earlier";
  census.formats.wire = older;
  const { status, out } = checkAgainst(census);
  assert.equal(status, 1, `a moved wire schema must fail. output:\n${out}`);
  assert.match(
    out,
    new RegExp(`~ wire schema ${older.replace(/[.\-]/g, "\\$&")} -> ${String(was).replace(/[.\-]/g, "\\$&")}`),
    `the wire change must name BOTH versions. output:\n${out}`,
  );
});

test("⚠ and the wire line is SILENT when only the actions moved — it is not printed on every drift", () => {
  // ⛔ The other direction, and it is what kills `before || wire !== nowWire`: that reading prints
  // the wire line whenever there is a recorded census at all. A line that appears on every drift
  // says nothing on the drift that matters.
  const census = committed();
  census.actions = [...census.actions, "zz.fabricatedActionThatDoesNotExist"];
  const { status, out } = checkAgainst(census);
  assert.equal(status, 1);
  assert.doesNotMatch(out, /~ wire schema/, `the wire schema did not move, so the line must not appear:\n${out}`);
});
