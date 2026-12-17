/**
 * Rich schedule item appearance editor used both for per-item styling (`barOverrides`)
 * and for conditional formatting rules (`formatRules`).
 */

import type { CSSProperties } from "react";
import { Select } from "../../common/Select";
import { Toggle } from "../../common/Toggle";
import { flattenFill, isSolidFill, type BarFill, type GradientFill, type HatchFill, type PatternFill } from "../../model/barFill";
import { BAR_SHAPES, MILESTONE_SHAPES, type BarShape, type MilestoneShape } from "../../model/barShape";
import type { RowFormat } from "../../model/formatting";
import { contrastColor } from "../../theme/themes";
import { useT } from "../../i18n";

export type FillKind = "default" | "solid" | "gradient" | "hatch" | "crosshatch" | "dots";

export interface StylePreset {
  id: string;
  label: string;
  swatch: string;
  format: RowFormat;
}

export const STYLE_PRESETS: readonly StylePreset[] = [
  {
    id: "sequenceGreen",
    label: "Sequence Green",
    swatch: "#22c55e",
    format: { barFill: "#22c55e", barStroke: "#15803d", barStrokeWidth: 1, barProgressColor: "#16a34a", barCornerRadius: 4 },
  },
  {
    id: "oceanGradient",
    label: "Ocean Gradient",
    swatch: "#2563eb",
    format: {
      barFill: { kind: "gradient", from: "#38bdf8", to: "#1d4ed8", angleDeg: 0 },
      barStroke: "#1e40af",
      barCornerRadius: 4,
      barShadow: true,
    },
  },
  {
    id: "amberAlert",
    label: "Amber Alert",
    swatch: "#f59e0b",
    format: {
      barFill: "#f59e0b",
      barStroke: "#b45309",
      barStrokeWidth: 1.5,
      background: "#fff7ed",
      textColor: "#9a3412",
      bold: true,
    },
  },
  {
    id: "criticalStriped",
    label: "Critical Striped",
    swatch: "#ef4444",
    format: {
      barFill: { kind: "hatch", color: "#ef4444", background: "#fee2e2", angleDeg: 45, spacing: 5, weight: 1.5 },
      barStroke: "#b91c1c",
      barStrokeWidth: 2,
      textColor: "#dc2626",
      bold: true,
    },
  },
  {
    id: "phaseRibbon",
    label: "Phase Ribbon",
    swatch: "#6366f1",
    format: {
      barShape: "chevron",
      barFill: { kind: "gradient", from: "#6366f1", to: "#4338ca", angleDeg: 0 },
      barStroke: "#3730a3",
      barLabelColor: "#ffffff",
      bold: true,
    },
  },
  {
    id: "milestoneGold",
    label: "Milestone Gold",
    swatch: "#eab308",
    format: {
      barMilestoneShape: "flag",
      barFill: "#eab308",
      barStroke: "#a16207",
      barStrokeWidth: 1.5,
      barShadow: true,
    },
  },
  {
    id: "softTeal",
    label: "Soft Highlight",
    swatch: "#14b8a6",
    format: {
      barFill: "#14b8a6",
      barOpacity: 0.75,
      barCornerRadius: 8,
      background: "#ecfeff",
      textColor: "#0f766e",
    },
  },
  {
    id: "dashedSlate",
    label: "Dashed Outline",
    swatch: "#64748b",
    format: {
      barFill: "#64748b",
      barDash: [5, 3],
      barStroke: "#334155",
      barStrokeWidth: 1.5,
      barOpacity: 0.85,
    },
  },
];

const SWATCHES = [
  "#22c55e",
  "#10b981",
  "#06b6d4",
  "#3b82f6",
  "#6366f1",
  "#a855f7",
  "#ec4899",
  "#ef4444",
  "#f97316",
  "#eab308",
  "#64748b",
  "#ffffff",
];

