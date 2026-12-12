/**
 * The four `help.*` actions that LAUNCH something must report what actually
 * happened.
 *
 * ⚠⚠ **All four reported unconditional success until 2026-09-07, and no test
 * named any of them.** They called `openDocumentation` / `reportIssue` /
 * `requestFeature` / `supportDevelopment` from the VENDORED
 * `licensing/ui/HelpDialogs`, every one of which is `void host.openExternal(…)`
 * or `void host.openMail(…)` — the promise is DISCARDED inside the vendored
 * function. Our handlers then returned `{ opened: … }` / `{ composed: … }`
 * synchronously, so a browser that never launched and a mail client that never
 * opened both read back to the caller as SUCCESS. An agent dispatching
 * `help.report` was told the report was composed when nothing had happened.
 *
 * ⚠ The seam these tests drive is `sequenceHost.openExternal`, and it is
 * deliberately the ONLY thing stubbed. `openMail` is left REAL so the mail
 * actions exercise the whole chain — `openMail` composes the `mailto:` and
 * delegates to `openExternal` inside `sequenceHost.ts` — which is what proves
 * the handlers did not rebuild the `mailto:` themselves.
 *
 * ⚠ "Name WHICH, not merely THAT": every assertion below pins the exact URL,
 * recipient, subject or body. A test that only checked the action returned an
 * object, or that *something* was launched, passes with the launch swapped for
 * the wrong destination — which is the failure this repo has shipped before.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { sequenceHost } from "../licensing/sequenceHost";
import { KOFI_URL, SUPPORT_EMAIL, issueMailBody, issueMailSubject } from "../licensing/core/host.ts";

const HELP_LAUNCHERS = ["help.docs", "help.support", "help.report", "help.feature", "help.github"] as const;

/**
 * Run `action` with `openExternal` replaced, returning every URL it was handed
 * plus the dispatch result. Restored in `finally` so one failure cannot leak a
 * stub into the next test.
 */
async function launch(
  action: string,
  outcome: "resolves" | "rejects",
): Promise<{ urls: string[]; result: Awaited<ReturnType<typeof conductor.dispatch>> }> {
  const original = sequenceHost.openExternal;
  const urls: string[] = [];
  sequenceHost.openExternal = async (url: string) => {
    // ⚠ Recorded BEFORE the rejection: the failing case must still be able to
    // say WHICH destination was attempted, not merely that something failed.
    urls.push(url);
    if (outcome === "rejects") throw new Error("xdg-open exited 3");
  };
  try {
    const result = await conductor.dispatch(action);
    return { urls, result };
  } finally {
    sequenceHost.openExternal = original;
  }
}

/** The `subject=` / `body=` of a `mailto:`, decoded. */
function mailto(url: string): { to: string; subject: string; body: string } {
  assert.ok(url.startsWith("mailto:"), `not a mailto: ${url}`);
  const [head, query = ""] = url.slice("mailto:".length).split("?");
  const params = new URLSearchParams(query);
  return { to: head, subject: params.get("subject") ?? "", body: params.get("body") ?? "" };
}

test("⚠⚠ a browser that FAILS to launch fails `help.docs` — it does not report `opened`", async () => {
  const { urls, result } = await launch("help.docs", "rejects");
  assert.deepEqual(urls, [sequenceHost.docsUrl], "help.docs attempted the wrong destination");
  assert.equal(result.ok, false, "help.docs reported success over a browser launch that rejected");
  assert.equal(result.ok === false && result.error, "xdg-open exited 3");
});

test("⚠⚠ a browser that FAILS to launch fails `help.support` — the Ko-fi page never opened", async () => {
  const { urls, result } = await launch("help.support", "rejects");
  assert.deepEqual(urls, [KOFI_URL], "help.support attempted the wrong destination");
  assert.equal(result.ok, false, "help.support reported success over a browser launch that rejected");
  assert.equal(result.ok === false && result.error, "xdg-open exited 3");
});

test("⚠⚠ a mail client that FAILS to open fails `help.report` — it does not report `composed`", async () => {
  const { urls, result } = await launch("help.report", "rejects");
  assert.equal(urls.length, 1, "help.report did not reach openExternal exactly once");
  assert.equal(mailto(urls[0]).to, SUPPORT_EMAIL, "help.report addressed the wrong recipient");
  assert.equal(result.ok, false, "help.report reported a composed issue over a mail client that rejected");
  assert.equal(result.ok === false && result.error, "xdg-open exited 3");
});

test("⚠⚠ a mail client that FAILS to open fails `help.feature` — it does not report `composed`", async () => {
  const { urls, result } = await launch("help.feature", "rejects");
  assert.equal(urls.length, 1, "help.feature did not reach openExternal exactly once");
  assert.equal(mailto(urls[0]).to, SUPPORT_EMAIL, "help.feature addressed the wrong recipient");
  assert.equal(result.ok, false, "help.feature reported a composed request over a mail client that rejected");
  assert.equal(result.ok === false && result.error, "xdg-open exited 3");
});

test("`help.docs` opens the DOCUMENTATION url, and reports the url it opened", async () => {
  const { urls, result } = await launch("help.docs", "resolves");
  assert.deepEqual(urls, [sequenceHost.docsUrl]);
  assert.notEqual(urls[0], KOFI_URL, "help.docs opened the Ko-fi page");
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok === true && result.result, { opened: sequenceHost.docsUrl });
});

