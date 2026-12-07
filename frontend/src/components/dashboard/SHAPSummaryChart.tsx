"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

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

export function SHAPSummaryChart({
  features,
  maxItems = 12,
  className,
}: SHAPSummaryChartProps) {
  const sorted = [...features]
    .sort((a, b) => b.mean_abs_shap - a.mean_abs_shap)
    .slice(0, maxItems);

  const maxAbs = Math.max(...sorted.map((f) => f.mean_abs_shap), 0.001);
  const barHeight = 28;

  const colorScale = (shapVal: number) => {
    const norm = Math.tanh(shapVal / 0.5);
    if (norm > 0) {
      const intensity = Math.min(Math.abs(norm), 1);
      return `rgba(239, 68, 68, ${0.3 + intensity * 0.7})`;
    } else {
      const intensity = Math.min(Math.abs(norm), 1);
      return `rgba(59, 130, 246, ${0.3 + intensity * 0.7})`;
    }
  };

  return (
    <Card className={cn("border-border/60", className)}>
      <CardHeader className="pb-3">
        <CardTitle className="text-[15px] font-semibold">SHAP Summary</CardTitle>
        <p className="text-xs text-muted-foreground">
          Feature impact distribution across samples. Color = feature value (red = high, blue = low).
        </p>
      </CardHeader>
      <CardContent className="space-y-1">
        {sorted.map((feat, i) => {
          const barWidth = (feat.mean_abs_shap / maxAbs) * 100;

          return (
            <div key={i} className="flex items-center gap-3" style={{ height: barHeight + 8 }}>
              <span className="w-28 text-[11px] font-medium text-foreground truncate text-right shrink-0">
                {feat.feature.replace(/_/g, " ")}
              </span>
              <div className="flex-1 relative">
                <div className="absolute left-0 top-0 h-3 rounded-full bg-muted/30" style={{ width: "100%" }} />
                <div
                  className="absolute left-0 top-0 h-3 rounded-full transition-all"
                  style={{ width: `${barWidth}%`, background: "hsl(var(--primary) / 0.6)" }}
                />
                <div className="flex gap-0.5 mt-1 flex-wrap">
                  {feat.shap_values.slice(0, 30).map((sv, j) => (
                    <div
                      key={j}
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: colorScale(sv) }}
                      title={`SHAP: ${sv.toFixed(3)}, Value: ${feat.values[j]?.toFixed(2)}`}
                    />
                  ))}
                </div>
              </div>
              <span className="w-16 text-[10px] font-mono text-muted-foreground text-right shrink-0">
                {feat.mean_abs_shap.toFixed(3)}
              </span>
            </div>
          );
        })}

        <div className="flex items-center gap-4 mt-3 pt-3 border-t text-[10px] text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-rose-500" />
            <span>High feature value</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-sky-500" />
            <span>Low feature value</span>
          </div>
          <span className="ml-auto">Dot size = sample</span>
        </div>
      </CardContent>
    </Card>
  );
}
