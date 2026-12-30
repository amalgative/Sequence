import { useMemo, useRef, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useSettingsStore } from "../../state/settingsStore";
import { useSecretsStore } from "../../state/secretsStore";
import { openPanel } from "../../model/viewSurfaces";
import { requestSettingsSection } from "../../state/settingsTarget";
import { conductor } from "../../conductor/actions";
import { aiToolsFromManifest, buildScheduleContext } from "../../engine/aiTools";
import { sendAiChat, type AiChatMessage, type AiToolCall } from "../../engine/aiClient";
import {
  AI_PROMPT_TEMPLATES,
  formatAssistantTranscriptJson,
  formatAssistantTranscriptMarkdown,
  runAssistantTurn,
} from "../../engine/aiAssistantLoop";
import { deriveRemoteMcpUrl } from "../../engine/remoteMcpClient";
import { useCollabStore } from "../../state/collabStore";
import { ARTIFACT_FORMATS, saveArtifact } from "../../platform/exportFile";
import { useT } from "../../i18n";

interface ThreadItem {
  readonly id: string;
  readonly role: "user" | "assistant" | "error";
  readonly text: string;
  readonly pendingProposals?: readonly PendingProposal[];
  readonly results?: readonly { readonly name: string; readonly summary: string }[];
}

interface PendingProposal {
  readonly call: AiToolCall;
  readonly status: "pending" | "approved" | "rejected";
  readonly outcome?: string;
}

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  if (parts.length === 1) return text;
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
      <strong key={i}>{p.slice(2, -2)}</strong>
    ) : (
      <span key={i}>{p}</span>
    ),
  );
}

function AssistantMarkdown({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3, lineHeight: 1.45 }}>
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} style={{ height: 4 }} />;
        if (trimmed.startsWith("### ")) {
          return (
            <div key={i} style={{ fontWeight: 700, fontSize: 11, marginTop: 4 }}>
              {renderInlineBold(trimmed.slice(4))}
            </div>
          );
        }
        if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
          const content = trimmed.replace(/^#+\s+/, "");
          return (
            <div key={i} style={{ fontWeight: 700, fontSize: 12, marginTop: 4, color: "var(--text)" }}>
              {renderInlineBold(content)}
            </div>
          );
        }
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <div key={i} style={{ display: "flex", gap: 6, paddingLeft: 4 }}>
              <span style={{ color: "var(--accent)" }}>•</span>
              <span>{renderInlineBold(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <div key={i}>{renderInlineBold(trimmed)}</div>;
      })}
    </div>
  );
}

