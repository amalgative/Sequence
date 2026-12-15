/**
 * The wire ENVELOPE itself — the file the mutation sweep cannot see.
 *
 * ⚠⚠ **`protocol.ts` generates ZERO mutants, and that is why this file exists.**
 * Measured on 2026-09-02 while aiming sweep fifteen: the sweep's operators are
 * comparisons, arithmetic and `&&`, and 231 lines of Zod declarations contain not one
 * of them. The per-file coverage line simply omits the file, so a sweep across `sync/`
 * reports the directory done having never measured its contract at all.
 * ⚠ Two of its neighbours are in the same position — `permissionsApi.ts` and
 * `commentBridge.ts` are also operator-free — but both have real test files beside
 * them; this one had none, and nothing imported it but the two version constants.
 * **The transferable rule: the sweep measures BRANCHING code. A file with no branches
 * comes back "swept" having never been measured.**
 *
 * ⚠ **What is asserted here is the DECLARATIVE contract** — the defaults, the
 * passthroughs, and the agreement between the union and the switch that consumes it.
 * Those are the parts with a consequence and no branch: a wrong `.default()` is a
 * decision the code makes on every frame that omits a field, and no operator anywhere
 * expresses it. ⚠ The presence passthrough is deliberately NOT re-asserted here —
 * `transport.test.ts`'s "an unknown presence field does not take the whole roster
 * down" already covers it one layer out, where the consequence actually lands.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { ErrorSchema, ServerFrameSchema, WelcomeSchema, WireSheetStateSchema } from "./protocol";

test("⚠⚠ an error frame with NO `fatal` is NOT fatal — the retry loop survives it", () => {
  // `transport.ts` reads `if (frame.fatal) { this.closedByUs = true; setState("refused") }`,
  // which is PERMANENT: nothing re-dials after a refusal. So a default of `true` would
  // turn every server error that omits the field — a rate limit, a blip — into a
  // session that never reconnects and never says why.
  //
  // ⚠ `transport.test.ts` asserts both `fatal: true` and `fatal: false` and passes each
  // one EXPLICITLY. The absent case is the boundary those two approach and never land
  // on, which is this record's most repeated shape.
  const parsed = ErrorSchema.parse({ t: "error", code: "rate_limited", message: "slow down" });
  assert.equal(parsed.fatal, false, "an error frame that omits `fatal` would stop the retry loop for good");
});

test("⚠ `fatal: true` still survives the default — the control", () => {
  // Without this, a schema that dropped `fatal` entirely would satisfy the test above.
  assert.equal(ErrorSchema.parse({ t: "error", code: "unauthorized", message: "no", fatal: true }).fatal, true);
});

test("⚠⚠ a sheet state with no `derivedColumnIds` hydrates as an EMPTY LIST, never undefined", () => {
  // `onHydrate`'s signature promises `derivedColumnIds: string[]`, and A5's declaration
  // is what the room refuses every cell op without. A frame omitting the key would hand
  // a consumer `undefined` where its own type says otherwise — and every test in
  // `transport.test.ts` supplies the key explicitly, so nothing exercises the default.
  const parsed = WireSheetStateSchema.parse({ rows: [], cells: [] });
  assert.deepEqual(parsed.derivedColumnIds, []);
});

test("⚠ a sheet state's OWN derived ids are not replaced by the default — the control", () => {
  assert.deepEqual(WireSheetStateSchema.parse({ rows: [], cells: [], derivedColumnIds: ["start"] }).derivedColumnIds, ["start"]);
});

test("⛔ a sheet state's `calendars` (wire 1.1.0) survive the parse — and an older server's absent key stays absent", () => {
  // The bug this pins: the schema had no `calendars`, and a non-strict Zod object STRIPS a key it
  // does not declare — so a joiner never saw the room's calendars at all.
  const op = { kind: "resourceCalendar", sheetId: "s", resourceId: "r", value: null, ts: 3, author: "a" };
  assert.deepEqual(WireSheetStateSchema.parse({ rows: [], cells: [], calendars: [op] }).calendars, [op]);
  assert.equal(WireSheetStateSchema.parse({ rows: [], cells: [] }).calendars, undefined);
});

test("⚠⚠ one malformed calendar does not cost the joiner the WHOLE welcome", () => {
  // A welcome that fails to parse is ignored by the transport — no rows, no cells. So the
  // calendar entries are parsed one by one where they are applied, never here.
  const parsed = WelcomeSchema.safeParse({
    t: "welcome",
    clientId: "ME",
    snapshot: { room: "project:p1", clock: 4, sheet: { s: { rows: [], cells: [], calendars: [{ kind: "nonsense" }] } } },
    members: [],
    clock: 4,
  });
  assert.ok(parsed.success, "a bad calendar entry refused the whole welcome");
});

test("⚠⚠ a welcome's snapshot passes the EDITOR's parts through opaquely", () => {
  // `protocol.ts`: "Sequence does not model markups and must not learn to". A doc room's
  // welcome carries `markups`, `layers` and `pages`; `.strict()` here would refuse the
  // whole handshake against a server serving a room this client is legitimately in.
  const parsed = WelcomeSchema.parse({
    t: "welcome",
    clientId: "ME",
    snapshot: { room: "project:p1", clock: 4, markups: { m1: {} }, layers: ["l1"], pages: 3 },
    members: [],
    clock: 4,
  });
  assert.equal((parsed.snapshot as Record<string, unknown>).pages, 3, "the editor's own parts were dropped from the snapshot");
});

/**
 * ⚠⚠ **The union and the switch that consumes it, compared.**
 *
 * `transport.handle()` switches on `frame.t` with no `default` and no `never`
 * exhaustiveness check, so a frame type added to `ServerFrameSchema` and not to the
 * switch is **accepted, validated and then silently ignored** — and `lastClock` never
 * advances for it, so a reconnect asks for it again forever. Nothing else would notice.
 */
const TRANSPORT = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "transport.ts"), "utf8");

/** The `t` values `handle()` has a case for. ⚠ Read as TEXT — the switch is not data. */
function switchCases(source: string): string[] {
  const body = source.slice(source.indexOf("switch (frame.t)"));
  return [...body.matchAll(/^\s*case "([a-zA-Z]+)":/gm)].map((m) => m[1]!);
}

test("⚠⚠ the extractor finds real cases — the control", () => {
  // A regex that matched nothing would make the comparison below compare two empty
  // sets and pass. Five ad-hoc instruments failed this way in one session on 09-01.
  const found = switchCases(TRANSPORT);
  assert.ok(found.includes("welcome"), `no 'welcome' case found — the extractor has stopped reading the switch (found: ${found.join(", ")})`);
  assert.ok(found.length >= 8, `only ${found.length} cases found; the switch has far more`);
  // ⚠ A realistic sample, one case per line: the matcher anchors to the start of a
  // line, because that is how the switch it reads is written. The first draft of this
  // control was a one-liner and failed — which is the control doing its job.
  assert.deepEqual(switchCases('switch (frame.t) {\n    case "only":\n      return;\n  }'), ["only"]);
});

test("⚠⚠ every frame the envelope accepts is a frame the transport HANDLES", () => {
  const union = ServerFrameSchema.options.map((o) => (o.shape.t as { value: string }).value);
  const handled = switchCases(TRANSPORT);
  assert.deepEqual(
    [...union].sort(),
    [...handled].sort(),
    "the wire envelope and `transport.handle()` disagree. A frame in the union with no case is validated and then silently DROPPED, and `lastClock` never advances past it — so every reconnect asks for it again. A case with no union member is dead code the server can never reach.",
  );
});
