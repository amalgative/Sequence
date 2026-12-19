/**
 * Multi-turn read-only AI tool execution loop & prompt templates (Track 1).
 *
 * When the model emits only read-only conductor calls (`!requireConfirm && !isMutatingAction`),
 * the loop runs them immediately, appends concise result summaries to the working
 * conversation, and gives the model up to `maxRounds` to synthesize a grounded final reply.
 * Mutating calls (or any call when `requireConfirm` is enabled) always pause as Proposal Cards.
 */

import type { AiChatMessage, AiChatResponse, AiToolCall } from "./aiClient";
import { isMutatingAction, type ConductorToolDescriptor } from "./aiTools";

export const AI_PROMPT_TEMPLATES = [
  "Summarize the critical path",
  "Audit schedule quality & risks",
  "Summarize forensic delay variances",
  "Find resource overloads",
  "Review pending update requests",
  "Draft an executive status note",
  "Check float erosion & baseline slip",
  "Prepare 3-week look-ahead standup",
  "Audit cost & earned value variances",
  "Draft SD → DD → CD → CA phase schedule from brief",
  "Audit Design Board for unstamped & unkeyed items",
  "Draft Report Pack executive cover narrative",
] as const;

export interface LoopProposal {
  readonly call: AiToolCall;
  readonly status: "pending";
}

export interface LoopToolResult {
  readonly name: string;
  readonly summary: string;
}

export interface AssistantTurnOutcome {
  readonly text: string;
  readonly proposals: readonly LoopProposal[];
  readonly results: readonly LoopToolResult[];
  readonly rounds: number;
  readonly error?: string;
}

export interface RunAssistantTurnOptions {
  readonly messages: readonly AiChatMessage[];
  readonly requireConfirm: boolean;
  readonly guardByName: ReadonlyMap<string, ConductorToolDescriptor["guard"]>;
  readonly maxRounds?: number;
  readonly chat: (messages: readonly AiChatMessage[], round: number) => Promise<AiChatResponse>;
  readonly dispatch: (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; result?: unknown; error?: string }>;
}

function summarizeDispatchResult(run: { ok: boolean; result?: unknown; error?: string }): string {
  if (!run.ok) return `Error: ${run.error ?? "Refused"}`;
  const raw = JSON.stringify(run.result ?? null);
  return raw.length > 260 ? `${raw.slice(0, 257)}…` : raw;
}

export async function runAssistantTurn(opts: RunAssistantTurnOptions): Promise<AssistantTurnOutcome> {
  const maxRounds = Math.max(1, Math.min(5, opts.maxRounds ?? 3));
  const working: AiChatMessage[] = [...opts.messages];
  const allProposals: LoopProposal[] = [];
  const allResults: LoopToolResult[] = [];
  let finalText = "";
  let rounds = 0;

  for (let round = 0; round < maxRounds; round += 1) {
    rounds = round + 1;
    const res = await opts.chat(working, round);
    if (res.error) {
      return {
        text: "",
        proposals: allProposals,
        results: allResults,
        rounds,
        error: res.error,
      };
    }

    if (res.text.trim()) finalText = res.text.trim();

    if (res.toolCalls.length === 0) break;

    const roundProposals: LoopProposal[] = [];
    const roundResults: LoopToolResult[] = [];

    for (const call of res.toolCalls) {
      const guard = opts.guardByName.get(call.name);
      if (opts.requireConfirm || isMutatingAction(call.name, guard)) {
        roundProposals.push({ call, status: "pending" });
      } else {
        const run = await opts.dispatch(call.name, call.args);
        roundResults.push({
          name: call.name,
          summary: summarizeDispatchResult(run),
        });
      }
    }

    allProposals.push(...roundProposals);
    allResults.push(...roundResults);

    // Pause immediately when any proposal awaits explicit human confirmation.
    if (roundProposals.length > 0 || roundResults.length === 0) break;
    if (round + 1 >= maxRounds) break;

    const resultLines = roundResults.map((r) => `- ${r.name}: ${r.summary}`).join("\n");
    working.push(
      {
        role: "assistant",
        content: res.text.trim() || `Executed read-only tools: ${roundResults.map((r) => r.name).join(", ")}`,
      },
      {
        role: "user",
        content: `Read-only tool results:\n${resultLines}\n\nProvide a concise, grounded answer based on these results (or propose specific edits if needed).`,
      },
    );
  }

  return {
    text: finalText,
    proposals: allProposals,
    results: allResults,
    rounds,
  };
}

export function formatAssistantTranscriptMarkdown(
  items: readonly { role: string; text: string; results?: readonly { name: string; summary: string }[] }[],
  sheetName = "Schedule",
): string {
  const lines: string[] = [`# AI Assistant Transcript — ${sheetName}`, ""];
  for (const item of items) {
    const heading = item.role === "user" ? "You" : item.role === "error" ? "Notice" : "Assistant";
    lines.push(`## ${heading}`, "", item.text.trim(), "");
    if (item.results && item.results.length > 0) {
      for (const r of item.results) {
        lines.push(`- \`${r.name}\`: ${r.summary}`);
      }
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function formatAssistantTranscriptJson(
  items: readonly unknown[],
  meta: { sheetName: string; provider: string; model: string },
): string {
  return JSON.stringify(
    {
      version: 1,
      sheetName: meta.sheetName,
      provider: meta.provider,
      model: meta.model,
      items,
    },
    null,
    2,
  );
}
