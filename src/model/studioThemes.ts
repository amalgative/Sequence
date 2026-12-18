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
  readonly phasePalette?: readonly (readonly [string, string])[];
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
    phasePalette: [
      ["#4a6fa5", "#324f7a"],
      ["#4d7c8a", "#355a66"],
      ["#64748b", "#475569"],
      ["#7e6b8f", "#5b4c69"],
      ["#9a7b4f", "#735b39"],
    ],
    summary: {
      bold: true,
      barFill: "#334155",
      barStroke: "#1e293b",
      barShape: "banded",
      barHeight: 0.56,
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
    phasePalette: [
      ["#8c6d53", "#634c38"],
      ["#647a6c", "#47594e"],
      ["#5c6f82", "#41505e"],
      ["#a86452", "#7c4739"],
      ["#9c7e48", "#705a32"],
    ],
    summary: {
      bold: true,
      barFill: "#4a3f35",
      barStroke: "#2c241d",
      barShape: "banded",
      barHeight: 0.56,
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
    phasePalette: [
      ["#5a7d6a", "#3e594a"],
      ["#8c7a5b", "#665840"],
      ["#5d7684", "#41545e"],
      ["#b58b4c", "#836230"],
      ["#7b6a7a", "#594c58"],
    ],
    summary: {
      bold: true,
      barFill: "#3d5245",
      barStroke: "#26362c",
      barShape: "banded",
      barHeight: 0.56,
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
    phasePalette: [
      ["#2b6cb0", "#1e4e82"],
      ["#0e7490", "#085368"],
      ["#475569", "#334155"],
      ["#4f46e5", "#3730a3"],
      ["#0284c7", "#0369a1"],
    ],
    summary: {
      bold: true,
      barFill: "#1e3a5f",
      barStroke: "#10233d",
      barShape: "banded",
      barHeight: 0.56,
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
    phasePalette: [
      ["#4b5563", "#374151"],
      ["#6b7280", "#4b5563"],
      ["#52525b", "#3f3f46"],
      ["#71717a", "#52525b"],
    ],
    summary: {
      bold: true,
      barFill: "#111827",
      barStroke: "#030712",
      barShape: "banded",
      barHeight: 0.56,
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
 * across summary rows, milestones, critical tasks, and standard tasks,
 * with harmonious per-phase colors when a Phase/Discipline column is present.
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
  const phaseCol =
    sheet.columns.find((c) => !c.system && c.name.toLowerCase().includes("phase")) ??
    sheet.columns.find((c) => !c.system && c.name.toLowerCase().includes("discipline"));
  const phaseIndex = new Map<string, number>();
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
      const phaseVal = phaseCol ? String(r.cells[phaseCol.id] ?? "").trim() : "";
      if (phaseVal && theme.phasePalette && theme.phasePalette.length > 0) {
        let idx = phaseIndex.get(phaseVal);
        if (idx === undefined) {
          idx = phaseIndex.size;
          phaseIndex.set(phaseVal, idx);
        }
        const pair = theme.phasePalette[idx % theme.phasePalette.length]!;
        out[id] = {
          ...theme.task,
          barFill: pair[0],
          barStroke: pair[1],
        };
      } else {
        out[id] = { ...theme.task };
      }
    }
  }
  return out;
}
