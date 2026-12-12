/**
 * The NINTH vendored coupling, from the AUTHORING side — §16.2's schedule status.
 *
 * ⚠⚠ **Coupling (8) is checked here because Build authors it and this repo must catch up.
 * Coupling (9) runs the other way**, so the test here has a different job: this repo authors
 * `scheduleStatus.ts`, and what it needs to know is **the moment it has broken its consumer** —
 * not the moment somebody in Build notices a wrong colour.
 *
 * ⚠⚠ **Build cannot carry a mirror of this, and that is structural rather than an omission.**
 * Reading a sibling repo needs `node:fs`; Build's app tsconfig has no Node types on purpose —
 * `issue.test.ts` there records it, *"nothing in a browser app should read a file"* — and
 * `npm run build` runs `tsc` over its tests, so a Node import breaks Build's gate. Vite's `?raw`,
 * its normal way of reading a file in a test, cannot reach outside the project root.
 *
 * **So this file is the ONLY guard on coupling (9)**, exactly as coupling (8)'s only guard is
 * also in this repo. ⚠ It therefore has to check BOTH directions of divergence rather than only
 * "have I broken my consumer" — a change made in Build's vendored copy is invisible to every
 * test in Build, and this is the sole thing anywhere that would notice.
 *
 * ## ⚠⚠ `statusAt` is the part that matters, and it is a FUNCTION, not a schema
 *
 * A field can be compared name by name. The derivation cannot, and it is what decides what
 * colour a wall is. Tighten `>=` to `>` here without following in Build and a 4D scrub and this
 * repo's own Gantt disagree about whether a task is done on the day it finishes — both right in
 * isolation, and quietly describing different buildings. `plan.md` D18's rule for
 * `commentEntityKey` (*"must stay byte-identical, separators included"*) applied to a function.
 *
 * ⚠ **Read as TEXT** — importing Build's modules would mean resolving its dependency tree from
 * this repo's `node_modules`. Coupling (8)'s test made the same call for the same reason.
 *
 * ⚠ **SKIPS when the sibling checkout is absent**, so CI and a bare clone stay green.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { siblingPath } from "./siblingRepo";
import { SCHEDULE_STATUSES, ScheduleStatusEntrySchema } from "./scheduleStatus";

/**
 * ⚠⚠ **The sibling lookup lives in `siblingRepo.ts` and is SHARED** with
 * `quantityLink.drift.test.ts`. Read its header before changing how a sibling is
 * found — a second copy of this is what let a coupling skip silently next door.
 */
const sibling = siblingPath;
/** ⚠ `quantities` is the vendoring app's sibling KEY, not its folder name — see `SIBLING_REPOS`. */
const BUILD_DOC = "quantities/src/io/scheduleStatus.ts";

const ABSENT =
  `the quantities app's checkout is not present at ${sibling(BUILD_DOC)} — on a machine that has it, ` +
  "map the key `quantities` in sibling-repos.local.json";

function readSibling(relative: string): string | null {
  try {
    return readFileSync(sibling(relative), "utf8");
  } catch {
    return null;
  }
}

const squash = (s: string) => s.replace(/\s+/g, "");

function functionBody(source: string, name: string): string | null {
  const start = source.indexOf(`export function ${name}(`);
  if (start < 0) return null;
  const end = source.indexOf("\n}", start);
  return end < 0 ? null : source.slice(start, end + 2);
}

/** The property names declared on a `readonly`-style interface body. */
function interfaceFields(source: string, name: string): string[] {
  const start = source.indexOf(`export interface ${name} {`);
  if (start < 0) return [];
  const body = source.slice(start, source.indexOf("\n}", start));
  return [...body.matchAll(/^\s*readonly\s+([A-Za-z0-9_]+)\??\s*:/gm)].map((m) => m[1]!);
}

test("⚠⚠ (9) Build's `statusAt` is byte-identical with this one — the DERIVATION, not the shape", (t) => {
  const theirs = readSibling(BUILD_DOC);
  if (theirs === null) return t.skip(ABSENT);

  const theirBody = functionBody(theirs, "statusAt");
  assert.ok(theirBody, "could not find Build's `statusAt` — this test has gone blind");

  // ⚠ This repo's OWN copy, beside this file — `fileURLToPath`, not `.pathname`, for
  // the same percent-encoding reason `noNulBytes.test.ts` records at length.
  const ourSource = fileURLToPath(new URL("./scheduleStatus.ts", import.meta.url));
  const ourBody = functionBody(readFileSync(ourSource, "utf8"), "statusAt");
  assert.equal(
    squash(theirBody),
    squash(ourBody!),
    "`statusAt` has drifted from Build's copy. THIS repo authors it (plan.md D19), so the fix is " +
      "to copy this version into that app's `src/io/scheduleStatus.ts` — not to reconcile " +
      "this one to Build's.",
  );
});

test("⚠ (9) every field this entry declares is one Build's vendored copy has", (t) => {
  const theirs = readSibling(BUILD_DOC);
  if (theirs === null) return t.skip(ABSENT);

  const theirFields = interfaceFields(theirs, "ScheduleStatusEntry");
  assert.ok(theirFields.length > 0, "could not find Build's `ScheduleStatusEntry` — this test has gone blind");

  for (const field of Object.keys(ScheduleStatusEntrySchema.shape)) {
    assert.ok(
      theirFields.includes(field),
      `This schema declares \`${field}\` and Build's vendored copy does not. Build's schema is ` +
        "`.strict()`, so a document carrying it is REFUSED there — every import stops at once, " +
        "and both repos' suites stay green while it happens.",
    );
  }
});

test("⚠ (9) the status vocabulary is the same three words on both sides", (t) => {
  const theirs = readSibling(BUILD_DOC);
  if (theirs === null) return t.skip(ABSENT);

  const list = /SCHEDULE_STATUSES = \[([^\]]+)\]/.exec(theirs)?.[1];
  assert.ok(list, "could not find Build's status list — this test has gone blind");
  assert.equal(
    squash(list),
    squash(SCHEDULE_STATUSES.map((s) => `"${s}"`).join(", ")),
    "the status vocabulary has drifted — a word Sequence emits that Build cannot colour",
  );
});

test("⚠⚠ (9) Build's UNKNOWN is not in this document, and must not become a fourth status", (t) => {
  // §16.2's rule is that the colouring may not lie, and the one way it could is by letting an
  // element Sequence has never heard of fall through to `notStarted`. Build answers that with a
  // status of its own — and if it ever appeared HERE, Sequence would be claiming to schedule work
  // it has no row for.
  const theirs = readSibling(BUILD_DOC);
  if (theirs === null) return t.skip(ABSENT);

  assert.ok(theirs.includes("NOT_IN_DOCUMENT"), "Build no longer distinguishes an unmentioned element");
  assert.ok(
    !SCHEDULE_STATUSES.includes("unknown" as never),
    "`unknown` has leaked into the document's vocabulary — it is Build's answer, not Sequence's",
  );
});
