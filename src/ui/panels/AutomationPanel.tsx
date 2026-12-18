import { useMemo, useRef, useState } from "react";
import { useSheetStore } from "../../store/sheetStore";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { conductor } from "../../conductor/actions";
import { sentenceNames } from "../../conductor/automation";
import type { AutomationDryRunResult } from "../../engine/automation";
import { saveArtifact } from "../../platform/exportFile";
import { Select } from "../../common/Select";
import { useT } from "../../i18n";
import {
  ACTION_KINDS,
  AUTOMATION_LINK_TYPES,
  AutomationRuleSchema,
  TRIGGER_KINDS,
  UNAVAILABLE_ACTIONS,
  UNAVAILABLE_TRIGGERS,
  type AutomationRun,
} from "../../model/automation";
import { ruleSentence } from "../../model/automationSentence";
import { isDerived, isDerivedColumn } from "../../model/column";
import { WEEKDAY_NAMES } from "../../model/dates";
import { QUALITY_CHECKS } from "../../model/qualityChecks";
import { evaluateApprovalOutcome, type WorkflowRequest } from "../../model/workflowRequest";
import { rowLabel } from "../../model/rowLabel";
import { specRef } from "../../specRef";

/**
 * §11 — the Automation panel: write a rule, read it back as a sentence, order it, switch it on and
 * off, run it by hand, and see what every run touched.
 *
 * ⚠ Every change goes through the CONDUCTOR (`automation.save`, `.enable`, `.reorder`, `.delete`,
 * `.run`) — the doors an agent uses (invariant 9). The panel holds a DRAFT only; the sentence under it
 * is rendered from the draft by the same function that renders a saved rule, so what you read is what
 * will be saved.
 * ⚠ §11.4's actions this build cannot do are LISTED, greyed, with their reason (owner's ruling) —
 * never silently absent.
 */

type Draft = { id?: string; name: string; enabled: boolean; trigger: Record<string, unknown>; conditions: { combinator: "and" | "or"; groups: { combinator: "and" | "or"; conditions: { columnId: string; op: string; value?: unknown }[] }[] }; actions: Record<string, unknown>[] };

const TRIGGER_LABEL: Record<string, string> = {
  rowAdded: "A row is added",
  rowChanged: "A row changes",
  valueChanged: "A column's value changes to or from…",
  dateReached: "A date is reached, or N days before or after",
  recurring: "On a schedule — daily, weekly, monthly",
  qualityCheck: "The quality check runs",
  datesMoved: "A row's dates move by more than N days",
  requestSubmitted: "An update request is submitted",
  approvalDecided: "An approval request is decided",
};
const ACTION_LABEL: Record<string, string> = {
  alert: "Alert someone (in-app)",
  setCell: "Set a cell — a value, or =formula for its result",
  assignOwner: "Assign an owner",
  assignResource: "Assign a resource",
  lockRow: "Lock or unlock the row",
  comment: "Post a comment (@name mentions)",
  baseline: "Record a baseline",
  snapshot: "Take a snapshot of a report or dashboard",
  producePack: "Produce a report pack",
  moveRow: "Move the row to another sheet",
  copyRow: "Copy the row to another sheet",
  createLinkedRow: "Create a linked row on another sheet",
  requestUpdate: "Request an update (in-app form)",
  requestApproval: "Request an approval (approve/reject)",
};
const OPS = [
  ["equals", "is"],
  ["notEquals", "is not"],
  ["contains", "contains"],
  ["notContains", "does not contain"],
  ["greaterThan", "is more than"],
  ["lessThan", "is less than"],
  ["between", "is between (a, b)"],
  ["isEmpty", "is empty"],
  ["isNotEmpty", "is not empty"],
] as const;

const starterTrigger = (kind: string): Record<string, unknown> =>
  kind === "rowChanged" ? { kind, columnIds: [] }
  : kind === "valueChanged" ? { kind, columnId: "", from: null, to: null }
  : kind === "dateReached" ? { kind, columnId: "", offsetDays: 0, time: "08:00" }
  : kind === "recurring" ? { kind, every: "day", weekday: 1, dayOfMonth: 1, time: "08:00", workingDaysOnly: false }
  : kind === "qualityCheck" ? { kind, check: null, onlyWhenFailing: true }
  : kind === "datesMoved" ? { kind, days: 5, measure: "either" }
  : kind === "requestSubmitted" ? { kind, ruleId: null }
  : kind === "approvalDecided" ? { kind, outcome: "any" }
  : { kind };

const starterAction = (kind: string): Record<string, unknown> =>
  kind === "alert" ? { kind, to: { owner: true, me: true, people: [] }, message: "{row}: " }
  : kind === "setCell" ? { kind, columnId: "", value: "" }
  : kind === "assignOwner" ? { kind, owner: "" }
  : kind === "assignResource" ? { kind, resourceId: "", units: 100 }
  : kind === "lockRow" ? { kind, locked: true }
  : kind === "comment" ? { kind, body: "" }
  : kind === "baseline" ? { kind, name: "Automatic — {today}" }
  : kind === "snapshot" ? { kind, source: "report", sourceId: "" }
  : kind === "moveRow" || kind === "copyRow" ? { kind, targetSheetId: "" }
  : kind === "createLinkedRow" ? { kind, targetSheetId: "", linkType: "FS", lagDays: 0 }
  : kind === "requestUpdate" ? { kind, to: { owner: true, me: false, people: [] }, columnIds: [], message: "Please update {row}" }
  : kind === "requestApproval" ? { kind, approvers: ["Project Manager"], mode: "parallel", approvedValue: "Approved", rejectedValue: "Rejected", lockOnApprove: true, message: "Approval requested for {row}" }
  : { kind, packId: "" };

const blank = (): Draft => ({ name: "", enabled: true, trigger: starterTrigger("valueChanged"), conditions: { combinator: "and", groups: [] }, actions: [starterAction("alert")] });

const OUTCOME: Record<string, string> = { ran: "Ran", paused: "Paused — asked you", declined: "Declined", skipped: "Skipped", stopped: "Stopped (chain too deep)", failed: "Could not act" };

