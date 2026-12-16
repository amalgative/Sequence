import { findSystemColumn, type Sheet } from "../model";
import { rowLabel } from "../model/rowLabel";
import type { ScheduleResult } from "./schedule/types";

export interface ConductorToolDescriptor {
  readonly name: string;
  readonly description: string;
  readonly inputSchema?: Record<string, unknown>;
  readonly guard?: "none" | "proposal" | "confirm";
}

export interface AiToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

const READ_PREFIXES = [
  "sheet.summary",
  "sheet.rows",
  "sheet.get",
  "schedule.why",
  "schedule.checkQuality",
  "schedule.windows",
  "schedule.criticalPath",
  "schedule.lookAhead",
  "schedule.forensic",
  "cost.earnedValue",
  "views.list",
  "view.get",
  "automation.list",
  "history.",
  "comments.list",
  "notifications.list",
  "permission.explain",
  "baselines.list",
  "report.list",
  "dashboard.list",
  "pack.list",
  "search.",
  "panels.",
];

/** Curated default actions exposed as callable tools to avoid overwhelming small context windows. */
const DEFAULT_TOOL_NAMES = new Set<string>([
  "row.add",
  "row.update",
  "row.delete",
  "row.indent",
  "row.outdent",
  "row.linkSelected",
  "cell.set",
  "column.insert",
  "schedule.recalculate",
  "schedule.setDataDate",
  "schedule.checkQuality",
  "schedule.criticalOnly",
  "schedule.traceDrivers",
  "schedule.why",
  "schedule.setCriticalThreshold",
  "view.filter",
  "view.clearFilter",
  "view.sort",
  "view.group",
  "comments.add",
  "resource.assign",
  "baselines.capture",
  "automation.createRequest",
  "automation.listRequests",
]);

/** Returns true when dispatching `actionName` modifies state or needs confirmation. */
export function isMutatingAction(actionName: string, guard?: "none" | "proposal" | "confirm"): boolean {
  if (guard === "proposal" || guard === "confirm") return true;
  if (READ_PREFIXES.some((p) => actionName.startsWith(p))) return false;
  if (/\.(list|get|read|find|search|explain|summary|why|inspect|check)/i.test(actionName)) return false;
  return true;
}

/**
 * Filter Conductor manifest entries down to a concise, schema-normalized tool list
 * suitable for LLM tool calling.
 */
export function aiToolsFromManifest(
  entries: readonly ConductorToolDescriptor[],
  limit = 28,
): AiToolSpec[] {
  const prioritized: ConductorToolDescriptor[] = [];
  const rest: ConductorToolDescriptor[] = [];
  for (const e of entries) {
    if (DEFAULT_TOOL_NAMES.has(e.name)) prioritized.push(e);
    else rest.push(e);
  }
  const chosen = [...prioritized, ...rest].slice(0, Math.max(1, limit));
  return chosen.map((e) => ({
    name: e.name,
    description: e.description.slice(0, 320),
    parameters:
      e.inputSchema && typeof e.inputSchema === "object"
        ? e.inputSchema
        : { type: "object", properties: {} },
  }));
}

/** Encode a Conductor dot-name (`row.update`) into provider-safe snake/dash identifier (`row__update`). */
export function encodeToolName(actionName: string): string {
  return actionName.replace(/\./g, "__");
}

/** Decode a provider tool identifier (`row__update`) back into Conductor action name (`row.update`). */
export function decodeToolName(toolName: string, knownActions: readonly string[]): string {
  if (knownActions.includes(toolName)) return toolName;
  const dotted = toolName.replace(/__/g, ".");
  if (knownActions.includes(dotted)) return dotted;
  return dotted;
}

export interface ScheduleContextOptions {
  readonly includeCriticalPath?: boolean;
  readonly includeSelectedRow?: boolean;
}

/** Build a compact text summary of the active schedule for the assistant system prompt. */
export function buildScheduleContext(
  sheet: Sheet,
  derived: ScheduleResult | null,
  selectedRowId?: string | null,
  opts?: ScheduleContextOptions,
): string {
  const includeCriticalPath = opts?.includeCriticalPath ?? true;
  const includeSelectedRow = opts?.includeSelectedRow ?? true;
  const durCol = findSystemColumn(sheet.columns, "duration");
  const leafCount = derived
    ? [...derived.tasks.values()].filter((t) => t.role !== "summary").length
    : sheet.rows.length;
  const criticalTasks = derived
    ? [...derived.tasks.values()].filter((t) => t.critical && t.role !== "summary")
    : [];
  const milestones = derived
    ? [...derived.tasks.values()].filter((t) => t.role === "milestone")
    : [];

  const lines: string[] = [
    `Schedule: "${sheet.name}"`,
    `Rows: ${sheet.rows.length} (leaves: ${leafCount}), Columns: ${sheet.columns.length}`,
    `Scheduling engine: ${sheet.scheduleEnabled ? "on" : "off"}, Auto-calculate: ${sheet.schedule.autoCalculate ? "on" : "off"}`,
  ];
  if (sheet.schedule.dataDate) lines.push(`Data date: ${sheet.schedule.dataDate}`);
  if (derived?.projectFinish) lines.push(`Project finish: ${derived.projectFinish}`);
  if (derived) {
    lines.push(`Critical tasks: ${criticalTasks.length}, Milestones: ${milestones.length}`);
    if (includeCriticalPath && criticalTasks.length > 0) {
      const sample = criticalTasks.slice(0, 8).map((t) => {
        const label = rowLabel(sheet.rows, sheet.columns, t.id);
        return `  - ${label} (${t.start} → ${t.finish}, TF ${t.totalFloat ?? "?"}d)`;
      });
      lines.push("Top critical tasks:\n" + sample.join("\n"));
    }
    if (derived.warnings.length > 0) {
      lines.push(`Engine warnings (${derived.warnings.length}): ${derived.warnings.slice(0, 3).join("; ")}`);
    }
  }
  if (sheet.baselines.length > 0) {
    lines.push(`Baselines (${sheet.baselines.length}): ${sheet.baselines.map((b) => b.name).join(", ")}`);
  }
  if (includeSelectedRow && selectedRowId) {
    const row = sheet.rows.find((r) => String(r.id) === String(selectedRowId));
    if (row) {
      const task = derived?.tasks.get(String(row.id));
      const dur = durCol ? row.cells[durCol.id] : undefined;
      lines.push(
        `Selected row: "${rowLabel(sheet.rows, sheet.columns, String(row.id))}"` +
          (dur !== undefined && dur !== "" ? `, Duration: ${String(dur)}` : "") +
          (task ? `, ${task.start} → ${task.finish}, Critical: ${task.critical ? "yes" : "no"}` : ""),
      );
    }
  }
  return lines.join("\n");
}
