/**
 * Named row/bar styles — reusable styling presets combining RowFormat properties
 * for single-row application, style management, and conditional formatting rules.
 */

import { z } from "zod";
import { RowFormatSchema, type RowFormat } from "./formatting";

export const NamedStyleSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().default(""),
    category: z.string().default("Custom"),
    format: RowFormatSchema.default({}),
  })
  .strict();

export type NamedStyle = z.infer<typeof NamedStyleSchema>;

export const BUILTIN_NAMED_STYLES: readonly NamedStyle[] = [
  {
    id: "style_critical_red",
    name: "Critical Red",
    description: "Bold crimson highlight for driving-path work",
    category: "Schedule",
    format: {
      barFill: "#dc2626",
      barStroke: "#991b1b",
      barProgressColor: "#fca5a5",
      barShape: "rounded",
      textColor: "#f87171",
      bold: true,
    },
  },
  {
    id: "style_overdue_alert",
    name: "Overdue Alert",
    description: "Warm red row tint with dashed alert bar for slipped tasks",
    category: "Time & Alerts",
    format: {
      background: "rgba(239, 68, 68, 0.14)",
      textColor: "#f87171",
      bold: true,
      barFill: "#ef4444",
      barStroke: "#b91c1c",
      barStrokeWidth: 2,
      barDash: [5, 3],
      barShadow: true,
    },
  },
  {
    id: "style_due_soon_amber",
    name: "Due Soon Amber",
    description: "Amber gradient and highlight for upcoming deadlines",
    category: "Time & Alerts",
    format: {
      background: "rgba(245, 158, 11, 0.14)",
      textColor: "#fbbf24",
      barFill: { kind: "gradient", from: "#f59e0b", to: "#d97706", angleDeg: 90 },
      barStroke: "#b45309",
      barCornerRadius: 4,
    },
  },
  {
    id: "style_starting_soon_blue",
    name: "Starting Soon Blue",
    description: "Crisp blue highlight for look-ahead starts",
    category: "Time & Alerts",
    format: {
      background: "rgba(59, 130, 246, 0.12)",
      textColor: "#60a5fa",
      barFill: "#3b82f6",
      barStroke: "#1d4ed8",
      barCornerRadius: 4,
    },
  },
  {
    id: "style_completed_muted",
    name: "Completed Muted",
    description: "Subtle green-slate muted styling for finished tasks",
    category: "Status",
    format: {
      textColor: "#9ca3af",
      italic: true,
      barFill: "#4b5563",
      barStroke: "#374151",
      barOpacity: 0.65,
      barProgressColor: "#22c55e",
    },
  },
  {
    id: "style_milestone_gold",
    name: "Milestone Gold",
    description: "Gold diamond milestone emphasis with drop shadow",
    category: "Milestones",
    format: {
      bold: true,
      textColor: "#fbbf24",
      barFill: "#eab308",
      barStroke: "#a16207",
      barMilestoneShape: "diamond",
      barShadow: true,
    },
  },
  {
    id: "style_phase_ribbon",
    name: "Phase Ribbon",
    description: "Chevron summary ribbon for key programme phases",
    category: "Structure",
    format: {
      bold: true,
      barFill: "#0ea5e9",
      barStroke: "#0369a1",
      barShape: "chevron",
      barStartCap: "flag",
      barEndCap: "flag",
      barHeight: 0.62,
    },
  },
  {
    id: "style_subcontractor_violet",
    name: "Subcontractor Violet",
    description: "Diagonal hatched violet bar to distinguish trade packages",
    category: "Trades",
    format: {
      barFill: { kind: "hatch", color: "#8b5cf6", angleDeg: 45, spacing: 6, weight: 1.5 },
      barStroke: "#6d28d9",
      barCornerRadius: 3,
      barLabelColor: "#ede9fe",
    },
  },
  {
    id: "style_studio_slate",
    name: "Studio Slate",
    description: "Restrained architectural steel blue bar with clean rounded caps",
    category: "Studio",
    format: {
      barFill: "#4a6fa5",
      barStroke: "#324f7a",
      barCornerRadius: 4,
      barProgressColor: "#93b4e0",
    },
  },
  {
    id: "style_studio_sage",
    name: "Studio Sage",
    description: "Muted botanical sage tone suited for client review timelines",
    category: "Studio",
    format: {
      barFill: "#5a7d6a",
      barStroke: "#3e594a",
      barCornerRadius: 4,
      barProgressColor: "#a7c4b3",
    },
  },
  {
    id: "style_studio_terracotta",
    name: "Studio Terracotta",
    description: "Warm terracotta emphasis for critical deliverables and handoffs",
    category: "Studio",
    format: {
      barFill: "#c06c52",
      barStroke: "#8f4933",
      barCornerRadius: 4,
      barShadow: true,
      bold: true,
    },
  },
  {
    id: "style_studio_monochrome",
    name: "Studio Monochrome",
    description: "Editorial charcoal graphite for clean black-and-white printouts",
    category: "Studio",
    format: {
      barFill: "#374151",
      barStroke: "#111827",
      barCornerRadius: 2,
      barProgressColor: "#d1d5db",
      bold: true,
    },
  },
];

export function mergeNamedStyles(custom: readonly NamedStyle[]): NamedStyle[] {
  const seen = new Set<string>();
  const out: NamedStyle[] = [];
  for (const s of custom) {
    seen.add(s.id);
    out.push(s);
  }
  for (const b of BUILTIN_NAMED_STYLES) {
    if (!seen.has(b.id)) out.push(b);
  }
  return out;
}

export function cloneFormat(fmt: RowFormat): RowFormat {
  return JSON.parse(JSON.stringify(fmt)) as RowFormat;
}
