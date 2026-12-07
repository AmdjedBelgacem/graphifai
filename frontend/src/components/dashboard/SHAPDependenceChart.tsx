"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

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

export function SHAPDependenceChart({
  feature_x,
  feature_interaction,
  points,
  x_categories,
  className,
}: SHAPDependenceChartProps) {
  if (!points || points.length === 0) {
    return (
      <Card className={cn("border-border/60", className)}>
        <CardContent className="py-12 text-center text-muted-foreground text-sm">
          No dependence data available
        </CardContent>
      </Card>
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

  const colorScale = (val: number) => {
    if (!feature_interaction) return "hsl(var(--primary))";
    const norm = (val - Math.min(...points.map((p) => p.interaction_value ?? 0))) /
      (Math.max(...points.map((p) => p.interaction_value ?? 0)) - Math.min(...points.map((p) => p.interaction_value ?? 0)) || 1);
    const r = Math.round(59 + norm * 180);
    const b = Math.round(246 - norm * 180);
    return `rgb(${r}, 100, ${b})`;
  };

  const xTicks = 5;
  const yTicks = 5;

  return (
    <Card className={cn("border-border/60", className)}>
      <CardHeader className="pb-3">
        <CardTitle className="text-[15px] font-semibold">SHAP Dependence</CardTitle>
        <p className="text-xs text-muted-foreground">
          How {feature_x.replace(/_/g, " ")} affects the prediction
          {feature_interaction ? ` (colored by ${feature_interaction.replace(/_/g, " ")})` : ""}
        </p>
      </CardHeader>
      <CardContent>
        <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-auto">
          {/* Grid lines */}
          {categorical && x_categories!.map((label, i) => (
            <text key={`c${i}`} x={scaleX(i)} y={svgHeight - 8} textAnchor="middle" fontSize={10} fill="hsl(var(--muted-foreground))">
              {label.length > 12 ? `${label.slice(0, 12)}…` : label}
            </text>
          ))}
          {!categorical && Array.from({ length: xTicks + 1 }).map((_, i) => {
            const x = padding.left + (i / xTicks) * plotWidth;
            const val = xMin + (i / xTicks) * xRange;
            return (
              <g key={`x${i}`}>
                <line x1={x} y1={padding.top} x2={x} y2={padding.top + plotHeight} stroke="hsl(var(--border))" strokeOpacity={0.3} />
                <text x={x} y={svgHeight - 8} textAnchor="middle" fontSize={10} fill="hsl(var(--muted-foreground))">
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
                <line x1={padding.left} y1={y} x2={padding.left + plotWidth} y2={y} stroke="hsl(var(--border))" strokeOpacity={0.3} />
                <text x={padding.left - 8} y={y + 3} textAnchor="end" fontSize={10} fill="hsl(var(--muted-foreground))">
                  {val.toFixed(2)}
                </text>
              </g>
            );
          })}

          {/* Zero line */}
          {yMin < 0 && yMax > 0 && (
            <line
              x1={padding.left}
              y1={scaleY(0)}
              x2={padding.left + plotWidth}
              y2={scaleY(0)}
              stroke="hsl(var(--muted-foreground))"
              strokeDasharray="4 4"
              strokeOpacity={0.5}
            />
          )}

          {/* Points */}
          {points.map((p, i) => (
            <circle
              key={i}
              cx={scaleX(p.feature_value)}
              cy={scaleY(p.shap_value)}
              r={3.5}
              fill={colorScale(p.interaction_value ?? 0)}
              fillOpacity={0.7}
              stroke="hsl(var(--background))"
              strokeWidth={0.5}
            />
          ))}

          {/* Axis labels */}
          <text x={padding.left + plotWidth / 2} y={svgHeight - 1} textAnchor="middle" fontSize={11} fill="hsl(var(--muted-foreground))">
            {feature_x.replace(/_/g, " ")}
          </text>
          <text
            x={12}
            y={padding.top + plotHeight / 2}
            textAnchor="middle"
            fontSize={11}
            fill="hsl(var(--muted-foreground))"
            transform={`rotate(-90, 12, ${padding.top + plotHeight / 2})`}
          >
            SHAP value
          </text>
        </svg>

        {feature_interaction && (
          <div className="flex items-center justify-center gap-2 mt-2 text-[10px] text-muted-foreground">
            <span>Low</span>
            <div className="w-20 h-2 rounded" style={{
              background: "linear-gradient(to right, rgb(59, 100, 246), rgb(239, 100, 66))"
            }} />
            <span>High</span>
            <span className="ml-1">{feature_interaction.replace(/_/g, " ")}</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