const DASH_STYLES: readonly { value: string; label: string; dash: number[] | undefined }[] = [
  { value: "solid", label: "Solid", dash: undefined },
  { value: "dashed", label: "Dashed (5-3)", dash: [5, 3] },
  { value: "dotted", label: "Dotted (2-2)", dash: [2, 2] },
  { value: "long", label: "Long dash (9-4)", dash: [9, 4] },
  { value: "dashdot", label: "Dash-dot (7-3-2-3)", dash: [7, 3, 2, 3] },
];

const ENDPOINT_GLYPHS: Record<MilestoneShape, string> = {
  diamond: "◆",
  triangle: "▲",
  circle: "●",
  square: "■",
  flag: "⚑",
};

const field: CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "2px 5px",
  minWidth: 0,
};

const btn: CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 11,
  padding: "1px 6px",
};

const rowStyle: CSSProperties = {
  display: "flex",
  gap: 6,
  alignItems: "center",
  flexWrap: "wrap",
  marginBottom: 5,
};

const labelDim: CSSProperties = {
  display: "inline-flex",
  gap: 4,
  alignItems: "center",
  color: "var(--text-dim)",
  fontSize: 11,
};

function cleanFormat(raw: RowFormat): RowFormat {
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined) next[k] = v;
  }
  return next as RowFormat;
}

function normalizeHex(c: string | undefined, fallback = "#22c55e"): string {
  if (!c) return fallback;
  return /^#[0-9a-f]{6}$/i.test(c) ? c : fallback;
}

function fillKindOf(fill: BarFill | undefined): FillKind {
  if (!fill) return "default";
  if (isSolidFill(fill)) return "solid";
  if (fill.kind === "gradient") return "gradient";
  if (fill.kind === "hatch") return "hatch";
  return fill.style;
}

function primaryFillColor(fill: BarFill | undefined): string {
  if (!fill) return "#22c55e";
  if (isSolidFill(fill)) return fill;
  return fill.kind === "gradient" ? fill.from : fill.color;
}

function withPrimaryColor(fill: BarFill | undefined, color: string): BarFill {
  if (!fill || isSolidFill(fill)) return color;
  return fill.kind === "gradient" ? { ...fill, from: color } : { ...fill, color };
}

function fillOfKind(kind: FillKind, current: BarFill | undefined): BarFill | undefined {
  if (kind === "default") return undefined;
  const color = primaryFillColor(current);
  switch (kind) {
    case "solid":
      return color;
    case "gradient":
      return {
        kind: "gradient",
        from: color,
        to: current && !isSolidFill(current) && current.kind === "gradient" ? current.to : "#15803d",
        angleDeg: current && !isSolidFill(current) && current.kind === "gradient" ? current.angleDeg : 0,
      };
    case "hatch":
      return {
        kind: "hatch",
        color,
        ...(current && !isSolidFill(current) && "background" in current && current.background
          ? { background: current.background }
          : {}),
        angleDeg: current && !isSolidFill(current) && current.kind === "hatch" ? current.angleDeg : 45,
        spacing: current && !isSolidFill(current) && "spacing" in current ? current.spacing : 5,
        weight: current && !isSolidFill(current) && "weight" in current ? current.weight : 1.5,
      };
    default:
      return {
        kind: "pattern",
        style: kind,
        color,
        ...(current && !isSolidFill(current) && "background" in current && current.background
          ? { background: current.background }
          : {}),
        spacing: current && !isSolidFill(current) && "spacing" in current ? current.spacing : 5,
        weight: current && !isSolidFill(current) && "weight" in current ? current.weight : 1.5,
      };
  }
}

function dashKeyOf(dash: number[] | undefined): string {
  if (!dash || dash.length === 0) return "solid";
  const match = DASH_STYLES.find((d) => d.dash && d.dash.join(",") === dash.join(","));
  return match?.value ?? "dashed";
}

