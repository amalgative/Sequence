import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKFLOWS = join(REPO, ".github", "workflows");
const PUBLIC_FILES = ["gate.yml", "linux.yml", "macos.yml", "web-deploy.yml", "windows.yml"];

/** The `on:` block of a workflow file, comments stripped. */
function triggers(file: string): string {
  const text = readFileSync(join(WORKFLOWS, file), "utf8")
    .split("\n")
    .map((l) => l.replace(/\s+#.*$/, "").replace(/^\s*#.*$/, ""))
    .join("\n");
  const m = /^on:\n([\s\S]*?)(?=^\S)/m.exec(text + "\nzz:");
  assert.ok(m, `${file} has no on: block`);
  return m[1]!;
}

const codeOf = (file: string) =>
  readFileSync(join(WORKFLOWS, file), "utf8")
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");

test("⛔ public workflows match Draft's layout: gate, linux, macos, web-deploy, windows", () => {
  const present = readdirSync(WORKFLOWS).filter((f) => f.endsWith(".yml") && f !== "couplings.yml").sort();
  assert.deepEqual(present, PUBLIC_FILES);
});

test("⛔ gate runs on push to main, pull_request, and workflow_dispatch — and reads ZERO secrets", () => {
  const on = triggers("gate.yml");
  assert.match(on, /^\s*push:\s*\n\s*branches:\s*\[main\]/m);
  assert.match(on, /^\s*pull_request:/m);
  assert.match(on, /^\s*workflow_dispatch:/m);
  assert.equal(codeOf("gate.yml").match(/secrets\.[A-Za-z_]+/g), null, "gate.yml must read no secrets (forks run it)");
  assert.doesNotMatch(on, /pull_request_target/, "no workflow may use pull_request_target");
});

test("⛔ release builds run on v* tags and workflow_dispatch only — never on pull requests or branch pushes", () => {
  for (const f of ["linux.yml", "macos.yml", "windows.yml"]) {
    const on = triggers(f);
    assert.doesNotMatch(on, /^\s*pull_request(_target)?\s*:/m, `${f} runs on pull requests`);
    assert.match(on, /^\s*push:\s*\n\s*tags:\s*\["v\*"\]/m, `${f} must trigger on v* tags`);
    assert.doesNotMatch(on, /branches\s*:/, `${f} must not trigger on branch pushes`);
    assert.match(on, /^\s*workflow_dispatch:/m, `${f} must allow workflow_dispatch`);
  }
});

test("⛔ least privilege, GitHub-owned actions only, persist-credentials: false, and public repo guard", () => {
  for (const f of PUBLIC_FILES) {
    const raw = readFileSync(join(WORKFLOWS, f), "utf8");
    const code = codeOf(f);

    // Top-level permissions: contents: read only
    assert.match(code, /^permissions:\n {2}contents: read$/m, `${f} must declare top-level contents: read`);

    // Only GitHub-owned actions@vN
    const uses = [...code.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]!);
    assert.ok(uses.length >= 2, `${f}: expected uses: steps`);
    for (const u of uses) {
      assert.match(u, /^actions\/[a-z-]+@v\d+$/, `${f}: non-GitHub-owned or unpinned action ${u}`);
    }

    // No checkout leaves credentials on disk
    const checkouts = [...code.matchAll(/uses:\s*actions\/checkout@[\s\S]*?(?=\n {6}-|\n\n|\n {2}[a-z]+:|$)/g)].map((m) => m[0]);
    assert.ok(checkouts.length >= 1, `${f}: expected checkout`);
    for (const c of checkouts) {
      assert.match(c, /persist-credentials:\s*false/, `${f}: checkout must set persist-credentials: false`);
    }

    // Guarded to amalgative/Sequence (or explicit workflow_dispatch)
    assert.match(code, /github\.repository == 'amalgative\/Sequence'/, `${f} must guard unasked runs to amalgative/Sequence`);

    // No DreamHost / SSH / private account leaks
    for (const forbidden of [/KERNEL_DEPLOY_KEY/, /dreamhost/i, /dream\.io/i, /dl\.amalgative\.com/, /ssh-keyscan/, /rsync/, /\.ssh\//]) {
      assert.doesNotMatch(raw, forbidden, `${f} still mentions ${forbidden}`);
    }
  }
});
