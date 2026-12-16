import { test } from "node:test";
import assert from "node:assert/strict";
import { createScheduleSheet } from "../model/factory";
import { scheduleSheet } from "./bridge";
import {
  aiToolsFromManifest,
  buildScheduleContext,
  decodeToolName,
  encodeToolName,
  isMutatingAction,
} from "./aiTools";
import { resolveAiEndpoint, sendAiChat, type AiFetch } from "./aiClient";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("isMutatingAction distinguishes read queries from mutations and guarded actions", () => {
  assert.equal(isMutatingAction("schedule.checkQuality", "none"), false);
  assert.equal(isMutatingAction("baselines.list", "none"), false);
  assert.equal(isMutatingAction("row.update", "none"), true);
  assert.equal(isMutatingAction("schedule.setDataDate", "proposal"), true);
});

test("aiToolsFromManifest prioritizes default tools and decodes encoded names", () => {
  const tools = aiToolsFromManifest([
    { name: "z.other", description: "Other action", inputSchema: { type: "object", properties: {} } },
    { name: "row.add", description: "Add a row", inputSchema: { type: "object", properties: { name: { type: "string" } } } },
  ]);
  assert.equal(tools[0]!.name, "row.add");
  assert.equal(encodeToolName("row.add"), "row__add");
  assert.equal(decodeToolName("row__add", ["row.add"]), "row.add");
});

test("buildScheduleContext summarizes sheet, finish date, and selected row", () => {
  const sheet = createScheduleSheet("Site Works");
  const result = scheduleSheet(sheet);
  const firstRowId = sheet.rows[0] ? String(sheet.rows[0].id) : undefined;
  const ctx = buildScheduleContext(sheet, result, firstRowId);
  assert.match(ctx, /Schedule: "Site Works"/);
  assert.match(ctx, /Rows:/);
});

test("sendAiChat refuses cleanly when disabled or missing API key", async () => {
  const off = await sendAiChat({
    config: { enabled: false, provider: "openai", model: "", baseUrl: "", requireConfirm: true },
    systemPrompt: "hi",
    messages: [{ role: "user", content: "hello" }],
    fetchImpl: async () => jsonResponse({}),
  });
  assert.match(off.error ?? "", /turned off/i);

  const noKey = await sendAiChat({
    config: { enabled: true, provider: "anthropic", model: "", baseUrl: "", requireConfirm: true },
    apiKey: "",
    systemPrompt: "hi",
    messages: [{ role: "user", content: "hello" }],
    fetchImpl: async () => jsonResponse({}),
  });
  assert.match(noKey.error ?? "", /Missing API key/);
});

test("sendAiChat supports OpenAI / Ollama requests and tool calls", async () => {
  let seenUrl = "";
  let seenAuth: string | undefined;
  const fakeFetch: AiFetch = async (url, init) => {
    seenUrl = url;
    seenAuth = (init?.headers as Record<string, string>)?.authorization;
    return jsonResponse({
      choices: [
        {
          message: {
            content: "Here is the update.",
            tool_calls: [
              {
                id: "tc_1",
                function: { name: "row__add", arguments: JSON.stringify({ name: "Inspect slab" }) },
              },
            ],
          },
        },
      ],
    });
  };
  const out = await sendAiChat({
    config: { enabled: true, provider: "openai", model: "gpt-4o-mini", baseUrl: "", requireConfirm: true },
    apiKey: "sk-test",
    systemPrompt: "Schedule helper",
    messages: [{ role: "user", content: "Add inspect slab" }],
    tools: [{ name: "row.add", description: "Add row", parameters: { type: "object" } }],
    fetchImpl: fakeFetch,
  });
  assert.equal(seenUrl, "https://api.openai.com/v1/chat/completions");
  assert.equal(seenAuth, "Bearer sk-test");
  assert.equal(out.text, "Here is the update.");
  assert.deepEqual(out.toolCalls, [{ id: "tc_1", name: "row.add", args: { name: "Inspect slab" } }]);

  const ollama = resolveAiEndpoint({ provider: "ollama", model: "", baseUrl: "" });
  assert.equal(ollama.baseUrl, "http://127.0.0.1:11434/v1");
  assert.equal(ollama.model, "llama3.2");
});

