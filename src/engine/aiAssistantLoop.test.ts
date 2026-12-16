import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_PROMPT_TEMPLATES, runAssistantTurn } from "./aiAssistantLoop";
import type { AiChatMessage } from "./aiClient";

test("AI_PROMPT_TEMPLATES exposes concise quick prompts covering core views and workflows", () => {
  assert.ok(AI_PROMPT_TEMPLATES.length >= 6);
  assert.ok(AI_PROMPT_TEMPLATES.some((p) => /critical path/i.test(p)));
  assert.ok(AI_PROMPT_TEMPLATES.some((p) => /forensic/i.test(p)));
});

test("runAssistantTurn runs read-only tools across rounds and synthesizes final answer", async () => {
  const seenRounds: number[] = [];
  const seenMessages: AiChatMessage[][] = [];
  const dispatched: string[] = [];

  const out = await runAssistantTurn({
    messages: [{ role: "user", content: "How many critical tasks exist?" }],
    requireConfirm: false,
    guardByName: new Map([["schedule.summary", "none"]]),
    chat: async (msgs, round) => {
      seenRounds.push(round);
      seenMessages.push([...msgs]);
      if (round === 0) {
        return {
          text: "",
          toolCalls: [{ id: "1", name: "schedule.summary", args: { scope: "all" } }],
        };
      }
      return {
        text: "There are 4 critical tasks on the path.",
        toolCalls: [],
      };
    },
    dispatch: async (name) => {
      dispatched.push(name);
      return { ok: true, result: { criticalCount: 4 } };
    },
  });

  assert.equal(out.error, undefined);
  assert.deepEqual(seenRounds, [0, 1]);
  assert.deepEqual(dispatched, ["schedule.summary"]);
  assert.equal(out.proposals.length, 0);
  assert.equal(out.results.length, 1);
  assert.equal(out.rounds, 2);
  assert.equal(out.text, "There are 4 critical tasks on the path.");
  assert.ok(seenMessages[1]!.some((m) => m.content.includes('"criticalCount":4')));
});

test("runAssistantTurn holds mutating calls (and read calls under requireConfirm) as pending proposals", async () => {
  const dispatched: string[] = [];

  const mutOut = await runAssistantTurn({
    messages: [{ role: "user", content: "Rename row 1" }],
    requireConfirm: false,
    guardByName: new Map([["row.update", "confirm"]]),
    chat: async () => ({
      text: "Ready to rename row 1.",
      toolCalls: [{ id: "m1", name: "row.update", args: { row: "r1", name: "Updated" } }],
    }),
    dispatch: async (name) => {
      dispatched.push(name);
      return { ok: true };
    },
  });

  assert.equal(dispatched.length, 0);
  assert.equal(mutOut.proposals.length, 1);
  assert.equal(mutOut.proposals[0]!.call.name, "row.update");
  assert.equal(mutOut.rounds, 1);

  const strictOut = await runAssistantTurn({
    messages: [{ role: "user", content: "Inspect" }],
    requireConfirm: true,
    guardByName: new Map([["schedule.summary", "none"]]),
    chat: async () => ({
      text: "Confirm read tool.",
      toolCalls: [{ id: "r1", name: "schedule.summary", args: {} }],
    }),
    dispatch: async (name) => {
      dispatched.push(name);
      return { ok: true };
    },
  });

  assert.equal(dispatched.length, 0);
  assert.equal(strictOut.proposals.length, 1);
});

test("runAssistantTurn respects maxRounds cap and propagates errors", async () => {
  const capped = await runAssistantTurn({
    messages: [{ role: "user", content: "Loop" }],
    requireConfirm: false,
    guardByName: new Map([["schedule.summary", "none"]]),
    maxRounds: 2,
    chat: async (_msgs, round) => ({
      text: `Step ${round}`,
      toolCalls: [{ id: `c${round}`, name: "schedule.summary", args: {} }],
    }),
    dispatch: async () => ({ ok: true, result: { ok: true } }),
  });

  assert.equal(capped.rounds, 2);
  assert.equal(capped.results.length, 2);
  assert.equal(capped.text, "Step 1");

  const errored = await runAssistantTurn({
    messages: [{ role: "user", content: "Fail" }],
    requireConfirm: false,
    guardByName: new Map(),
    chat: async () => ({ text: "", toolCalls: [], error: "Provider offline" }),
    dispatch: async () => ({ ok: true }),
  });
  assert.equal(errored.error, "Provider offline");

  const longOut = await runAssistantTurn({
    messages: [{ role: "user", content: "Long" }],
    requireConfirm: false,
    guardByName: new Map([["schedule.summary", "none"]]),
    maxRounds: 2,
    chat: async (_m, round) =>
      round === 0
        ? { text: "", toolCalls: [{ id: "1", name: "schedule.summary", args: {} }] }
        : { text: "Done", toolCalls: [] },
    dispatch: async () => ({ ok: true, result: { blob: "x".repeat(400) } }),
  });
  assert.ok(longOut.results[0]!.summary.endsWith("…"));
  assert.ok(longOut.results[0]!.summary.length <= 258);
});
