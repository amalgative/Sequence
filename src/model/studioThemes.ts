import type { RowFormat } from "./formatting";

export type StudioThemeId =
  | "architectural-slate"
  | "warm-editorial"
  | "sage-terracotta"
  | "blueprint-navy"
  | "minimal-monochrome";

export interface StudioVisualTheme {
  readonly id: StudioThemeId;
  readonly name: string;
  readonly description: string;
  readonly swatches: readonly [string, string, string];
  readonly summary: RowFormat;
  readonly milestone: RowFormat;
  readonly critical: RowFormat;
  readonly task: RowFormat;
}

export const STUDIO_VISUAL_THEMES: readonly StudioVisualTheme[] = [
  {
    id: "architectural-slate",
    name: "Architectural Slate",
    description: "Steel blue timelines, charcoal summary brackets, and warm brass milestones",
    swatches: ["#334155", "#4a6fa5", "#c28e2b"],
    summary: {
      bold: true,
      barFill: "#334155",
      barStroke: "#1e293b",
      barShape: "banded",
      barHeight: 14,
      textColor: "#cbd5e1",
    },
    milestone: {
      bold: true,
      barFill: "#c28e2b",
      barStroke: "#92671a",
      barMilestoneShape: "diamond",
      barShadow: true,
    },
    critical: {
      bold: true,
      barFill: "#b85442",
      barStroke: "#8c3728",
      barCornerRadius: 4,
      barShadow: true,
    },
    task: {
      barFill: "#4a6fa5",
      barStroke: "#324f7a",
      barCornerRadius: 4,
      barProgressColor: "#93b4e0",
    },
  },
  {
    id: "warm-editorial",
    name: "Warm Editorial",
    description: "Umber, terracotta, and brushed gold designed for client review boards",
    swatches: ["#4a3f35", "#9e5a47", "#b8860b"],
    summary: {
      bold: true,
      barFill: "#4a3f35",
      barStroke: "#2c241d",
      barShape: "banded",
      barHeight: 14,
    },
    milestone: {
      bold: true,
      barFill: "#b8860b",
      barStroke: "#855f06",
      barMilestoneShape: "diamond",
      barShadow: true,
    },
    critical: {
      bold: true,
      barFill: "#a94438",
      barStroke: "#782b22",
      barCornerRadius: 4,
    },
    task: {
      barFill: "#8c6d53",
      barStroke: "#634c38",
      barCornerRadius: 4,
      barProgressColor: "#d6b89e",
    },
  },
  {
    id: "sage-terracotta",
    name: "Sage & Terracotta",
    description: "Muted studio sage bars paired with clay critical path accents",
    swatches: ["#3d5245", "#5a7d6a", "#c06c52"],
    summary: {
      bold: true,
      barFill: "#3d5245",
      barStroke: "#26362c",
      barShape: "banded",
      barHeight: 14,
    },
    milestone: {
      bold: true,
      barFill: "#b58b4c",
      barStroke: "#836230",
      barMilestoneShape: "diamond",
    },
    critical: {
      bold: true,
      barFill: "#c06c52",
      barStroke: "#8f4933",
      barCornerRadius: 4,
      barShadow: true,
    },
    task: {
      barFill: "#5a7d6a",
      barStroke: "#3e594a",
      barCornerRadius: 4,
      barProgressColor: "#a7c4b3",
    },
  },
  {
    id: "blueprint-navy",
    name: "Blueprint Navy",
    description: "Deep architectural navy and technical teal for coordinated design sets",
    swatches: ["#1e3a5f", "#2b6cb0", "#0284c7"],
    summary: {
      bold: true,
      barFill: "#1e3a5f",
      barStroke: "#10233d",
      barShape: "banded",
      barHeight: 14,
    },
    milestone: {
      bold: true,
      barFill: "#0284c7",
      barStroke: "#0369a1",
      barMilestoneShape: "diamond",
      barShadow: true,
    },
    critical: {
      bold: true,
      barFill: "#be4b49",
      barStroke: "#8a2f2e",
      barCornerRadius: 3,
    },
    task: {
      barFill: "#2b6cb0",
      barStroke: "#1e4e82",
      barCornerRadius: 3,
      barProgressColor: "#7fb3e8",
    },
  },
  {
    id: "minimal-monochrome",
    name: "Minimal Monochrome",
    description: "High-contrast graphite and ink tones built for clean editorial printouts",
    swatches: ["#1f2937", "#4b5563", "#111827"],
    summary: {
      bold: true,
      barFill: "#111827",
      barStroke: "#030712",
      barShape: "banded",
      barHeight: 14,
    },
    milestone: {
      bold: true,
      barFill: "#1f2937",
      barStroke: "#030712",
      barMilestoneShape: "diamond",
    },
    critical: {
      bold: true,
      barFill: "#374151",
      barStroke: "#111827",
      barStrokeWidth: 2,
      barDash: [4, 2],
      barCornerRadius: 2,
    },
    task: {
      barFill: "#6b7280",
      barStroke: "#4b5563",
      barCornerRadius: 2,
      barProgressColor: "#d1d5db",
    },
  },
];

/**
 * Compute coherent per-row `barOverrides` applying a studio visual theme
 * across summary rows, milestones, critical tasks, and standard tasks.
 */
export function applyStudioThemeToSheet(
  sheet: {
    rows: readonly { id: string; parentId?: string | null; cells: Record<string, unknown> }[];
    columns: readonly { id: string; name: string; system?: string | null; type: string }[];
  },
  themeId: StudioThemeId,
  derived?: { tasks: ReadonlyMap<string, { role: string; critical: boolean }> } | null,
): Record<string, RowFormat> {
  const theme = STUDIO_VISUAL_THEMES.find((t) => t.id === themeId);
  if (!theme) return {};

  const parentIds = new Set(
    sheet.rows.map((r) => r.parentId).filter((p): p is NonNullable<typeof p> => Boolean(p)).map(String),
  );
  const durCol = sheet.columns.find((c) => c.system === "duration" || c.type === "duration");
  const out: Record<string, RowFormat> = {};

  for (const r of sheet.rows) {
    const id = String(r.id);
    const task = derived?.tasks.get(id);
    const isSummary = task ? task.role === "summary" : parentIds.has(id);
    const rawDur = durCol ? r.cells[durCol.id] : undefined;
    const durStr = typeof rawDur === "string" ? rawDur.trim().toLowerCase() : "";
    const isMilestone = task
      ? task.role === "milestone"
      : rawDur === 0 || durStr === "0" || durStr === "0d" || durStr === "0h";

    if (isSummary) {
      out[id] = { ...theme.summary };
    } else if (isMilestone) {
      out[id] = { ...theme.milestone };
    } else if (task?.critical) {
      out[id] = { ...theme.critical };
    } else {
      out[id] = { ...theme.task };
    }
  }
  return out;
}
