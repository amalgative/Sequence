import { useEffect, useRef } from "react";
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PieController,
  PointElement,
  ScatterController,
  Tooltip,
  type ChartConfiguration,
} from "chart.js";

/**
 * A Chart.js chart on screen — §12.2's charts, the on-screen (chart library) half of the owner's ruling
 * (the printed half is `output/dashboardPage.ts`, drawn with the plotter's own ops).
 *
 * ⚠ Only the pieces the eight chart types use are registered, so the bundle carries those and not
 * the whole library. ⚠ Colours come from the theme's CSS tokens at draw time: a canvas cannot read
 * `var(--text)`, and hard-coded colours would ignore the light/dark theme.
 */
Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PieController,
  PointElement,
  ScatterController,
  Tooltip,
);

export function themeColour(token: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return v || fallback;
}

/** A fixed, distinguishable editorial series palette — in order, so a series keeps its colour. */
export const SERIES_COLOURS = ["#4a6fa5", "#9e5a47", "#5a7d6a", "#b8860b", "#64748b", "#7c6a99", "#3d7a80", "#c27d52"];

function refineChartConfig(config: ChartConfiguration): ChartConfiguration {
  if (config.type !== "bar") return config;
  const barConfig = config as ChartConfiguration<"bar">;
  const opts = (barConfig.options ?? {}) as {
    indexAxis?: "x" | "y";
    scales?: Record<string, Record<string, unknown>>;
    plugins?: Record<string, unknown>;
  };
  const isHorizontal = opts.indexAxis === "y";
  const allNums = barConfig.data.datasets.flatMap((ds) =>
    (ds.data as unknown[]).filter((v): v is number => typeof v === "number" && Number.isFinite(v)),
  );
  const allInts = allNums.length > 0 && allNums.every((v) => Number.isInteger(v));
  const valueKey = isHorizontal ? "x" : "y";
  const categoryKey = isHorizontal ? "y" : "x";
  const existingScales = opts.scales ?? {};

  const datasets = barConfig.data.datasets.map((ds, i) => {
    const base = {
      ...ds,
      borderRadius: 6,
      borderSkipped: false as const,
      maxBarThickness: 44,
    };
    if (barConfig.data.datasets.length === 1 && !existingScales.y?.stacked && (barConfig.data.labels?.length ?? 0) > 1) {
      return {
        ...base,
        backgroundColor: (barConfig.data.labels ?? []).map((_, idx) => SERIES_COLOURS[idx % SERIES_COLOURS.length]),
      };
    }
    return {
      ...base,
      backgroundColor: ds.backgroundColor ?? SERIES_COLOURS[i % SERIES_COLOURS.length],
    };
  });

  return {
    ...barConfig,
    data: {
      ...barConfig.data,
      datasets,
    },
    options: {
      ...opts,
      scales: {
        ...existingScales,
        [categoryKey]: {
          ...existingScales[categoryKey],
          grid: { display: false },
          border: { display: false },
        },
        [valueKey]: {
          ...existingScales[valueKey],
          border: { display: false },
          grid: { color: "rgba(128, 128, 128, 0.14)" },
          ticks: {
            ...((existingScales[valueKey]?.ticks as Record<string, unknown> | undefined) ?? {}),
            ...(allInts ? { precision: 0, stepSize: 1 } : {}),
          },
        },
      },
    },
  } as ChartConfiguration;
}

export function ChartCanvas({
  config,
  label,
  onElementClick,
}: {
  config: ChartConfiguration;
  label: string;
  onElementClick?: (index: number, elementLabel: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const clickRef = useRef(onElementClick);
  clickRef.current = onElementClick;

  useEffect(() => {
    if (!ref.current) return;
    const text = themeColour("--text", "#ddd");
    const grid = themeColour("--border", "#444");
    Chart.defaults.color = text;
    Chart.defaults.borderColor = grid;
    const refined = refineChartConfig(config);
    const chart = new Chart(ref.current, {
      ...refined,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        ...refined.options,
        onClick: (_evt, elements, ch) => {
          const hit = elements?.[0];
          if (!hit || !clickRef.current) return;
          const rawLabel = ch.data.labels?.[hit.index];
          const textLabel = Array.isArray(rawLabel) ? rawLabel.join(" ") : String(rawLabel ?? "");
          clickRef.current(hit.index, textLabel);
        },
        onHover: (evt, elements) => {
          const target = evt.native?.target as HTMLElement | null;
          if (target) target.style.cursor = clickRef.current && elements.length > 0 ? "pointer" : "default";
        },
      },
    });
    return () => chart.destroy();
  }, [config]);
  return (
    <div style={{ position: "relative", height: 220 }}>
      <canvas ref={ref} role="img" aria-label={label} />
    </div>
  );
}
