import type { AiConfig } from "./settings/schema";
import { decodeToolName, encodeToolName, type AiToolSpec } from "./aiTools";

export type AiRole = "system" | "user" | "assistant" | "tool";

export interface AiChatMessage {
  readonly role: AiRole;
  readonly content: string;
  readonly toolCallId?: string;
  readonly toolName?: string;
}

export interface AiToolCall {
  readonly id: string;
  readonly name: string;
  readonly args: Record<string, unknown>;
}

export interface AiChatResponse {
  readonly text: string;
  readonly toolCalls: readonly AiToolCall[];
  readonly error?: string;
}

export type AiFetch = (url: string, init?: RequestInit) => Promise<Response>;

const DEFAULT_BASE_URLS: Record<AiConfig["provider"], string> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  ollama: "http://127.0.0.1:11434/v1",
  custom: "",
};

const DEFAULT_MODELS: Record<AiConfig["provider"], string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-latest",
  gemini: "gemini-2.5-flash",
  ollama: "llama3.2",
  custom: "gpt-4o-mini",
};

export function resolveAiEndpoint(config: Pick<AiConfig, "provider" | "baseUrl" | "model">): {
  baseUrl: string;
  model: string;
} {
  const rawBase = config.baseUrl.trim() || DEFAULT_BASE_URLS[config.provider];
  const baseUrl = rawBase.replace(/\/+$/, "");
  const model = config.model.trim() || DEFAULT_MODELS[config.provider];
  return { baseUrl, model };
}

function safeParseArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

