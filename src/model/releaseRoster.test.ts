import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
// @ts-expect-error — untyped tool module; the public copy leaves RELEASE.md out
import { publicCopySkip } from "../../tools/public-snapshot.mjs";

/**
 * `RELEASE.md`'s roster, checked as far as THIS repo alone can check it.
 *
 * ⚠⚠ **The registry comparison cannot live here, and this half must.** The
 * registry is in a sibling repository, so `tools/release-doc.mjs` runs at
 * release time where the family is checked out — but `surface.mjs`'s own header
 * records what that asymmetry costs: *"it fails at RELEASE time and blames the
 * release rather than the change that caused it."* Everything checkable without
 * the sibling is therefore checked on every run.
 *
 * What that is: the roster's SHAPE. If the markers rot, `release-doc.mjs` exits
 * "CANNOT RUN" — loudly, but only once somebody cuts a release, which may be
 * weeks after the edit that broke it.
 */
/**
 * ⚠ `RELEASE.md` is an internal document the public snapshot leaves out
 * (`tools/public-snapshot.mjs`). There, and only there, these tests skip with that
 * reason; in this tree the helper returns `false`, the file is read at load as it
 * always was, and a missing one fails the file.
 */
const skip = publicCopySkip(fileURLToPath(new URL("../..", import.meta.url)), "RELEASE.md");
const doc = skip ? "" : readFileSync(new URL("../../RELEASE.md", import.meta.url), "utf8");

const STATES = ["partial", "not-planned"];

test("RELEASE.md's roster markers are present and closed", { skip }, () => {
  for (const state of STATES) {
    assert.ok(
      doc.includes(`<!-- release-doc: state=${state} -->`),
      `no roster block for \`${state}\` — tools/release-doc.mjs would silently stop checking it`,
    );
  }
  assert.ok(
    doc.includes("<!-- release-doc: end -->"),
    "the roster has no end marker, so every key after the last block would be read as a claim",
  );
});

test("⚠ every roster block actually CONTAINS entries", { skip }, () => {
  // A block present but empty is the worst state: `release-doc.mjs` reports
  // success having compared nothing in it, and the missing rows fail only on the
  // second direction — which is the check somebody might one day relax.
  const blocks = doc.split(/<!-- release-doc: (?:state=\S+|end) -->/).slice(1, STATES.length + 1);
  blocks.forEach((body, i) => {
    const keys = [...body.matchAll(/^\|\s*`(sequence\.[A-Za-z0-9.]+)`/gm)];
    assert.ok(keys.length > 0, `the \`${STATES[i]}\` roster block has no entries in it`);
  });
});

test("⚠⚠ no entry is claimed under two different states", { skip }, () => {
  // The failure that started this: `sequence.exportSchedule` was filed as
  // `planned` in one place while the registry called it `partial`. Two rows in
  // this file disagreeing with EACH OTHER needs no registry to detect, and the
  // release gate would report only the first.
  const seen = new Map<string, string>();
  let state: string | null = null;
  for (const line of doc.split("\n")) {
    const marker = line.match(/<!--\s*release-doc:\s*(?:state=(\S+)|end)\s*-->/);
    if (marker) {
      state = /end/.test(line) ? null : marker[1];
      continue;
    }
    if (!state) continue;
    const key = line.match(/^\|\s*`(sequence\.[A-Za-z0-9.]+)`/);
    if (!key) continue;
    const prior = seen.get(key[1]);
    assert.equal(
      prior,
      undefined,
      `${key[1]} is listed as both \`${prior}\` and \`${state}\` in RELEASE.md`,
    );
    seen.set(key[1], state);
  }
  // ⚠ The control. Every assertion above passes vacuously on a file that parsed
  // to nothing, and this test is the one that would not notice.
  // Floor lowered 8 → 7 when `sequence.plot` shipped and left the open roster.
  assert.ok(seen.size >= 7, `only ${seen.size} roster entries parsed — the reader is broken, not the file`);
});

test("the two exportSchedule features are not confused for one another", { skip }, () => {
  // `sequence.exportSchedule` is the DATA export and ships; `sequence.scheduleInterchange`
  // is §17's interchange and is unbuilt. Filing one under the other's state is
  // exactly what went wrong, and they sit at opposite ends of shipped-to-deferred.
  assert.ok(
    doc.includes("`sequence.scheduleInterchange`"),
    "RELEASE.md never mentions sequence.scheduleInterchange — the entry it is most often confused with",
  );
  assert.match(
    doc,
    /sequence\.exportSchedule[^|]*\|[^|]*(CSV|iCalendar|\.xlsx)/,
    "the exportSchedule row no longer says the data export SHIPS, which is the fact that was wrong",
  );
});