test("`help.support` opens the KO-FI url — not the docs, and not a mailto", async () => {
  const { urls, result } = await launch("help.support", "resolves");
  assert.deepEqual(urls, [KOFI_URL]);
  assert.equal(urls[0], "https://ko-fi.com/amalgative");
  assert.notEqual(urls[0], sequenceHost.docsUrl, "help.support opened the documentation");
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok === true && result.result, {
    opened: "ko-fi",
    grants: "nothing — a contribution is a gift",
  });
});

test("`help.report` mails SUPPORT_EMAIL with the ISSUE subject and body, build identifier prefilled", async () => {
  const { urls, result } = await launch("help.report", "resolves");
  assert.equal(urls.length, 1);
  const { to, subject, body } = mailto(urls[0]);
  assert.equal(to, SUPPORT_EMAIL);
  assert.equal(to, "support@amalgative.com");
  assert.equal(subject, issueMailSubject(sequenceHost.build, "Issue"));
  assert.ok(subject.includes("] Issue: "), `subject is not an issue subject: ${subject}`);
  assert.ok(!subject.includes("Feature request"), `help.report used the FEATURE subject: ${subject}`);
  assert.equal(body, issueMailBody(sequenceHost.build, "Issue", sequenceHost.eula));
  assert.ok(body.includes("What happened, and what did you expect instead?"), `help.report used the wrong body: ${body}`);
  // ⚠ The prefill is the entire point — no licence key is issued in beta, so
  // `build.full` is the only thing placing a report against a build.
  assert.ok(body.includes(sequenceHost.build.full), `the build identifier was not prefilled: ${body}`);
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok === true && result.result, {
    composed: "issue",
    identifier: sequenceHost.build.full,
  });
});

test("`help.feature` mails SUPPORT_EMAIL with the FEATURE REQUEST subject and body — not the issue one", async () => {
  const { urls, result } = await launch("help.feature", "resolves");
  assert.equal(urls.length, 1);
  const { to, subject, body } = mailto(urls[0]);
  assert.equal(to, SUPPORT_EMAIL);
  assert.equal(to, "support@amalgative.com");
  assert.equal(subject, issueMailSubject(sequenceHost.build, "Feature request"));
  assert.ok(subject.includes("] Feature request: "), `subject is not a feature-request subject: ${subject}`);
  assert.equal(body, issueMailBody(sequenceHost.build, "Feature request", sequenceHost.eula));
  assert.ok(
    body.includes("What would you like to be able to do"),
    `help.feature used the ISSUE body: ${body}`,
  );
  assert.ok(!body.includes("Steps to reproduce"), `help.feature used the ISSUE body: ${body}`);
  assert.ok(body.includes(sequenceHost.build.full), `the build identifier was not prefilled: ${body}`);
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok === true && result.result, {
    composed: "feature",
    identifier: sequenceHost.build.full,
  });
});

test("⚠ the two mail actions differ — the same subject for both would make triage impossible", async () => {
  const issue = mailto((await launch("help.report", "resolves")).urls[0]);
  const feature = mailto((await launch("help.feature", "resolves")).urls[0]);
  assert.notEqual(issue.subject, feature.subject, "help.report and help.feature compose the same subject");
  assert.notEqual(issue.body, feature.body, "help.report and help.feature compose the same body");
});

test("⚠ none of the launchers can succeed without reaching the host", async () => {
  // A handler that stopped calling out entirely would still return its shape and
  // still pass a test that only inspected the return value. This asserts the call
  // happened, for every one of them, by name.
  for (const name of HELP_LAUNCHERS) {
    const { urls } = await launch(name, "resolves");
    assert.equal(urls.length, 1, `${name} did not reach sequenceHost.openExternal`);
  }
});

/*
 * Help ▸ Open an Issue on GitHub… (decided 2026-10-10: both routes, email listed first) — through the SAME
 * seam as the mail actions: `sequenceHost.openExternal`, the system browser.
 */
test("⛔ `help.github` opens a NEW issue in Sequence's PUBLIC repository, pre-filled, through openExternal", async () => {
  const { urls, result } = await launch("help.github", "resolves");
  assert.equal(urls.length, 1, "help.github did not reach sequenceHost.openExternal exactly once");
  const u = new URL(urls[0]!);
  assert.equal(`${u.origin}${u.pathname}`, "https://github.com/amalgative/Sequence/issues/new");
  assert.deepEqual([...u.searchParams.keys()], ["title", "body"]);
  assert.equal(u.searchParams.get("title"), `[${sequenceHost.build.product} ${sequenceHost.build.display}] `);
  const body = u.searchParams.get("body")!;
  assert.match(body, /PUBLIC/);
  assert.ok(body.includes(sequenceHost.build.full), `the build identifier was not prefilled: ${body}`);
  assert.deepEqual(result.ok === true && result.result, { opened: urls[0], public: true });
});

test("⚠⚠ a browser that FAILS to launch fails `help.github` — it does not report `opened`", async () => {
  const { urls, result } = await launch("help.github", "rejects");
  assert.equal(urls.length, 1);
  assert.equal(result.ok, false, "help.github reported success over a browser launch that rejected");
});