async function readErrorBody(res: Response): Promise<string> {
  try {
    const txt = await res.text();
    if (!txt) return `HTTP ${res.status}`;
    try {
      const json = JSON.parse(txt) as { error?: { message?: string } | string; message?: string };
      if (typeof json.error === "string") return json.error;
      if (json.error?.message) return json.error.message;
      if (json.message) return json.message;
    } catch {
      // plain text fallback
    }
    return `HTTP ${res.status}: ${txt.slice(0, 240)}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

async function readSseEvents(res: Response, onEvent: (eventName: string | null, data: string) => void): Promise<void> {
  if (!res.body) {
    const raw = await res.text();
    for (const block of raw.split(/\r?\n\r?\n/)) emitSseBlock(block, onEvent);
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx = buf.search(/\r?\n\r?\n/);
    while (idx !== -1) {
      const sepMatch = buf.slice(idx).match(/^\r?\n\r?\n/);
      const sepLen = sepMatch ? sepMatch[0].length : 2;
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + sepLen);
      emitSseBlock(block, onEvent);
      idx = buf.search(/\r?\n\r?\n/);
    }
  }
  buf += decoder.decode();
  if (buf.trim()) emitSseBlock(buf, onEvent);
}

function emitSseBlock(block: string, onEvent: (eventName: string | null, data: string) => void): void {
  let eventName: string | null = null;
  const dataLines: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) eventName = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (dataLines.length > 0) onEvent(eventName, dataLines.join("\n"));
}

async function parseOpenAiSse(
  res: Response,
  knownActionNames: readonly string[],
  onToken?: (delta: string) => void,
): Promise<AiChatResponse> {
  let text = "";
  const calls = new Map<number, { id: string; name: string; argsRaw: string }>();
  await readSseEvents(res, (_evt, data) => {
    if (data === "[DONE]") return;
    try {
      const chunk = JSON.parse(data) as {
        choices?: Array<{
          delta?: {
            content?: string | null;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
      };
      const delta = chunk.choices?.[0]?.delta;
      if (!delta) return;
      if (typeof delta.content === "string" && delta.content.length > 0) {
        text += delta.content;
        onToken?.(delta.content);
      }
      for (const tc of delta.tool_calls ?? []) {
        const idx = tc.index ?? 0;
        const cur = calls.get(idx) ?? { id: tc.id ?? `call_${idx + 1}`, name: "", argsRaw: "" };
        if (tc.id) cur.id = tc.id;
        if (tc.function?.name) cur.name += tc.function.name;
        if (tc.function?.arguments) cur.argsRaw += tc.function.arguments;
        calls.set(idx, cur);
      }
    } catch {
      // skip malformed SSE chunk
    }
  });
  const toolCalls: AiToolCall[] = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, c]) => c.name.length > 0)
    .map(([, c]) => ({
      id: c.id,
      name: decodeToolName(c.name, knownActionNames),
      args: safeParseArgs(c.argsRaw),
    }));
  return { text: text.trim(), toolCalls };
}

async function parseAnthropicSse(
  res: Response,
  knownActionNames: readonly string[],
  onToken?: (delta: string) => void,
): Promise<AiChatResponse> {
  let text = "";
  const calls = new Map<number, { id: string; name: string; argsRaw: string }>();
  await readSseEvents(res, (_evt, data) => {
    try {
      const ev = JSON.parse(data) as {
        type?: string;
        index?: number;
        content_block?: { type?: string; id?: string; name?: string; input?: unknown };
        delta?: { type?: string; text?: string; partial_json?: string };
      };
      if (ev.type === "content_block_start" && ev.content_block?.type === "tool_use") {
        const idx = ev.index ?? calls.size;
        calls.set(idx, {
          id: ev.content_block.id ?? `call_${idx + 1}`,
          name: ev.content_block.name ?? "",
          argsRaw: "",
        });
      } else if (ev.type === "content_block_delta" && ev.delta) {
        if (ev.delta.type === "text_delta" && typeof ev.delta.text === "string") {
          text += ev.delta.text;
          onToken?.(ev.delta.text);
        } else if (ev.delta.type === "input_json_delta" && typeof ev.delta.partial_json === "string") {
          const idx = ev.index ?? 0;
          const cur = calls.get(idx);
          if (cur) cur.argsRaw += ev.delta.partial_json;
        }
      }
    } catch {
      // skip malformed SSE event
    }
  });
  const toolCalls: AiToolCall[] = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, c]) => c.name.length > 0)
    .map(([, c]) => ({
      id: c.id,
      name: decodeToolName(c.name, knownActionNames),
      args: safeParseArgs(c.argsRaw),
    }));
  return { text: text.trim(), toolCalls };
}

function isEventStream(res: Response): boolean {
  const ct = res.headers?.get?.("content-type") ?? "";
  return ct.toLowerCase().includes("text/event-stream");
}

export async function sendAiChat(args: {
  readonly config: Pick<AiConfig, "enabled" | "provider" | "model" | "baseUrl" | "requireConfirm">;
  readonly apiKey?: string;
  readonly systemPrompt: string;
  readonly messages: readonly AiChatMessage[];
  readonly tools?: readonly AiToolSpec[];
  readonly fetchImpl?: AiFetch;
  readonly onToken?: (delta: string) => void;
  readonly signal?: AbortSignal;
}): Promise<AiChatResponse> {
  const { config, apiKey = "", systemPrompt, messages, tools = [], onToken, signal } = args;
  const fetchFn: AiFetch | undefined =
    args.fetchImpl ?? (typeof fetch === "function" ? fetch.bind(globalThis) : undefined);
  if (!fetchFn) {
    return { text: "", toolCalls: [], error: "No HTTP client available in this environment." };
  }
  if (!config.enabled) {
    return {
      text: "",
      toolCalls: [],
      error: "AI Assistant is turned off. Enable it in Settings ▸ Agent ▸ AI.",
    };
  }
  const { baseUrl, model } = resolveAiEndpoint(config);
  if (!baseUrl) {
    return {
      text: "",
      toolCalls: [],
      error: "Custom provider requires a Base URL in Settings ▸ Agent ▸ AI.",
    };
  }
  if (config.provider !== "ollama" && config.provider !== "custom" && !apiKey.trim()) {
    return {
      text: "",
      toolCalls: [],
      error: `Missing API key for ${config.provider}. Add one in Settings ▸ Agent ▸ AI.`,
    };
  }

  const knownActionNames = tools.map((t) => t.name);

  try {
    if (config.provider === "anthropic") {
      const payload = {
        model,
        max_tokens: 1024,
        system: systemPrompt,
        ...(onToken ? { stream: true } : {}),
        messages: messages
          .filter((m) => m.role === "user" || m.role === "assistant" || m.role === "tool")
          .map((m) => ({
            role: m.role === "assistant" ? "assistant" : "user",
            content:
              m.role === "tool" && m.toolName
                ? `Tool ${m.toolName} result:\n${m.content}`
                : m.content,
          })),
        ...(tools.length > 0
          ? {
              tools: tools.map((t) => ({
                name: encodeToolName(t.name),
                description: t.description,
                input_schema: t.parameters,
              })),
            }
          : {}),
      };
      const res = await fetchFn(`${baseUrl}/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey.trim(),
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify(payload),
        signal,
      });
      if (!res.ok) return { text: "", toolCalls: [], error: await readErrorBody(res) };
      if (isEventStream(res)) return await parseAnthropicSse(res, knownActionNames, onToken);
      const data = (await res.json()) as {
        content?: Array<
          | { type: "text"; text?: string }
          | { type: "tool_use"; id?: string; name?: string; input?: unknown }
        >;
      };
      const blocks = Array.isArray(data.content) ? data.content : [];
      const text = blocks
        .filter((b): b is { type: "text"; text?: string } => b.type === "text")
        .map((b) => b.text ?? "")
        .join("\n")
        .trim();
      if (text && onToken) onToken(text);
      const toolCalls: AiToolCall[] = blocks
        .filter((b): b is { type: "tool_use"; id?: string; name?: string; input?: unknown } => b.type === "tool_use")
        .map((b, i) => ({
          id: b.id ?? `call_${i + 1}`,
          name: decodeToolName(b.name ?? "", knownActionNames),
          args: safeParseArgs(b.input),
        }));
      return { text, toolCalls };
    }

    if (config.provider === "gemini") {
      const contents = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [
            {
              text:
                m.role === "tool" && m.toolName
                  ? `Tool ${m.toolName} result:\n${m.content}`
                  : m.content,
            },
          ],
        }));
      const payload = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        ...(tools.length > 0
          ? {
              tools: [
                {
                  functionDeclarations: tools.map((t) => ({
                    name: encodeToolName(t.name),
                    description: t.description,
                    parameters: t.parameters,
                  })),
                },
              ],
            }
          : {}),
      };
      const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
      const res = await fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal,
      });
      if (!res.ok) return { text: "", toolCalls: [], error: await readErrorBody(res) };
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              text?: string;
              functionCall?: { name?: string; args?: unknown };
            }>;
          };
        }>;
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const text = parts
        .map((p) => p.text ?? "")
        .filter(Boolean)
        .join("\n")
        .trim();
      if (text && onToken) onToken(text);
      const toolCalls: AiToolCall[] = parts
        .filter((p) => p.functionCall?.name)
        .map((p, i) => ({
          id: `gemini_call_${i + 1}`,
          name: decodeToolName(p.functionCall!.name!, knownActionNames),
          args: safeParseArgs(p.functionCall!.args),
        }));
      return { text, toolCalls };
    }

    // OpenAI / Ollama / Custom OpenAI-compatible
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (apiKey.trim()) headers.authorization = `Bearer ${apiKey.trim()}`;
    const payload = {
      model,
      ...(onToken ? { stream: true } : {}),
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map((m) =>
          m.role === "tool" && m.toolCallId
            ? { role: "tool", tool_call_id: m.toolCallId, content: m.content }
            : { role: m.role === "tool" ? "user" : m.role, content: m.content },
        ),
      ],
      ...(tools.length > 0
        ? {
            tools: tools.map((t) => ({
              type: "function",
              function: {
                name: encodeToolName(t.name),
                description: t.description,
                parameters: t.parameters,
              },
            })),
          }
        : {}),
    };
    const res = await fetchFn(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok) return { text: "", toolCalls: [], error: await readErrorBody(res) };
    if (isEventStream(res)) return await parseOpenAiSse(res, knownActionNames, onToken);
    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };
    const msg = data.choices?.[0]?.message;
    const text = (msg?.content ?? "").trim();
    if (text && onToken) onToken(text);
    const toolCalls: AiToolCall[] = (msg?.tool_calls ?? []).map((tc, i) => ({
      id: tc.id ?? `call_${i + 1}`,
      name: decodeToolName(tc.function?.name ?? "", knownActionNames),
      args: safeParseArgs(tc.function?.arguments),
    }));
    return { text, toolCalls };
  } catch (err) {
    return {
      text: "",
      toolCalls: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
