"use client";

import { cn } from "@/lib/utils";
import { Group } from "@/components/workbench";

interface FeatureSummary {
  feature: string;
  mean_abs_shap: number;
  std_shap: number;
  values: number[];
  shap_values: number[];
}

interface SHAPSummaryChartProps {
  features: FeatureSummary[];
  maxItems?: number;
  className?: string;
}

/** Dot colour: red for a positive effect, blue for a negative one, stronger with size. */
function dotColor(shapVal: number) {
  const norm = Math.tanh(shapVal / 0.5);
  const intensity = Math.round((0.3 + Math.min(Math.abs(norm), 1) * 0.7) * 100);
  const hue = norm > 0 ? "var(--viz-div-neg)" : "var(--viz-div-pos)";
  return `color-mix(in oklab, ${hue} ${intensity}%, transparent)`;
}

/** Each column's average effect (bar) and one dot per sampled row (its effect, by colour). */
export function SHAPSummaryChart({
  features,
  maxItems = 12,
  className,
}: SHAPSummaryChartProps) {
  const sorted = [...features]
    .sort((a, b) => b.mean_abs_shap - a.mean_abs_shap)
    .slice(0, maxItems);

  const maxAbs = Math.max(...sorted.map((f) => f.mean_abs_shap), 0.001);

  return (
    <Group padded className={cn("space-y-1", className)}>
      {sorted.map((feat, i) => {
        const barWidth = (feat.mean_abs_shap / maxAbs) * 100;
        return (
          <div key={i} className="flex items-start gap-3 py-1.5">
            <span className="w-24 shrink-0 truncate text-right text-subhead font-medium text-foreground @xl:w-32" title={feat.feature}>
              {feat.feature.replace(/_/g, " ")}
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <div className="relative h-2.5 rounded-full bg-fill">
                <div
                  className="absolute inset-y-0 left-0 rounded-full"
                  style={{ width: `${barWidth}%`, background: "var(--viz-series-1)" }}
                />
              </div>
              <div className="mt-1 flex flex-wrap gap-0.5">
                {feat.shap_values.slice(0, 30).map((sv, j) => (
                  <span
                    key={j}
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: dotColor(sv) }}
                    title={`SHAP: ${sv.toFixed(3)}, Value: ${feat.values[j]?.toFixed(2)}`}
                  />
                ))}
              </div>
            </div>
            <span className="w-14 shrink-0 text-right text-subhead tabular-nums text-muted-foreground">
              {feat.mean_abs_shap.toFixed(3)}
            </span>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-3 text-subhead text-muted-foreground hairline-t">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: "var(--viz-div-neg)" }} aria-hidden />
          Raises the prediction
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: "var(--viz-div-pos)" }} aria-hidden />
          Lowers the prediction
        </span>
        <span className="@xl:ml-auto">Bar: average effect · one dot per row</span>
      </div>
    </Group>
  );
}