test("sendAiChat parses Anthropic and Gemini tool responses", async () => {
  const anth = await sendAiChat({
    config: { enabled: true, provider: "anthropic", model: "", baseUrl: "", requireConfirm: true },
    apiKey: "ant-key",
    systemPrompt: "Helper",
    messages: [{ role: "user", content: "Check quality" }],
    tools: [{ name: "schedule.checkQuality", description: "DCMA check", parameters: { type: "object" } }],
    fetchImpl: async () =>
      jsonResponse({
        content: [
          { type: "text", text: "Running DCMA check." },
          { type: "tool_use", id: "tu_1", name: "schedule__checkQuality", input: {} },
        ],
      }),
  });
  assert.equal(anth.text, "Running DCMA check.");
  assert.deepEqual(anth.toolCalls, [{ id: "tu_1", name: "schedule.checkQuality", args: {} }]);

  const gem = await sendAiChat({
    config: { enabled: true, provider: "gemini", model: "gemini-2.5-flash", baseUrl: "", requireConfirm: true },
    apiKey: "gem-key",
    systemPrompt: "Helper",
    messages: [{ role: "user", content: "Check quality" }],
    tools: [{ name: "schedule.checkQuality", description: "DCMA check", parameters: { type: "object" } }],
    fetchImpl: async () =>
      jsonResponse({
        candidates: [
          {
            content: {
              parts: [
                { text: "Checking now." },
                { functionCall: { name: "schedule__checkQuality", args: { include: true } } },
              ],
            },
          },
        ],
      }),
  });
  assert.equal(gem.text, "Checking now.");
  assert.deepEqual(gem.toolCalls, [
    { id: "gemini_call_1", name: "schedule.checkQuality", args: { include: true } },
  ]);
});

test("sendAiChat streams OpenAI & Anthropic SSE chunks, falls back to JSON, and respects AbortSignal", async () => {
  const tokens: string[] = [];
  const sseChunks = [
    'data: {"choices":[{"delta":{"content":"Crit"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"ical path"}}]}\n\n',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c_1","function":{"name":"row__update","arguments":"{\\"rowId\\":"}}]}}]}\n\n',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"r1\\"}"}}]}}]}\n\n',
    "data: [DONE]\n\n",
  ];
  const streamed = await sendAiChat({
    config: { enabled: true, provider: "openai", model: "gpt-4o-mini", baseUrl: "", requireConfirm: true },
    apiKey: "sk-test",
    systemPrompt: "Helper",
    messages: [{ role: "user", content: "Stream" }],
    tools: [{ name: "row.update", description: "Update", parameters: { type: "object" } }],
    onToken: (d) => tokens.push(d),
    fetchImpl: async () =>
      new Response(sseChunks.join(""), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
  });
  assert.deepEqual(tokens, ["Crit", "ical path"]);
  assert.equal(streamed.text, "Critical path");
  assert.deepEqual(streamed.toolCalls, [{ id: "c_1", name: "row.update", args: { rowId: "r1" } }]);

  const anthTokens: string[] = [];
  const anthSse = [
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"tu_s","name":"schedule__checkQuality"}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"strict\\":true}"}}\n\n',
  ].join("");
  const anthRes = await sendAiChat({
    config: { enabled: true, provider: "anthropic", model: "", baseUrl: "", requireConfirm: true },
    apiKey: "ant-key",
    systemPrompt: "Helper",
    messages: [{ role: "user", content: "Stream" }],
    tools: [{ name: "schedule.checkQuality", description: "Check", parameters: { type: "object" } }],
    onToken: (d) => anthTokens.push(d),
    fetchImpl: async () =>
      new Response(anthSse, { status: 200, headers: { "content-type": "text/event-stream" } }),
  });
  assert.deepEqual(anthTokens, ["Hello"]);
  assert.deepEqual(anthRes.toolCalls, [{ id: "tu_s", name: "schedule.checkQuality", args: { strict: true } }]);

  const ac = new AbortController();
  ac.abort();
  const aborted = await sendAiChat({
    config: { enabled: true, provider: "openai", model: "", baseUrl: "", requireConfirm: true },
    apiKey: "sk-test",
    systemPrompt: "Helper",
    messages: [{ role: "user", content: "Cancel" }],
    signal: ac.signal,
    fetchImpl: async (_url, init) => {
      if (init?.signal?.aborted) throw new Error("Aborted");
      return jsonResponse({});
    },
  });
  assert.match(aborted.error ?? "", /Aborted/i);
});