export function AutomationPanel() {
  const { tr } = useT();
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const pool = useResourcePoolStore((s) => s.pool);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [dryRunResult, setDryRunResult] = useState<AutomationDryRunResult | null>(null);
  const [historyOf, setHistoryOf] = useState<string | "all" | null>(null);
  const [showRequests, setShowRequests] = useState(false);
  const [autoSearch, setAutoSearch] = useState("");
  const [autoFilter, setAutoFilter] = useState<"all" | "enabled" | "paused">("all");
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const rules = sheet.automations ?? [];
  const requests = sheet.workflowRequests ?? [];
  const pendingCount = requests.filter((r) => r.status === "pending").length;
  const names = useMemo(() => sentenceNames(sheet), [sheet, sheets, pool]); // eslint-disable-line react-hooks/exhaustive-deps
  const columnOptions = sheet.columns.map((c) => ({ value: c.id as string, label: c.name }));
  const writable = sheet.columns.filter((c) => !isDerivedColumn(c) && !isDerived(c.type)).map((c) => ({ value: c.id as string, label: c.name }));
  const dateColumns = sheet.columns.filter((c) => c.type === "date" || c.system === "start" || c.system === "finish").map((c) => ({ value: c.id as string, label: c.name }));
  const siblingSheets = sheets.filter((s) => s.id !== sheet.id).map((s) => ({ value: s.id as string, label: s.name }));
  const allSheets = sheets.map((s) => ({ value: s.id as string, label: s.id === sheet.id ? `${s.name} (this sheet)` : s.name }));

  const dispatch = async (name: string, params: Record<string, unknown>) => {
    const r = await conductor.dispatch(name, params);
    const res = (r.ok ? r.result : { error: r.error }) as Record<string, unknown> & { error?: string };
    if (res?.error) setMessage({ text: res.error, error: true });
    return res;
  };

  const save = async () => {
    if (!draft) return;
    const { id, ...rest } = draft;
    const res = await dispatch("automation.save", { ...(id ? { id } : {}), ...rest, name: draft.name.trim() });
    if (res.error) return;
    setMessage({ text: `Saved “${draft.name.trim()}”.` });
    setDraft(null);
  };

  // The draft's own sentence — rendered by the function that renders a saved rule.
  const preview = useMemo(() => {
    if (!draft) return null;
    const parsed = AutomationRuleSchema.safeParse({ ...draft, id: "aut_preview", name: draft.name || "draft" });
    return parsed.success ? ruleSentence(parsed.data, names) : "Finish the fields above to read the rule back.";
  }, [draft, names]);

  const setTrigger = (patch: Record<string, unknown>) => draft && setDraft({ ...draft, trigger: { ...draft.trigger, ...patch } });
  const setAction = (i: number, patch: Record<string, unknown>) => draft && setDraft({ ...draft, actions: draft.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const setGroups = (groups: Draft["conditions"]["groups"]) => draft && setDraft({ ...draft, conditions: { ...draft.conditions, groups } });

  const autoQuery = autoSearch.trim().toLowerCase();
  const visibleRules = rules
    .map((rule, idx) => ({ rule, idx }))
    .filter(({ rule }) => {
      if (autoFilter === "enabled" && !rule.enabled) return false;
      if (autoFilter === "paused" && rule.enabled) return false;
      if (autoQuery) {
        const hay = `${rule.name} ${ruleSentence(rule, names)}`.toLowerCase();
        if (!hay.includes(autoQuery)) return false;
      }
      return true;
    });

  const exportAutomationsJson = async () => {
    const stem = (sheet.name || "automations").replace(/[^\w-]+/g, "_") || "automations";
    const json = JSON.stringify(rules, null, 2);
    await saveArtifact({
      defaultName: `${stem}-automations.json`,
      data: json,
      mime: "application/json",
      format: { label: "Sequence Automation Rules (.json)", extensions: ["json"] },
      title: "Export automation rules JSON",
    });
    setMessage({ text: `Exported ${rules.length} automation rule${rules.length === 1 ? "" : "s"}.` });
  };

  const importAutomationsJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsedJson = JSON.parse(await file.text());
      const items = Array.isArray(parsedJson) ? parsedJson : [parsedJson];
      let added = 0;
      for (const item of items) {
        const res = AutomationRuleSchema.safeParse({
          ...(typeof item === "object" && item ? item : {}),
          id: "aut_import_tmp",
        });
        if (!res.success) continue;
        const { id: _ignored, ...rest } = res.data;
        const saved = await dispatch("automation.save", rest as Record<string, unknown>);
        if (!saved.error) added++;
      }
      setMessage({
        text: added > 0 ? `Imported ${added} automation rule${added === 1 ? "" : "s"}.` : "No valid automation rules found in file.",
        error: added === 0,
      });
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "Could not parse automation JSON.", error: true });
    }
  };

  return (
    <div className="rail-panel-body">
      <div className="rail-card" style={{ gap: 6 }}>
        <div className="rail-card-head">Workflow rules{specRef("§11")}</div>
        <div style={{ color: "var(--text-dim)", fontSize: 11, lineHeight: 1.45 }}>
          Each rule is a trigger, conditions and actions, read back as a sentence. Rules run top to bottom; what a rule does is an ordinary edit — one undo step, in the history — and a rule that would act on many rows at once asks first.
        </div>
        {!draft && historyOf === null && !showRequests && (
          <>
            <div className="rail-row">
              <button className="rail-btn rail-btn-primary" onClick={() => (setDraft(blank()), setMessage(null))}>
                {tr("New rule")}
              </button>
              <button className="rail-btn" onClick={() => setHistoryOf("all")}>
                {tr("History")}
              </button>
              <button className="rail-btn" data-automation-requests-tab onClick={() => setShowRequests(true)}>
                {tr("Workflow requests")}{pendingCount > 0 ? ` (${pendingCount})` : ""}
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 2 }}>
              <input
                type="search"
                data-automation-search
                aria-label={tr("Search automations")}
                placeholder={tr("Search automations…")}
                value={autoSearch}
                onChange={(e) => setAutoSearch(e.target.value)}
                className="rail-input"
              />
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                {(
                  [
                    ["all", tr("All")],
                    ["enabled", tr("Enabled")],
                    ["paused", tr("Paused")],
                  ] as const
                ).map(([key, label]) => {
                  const active = autoFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      data-automation-filter={key}
                      aria-pressed={active}
                      onClick={() => setAutoFilter(key)}
                      className="rail-btn"
                      style={{
                        fontSize: 10,
                        padding: "2px 7px",
                        minHeight: 22,
                        borderColor: active ? "var(--accent)" : undefined,
                        color: active ? "var(--accent)" : undefined,
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
                <span style={{ flex: 1 }} />
                <button
                  type="button"
                  data-automation-export-json
                  onClick={() => void exportAutomationsJson()}
                  className="rail-btn"
                  style={{ fontSize: 10, padding: "2px 7px", minHeight: 22 }}
                >
                  {tr("Export JSON…")}
                </button>
                <button
                  type="button"
                  data-automation-import-json
                  onClick={() => importInputRef.current?.click()}
                  className="rail-btn"
                  style={{ fontSize: 10, padding: "2px 7px", minHeight: 22 }}
                >
                  {tr("Import JSON…")}
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  hidden
                  aria-label={tr("Import automation rules JSON")}
                  onChange={(e) => {
                    void importAutomationsJson(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>
          </>
        )}
      </div>
      {message && (
        <div className="rail-card" role={message.error ? "alert" : "status"} style={{ color: message.error ? "var(--danger)" : "var(--text)", fontSize: 11 }}>
          {message.text}
        </div>
      )}
      {dryRunResult && (
        <div
          data-automation-dry-run-result
          className="rail-card"
          style={{ gap: 5, borderColor: dryRunResult.wouldPause ? "var(--warning, #d08b00)" : "var(--accent)", fontSize: 11 }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <strong style={{ color: "var(--text)" }}>
              {tr("Dry-run")}: {dryRunResult.ruleName}
            </strong>
            <button type="button" className="tool" onClick={() => setDryRunResult(null)}>
              ×
            </button>
          </div>
          <div style={{ color: dryRunResult.wouldPause ? "var(--warning, var(--text))" : "var(--text-dim)" }}>
            {dryRunResult.note}
          </div>
          {dryRunResult.matchedRows.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {dryRunResult.matchedRows.slice(0, 8).map((row) => (
                <button
                  key={row.rowId}
                  type="button"
                  className="tool"
                  onClick={() => useSheetStore.getState().select(row.rowId as never, null)}
                  style={{ fontSize: 10, padding: "1px 6px" }}
                  title={tr("Select this row in the schedule")}
                >
                  {row.label}
                </button>
              ))}
              {dryRunResult.matchedRows.length > 8 && (
                <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
                  +{dryRunResult.matchedRows.length - 8} {tr("more")}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {!draft && historyOf === null && !showRequests &&
        visibleRules.map(({ rule, idx: i }) => (
          <div key={rule.id} data-automation-rule={rule.name} className="rail-card" style={{ gap: 6 }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ color: "var(--text-dim)" }}>{i + 1}.</span>
              <input type="checkbox" aria-label={`${rule.name} on`} checked={rule.enabled} onChange={(e) => void dispatch("automation.enable", { ruleId: rule.id, enabled: e.target.checked })} />
              <strong style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{rule.name}</strong>
              <button className="rail-btn" style={{ padding: "2px 6px", minHeight: 22 }} aria-label={`Move ${rule.name} up`} disabled={i === 0} onClick={() => void dispatch("automation.reorder", { ruleId: rule.id, position: i })}>
                ↑
              </button>
              <button className="rail-btn" style={{ padding: "2px 6px", minHeight: 22 }} aria-label={`Move ${rule.name} down`} disabled={i === rules.length - 1} onClick={() => void dispatch("automation.reorder", { ruleId: rule.id, position: i + 2 })}>
                ↓
              </button>
            </div>
            <div data-rule-sentence style={{ lineHeight: 1.45, opacity: rule.enabled ? 1 : 0.6 }}>{ruleSentence(rule, names)}</div>
            <div className="rail-row">
              <button
                className="rail-btn"
                onClick={async () => {
                  const res = await dispatch("automation.run", { ruleId: rule.id });
                  if (!res.error) setMessage({ text: `“${rule.name}” ${res.outcome === "paused" ? "is waiting for you — it would act on many rows" : `ran on ${res.rows} row${res.rows === 1 ? "" : "s"}`}. Undo takes it back.` });
                }}
              >
                Run now
              </button>
              <button
                type="button"
                className="rail-btn"
                data-automation-dry-run={rule.id}
                onClick={async () => {
                  const res = await conductor.dispatch("automation.dryRun", { ruleId: rule.id });
                  if (!res.ok) setMessage({ text: res.error, error: true });
                  else {
                    const out = res.result as AutomationDryRunResult & { error?: string };
                    if (out.error) setMessage({ text: out.error, error: true });
                    else setDryRunResult(out);
                  }
                }}
              >
                {tr("Test")}
              </button>
              <button className="rail-btn" onClick={() => (setDraft({ ...(rule as unknown as Draft), id: rule.id }), setMessage(null))}>
                Edit
              </button>
              <button
                type="button"
                className="rail-btn"
                data-automation-duplicate={rule.id}
                onClick={async () => {
                  const { id: _ignored, ...rest } = rule;
                  const res = await dispatch("automation.save", {
                    ...rest,
                    name: `${rule.name} (copy)`,
                    enabled: false,
                  } as Record<string, unknown>);
                  if (!res.error) setMessage({ text: `Duplicated “${rule.name}”.` });
                }}
              >
                {tr("Duplicate")}
              </button>
              <button className="rail-btn" onClick={() => setHistoryOf(rule.id)}>
                History
              </button>
              <button
                className="rail-btn"
                aria-label={`Delete ${rule.name}`}
                onClick={async () => {
                  const res = await dispatch("automation.delete", { ruleId: rule.id });
                  if (!res.error) setMessage({ text: `Deleted “${rule.name}”. Its history stays; undo brings it back.` });
                }}
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      {!draft && historyOf === null && !showRequests && rules.length === 0 && (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11 }}>No rules on this sheet yet.</div>
      )}
      {!draft && historyOf === null && !showRequests && rules.length > 0 && visibleRules.length === 0 && (
        <div className="rail-card" style={{ color: "var(--text-dim)", fontSize: 11 }}>
          {tr("No automations match the active filter.")}
        </div>
      )}

      {!draft && showRequests && (
        <WorkflowRequestsView
          requests={requests}
          writable={writable}
          rowOptions={sheet.rows.slice(0, 60).map((r) => ({ value: String(r.id), label: rowLabel(sheet.rows, sheet.columns, String(r.id)) }))}
          onBack={() => setShowRequests(false)}
          onCreateRequest={async (params) => {
            const res = await dispatch("automation.createRequest", params);
            if (!res.error) setMessage({ text: "Created workflow request." });
            return !res.error;
          }}
          onSubmitUpdate={async (requestId, values, comment) => {
            const res = await dispatch("automation.respondUpdate", { requestId, values, comment });
            if (!res.error) setMessage({ text: "Submitted update response." });
            return !res.error;
          }}
          onSubmitApproval={async (requestId, approver, decision, comment) => {
            const res = await dispatch("automation.respondApproval", { requestId, approver, decision, comment });
            if (!res.error) setMessage({ text: `Recorded approval decision (${String(res.status ?? decision)}).` });
            return !res.error;
          }}
        />
      )}

      {!draft && historyOf !== null && !showRequests && <RunHistory runs={(sheet.automationRuns ?? []).filter((r) => historyOf === "all" || r.ruleId === historyOf)} title={historyOf === "all" ? "Every rule" : (rules.find((r) => r.id === historyOf)?.name ?? "Deleted rule")} onBack={() => setHistoryOf(null)} />}

      {draft && (
        <div style={{ padding: "6px 12px", display: "grid", gap: 8 }}>
          <label style={lab}>
            Name
            <input aria-label="Rule name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} style={field} />
          </label>

          <fieldset style={box}>
            <legend>When</legend>
            <div style={{ display: "grid", gap: 4 }}>
              <Select
                ariaLabel="Trigger"
                value={String(draft.trigger.kind)}
                options={[...TRIGGER_KINDS.map((k) => ({ value: k as string, label: TRIGGER_LABEL[k] })), ...UNAVAILABLE_TRIGGERS.map((u) => ({ value: u.kind, label: `${u.label} — not here: ${u.reason}`, disabled: true }))]}
                onChange={(v) => setDraft({ ...draft, trigger: starterTrigger(v) })}
              />
              <TriggerFields trigger={draft.trigger} set={setTrigger} columns={columnOptions} dateColumns={dateColumns} />
            </div>
          </fieldset>

          <fieldset style={box}>
            <legend>If (optional)</legend>
            <div style={{ display: "grid", gap: 6 }}>
              {draft.conditions.groups.length > 1 && (
                <label style={check}>
                  Groups combine with
                  <Select ariaLabel="Groups combine with" value={draft.conditions.combinator} options={[{ value: "and", label: "AND — every group" }, { value: "or", label: "OR — any group" }]} onChange={(v) => setDraft({ ...draft, conditions: { ...draft.conditions, combinator: v as "and" | "or" } })} />
                </label>
              )}
              {draft.conditions.groups.map((g, gi) => (
                <div key={gi} style={{ ...box, display: "grid", gap: 4 }}>
                  <div style={check}>
                    Group {gi + 1}:
                    <Select ariaLabel={`Group ${gi + 1} combinator`} value={g.combinator} options={[{ value: "and", label: "all of" }, { value: "or", label: "any of" }]} onChange={(v) => setGroups(draft.conditions.groups.map((x, j) => (j === gi ? { ...x, combinator: v as "and" | "or" } : x)))} />
                    <button className="tool" onClick={() => setGroups(draft.conditions.groups.filter((_, j) => j !== gi))}>
                      Remove group
                    </button>
                  </div>
                  {g.conditions.map((c, ci) => {
                    const put = (patch: Record<string, unknown>) => setGroups(draft.conditions.groups.map((x, j) => (j === gi ? { ...x, conditions: x.conditions.map((y, k) => (k === ci ? { ...y, ...patch } : y)) } : x)));
                    return (
                      <div key={ci} style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                        <Select ariaLabel={`Condition ${gi + 1}.${ci + 1} column`} value={c.columnId} placeholder="Column…" options={columnOptions} onChange={(v) => put({ columnId: v })} />
                        <Select ariaLabel={`Condition ${gi + 1}.${ci + 1} test`} value={c.op} options={OPS.map(([value, label]) => ({ value, label }))} onChange={(v) => put({ op: v })} />
                        {c.op !== "isEmpty" && c.op !== "isNotEmpty" && (
                          <input
                            aria-label={`Condition ${gi + 1}.${ci + 1} value`}
                            value={Array.isArray(c.value) ? c.value.join(", ") : String(c.value ?? "")}
                            onChange={(e) => put({ value: c.op === "between" ? e.target.value.split(",").map((x) => Number(x.trim())) : e.target.value })}
                            style={{ ...field, width: 90 }}
                          />
                        )}
                        <button className="tool" aria-label="Remove condition" onClick={() => setGroups(draft.conditions.groups.map((x, j) => (j === gi ? { ...x, conditions: x.conditions.filter((_, k) => k !== ci) } : x)))}>
                          ✕
                        </button>
                      </div>
                    );
                  })}
                  <button className="tool" onClick={() => setGroups(draft.conditions.groups.map((x, j) => (j === gi ? { ...x, conditions: [...x.conditions, { columnId: columnOptions[0]?.value ?? "", op: "equals", value: "" }] } : x)))}>
                    Add a condition
                  </button>
                </div>
              ))}
              <button className="tool" onClick={() => setGroups([...draft.conditions.groups, { combinator: "and", conditions: [{ columnId: columnOptions[0]?.value ?? "", op: "equals", value: "" }] }])}>
                Add a condition group
              </button>
            </div>
          </fieldset>

          <fieldset style={box}>
            <legend>Then</legend>
            <div style={{ display: "grid", gap: 6 }}>
              {draft.actions.map((a, i) => (
                <div key={i} data-action-editor={String(a.kind)} style={{ ...box, display: "grid", gap: 4 }}>
                  <div style={check}>
                    <strong style={{ flex: 1 }}>{ACTION_LABEL[String(a.kind)]}</strong>
                    <button className="tool" onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, j) => j !== i) })}>
                      Remove
                    </button>
                  </div>
                  <ActionFields
                    action={a}
                    index={i}
                    set={(patch) => setAction(i, patch)}
                    writable={writable}
                    pool={pool.map((r) => ({ value: r.id, label: r.name }))}
                    reports={(sheet.reports ?? []).map((r) => ({ value: r.id, label: r.name }))}
                    dashboards={(sheet.dashboards ?? []).map((d) => ({ value: d.id, label: d.name }))}
                    packs={(sheet.packs ?? []).map((p) => ({ value: p.id, label: p.name }))}
                    siblingSheets={siblingSheets}
                    allSheets={allSheets}
                  />
                </div>
              ))}
              <Select
                ariaLabel="Add an action"
                value=""
                placeholder="Add an action…"
                options={[{ value: "", label: "Add an action…" }, ...ACTION_KINDS.map((k) => ({ value: k as string, label: ACTION_LABEL[k] })), ...UNAVAILABLE_ACTIONS.map((u) => ({ value: u.kind, label: `${u.label} — not here: ${u.reason}`, disabled: true }))]}
                onChange={(v) => v && setDraft({ ...draft, actions: [...draft.actions, starterAction(v)] })}
              />
              <div data-unavailable-actions style={{ ...note, padding: 0 }}>
                Not available in this build:
                <ul style={{ margin: "2px 0 0 16px", padding: 0 }}>
                  {UNAVAILABLE_ACTIONS.map((u) => (
                    <li key={u.kind}>
                      {u.label} — {u.reason}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </fieldset>

          <div data-draft-sentence style={{ ...box, lineHeight: 1.45 }}>
            <span style={{ color: "var(--text-dim)" }}>Reads as: </span>
            {preview}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn" disabled={!draft.name.trim()} onClick={() => void save()}>
              Save
            </button>
            <button
              type="button"
              className="tool"
              data-automation-draft-dry-run
              onClick={async () => {
                const candidate = { ...draft, id: draft.id ?? "aut_preview", name: draft.name.trim() || "Draft rule" };
                const res = await conductor.dispatch("automation.dryRun", { rule: candidate });
                if (!res.ok) setMessage({ text: res.error, error: true });
                else {
                  const out = res.result as AutomationDryRunResult & { error?: string };
                  if (out.error) setMessage({ text: out.error, error: true });
                  else setDryRunResult(out);
                }
              }}
            >
              {tr("Test rule")}
            </button>
            <button className="tool" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type Opt = { value: string; label: string };

function TriggerFields({ trigger: t, set, columns, dateColumns }: { trigger: Record<string, unknown>; set: (p: Record<string, unknown>) => void; columns: Opt[]; dateColumns: Opt[] }) {
  const time = <input aria-label="Time" type="time" value={String(t.time ?? "08:00")} onChange={(e) => set({ time: e.target.value })} style={field} />;
  switch (t.kind) {
    case "rowChanged": {
      const chosen = (t.columnIds as string[]) ?? [];
      return (
        <div style={{ display: "grid", gap: 2 }}>
          <span style={{ color: "var(--text-dim)" }}>Only these columns (none ticked means any column):</span>
          {columns.map((c) => (
            <label key={c.value} style={check}>
              <input type="checkbox" aria-label={`Watch ${c.label}`} checked={chosen.includes(c.value)} onChange={(e) => set({ columnIds: e.target.checked ? [...chosen, c.value] : chosen.filter((x) => x !== c.value) })} /> {c.label}
            </label>
          ))}
        </div>
      );
    }
    case "valueChanged":
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <Select ariaLabel="Trigger column" value={String(t.columnId ?? "")} placeholder="Column…" options={columns} onChange={(v) => set({ columnId: v })} />
          <input aria-label="Changes from" placeholder="From (blank: any value)" value={String(t.from ?? "")} onChange={(e) => set({ from: e.target.value === "" ? null : e.target.value })} style={field} />
          <input aria-label="Changes to" placeholder="To (blank: any value)" value={String(t.to ?? "")} onChange={(e) => set({ to: e.target.value === "" ? null : e.target.value })} style={field} />
        </div>
      );
    case "dateReached":
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <Select ariaLabel="Date column" value={String(t.columnId ?? "")} placeholder="Date column…" options={dateColumns} onChange={(v) => set({ columnId: v })} />
          <label style={check}>
            Days before (−) or after (+)
            <input aria-label="Offset days" type="number" value={Number(t.offsetDays ?? 0)} onChange={(e) => set({ offsetDays: Math.round(Number(e.target.value) || 0) })} style={{ ...field, width: 60 }} />
          </label>
          <label style={check}>At {time}</label>
        </div>
      );
    case "recurring":
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <Select ariaLabel="Every" value={String(t.every)} options={[{ value: "day", label: "Every day" }, { value: "week", label: "Every week" }, { value: "month", label: "Every month" }]} onChange={(v) => set({ every: v })} />
          {t.every === "week" && <Select ariaLabel="Weekday" value={String(t.weekday)} options={WEEKDAY_NAMES.map((d, i) => ({ value: String(i), label: d[0]!.toUpperCase() + d.slice(1) }))} onChange={(v) => set({ weekday: Number(v) })} />}
          {t.every === "month" && (
            <label style={check}>
              On day
              <input aria-label="Day of month" type="number" min={1} max={31} value={Number(t.dayOfMonth ?? 1)} onChange={(e) => set({ dayOfMonth: Math.min(31, Math.max(1, Math.round(Number(e.target.value) || 1))) })} style={{ ...field, width: 50 }} />
            </label>
          )}
          <label style={check}>At {time}</label>
          <label style={check}>
            <input type="checkbox" aria-label="Working days only" checked={t.workingDaysOnly === true} onChange={(e) => set({ workingDaysOnly: e.target.checked })} /> Working days only (the schedule's calendar)
          </label>
        </div>
      );
    case "qualityCheck":
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <Select ariaLabel="Quality check" value={String(t.check ?? "")} options={[{ value: "", label: "Any check" }, ...QUALITY_CHECKS.map((c) => ({ value: c.ref, label: `${c.ref} — ${c.name}` }))]} onChange={(v) => set({ check: v || null })} />
          <label style={check}>
            <input type="checkbox" aria-label="Only when failing" checked={t.onlyWhenFailing !== false} onChange={(e) => set({ onlyWhenFailing: e.target.checked })} /> Only when it fails — and act on the rows it names
          </label>
        </div>
      );
    case "datesMoved":
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <label style={check}>
            More than
            <input aria-label="Days moved" type="number" min={0} value={Number(t.days ?? 5)} onChange={(e) => set({ days: Math.max(0, Math.round(Number(e.target.value) || 0)) })} style={{ ...field, width: 60 }} /> days
          </label>
          <Select ariaLabel="Which date" value={String(t.measure)} options={[{ value: "either", label: "Start or finish" }, { value: "start", label: "Start" }, { value: "finish", label: "Finish" }]} onChange={(v) => set({ measure: v })} />
        </div>
      );
    case "requestSubmitted":
      return (
        <label style={lab}>
          From rule id (blank for any update request)
          <input
            aria-label="Submitted request rule filter"
            value={typeof t.ruleId === "string" ? t.ruleId : ""}
            placeholder="Any update request"
            onChange={(e) => set({ ruleId: e.target.value.trim() || null })}
            style={field}
          />
        </label>
      );
    case "approvalDecided":
      return (
        <Select
          ariaLabel="Approval outcome filter"
          value={String(t.outcome ?? "any")}
          options={[
            { value: "any", label: "Any decision (approved or rejected)" },
            { value: "approved", label: "Approved" },
            { value: "rejected", label: "Rejected" },
          ]}
          onChange={(v) => set({ outcome: v })}
        />
      );
    default:
      return null;
  }
}

function ActionFields({
  action: a,
  index,
  set,
  writable,
  pool,
  reports,
  dashboards,
  packs,
  siblingSheets,
  allSheets,
}: {
  action: Record<string, unknown>;
  index: number;
  set: (p: Record<string, unknown>) => void;
  writable: Opt[];
  pool: Opt[];
  reports: Opt[];
  dashboards: Opt[];
  packs: Opt[];
  siblingSheets: Opt[];
  allSheets: Opt[];
}) {
  const n = index + 1;
  switch (a.kind) {
    case "alert": {
      const to = (a.to as { owner: boolean; me: boolean; people: string[] }) ?? { owner: true, me: true, people: [] };
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <label style={check}>
            <input type="checkbox" aria-label={`Action ${n} alert owner`} checked={to.owner} onChange={(e) => set({ to: { ...to, owner: e.target.checked } })} /> The row's owner
          </label>
          <label style={check}>
            <input type="checkbox" aria-label={`Action ${n} alert me`} checked={to.me} onChange={(e) => set({ to: { ...to, me: e.target.checked } })} /> You
          </label>
          <input aria-label={`Action ${n} alert people`} placeholder="Also (names, comma-separated)" value={to.people.join(", ")} onChange={(e) => set({ to: { ...to, people: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) } })} style={field} />
          <input aria-label={`Action ${n} message`} placeholder="Message — {Column name}, {row}, {rule}, {today}" value={String(a.message ?? "")} onChange={(e) => set({ message: e.target.value })} style={field} />
        </div>
      );
    }
    case "setCell":
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <Select ariaLabel={`Action ${n} column`} value={String(a.columnId ?? "")} placeholder="Column…" options={writable} onChange={(v) => set({ columnId: v })} />
          <input aria-label={`Action ${n} value`} placeholder="Value, or =formula" value={String(a.value ?? "")} onChange={(e) => set({ value: e.target.value })} style={field} />
        </div>
      );
    case "assignOwner":
      return <input aria-label={`Action ${n} owner`} placeholder="Owner" value={String(a.owner ?? "")} onChange={(e) => set({ owner: e.target.value })} style={field} />;
    case "assignResource":
      return (
        <div style={{ display: "flex", gap: 4 }}>
          <Select ariaLabel={`Action ${n} resource`} value={String(a.resourceId ?? "")} placeholder={pool.length ? "Resource…" : "The pool is empty"} options={pool} onChange={(v) => set({ resourceId: v })} />
          <input aria-label={`Action ${n} units`} type="number" min={0} value={Number(a.units ?? 100)} onChange={(e) => set({ units: Math.max(0, Number(e.target.value) || 0) })} style={{ ...field, width: 60 }} />%
        </div>
      );
    case "lockRow":
      return <Select ariaLabel={`Action ${n} lock`} value={a.locked === false ? "unlock" : "lock"} options={[{ value: "lock", label: "Lock the row" }, { value: "unlock", label: "Unlock the row" }]} onChange={(v) => set({ locked: v === "lock" })} />;
    case "comment":
      return <textarea aria-label={`Action ${n} comment`} rows={2} placeholder="Comment — @name mentions; {Column name}, {row}" value={String(a.body ?? "")} onChange={(e) => set({ body: e.target.value })} style={field} />;
    case "baseline":
      return <input aria-label={`Action ${n} baseline name`} value={String(a.name ?? "")} onChange={(e) => set({ name: e.target.value })} style={field} />;
    case "snapshot":
      return (
        <div style={{ display: "flex", gap: 4 }}>
          <Select ariaLabel={`Action ${n} source`} value={String(a.source)} options={[{ value: "report", label: "Report" }, { value: "dashboard", label: "Dashboard" }]} onChange={(v) => set({ source: v, sourceId: "" })} />
          <Select ariaLabel={`Action ${n} which`} value={String(a.sourceId ?? "")} placeholder="Which…" options={a.source === "dashboard" ? dashboards : reports} onChange={(v) => set({ sourceId: v })} />
        </div>
      );
    case "producePack":
      return <Select ariaLabel={`Action ${n} pack`} value={String(a.packId ?? "")} placeholder={packs.length ? "Pack…" : "No packs yet"} options={packs} onChange={(v) => set({ packId: v })} />;
    case "moveRow":
    case "copyRow":
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <Select
            ariaLabel={`Action ${n} target sheet`}
            value={String(a.targetSheetId ?? "")}
            placeholder={siblingSheets.length ? "Target sheet…" : "Add another sheet first"}
            options={siblingSheets}
            onChange={(v) => set({ targetSheetId: v })}
          />
          {siblingSheets.length === 0 && <span style={{ color: "var(--text-dim)" }}>Add a second sheet tab to copy or move rows across sheets.</span>}
        </div>
      );
    case "createLinkedRow":
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <Select
            ariaLabel={`Action ${n} target sheet`}
            value={String(a.targetSheetId ?? "")}
            placeholder="Target sheet…"
            options={allSheets}
            onChange={(v) => set({ targetSheetId: v })}
          />
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
            <Select
              ariaLabel={`Action ${n} link type`}
              value={String(a.linkType ?? "FS")}
              options={AUTOMATION_LINK_TYPES.map((lt) => ({ value: lt, label: lt }))}
              onChange={(v) => set({ linkType: v })}
            />
            <label style={check}>
              Lag
              <input
                aria-label={`Action ${n} lag days`}
                type="number"
                value={Number(a.lagDays ?? 0)}
                onChange={(e) => set({ lagDays: Math.round(Number(e.target.value) || 0) })}
                style={{ ...field, width: 52 }}
              />d
            </label>
          </div>
        </div>
      );
    case "requestUpdate": {
      const to = (a.to as { owner: boolean; me: boolean; people: string[] }) ?? { owner: true, me: false, people: [] };
      const chosen = (a.columnIds as string[]) ?? [];
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <label style={check}>
            <input type="checkbox" aria-label={`Action ${n} update owner`} checked={to.owner} onChange={(e) => set({ to: { ...to, owner: e.target.checked } })} /> The row's owner
          </label>
          <label style={check}>
            <input type="checkbox" aria-label={`Action ${n} update me`} checked={to.me} onChange={(e) => set({ to: { ...to, me: e.target.checked } })} /> You
          </label>
          <input aria-label={`Action ${n} update people`} placeholder="Recipients (names, comma-separated)" value={to.people.join(", ")} onChange={(e) => set({ to: { ...to, people: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) } })} style={field} />
          <div style={{ display: "grid", gap: 2 }}>
            <span style={{ color: "var(--text-dim)" }}>Editable columns requested:</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 8px" }}>
              {writable.map((c) => (
                <label key={c.value} style={check}>
                  <input
                    type="checkbox"
                    aria-label={`Request ${c.label}`}
                    checked={chosen.includes(c.value)}
                    onChange={(e) => set({ columnIds: e.target.checked ? [...chosen, c.value] : chosen.filter((x) => x !== c.value) })}
                  />{" "}
                  {c.label}
                </label>
              ))}
            </div>
          </div>
          <input aria-label={`Action ${n} message`} placeholder="Request message — {Column name}, {row}" value={String(a.message ?? "")} onChange={(e) => set({ message: e.target.value })} style={field} />
        </div>
      );
    }
    case "requestApproval": {
      const approvers = Array.isArray(a.approvers) ? (a.approvers as string[]) : [];
      return (
        <div style={{ display: "grid", gap: 4 }}>
          <input
            aria-label={`Action ${n} approvers`}
            placeholder="Approvers (names, comma-separated)"
            value={approvers.join(", ")}
            onChange={(e) => set({ approvers: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })}
            style={field}
          />
          <Select
            ariaLabel={`Action ${n} approval mode`}
            value={String(a.mode ?? "parallel")}
            options={[
              { value: "parallel", label: "Parallel (any order)" },
              { value: "sequential", label: "Sequential (in order)" },
            ]}
            onChange={(v) => set({ mode: v })}
          />
          <Select
            ariaLabel={`Action ${n} outcome column`}
            value={String(a.outcomeColumnId ?? "")}
            placeholder="Write outcome to column (optional)…"
            options={[{ value: "", label: "Do not write to a column" }, ...writable]}
            onChange={(v) => set({ outcomeColumnId: v || undefined })}
          />
          <div style={{ display: "flex", gap: 4 }}>
            <input aria-label={`Action ${n} approved value`} placeholder="Approved value" value={String(a.approvedValue ?? "Approved")} onChange={(e) => set({ approvedValue: e.target.value })} style={{ ...field, flex: 1 }} />
            <input aria-label={`Action ${n} rejected value`} placeholder="Rejected value" value={String(a.rejectedValue ?? "Rejected")} onChange={(e) => set({ rejectedValue: e.target.value })} style={{ ...field, flex: 1 }} />
          </div>
          <label style={check}>
            <input type="checkbox" aria-label={`Action ${n} lock on approve`} checked={a.lockOnApprove !== false} onChange={(e) => set({ lockOnApprove: e.target.checked })} /> Lock row when approved
          </label>
          <input aria-label={`Action ${n} message`} placeholder="Approval message — {Column name}, {row}" value={String(a.message ?? "")} onChange={(e) => set({ message: e.target.value })} style={field} />
        </div>
      );
    }
    default:
      return null;
  }
}

function WorkflowRequestsView({
  requests,
  writable,
  rowOptions,
  onBack,
  onCreateRequest,
  onSubmitUpdate,
  onSubmitApproval,
}: {
  requests: WorkflowRequest[];
  writable: Opt[];
  rowOptions: Opt[];
  onBack: () => void;
  onCreateRequest: (params: Record<string, unknown>) => Promise<boolean>;
  onSubmitUpdate: (requestId: string, values: Record<string, string>, comment?: string) => Promise<boolean>;
  onSubmitApproval: (requestId: string, approver: string, decision: "approved" | "rejected", comment?: string) => Promise<boolean>;
}) {
  const [draftValues, setDraftValues] = useState<Record<string, Record<string, string>>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [approvers, setApprovers] = useState<Record<string, string>>({});
  const [composerOpen, setComposerOpen] = useState(false);
  const [newKind, setNewKind] = useState<"update" | "approval">("update");
  const [newRowId, setNewRowId] = useState(rowOptions[0]?.value ?? "");
  const [newRecipients, setNewRecipients] = useState("Project Manager");
  const [newMessage, setNewMessage] = useState("Please review and update status");
  const [newMode, setNewMode] = useState<"parallel" | "sequential">("parallel");
  const ordered = [...requests].reverse();
  const colName = (id: string) => writable.find((c) => c.value === id)?.label ?? id;

  return (
    <div style={{ padding: "4px 12px", display: "grid", gap: 8 }}>
      <div style={{ ...check, justifyContent: "space-between" }}>
        <div style={check}>
          <button className="tool" onClick={onBack}>
            ← Rules
          </button>
          <strong>Update & approval requests</strong>
        </div>
        <button
          type="button"
          className="tool"
          data-new-workflow-request
          onClick={() => setComposerOpen((v) => !v)}
        >
          {composerOpen ? "Cancel" : "+ New request"}
        </button>
      </div>
      {composerOpen && (
        <div data-workflow-request-composer style={{ ...box, display: "grid", gap: 6 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <Select
              ariaLabel="Request kind"
              value={newKind}
              options={[
                { value: "update", label: "Update request" },
                { value: "approval", label: "Approval request" },
              ]}
              onChange={(v) => setNewKind(v as "update" | "approval")}
            />
            <Select
              ariaLabel="Request target row"
              value={newRowId || rowOptions[0]?.value || ""}
              options={rowOptions.length ? rowOptions : [{ value: "", label: "No rows" }]}
              onChange={(v) => setNewRowId(v)}
            />
          </div>
          {newKind === "approval" && (
            <Select
              ariaLabel="Approval order"
              value={newMode}
              options={[
                { value: "parallel", label: "Parallel approval" },
                { value: "sequential", label: "Sequential approval" },
              ]}
              onChange={(v) => setNewMode(v as "parallel" | "sequential")}
            />
          )}
          <input
            aria-label="Request recipients"
            placeholder="Recipients / approvers (comma-separated)"
            value={newRecipients}
            onChange={(e) => setNewRecipients(e.target.value)}
            style={field}
          />
          <input
            aria-label="Request message"
            placeholder="Message…"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            style={field}
          />
          <button
            type="button"
            className="btn"
            disabled={!(newRowId || rowOptions[0]?.value) || !newMessage.trim()}
            onClick={async () => {
              const target = newRowId || rowOptions[0]?.value;
              if (!target) return;
              const ok = await onCreateRequest({
                kind: newKind,
                rowId: target,
                recipients: newRecipients.split(",").map((s) => s.trim()).filter(Boolean),
                columnIds: newKind === "update" ? writable.slice(0, 3).map((c) => c.value) : [],
                message: newMessage.trim(),
                mode: newMode,
              });
              if (ok) setComposerOpen(false);
            }}
          >
            Send request
          </button>
        </div>
      )}
      {ordered.length === 0 && <p style={{ ...note, padding: 0 }}>No update or approval requests yet.</p>}
      {ordered.map((req) => {
        const isPending = req.status === "pending";
        const outcome = req.kind === "approval" ? evaluateApprovalOutcome(req) : null;
        const fields = req.columnIds.length > 0 ? req.columnIds : writable.map((c) => c.value);
        const defaultApprover = outcome?.nextApprover ?? req.recipients[0] ?? "";
        const chosenApprover = approvers[req.id] ?? defaultApprover;
        return (
          <div key={req.id} data-workflow-request={req.kind} data-request-status={req.status} style={{ ...box, display: "grid", gap: 4 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
              <strong>{req.kind === "update" ? "Update request" : `${req.mode === "sequential" ? "Sequential" : "Parallel"} approval`}</strong>
              <span style={{ color: isPending ? "var(--accent, #2e7d32)" : "var(--text-dim)" }}>{req.status}</span>
            </div>
            <div>
              <strong>{req.rowLabel || req.rowId}</strong> · {req.ruleName}
            </div>
            <div style={{ color: "var(--text-dim)" }}>{req.message}</div>
            {req.recipients.length > 0 && (
              <div style={{ color: "var(--text-dim)" }}>
                {req.kind === "update" ? "Requested from: " : "Approvers: "}
                {req.recipients.join(", ")}
              </div>
            )}
            {isPending && req.kind === "update" && (
              <div style={{ display: "grid", gap: 4 }}>
                {fields.map((colId) => (
                  <label key={colId} style={lab}>
                    {colName(colId)}
                    <input
                      aria-label={`Response ${req.id} ${colName(colId)}`}
                      value={draftValues[req.id]?.[colId] ?? ""}
                      onChange={(e) =>
                        setDraftValues((prev) => ({
                          ...prev,
                          [req.id]: { ...(prev[req.id] ?? {}), [colId]: e.target.value },
                        }))
                      }
                      style={field}
                    />
                  </label>
                ))}
                <input
                  aria-label={`Response comment ${req.id}`}
                  placeholder="Optional comment"
                  value={comments[req.id] ?? ""}
                  onChange={(e) => setComments((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  style={field}
                />
                <button
                  className="btn"
                  onClick={() => void onSubmitUpdate(req.id, draftValues[req.id] ?? {}, comments[req.id])}
                >
                  Submit update
                </button>
              </div>
            )}
            {isPending && req.kind === "approval" && (
              <div style={{ display: "grid", gap: 4 }}>
                <input
                  aria-label={`Approver ${req.id}`}
                  placeholder="Approver name"
                  value={chosenApprover}
                  onChange={(e) => setApprovers((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  style={field}
                />
                <input
                  aria-label={`Approval comment ${req.id}`}
                  placeholder="Optional comment"
                  value={comments[req.id] ?? ""}
                  onChange={(e) => setComments((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  style={field}
                />
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    className="btn"
                    onClick={() => void onSubmitApproval(req.id, chosenApprover, "approved", comments[req.id])}
                  >
                    Approve
                  </button>
                  <button
                    className="tool"
                    onClick={() => void onSubmitApproval(req.id, chosenApprover, "rejected", comments[req.id])}
                  >
                    Reject
                  </button>
                </div>
              </div>
            )}
            {req.decisions.length > 0 && (
              <div style={{ color: "var(--text-dim)" }}>
                Decisions: {req.decisions.map((d) => `${d.approver}: ${d.decision}`).join("; ")}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function RunHistory({ runs, title, onBack }: { runs: AutomationRun[]; title: string; onBack: () => void }) {
  const { tr } = useT();
  const [filter, setFilter] = useState<"all" | "ran" | "paused" | "failed">("all");
  const newest = [...runs].reverse();
  const filtered = newest.filter((r) => {
    if (filter === "all") return true;
    if (filter === "failed") return r.outcome === "failed" || r.outcome === "stopped";
    return r.outcome === filter;
  });
  return (
    <div style={{ padding: "4px 12px", display: "grid", gap: 6 }}>
      <div style={check}>
        <button className="tool" onClick={onBack}>
          ← Rules
        </button>
        <strong>History — {title}</strong>
      </div>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
        {(
          [
            ["all", tr("All")],
            ["ran", tr("Ran")],
            ["paused", tr("Paused")],
            ["failed", tr("Failed")],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            className="tool"
            data-automation-history-filter={val}
            aria-pressed={filter === val}
            onClick={() => setFilter(val)}
            style={{
              fontSize: 10,
              padding: "1px 6px",
              borderColor: filter === val ? "var(--accent)" : undefined,
              color: filter === val ? "var(--accent)" : undefined,
            }}
          >
            {label}
          </button>
        ))}
        <span style={{ fontSize: 10, color: "var(--text-dim)" }}>
          {filtered.length}/{newest.length}
        </span>
      </div>
      {filtered.length === 0 && <p style={{ ...note, padding: 0 }}>{newest.length === 0 ? "Nothing has run yet." : tr("No matching runs.")}</p>}
      {filtered.map((r) => (
        <div key={r.id} data-automation-run={r.outcome} style={{ borderBottom: "1px solid var(--border)", paddingBottom: 4 }}>
          <div>
            <strong>{OUTCOME[r.outcome] ?? r.outcome}</strong> · {r.ruleName} · <span style={{ color: "var(--text-dim)" }}>{new Date(r.at).toLocaleString()}</span>
            {r.depth > 1 && <span style={{ color: "var(--text-dim)" }}> · chain depth {r.depth}</span>}
          </div>
          <div style={{ color: "var(--text-dim)" }}>{r.cause}</div>
          {r.changes.map((c, i) => (
            <div key={i} data-run-change>
              {c.row} — {c.column}: {c.before || "empty"} → {c.after || "empty"}
            </div>
          ))}
          {r.effects.map((e, i) => (
            <div key={`e${i}`}>{e}</div>
          ))}
          {r.problems.map((p, i) => (
            <div key={`p${i}`} style={{ color: "var(--danger)" }}>
              ⚠ {p}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const note: React.CSSProperties = { padding: "0 12px", margin: "4px 0", color: "var(--text-dim)", fontSize: 11, lineHeight: 1.5 };
const lab: React.CSSProperties = { display: "grid", gap: 3 };
const check: React.CSSProperties = { display: "flex", gap: 6, alignItems: "center" };
const box: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 4, padding: "4px 8px", margin: 0 };
const field: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "4px 7px",
  minWidth: 0,
  width: "100%",
  boxSizing: "border-box",
};