function previewFillCss(fill: BarFill | undefined): string {
  if (!fill) return "var(--accent, #22c55e)";
  if (isSolidFill(fill)) return fill;
  if (fill.kind === "gradient") return `linear-gradient(${fill.angleDeg + 90}deg, ${fill.from}, ${fill.to})`;
  if (fill.kind === "hatch") {
    const bg = fill.background ?? "transparent";
    return `repeating-linear-gradient(${fill.angleDeg}deg, ${fill.color} 0 ${fill.weight}px, ${bg} ${fill.weight}px ${fill.spacing}px)`;
  }
  if (fill.style === "crosshatch") {
    const bg = fill.background ?? "transparent";
    return `repeating-linear-gradient(45deg, ${fill.color} 0 ${fill.weight}px, transparent ${fill.weight}px ${fill.spacing}px), repeating-linear-gradient(-45deg, ${fill.color} 0 ${fill.weight}px, ${bg} ${fill.weight}px ${fill.spacing}px)`;
  }
  const bg = fill.background ?? "transparent";
  return `radial-gradient(${fill.color} ${fill.weight}px, ${bg} ${fill.weight}px) 0 0 / ${fill.spacing}px ${fill.spacing}px`;
}

function ColorWell({
  ariaLabel,
  value,
  fallback = "#22c55e",
  onChange,
  onClear,
  withSwatches = false,
}: {
  ariaLabel: string;
  value: string | undefined;
  fallback?: string;
  onChange: (hex: string) => void;
  onClear?: () => void;
  withSwatches?: boolean;
}) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, flexWrap: "wrap" }}>
      <input
        aria-label={ariaLabel}
        type="color"
        value={normalizeHex(value, fallback)}
        onChange={(e) => onChange(e.target.value)}
        style={{ ...field, width: 28, height: 22, padding: 1, cursor: "pointer" }}
      />
      {value && onClear && (
        <button
          type="button"
          aria-label={`Clear ${ariaLabel}`}
          title="Clear (use rule or default)"
          onClick={onClear}
          style={{ ...btn, padding: "0 4px", fontSize: 10 }}
        >
          ✕
        </button>
      )}
      {withSwatches && (
        <span style={{ display: "inline-flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
          {SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              aria-label={`${ariaLabel} ${hex}`}
              title={hex}
              onClick={() => onChange(hex)}
              style={{
                width: 12,
                height: 12,
                padding: 0,
                borderRadius: 2,
                border: value === hex ? "1.5px solid var(--text)" : "1px solid var(--border)",
                background: hex,
                cursor: "pointer",
              }}
            />
          ))}
        </span>
      )}
    </span>
  );
}