export function AssistantPanel() {
  const { tr } = useT();
  const ai = useSettingsStore((s) => s.settings.ai);
  const apiKey = useSecretsStore((s) => s.apiKeys[`ai.${ai.provider}`] ?? "");
  const sheet = useSheetStore((s) => s.sheet);
  const derived = useSheetStore((s) => s.derived);
  const selectedRowId = useSheetStore((s) => s.selection.rowId);
  const collabStatus = useCollabStore((s) => s.status);
  const collabServerUrl = useCollabStore((s) => s.serverUrl);
  const remoteMcpUrl = collabStatus === "live" ? deriveRemoteMcpUrl(collabServerUrl) : "";

  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [includeSelectedRow, setIncludeSelectedRow] = useState(true);
  const [includeCriticalPath, setIncludeCriticalPath] = useState(true);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editDrafts, setEditDrafts] = useState<Record<string, string>>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [thread, setThread] = useState<ThreadItem[]>([]);

  const needsSetup = !ai.enabled || (ai.provider !== "ollama" && ai.provider !== "custom" && !apiKey.trim());

  const criticalCount = useMemo(() => {
    if (!derived) return 0;
    let count = 0;
    for (const t of derived.tasks.values()) if (t.critical) count++;
    return count;
  }, [derived]);

  const selectedRowName = useMemo(() => {
    if (!selectedRowId) return null;
    const row = sheet.rows.find((r) => String(r.id) === String(selectedRowId));
    const colId = sheet.columns[0]?.id;
    const val = row && colId ? row.cells[colId] : null;
    return val ? String(val) : String(selectedRowId);
  }, [sheet, selectedRowId]);

  const copyTranscriptMd = async () => {
    const md = formatAssistantTranscriptMarkdown(thread, sheet.name || "Schedule");
    try {
      await navigator.clipboard?.writeText(md);
      setStatusNote("Copied transcript Markdown.");
    } catch {
      setStatusNote("Clipboard unavailable.");
    }
  };

  const exportTranscript = async (format: "md" | "json") => {
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    if (format === "md") {
      const md = formatAssistantTranscriptMarkdown(thread, sheet.name || "Schedule");
      const written = await saveArtifact({
        defaultName: `${stem}-assistant-transcript.md`,
        data: md,
        mime: "text/markdown;charset=utf-8",
        format: { label: "Markdown", extensions: ["md"] },
        title: tr("Export transcript Markdown"),
      });
      setStatusNote(written ? "Exported Markdown transcript." : "Export cancelled.");
    } else {
      const json = formatAssistantTranscriptJson(thread, {
        sheetName: sheet.name || "Schedule",
        provider: ai.provider,
        model: ai.model,
      });
      const written = await saveArtifact({
        defaultName: `${stem}-assistant-transcript.json`,
        data: json,
        mime: "application/json;charset=utf-8",
        format: ARTIFACT_FORMATS.json,
        title: tr("Export transcript JSON"),
      });
      setStatusNote(written ? "Exported JSON transcript." : "Export cancelled.");
    }
  };

  const descriptors = useMemo(
    () =>
      conductor.list().map((entry) => {
        const schema = conductor.manifest().find((m) => m.name === entry.name)?.inputSchema;
        return {
          name: entry.name,
          description: entry.description,
          guard: entry.guard,
          inputSchema: schema as Record<string, unknown> | undefined,
        };
      }),
    [],
  );

  const tools = useMemo(() => aiToolsFromManifest(descriptors), [descriptors]);
  const guardByName = useMemo(
    () => new Map(descriptors.map((d) => [d.name, d.guard])),
    [descriptors],
  );

  const openAiSettings = () => {
    requestSettingsSection({ group: "agent", section: "ai" });
    openPanel("settings");
  };

  const runStudioWorkflow = async (kind: "audit" | "narrative" | "schedule") => {
    if (busy) return;
    setStatusNote(null);
    if (kind === "audit") {
      const r = await conductor.dispatch("studio.auditDesignBoard", {});
      const out = r.ok ? (r.result as { markdown?: string; readinessScore?: number; findingCount?: number }) : null;
      setThread((prev) => [
        ...prev,
        {
          id: `st_${Date.now()}`,
          role: r.ok ? "assistant" : "error",
          text: r.ok ? (out?.markdown ?? "Audit complete.") : (r.error ?? "Audit failed."),
        },
      ]);
      if (r.ok) setStatusNote(`Design Board readiness: ${out?.readinessScore ?? 0}/100.`);
      return;
    }
    if (kind === "narrative") {
      const r = await conductor.dispatch("studio.draftPackNarrative", {});
      const out = r.ok ? (r.result as { markdown?: string; headline?: string }) : null;
      setThread((prev) => [
        ...prev,
        {
          id: `st_${Date.now()}`,
          role: r.ok ? "assistant" : "error",
          text: r.ok ? (out?.markdown ?? "Narrative drafted.") : (r.error ?? "Narrative failed."),
        },
      ]);
      if (r.ok && out?.markdown) {
        void navigator.clipboard?.writeText(out.markdown).catch(() => {});
        setStatusNote("Drafted cover narrative (copied to clipboard).");
      }
      return;
    }
    const brief = input.trim() || `${sheet.name || "Studio Project"} — 24 weeks`;
    const r = await conductor.dispatch("studio.proposePhaseSchedule", { brief, apply: false });
    const out = r.ok ? (r.result as { markdown?: string; startDate?: string }) : null;
    setThread((prev) => [
      ...prev,
      {
        id: `st_${Date.now()}`,
        role: r.ok ? "assistant" : "error",
        text: r.ok ? (out?.markdown ?? "Schedule proposal ready.") : (r.error ?? "Proposal failed."),
        pendingProposals: r.ok
          ? [
              {
                call: {
                  id: `call_sched_${Date.now()}`,
                  name: "studio.proposePhaseSchedule",
                  args: { brief, startDate: out?.startDate, apply: true },
                },
                status: "pending",
              },
            ]
          : undefined,
      },
    ]);
    if (r.ok) setStatusNote("Proposed SD → DD → CD → CA schedule. Click Approve to add sheet.");
  };

  const run5dWorkflow = async (kind: "audit5d" | "vePlan" | "payAppSummary") => {
    const action =
      kind === "audit5d"
        ? "spreadsheet.audit5d"
        : kind === "vePlan"
          ? "spreadsheet.proposeVePlan"
          : "spreadsheet.draftPayAppSummary";
    const r = await conductor.dispatch(action, {});
    const out = r.ok ? (r.result as { markdown?: string; score?: number }) : null;
    setThread((prev) => [
      ...prev,
      {
        id: `w5d_${Date.now()}`,
        role: r.ok ? "assistant" : "error",
        text: r.ok ? (out?.markdown ?? "5D workflow complete.") : (r.error ?? "5D workflow failed."),
      },
    ]);
    if (r.ok) {
      setStatusNote(
        kind === "audit5d"
          ? `5D Workbook health score: ${out?.score ?? 100}/100.`
          : kind === "vePlan"
            ? "Prepared 5D VE savings & Goal-Seek plan."
            : "Drafted Pay-App certification summary.",
      );
    }
  };

  const askAssistant = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || busy) return;
    setInput("");
    const userItem: ThreadItem = { id: `u_${Date.now()}`, role: "user", text: trimmed };
    const nextThread = [...thread, userItem];
    setThread(nextThread);
    setBusy(true);
    setStreamingText("");
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const context = buildScheduleContext(
        sheet,
        derived,
        selectedRowId ? String(selectedRowId) : null,
        { includeSelectedRow, includeCriticalPath },
      );
      const systemPrompt =
        "You are the Amalgative Sequence scheduling assistant. Be concise and grounded in the schedule state.\n" +
        context;
      const history: AiChatMessage[] = nextThread
        .filter((t) => t.role === "user" || t.role === "assistant")
        .slice(-10)
        .map((t) => ({ role: t.role as "user" | "assistant", content: t.text }));

      const res = await runAssistantTurn({
        messages: history,
        requireConfirm: ai.requireConfirm,
        guardByName,
        maxRounds: 3,
        chat: (turnMessages) => {
          setStreamingText("");
          return sendAiChat({
            config: ai,
            apiKey,
            systemPrompt,
            messages: turnMessages,
            tools,
            signal: controller.signal,
            onToken: (delta) => setStreamingText((prev) => prev + delta),
          });
        },
        dispatch: (name, args) => conductor.dispatch(name, args),
      });

      if (res.error) {
        setThread((prev) => [
          ...prev,
          { id: `e_${Date.now()}`, role: "error", text: res.error! },
        ]);
        return;
      }

      const proposals: PendingProposal[] = res.proposals.map((p) => ({
        call: p.call,
        status: "pending",
      }));

      setThread((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text:
            res.text ||
            (proposals.length > 0
              ? "Review the proposed schedule action(s) below."
              : res.results.length > 0
                ? "Ran read-only schedule queries."
                : "(No response text returned.)"),
          pendingProposals: proposals.length > 0 ? proposals : undefined,
          results: res.results.length > 0 ? [...res.results] : undefined,
        },
      ]);
    } finally {
      abortRef.current = null;
      setStreamingText("");
      setBusy(false);
    }
  };

  const resolveProposal = async (itemId: string, idx: number, approve: boolean) => {
    const target = thread.find((t) => t.id === itemId)?.pendingProposals?.[idx];
    if (!target || target.status !== "pending") return;

    const key = `${itemId}:${idx}`;
    let runArgs = target.call.args;
    if (approve && editDrafts[key] !== undefined) {
      try {
        const parsed = JSON.parse(editDrafts[key]!) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setEditError("Arguments must be a JSON object.");
          return;
        }
        runArgs = parsed as Record<string, unknown>;
        setEditError(null);
      } catch {
        setEditError("Invalid JSON in proposal arguments.");
        return;
      }
    }

    let outcome = "Dismissed";
    if (approve) {
      const res = await conductor.dispatch(target.call.name, runArgs);
      outcome = res.ok
        ? `Applied: ${target.call.name}`
        : `Refused: ${res.error ?? "Action refused"}`;
    }
    if (editingKey === key) setEditingKey(null);
    setThread((prev) =>
      prev.map((item) => {
        if (item.id !== itemId || !item.pendingProposals) return item;
        return {
          ...item,
          pendingProposals: item.pendingProposals.map((p, i) =>
            i === idx
              ? { ...p, call: { ...p.call, args: runArgs }, status: approve ? "approved" : "rejected", outcome }
              : p,
          ),
        };
      }),
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: 10, gap: 10, fontSize: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4, flexWrap: "wrap" }}>
        <strong>{tr("AI Assistant")}</strong>
        <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
          <button
            type="button"
            className="tool"
            data-ai-copy-transcript
            disabled={thread.length === 0}
            onClick={() => void copyTranscriptMd()}
            style={{ fontSize: 10, padding: "2px 6px" }}
          >
            {tr("Copy MD")}
          </button>
          <button
            type="button"
            className="tool"
            data-ai-export-md
            disabled={thread.length === 0}
            onClick={() => void exportTranscript("md")}
            style={{ fontSize: 10, padding: "2px 6px" }}
          >
            {tr("Export MD…")}
          </button>
          <button
            type="button"
            className="tool"
            data-ai-export-json
            disabled={thread.length === 0}
            onClick={() => void exportTranscript("json")}
            style={{ fontSize: 10, padding: "2px 6px" }}
          >
            {tr("Export JSON…")}
          </button>
          <button
            type="button"
            className="tool"
            data-ai-clear-thread
            disabled={thread.length === 0 || busy}
            onClick={() => {
              setThread([]);
              setStatusNote("Cleared conversation.");
            }}
            style={{ fontSize: 10, padding: "2px 6px" }}
          >
            {tr("Clear")}
          </button>
          <button
            type="button"
            className="tool"
            onClick={openAiSettings}
            style={{ fontSize: 11, padding: "2px 8px" }}
          >
            {tr("AI Settings…")}
          </button>
        </div>
      </div>

      {statusNote && (
        <div data-ai-status role="status" aria-live="polite" style={{ fontSize: 10, color: "var(--accent)" }}>
          {statusNote}
        </div>
      )}

      <div
        data-studio-workflows
        style={{
          display: "flex",
          gap: 4,
          flexWrap: "wrap",
          padding: "6px 8px",
          borderRadius: 6,
          border: "1px solid var(--border)",
          background: "var(--bg-panel)",
        }}
      >
        <span style={{ fontSize: 10, fontWeight: 700, color: "var(--text-dim)", width: "100%", textTransform: "uppercase" }}>
          {tr("Studio Workflows")}
        </span>
        <button type="button" className="tool" style={{ fontSize: 10, padding: "2px 7px" }} onClick={() => void runStudioWorkflow("audit")}>
          {tr("Audit Design Board")}
        </button>
        <button type="button" className="tool" style={{ fontSize: 10, padding: "2px 7px" }} onClick={() => void runStudioWorkflow("narrative")}>
          {tr("Draft Cover Narrative")}
        </button>
        <button type="button" className="tool" style={{ fontSize: 10, padding: "2px 7px" }} onClick={() => void runStudioWorkflow("schedule")}>
          {tr("Propose SD–CA Schedule")}
        </button>
        <button type="button" className="tool" data-workflow-audit-5d style={{ fontSize: 10, padding: "2px 7px" }} onClick={() => void run5dWorkflow("audit5d")}>
          {tr("Audit 5D Workbook")}
        </button>
        <button type="button" className="tool" data-workflow-ve-plan style={{ fontSize: 10, padding: "2px 7px" }} onClick={() => void run5dWorkflow("vePlan")}>
          {tr("VE Savings Plan")}
        </button>
        <button type="button" className="tool" data-workflow-payapp-summary style={{ fontSize: 10, padding: "2px 7px" }} onClick={() => void run5dWorkflow("payAppSummary")}>
          {tr("Draft Pay-App Summary")}
        </button>
      </div>

      {remoteMcpUrl && (
        <div
          data-remote-mcp-status
          style={{
            fontSize: 10,
            color: "var(--accent)",
            padding: "3px 7px",
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
          }}
        >
          Remote MCP: {remoteMcpUrl}
        </div>
      )}

      {needsSetup && (
        <div
          data-ai-setup-banner
          style={{
            padding: "8px 10px",
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "var(--bg-panel)",
            fontSize: 11,
            color: "var(--text-dim)",
            lineHeight: 1.45,
          }}
        >
          {!ai.enabled
            ? "Enable AI Assistant and choose a provider/model in Settings ▸ Agent ▸ AI to chat with your schedule."
            : `Add your API key for ${ai.provider} in Settings ▸ Agent ▸ AI.`}
          <div style={{ marginTop: 6 }}>
            <button type="button" className="tool" onClick={openAiSettings}>
              Open Settings ▸ Agent ▸ AI
            </button>
          </div>
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
        <span style={{ fontSize: 10, color: "var(--text-dim)" }}>Context:</span>
        <button
          type="button"
          className="tool"
          aria-pressed={includeSelectedRow}
          data-ai-context="selectedRow"
          onClick={() => setIncludeSelectedRow((v) => !v)}
          style={{
            fontSize: 10,
            padding: "1px 6px",
            borderColor: includeSelectedRow ? "var(--accent)" : undefined,
            color: includeSelectedRow ? "var(--accent)" : "var(--text-dim)",
          }}
        >
          Selected row
        </button>
        <button
          type="button"
          className="tool"
          aria-pressed={includeCriticalPath}
          data-ai-context="criticalPath"
          onClick={() => setIncludeCriticalPath((v) => !v)}
          style={{
            fontSize: 10,
            padding: "1px 6px",
            borderColor: includeCriticalPath ? "var(--accent)" : undefined,
            color: includeCriticalPath ? "var(--accent)" : "var(--text-dim)",
          }}
        >
          Critical path
        </button>
        <span
          data-ai-context-summary
          style={{
            fontSize: 10,
            color: "var(--text-dim)",
            border: "1px solid var(--border)",
            borderRadius: 3,
            padding: "1px 6px",
          }}
        >
          {ai.provider}/{ai.model || "default"} · {sheet.rows.length} {tr("rows")} · {criticalCount} {tr("critical")}
          {includeSelectedRow && selectedRowName ? ` · ${selectedRowName}` : ""}
        </span>
      </div>

      <details open={thread.length === 0} style={{ fontSize: 11 }}>
        <summary style={{ cursor: "pointer", fontSize: 10, color: "var(--text-dim)", marginBottom: 4 }}>
          {tr("Prompt templates")} ({AI_PROMPT_TEMPLATES.length})
        </summary>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {AI_PROMPT_TEMPLATES.map((q) => (
            <button
              key={q}
              type="button"
              className="tool"
              data-ai-quick-prompt={q}
              onClick={() => void askAssistant(q)}
              style={{ fontSize: 11, padding: "2px 7px" }}
            >
              {q}
            </button>
          ))}
        </div>
      </details>

      <div
        data-ai-thread
        style={{
          flex: "1 1 auto",
          minHeight: 120,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          border: "1px solid var(--border)",
          borderRadius: 4,
          padding: 8,
          background: "var(--bg-app)",
        }}
      >
        {thread.length === 0 ? (
          <div style={{ color: "var(--text-dim)", fontSize: 11 }}>
            Ask questions about your critical path, constraints, float, or propose edits with confirmation before any change applies.
          </div>
        ) : (
          thread.map((item) => (
            <div
              key={item.id}
              style={{
                padding: "6px 8px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background:
                  item.role === "user"
                    ? "color-mix(in srgb, var(--accent) 12%, transparent)"
                    : item.role === "error"
                      ? "color-mix(in srgb, var(--danger, #e5534b) 14%, transparent)"
                      : "var(--bg-panel)",
                fontSize: 11,
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 3, fontSize: 10, color: "var(--text-dim)" }}>
                {item.role === "user" ? "You" : item.role === "error" ? "Notice" : "Assistant"}
              </div>
              {item.role === "assistant" ? (
                <AssistantMarkdown text={item.text} />
              ) : (
                <div style={{ whiteSpace: "pre-wrap" }}>{item.text}</div>
              )}
              {item.results && (
                <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 4 }}>
                  {item.results.map((r, i) => (
                    <div key={i} style={{ fontSize: 10, color: "var(--text-dim)" }}>
                      ✓ {r.name}: {r.summary}
                    </div>
                  ))}
                </div>
              )}
              {item.pendingProposals && (
                <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 6 }}>
                  {item.pendingProposals.map((p, i) => {
                    const key = `${item.id}:${i}`;
                    const isEditing = editingKey === key;
                    return (
                      <div
                        key={p.call.id}
                        style={{
                          padding: 6,
                          borderRadius: 3,
                          border: "1px solid var(--border)",
                          background: "var(--bg-app)",
                        }}
                      >
                        <div style={{ fontWeight: 600, marginBottom: 2 }}>{p.call.name}</div>
                        {isEditing ? (
                          <div style={{ marginBottom: 5 }}>
                            <textarea
                              aria-label="Edit proposal arguments JSON"
                              rows={3}
                              value={editDrafts[key] ?? JSON.stringify(p.call.args, null, 2)}
                              onChange={(e) => {
                                setEditError(null);
                                setEditDrafts((prev) => ({ ...prev, [key]: e.target.value }));
                              }}
                              style={{
                                width: "100%",
                                boxSizing: "border-box",
                                fontFamily: "monospace",
                                fontSize: 10,
                                background: "var(--bg-input, var(--bg-panel))",
                                color: "var(--text)",
                                border: "1px solid var(--border)",
                                borderRadius: 3,
                                padding: 4,
                              }}
                            />
                            {editError && (
                              <div style={{ fontSize: 10, color: "var(--danger, #e5534b)" }}>{editError}</div>
                            )}
                          </div>
                        ) : (
                          <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 5 }}>
                            {editDrafts[key] ?? JSON.stringify(p.call.args)}
                          </div>
                        )}
                        {p.status === "pending" ? (
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button type="button" className="tool" onClick={() => void resolveProposal(item.id, i, true)}>
                              Approve & run
                            </button>
                            <button
                              type="button"
                              className="tool"
                              onClick={() => {
                                setEditError(null);
                                if (!isEditing && editDrafts[key] === undefined) {
                                  setEditDrafts((prev) => ({
                                    ...prev,
                                    [key]: JSON.stringify(p.call.args, null, 2),
                                  }));
                                }
                                setEditingKey(isEditing ? null : key);
                              }}
                            >
                              {isEditing ? "Done editing" : "Edit args"}
                            </button>
                            <button type="button" className="tool" onClick={() => void resolveProposal(item.id, i, false)}>
                              Reject
                            </button>
                          </div>
                        ) : (
                          <div style={{ fontSize: 10, color: "var(--accent)" }}>{p.outcome}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))
        )}
        {busy && streamingText && (
          <div
            data-ai-streaming
            style={{
              padding: "6px 8px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              fontSize: 11,
              whiteSpace: "pre-wrap",
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: 3, fontSize: 10, color: "var(--text-dim)" }}>
              Assistant (streaming…)
            </div>
            <div>{streamingText}</div>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void askAssistant(input);
        }}
        style={{ display: "flex", gap: 6 }}
      >
        <input
          type="text"
          aria-label="Ask AI Assistant"
          placeholder={busy ? "Thinking…" : "Ask about schedule, risks, or changes…"}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={busy}
          style={{
            flex: "1 1 auto",
            minWidth: 0,
            background: "var(--bg-input, transparent)",
            border: "1px solid var(--border)",
            borderRadius: 3,
            color: "var(--text)",
            padding: "5px 8px",
            fontSize: 12,
          }}
        />
        {busy ? (
          <button
            type="button"
            className="tool"
            onClick={() => abortRef.current?.abort()}
          >
            Stop
          </button>
        ) : (
          <button type="submit" className="tool" disabled={!input.trim()}>
            Send
          </button>
        )}
      </form>
    </div>
  );
}
