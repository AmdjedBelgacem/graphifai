"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface Feature {
  name: string;
  value: number;
}

interface FeatureImportanceChartProps {
  title?: string;
  subtitle?: string;
  features: Feature[];
  maxItems?: number;
  className?: string;
}

export function FeatureImportanceChart({
  title = "Global Feature Importance",
  subtitle = "SHAP value contribution by feature",
  features,
  maxItems = 8,
  className,
}: FeatureImportanceChartProps) {
  const sorted = [...features]
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    .slice(0, maxItems);

  const maxAbs = Math.max(...sorted.map((f) => Math.abs(f.value)), 0.001);
  const barHeight = 36;
  const labelWidth = 160;
  const valueLabelWidth = 50;
  const chartWidth = 320;
  const totalHeight = sorted.length * barHeight + 10;
  const centerX = labelWidth + chartWidth / 2;
  const barRadius = 4;

  function getBarPath(
    value: number,
    y: number,
  ): string {
    const absVal = Math.abs(value);
    const halfWidth = (absVal / maxAbs) * (chartWidth / 2);
    const h = 20;
    const ty = y + (barHeight - h) / 2;

    if (value >= 0) {
      const x1 = centerX;
      const x2 = centerX + halfWidth;
      return `M${x1},${ty} L${x2 - barRadius},${ty} Q${x2},${ty} ${x2},${ty + barRadius} L${x2},${ty + h - barRadius} Q${x2},${ty + h} ${x2 - barRadius},${ty + h} L${x1},${ty + h} Z`;
    } else {
      const x1 = centerX;
      const x2 = centerX - halfWidth;
      return `M${x1},${ty} L${x2 + barRadius},${ty} Q${x2},${ty} ${x2},${ty + barRadius} L${x2},${ty + h - barRadius} Q${x2},${ty + h} ${x2 + barRadius},${ty + h} L${x1},${ty + h} Z`;
    }
  }

  return (
    <Card className={cn("border border-border/60", className)}>
      <CardHeader className="pb-1">
        <CardTitle className="text-sm font-semibold">{title}</CardTitle>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
        <div className="flex items-center gap-4 pt-1">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
            <span className="text-[10px] text-muted-foreground">Positive</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
            <span className="text-[10px] text-muted-foreground">Negative</span>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {sorted.length > 0 ? (
          <div className="overflow-x-auto">
            <svg
              width={labelWidth + chartWidth + valueLabelWidth}
              height={totalHeight}
              className="w-full"
              role="img"
              aria-label={title}
            >
              {/* Center axis line */}
              <line
                x1={centerX}
                y1={0}
                x2={centerX}
                y2={totalHeight}
                stroke="hsl(var(--border))"
                strokeWidth={1}
                strokeDasharray="3,3"
              />

              {/* Axis labels at center */}
              <text
                x={centerX - chartWidth / 4}
                y={totalHeight - 2}
                textAnchor="middle"
                className="fill-muted-foreground"
                fontSize={9}
              >
                {(-maxAbs / 2).toFixed(2)}
              </text>
              <text
                x={centerX}
                y={totalHeight - 2}
                textAnchor="middle"
                className="fill-muted-foreground"
                fontSize={9}
              >
                0
              </text>
              <text
                x={centerX + chartWidth / 4}
                y={totalHeight - 2}
                textAnchor="middle"
                className="fill-muted-foreground"
                fontSize={9}
              >
                {(maxAbs / 2).toFixed(2)}
              </text>

              {sorted.map((feature, i) => {
                const y = i * barHeight;
                const isPositive = feature.value >= 0;
                const fill = isPositive ? "#f43f5e" : "#0ea5e9";

                return (
                  <g key={feature.name}>
                    {/* Feature label */}
                    <text
                      x={labelWidth - 8}
                      y={y + barHeight / 2 + 1}
                      textAnchor="end"
                      dominantBaseline="middle"
                      className="fill-foreground"
                      fontSize={12}
                    >
                      {feature.name.replace(/_/g, " ")}
                    </text>

                    {/* Bar */}
                    <path
                      d={getBarPath(feature.value, y)}
                      fill={fill}
                      opacity={0.9}
                    />

                    {/* Value label */}
                    <text
                      x={
                        isPositive
                          ? centerX +
                            (Math.abs(feature.value) / maxAbs) *
                              (chartWidth / 2) +
                            6
                          : centerX -
                            (Math.abs(feature.value) / maxAbs) *
                              (chartWidth / 2) -
                            6
                      }
                      y={y + barHeight / 2 + 1}
                      textAnchor={isPositive ? "start" : "end"}
                      dominantBaseline="middle"
                      className="fill-muted-foreground"
                      fontSize={10}
                    >
                      {feature.value >= 0 ? "+" : ""}
                      {feature.value.toFixed(3)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No feature importance data available.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