export function StylePreviewStrip({ value, isMilestone }: { value: RowFormat; isMilestone?: boolean }) {
  const { tr } = useT();
  const flat = value.barFill ? flattenFill(value.barFill) : "#22c55e";
  const barBorder = value.barStrokeWidth === 0
    ? "none"
    : `${value.barStrokeWidth ?? 1}px ${value.barDash?.length ? (value.barDash[0] <= 2 ? "dotted" : "dashed") : "solid"} ${value.barStroke ?? flat}`;
  const shape = value.barShape ?? "rectangle";
  const radius = value.barCornerRadius ?? (shape === "rounded" ? 10 : 2);
  const heightPx = shape === "hairline" ? 4 : Math.max(8, Math.min(24, Math.round(16 * (value.barHeight ?? 1))));

  return (
    <div
      data-style-preview
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "7px 8px",
        marginBottom: 8,
        borderRadius: 4,
        border: "1px solid var(--border)",
        background: "var(--bg-app)",
      }}
    >
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          alignItems: "center",
          gap: 6,
          height: 26,
        }}
      >
        {isMilestone ? (
          <span
            style={{
              fontSize: 16,
              color: flat,
              opacity: value.barOpacity ?? 1,
              textShadow: value.barShadow ? "0 1px 3px rgba(0,0,0,0.4)" : undefined,
            }}
          >
            {ENDPOINT_GLYPHS[value.barMilestoneShape ?? "diamond"]}
          </span>
        ) : (
          <div style={{ position: "relative", flex: 1, height: heightPx, display: "flex", alignItems: "center" }}>
            {value.barStartCap && (
              <span style={{ fontSize: 11, color: value.barStroke ?? flat, marginRight: -3, lineHeight: 1 }}>
                {ENDPOINT_GLYPHS[value.barStartCap]}
              </span>
            )}
            <div
              style={{
                position: "relative",
                flex: 1,
                height: heightPx,
                background: previewFillCss(value.barFill),
                border: barBorder,
                borderRadius: shape === "chevron" ? 0 : radius,
                clipPath: shape === "chevron" ? "polygon(0 0, calc(100% - 7px) 0, 100% 50%, calc(100% - 7px) 100%, 0 100%, 7px 50%)" : undefined,
                opacity: value.barOpacity ?? 1,
                boxShadow: value.barShadow ? "0 2px 5px rgba(0,0,0,0.35)" : undefined,
                overflow: "hidden",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {value.barProgressColor && (
                <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: "45%", background: value.barProgressColor, opacity: 0.7 }} />
              )}
              {value.barLabel && (
                <span
                  style={{
                    position: "relative",
                    fontSize: 10,
                    padding: "0 4px",
                    color: value.barLabelColor ?? contrastColor(flat),
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {value.barLabel}
                </span>
              )}
            </div>
            {value.barEndCap && (
              <span style={{ fontSize: 11, color: value.barStroke ?? flat, marginLeft: -3, lineHeight: 1 }}>
                {ENDPOINT_GLYPHS[value.barEndCap]}
              </span>
            )}
          </div>
        )}
      </div>
      <div
        style={{
          padding: "3px 8px",
          borderRadius: 3,
          border: "1px solid var(--border)",
          background: value.background ?? "var(--bg-panel)",
          color: value.textColor ?? "var(--text)",
          fontWeight: value.bold ? 700 : 400,
          fontStyle: value.italic ? "italic" : "normal",
          fontSize: 11,
          whiteSpace: "nowrap",
        }}
      >
        {tr("Row sample")}
      </div>
    </div>
  );
}

