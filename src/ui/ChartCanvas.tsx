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

/** A fixed, distinguishable series palette — in order, so a series keeps its colour. */
export const SERIES_COLOURS = ["#4e79a7", "#f28e2b", "#59a14f", "#e15759", "#76b7b2", "#edc948", "#b07aa1", "#9c755f"];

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
    const chart = new Chart(ref.current, {
      ...config,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        ...config.options,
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
