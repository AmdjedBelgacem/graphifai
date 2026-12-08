"use client";

import { cn } from "@/lib/utils";
import { Group, EmptyState } from "@/components/workbench";

interface DependencePoint {
  feature_value: number;
  shap_value: number;
  interaction_value?: number;
}

interface SHAPDependenceChartProps {
  feature_x: string;
  feature_interaction: string | null;
  points: DependencePoint[];
  /** Set for a text column: point i sits at x = index into this list. */
  x_categories?: string[] | null;
  className?: string;
}

const TICK = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };

/** How one column's value moves its effect on the prediction, optionally coloured by a second column. */
export function SHAPDependenceChart({
  feature_x,
  feature_interaction,
  points,
  x_categories,
  className,
}: SHAPDependenceChartProps) {
  if (!points || points.length === 0) {
    return (
      <Group className={className}>
        <EmptyState title="No dependence data available" />
      </Group>
    );
  }

  const categorical = !!x_categories && x_categories.length > 0;
  // Categories get half a slot of room on each side so edge points aren't clipped.
  const xMin = categorical ? -0.5 : Math.min(...points.map((p) => p.feature_value));
  const xMax = categorical ? x_categories!.length - 0.5 : Math.max(...points.map((p) => p.feature_value));
  const yMin = Math.min(...points.map((p) => p.shap_value));
  const yMax = Math.max(...points.map((p) => p.shap_value));

  const xRange = xMax - xMin || 1;
  const yRange = yMax - yMin || 1;

  const svgWidth = 500;
  const svgHeight = 300;
  const padding = { top: 20, right: 30, bottom: 40, left: 60 };
  const plotWidth = svgWidth - padding.left - padding.right;
  const plotHeight = svgHeight - padding.top - padding.bottom;

  const scaleX = (v: number) => padding.left + ((v - xMin) / xRange) * plotWidth;
  const scaleY = (v: number) => padding.top + plotHeight - ((v - yMin) / yRange) * plotHeight;

  const iMin = Math.min(...points.map((p) => p.interaction_value ?? 0));
  const iMax = Math.max(...points.map((p) => p.interaction_value ?? 0));
  // Low → high value of the colouring column: blue → red, mixed in OKLab.
  const colorScale = (val: number) => {
    if (!feature_interaction) return "var(--viz-series-1)";
    const norm = (val - iMin) / (iMax - iMin || 1);
    return `color-mix(in oklab, var(--viz-div-neg) ${Math.round(norm * 100)}%, var(--viz-div-pos))`;
  };

  const xTicks = 5;
  const yTicks = 5;

  return (
    <Group padded className={className}>
      <p className="mb-2 text-subhead text-muted-foreground">
        How {feature_x.replace(/_/g, " ")} affects the prediction
        {feature_interaction ? ` (coloured by ${feature_interaction.replace(/_/g, " ")})` : ""}
      </p>
      <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="h-auto w-full" role="img" aria-label={`SHAP dependence of ${feature_x}`}>
        {categorical && x_categories!.map((label, i) => (
          <text key={`c${i}`} x={scaleX(i)} y={svgHeight - 8} textAnchor="middle" {...TICK}>
            {label.length > 12 ? `${label.slice(0, 12)}…` : label}
          </text>
        ))}
        {!categorical && Array.from({ length: xTicks + 1 }).map((_, i) => {
          const x = padding.left + (i / xTicks) * plotWidth;
          const val = xMin + (i / xTicks) * xRange;
          return (
            <g key={`x${i}`}>
              <line x1={x} y1={padding.top} x2={x} y2={padding.top + plotHeight} stroke="var(--viz-grid)" />
              <text x={x} y={svgHeight - 8} textAnchor="middle" {...TICK}>
                {val.toFixed(1)}
              </text>
            </g>
          );
        })}
        {Array.from({ length: yTicks + 1 }).map((_, i) => {
          const y = padding.top + plotHeight - (i / yTicks) * plotHeight;
          const val = yMin + (i / yTicks) * yRange;
          return (
            <g key={`y${i}`}>
              <line x1={padding.left} y1={y} x2={padding.left + plotWidth} y2={y} stroke="var(--viz-grid)" />
              <text x={padding.left - 8} y={y + 3} textAnchor="end" {...TICK}>
                {val.toFixed(2)}
              </text>
            </g>
          );
        })}

        {yMin < 0 && yMax > 0 && (
          <line
            x1={padding.left}
            y1={scaleY(0)}
            x2={padding.left + plotWidth}
            y2={scaleY(0)}
            stroke="var(--viz-reference)"
            strokeDasharray="4 4"
          />
        )}

        {points.map((p, i) => (
          <circle
            key={i}
            cx={scaleX(p.feature_value)}
            cy={scaleY(p.shap_value)}
            r={3.5}
            fill={colorScale(p.interaction_value ?? 0)}
            fillOpacity={0.75}
            stroke="hsl(var(--card))"
            strokeWidth={0.5}
          />
        ))}

        <text x={padding.left + plotWidth / 2} y={svgHeight - 1} textAnchor="middle" {...TICK}>
          {feature_x.replace(/_/g, " ")}
        </text>
        <text
          x={12}
          y={padding.top + plotHeight / 2}
          textAnchor="middle"
          {...TICK}
          transform={`rotate(-90, 12, ${padding.top + plotHeight / 2})`}
        >
          SHAP value
        </text>
      </svg>

      {feature_interaction && (
        <div className={cn("mt-2 flex items-center justify-center gap-2 text-subhead text-muted-foreground")}>
          <span>Low</span>
          <span
            className="h-2 w-20 rounded"
            style={{ background: "linear-gradient(in oklab to right, var(--viz-div-pos), var(--viz-div-neg))" }}
            aria-hidden
          />
          <span>High</span>
          <span className="ml-1">{feature_interaction.replace(/_/g, " ")}</span>
        </div>
      )}
    </Group>
  );
}