export function FormatStyleEditor({
  value,
  onChange,
  idPrefix,
  compact = false,
  showPresets = false,
  isMilestone = false,
  previewFallback,
}: {
  value: RowFormat;
  onChange: (next: RowFormat) => void;
  idPrefix: string;
  compact?: boolean;
  showPresets?: boolean;
  isMilestone?: boolean;
  previewFallback?: RowFormat;
}) {
  const { tr } = useT();
  const patch = (updates: Partial<RowFormat>) => onChange(cleanFormat({ ...value, ...updates }));
  const effective = previewFallback ? { ...previewFallback, ...value } : value;
  const fKind = fillKindOf(value.barFill);
  const fillObj = value.barFill && !isSolidFill(value.barFill) ? value.barFill : null;
  const gradient = fillObj?.kind === "gradient" ? (fillObj as GradientFill) : null;
  const hatch = fillObj?.kind === "hatch" ? (fillObj as HatchFill) : null;
  const pattern = fillObj?.kind === "pattern" ? (fillObj as PatternFill) : null;

  return (
    <div style={{ fontSize: 11 }}>
      {!compact && <StylePreviewStrip value={effective} isMilestone={isMilestone} />}

      {showPresets && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ color: "var(--text-dim)", fontSize: 10, marginBottom: 4 }}>{tr("Presets")}</div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {STYLE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-label={`Preset ${p.label}`}
                onClick={() => onChange(cleanFormat(p.format))}
                style={{
                  ...btn,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 10,
                  padding: "2px 6px",
                }}
              >
                <span style={{ width: 8, height: 8, borderRadius: 2, background: p.swatch, display: "inline-block" }} />
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Bar Fill */}
      <div style={rowStyle}>
        <label style={labelDim}>
          {tr("Fill")}
          <Select
            ariaLabel={`${idPrefix} fill style`}
            value={fKind}
            onChange={(v) => patch({ barFill: fillOfKind(v as FillKind, value.barFill) })}
            options={[
              { value: "default", label: "Default" },
              { value: "solid", label: "Solid" },
              { value: "gradient", label: "Gradient" },
              { value: "hatch", label: "Hatch" },
              { value: "crosshatch", label: "Cross-hatch" },
              { value: "dots", label: "Dots" },
            ]}
          />
        </label>
        <ColorWell
          ariaLabel={`${idPrefix} bar fill`}
          value={value.barFill ? primaryFillColor(value.barFill) : undefined}
          onChange={(hex) => patch({ barFill: withPrimaryColor(value.barFill ?? hex, hex) })}
          onClear={() => patch({ barFill: undefined })}
          withSwatches={!compact}
        />
      </div>

      {gradient && (
        <div style={rowStyle}>
          <label style={labelDim}>
            Gradient to
            <ColorWell
              ariaLabel={`${idPrefix} gradient end colour`}
              value={gradient.to}
              fallback="#15803d"
              onChange={(hex) => patch({ barFill: { ...gradient, to: hex } })}
            />
          </label>
          <label style={labelDim}>
            Angle
            <Select
              ariaLabel={`${idPrefix} gradient angle`}
              value={String(gradient.angleDeg)}
              onChange={(v) => patch({ barFill: { ...gradient, angleDeg: Number(v) } })}
              options={[
                { value: "0", label: "Horizontal (0°)" },
                { value: "45", label: "Diagonal (45°)" },
                { value: "90", label: "Vertical (90°)" },
                { value: "135", label: "Diagonal (135°)" },
                { value: "180", label: "Reversed (180°)" },
              ]}
            />
          </label>
        </div>
      )}

      {(hatch || pattern) && (
        <div style={rowStyle}>
          <label style={labelDim}>
            Pattern bg
            <ColorWell
              ariaLabel={`${idPrefix} pattern background`}
              value={(hatch ?? pattern)!.background}
              fallback="#16181d"
              onChange={(hex) => patch({ barFill: { ...(hatch ?? pattern)!, background: hex } })}
              onClear={() => {
                const next = { ...(hatch ?? pattern)! };
                delete next.background;
                patch({ barFill: next });
              }}
            />
          </label>
          {hatch && (
            <label style={labelDim}>
              Angle
              <Select
                ariaLabel={`${idPrefix} hatch angle`}
                value={String(hatch.angleDeg)}
                onChange={(v) => patch({ barFill: { ...hatch, angleDeg: Number(v) } })}
                options={[
                  { value: "-45", label: "-45°" },
                  { value: "0", label: "0°" },
                  { value: "45", label: "45°" },
                  { value: "90", label: "90°" },
                ]}
              />
            </label>
          )}
          <label style={labelDim}>
            Spacing
            <input
              aria-label={`${idPrefix} pattern spacing`}
              type="number"
              min={2}
              max={16}
              step={1}
              value={(hatch ?? pattern)!.spacing}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n >= 2) patch({ barFill: { ...(hatch ?? pattern)!, spacing: n } });
              }}
              style={{ ...field, width: 42 }}
            />
          </label>
          <label style={labelDim}>
            Weight
            <input
              aria-label={`${idPrefix} pattern weight`}
              type="number"
              min={0.5}
              max={4}
              step={0.5}
              value={(hatch ?? pattern)!.weight}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n >= 0.5) patch({ barFill: { ...(hatch ?? pattern)!, weight: n } });
              }}
              style={{ ...field, width: 44 }}
            />
          </label>
        </div>
      )}

      {/* Shape & Geometry */}
      <div style={rowStyle}>
        <label style={labelDim}>
          Shape
          <Select
            ariaLabel={`${idPrefix} bar shape`}
            value={value.barShape ?? ""}
            onChange={(v) => patch({ barShape: v === "" ? undefined : (v as BarShape) })}
            options={[
              { value: "", label: "Default" },
              ...BAR_SHAPES.map((sh) => ({ value: sh, label: sh[0].toUpperCase() + sh.slice(1) })),
            ]}
          />
        </label>
        <label style={labelDim}>
          Radius
          <input
            aria-label={`${idPrefix} corner radius`}
            type="number"
            min={0}
            max={20}
            step={1}
            placeholder="auto"
            value={value.barCornerRadius ?? ""}
            onChange={(e) =>
              patch({ barCornerRadius: e.target.value === "" ? undefined : Math.max(0, Math.min(20, Number(e.target.value))) })
            }
            style={{ ...field, width: 46 }}
          />
        </label>
        <label style={labelDim}>
          Height
          <input
            aria-label={`${idPrefix} bar height`}
            type="number"
            min={0.1}
            max={2}
            step={0.1}
            placeholder="auto"
            value={value.barHeight ?? ""}
            onChange={(e) => patch({ barHeight: e.target.value === "" ? undefined : Number(e.target.value) })}
            style={{ ...field, width: 48 }}
          />
        </label>
        <label style={labelDim}>
          Opacity
          <Select
            ariaLabel={`${idPrefix} bar opacity`}
            value={value.barOpacity !== undefined ? String(value.barOpacity) : ""}
            onChange={(v) => patch({ barOpacity: v === "" ? undefined : Number(v) })}
            options={[
              { value: "", label: "100%" },
              { value: "0.85", label: "85%" },
              { value: "0.7", label: "70%" },
              { value: "0.5", label: "50%" },
              { value: "0.3", label: "30%" },
            ]}
          />
        </label>
        <Toggle
          inline
          label="Shadow"
          title="Add a subtle drop shadow behind the bar"
          checked={Boolean(value.barShadow)}
          onChange={(v) => patch({ barShadow: v ? true : undefined })}
        />
      </div>

      {/* Border / Outline */}
      <div style={rowStyle}>
        <label style={labelDim}>
          Border
          <ColorWell
            ariaLabel={`${idPrefix} bar stroke`}
            value={value.barStroke}
            fallback="#1e293b"
            onChange={(hex) => patch({ barStroke: hex })}
            onClear={() => patch({ barStroke: undefined })}
          />
        </label>
        <label style={labelDim}>
          Width
          <Select
            ariaLabel={`${idPrefix} stroke width`}
            value={value.barStrokeWidth !== undefined ? String(value.barStrokeWidth) : ""}
            onChange={(v) => patch({ barStrokeWidth: v === "" ? undefined : Number(v) })}
            options={[
              { value: "", label: "Auto" },
              { value: "0", label: "None (0)" },
              { value: "1", label: "1 px" },
              { value: "1.5", label: "1.5 px" },
              { value: "2", label: "2 px" },
              { value: "3", label: "3 px" },
              { value: "4", label: "4 px" },
            ]}
          />
        </label>
        <label style={labelDim}>
          Line
          <Select
            ariaLabel={`${idPrefix} border style`}
            value={dashKeyOf(value.barDash)}
            onChange={(v) => {
              const found = DASH_STYLES.find((d) => d.value === v);
              patch({ barDash: found?.dash });
            }}
            options={DASH_STYLES.map((d) => ({ value: d.value, label: d.label }))}
          />
        </label>
      </div>

      {/* Endpoints & Progress */}
      <div style={rowStyle}>
        <label style={labelDim}>
          Milestone
          <Select
            ariaLabel={`${idPrefix} milestone shape`}
            value={value.barMilestoneShape ?? ""}
            onChange={(v) => patch({ barMilestoneShape: v === "" ? undefined : (v as MilestoneShape) })}
            options={[
              { value: "", label: "Default" },
              ...MILESTONE_SHAPES.map((sh) => ({ value: sh, label: `${ENDPOINT_GLYPHS[sh]} ${sh[0].toUpperCase() + sh.slice(1)}` })),
            ]}
          />
        </label>
        <label style={labelDim}>
          Start cap
          <Select
            ariaLabel={`${idPrefix} start cap`}
            value={value.barStartCap ?? ""}
            onChange={(v) => patch({ barStartCap: v === "" ? undefined : (v as MilestoneShape) })}
            options={[
              { value: "", label: "None" },
              ...MILESTONE_SHAPES.map((sh) => ({ value: sh, label: `${ENDPOINT_GLYPHS[sh]} ${sh[0].toUpperCase() + sh.slice(1)}` })),
            ]}
          />
        </label>
        <label style={labelDim}>
          End cap
          <Select
            ariaLabel={`${idPrefix} end cap`}
            value={value.barEndCap ?? ""}
            onChange={(v) => patch({ barEndCap: v === "" ? undefined : (v as MilestoneShape) })}
            options={[
              { value: "", label: "None" },
              ...MILESTONE_SHAPES.map((sh) => ({ value: sh, label: `${ENDPOINT_GLYPHS[sh]} ${sh[0].toUpperCase() + sh.slice(1)}` })),
            ]}
          />
        </label>
        <label style={labelDim}>
          Progress
          <ColorWell
            ariaLabel={`${idPrefix} progress colour`}
            value={value.barProgressColor}
            fallback="#166534"
            onChange={(hex) => patch({ barProgressColor: hex })}
            onClear={() => patch({ barProgressColor: undefined })}
          />
        </label>
      </div>

      {/* Bar Label & Row / Card */}
      <div style={rowStyle}>
        <label style={{ ...labelDim, flex: "1 1 130px" }}>
          Label
          <input
            aria-label={`${idPrefix} bar label`}
            placeholder="default caption"
            value={value.barLabel ?? ""}
            onChange={(e) => patch({ barLabel: e.target.value === "" ? undefined : e.target.value })}
            style={{ ...field, flex: 1, minWidth: 70 }}
          />
        </label>
        <label style={labelDim}>
          Label colour
          <ColorWell
            ariaLabel={`${idPrefix} label colour`}
            value={value.barLabelColor}
            fallback="#ffffff"
            onChange={(hex) => patch({ barLabelColor: hex })}
            onClear={() => patch({ barLabelColor: undefined })}
          />
        </label>
      </div>

      <div style={rowStyle}>
        <label style={labelDim}>
          {tr("Row / card")}
          <ColorWell
            ariaLabel={`${idPrefix} background`}
            value={value.background}
            fallback="#f5b301"
            onChange={(hex) => patch({ background: hex })}
            onClear={() => patch({ background: undefined })}
          />
        </label>
        <label style={labelDim}>
          {tr("Text")}
          <ColorWell
            ariaLabel={`${idPrefix} text colour`}
            value={value.textColor}
            fallback="#e6e8ec"
            onChange={(hex) => patch({ textColor: hex })}
            onClear={() => patch({ textColor: undefined })}
          />
        </label>
        <button
          type="button"
          aria-label={`${idPrefix} bold`}
          aria-pressed={Boolean(value.bold)}
          title="Bold text"
          onClick={() => patch({ bold: value.bold ? undefined : true })}
          style={{ ...btn, fontWeight: 700, borderColor: value.bold ? "var(--accent)" : "var(--border)" }}
        >
          B
        </button>
        <button
          type="button"
          aria-label={`${idPrefix} italic`}
          aria-pressed={Boolean(value.italic)}
          title="Italic text"
          onClick={() => patch({ italic: value.italic ? undefined : true })}
          style={{ ...btn, fontStyle: "italic", borderColor: value.italic ? "var(--accent)" : "var(--border)" }}
        >
          I
        </button>
      </div>
    </div>
  );
}
