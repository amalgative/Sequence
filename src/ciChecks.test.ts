import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error — untyped tool module
import { gateVerdictOf } from "../tools/ciChecks.mjs";

/**
 * `tools/ciChecks.mjs` — what the public repository's workflows ask before they publish or deploy.
 */

test("⛔ gate-passed: a finished, successful push/dispatch run passes; failed fails; running waits", () => {
  const run = (event: string, status: string, conclusion: string | null, created_at: string) => ({
    event,
    status,
    conclusion,
    created_at,
  });

  assert.equal(gateVerdictOf([run("push", "completed", "success", "2026-10-27T10:00:00Z")]), "passed");
  assert.equal(gateVerdictOf([run("push", "completed", "failure", "2026-10-27T10:00:00Z")]), "failed");
  assert.equal(gateVerdictOf([run("push", "completed", "cancelled", "2026-10-27T10:00:00Z")]), "failed");
  assert.equal(gateVerdictOf([run("push", "in_progress", null, "2026-10-27T10:00:00Z")]), "pending");
  assert.equal(gateVerdictOf([run("workflow_dispatch", "completed", "success", "2026-10-27T10:00:00Z")]), "passed");

  // A pull request's run is not the commit's verdict — it tested a merge.
  assert.equal(gateVerdictOf([run("pull_request", "completed", "success", "2026-10-27T10:00:00Z")]), "none");
  assert.equal(gateVerdictOf([]), "none");
  assert.equal(gateVerdictOf(undefined), "none");

  // The NEWEST counted run decides, in either direction.
  const green = run("push", "completed", "success", "2026-10-27T10:00:00Z");
  const red = run("workflow_dispatch", "completed", "failure", "2026-10-27T11:00:00Z");
  assert.equal(gateVerdictOf([green, red]), "failed");
  assert.equal(gateVerdictOf([red, { ...green, created_at: "2026-10-27T12:00:00Z" }]), "passed");
  assert.equal(gateVerdictOf([green, run("push", "queued", null, "2026-10-27T13:00:00Z")]), "pending");
});
