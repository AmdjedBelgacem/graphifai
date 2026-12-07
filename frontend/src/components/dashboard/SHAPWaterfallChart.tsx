"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { ArrowUp, ArrowDown, Minus, TrendingUp, TrendingDown } from "lucide-react";

interface Contribution {
  feature: string;
  value: number | null;
  shap_value: number;
  abs_shap: number;
  input_value?: number | string | null;
}

interface SHAPWaterfallChartProps {
  base_value: number;
  contributions: Contribution[];
  prediction: number;
  className?: string;
}

function formatNum(n: number) {
  if (Math.abs(n) >= 10000) return n.toExponential(2);
  if (Math.abs(n) >= 1000) return n.toFixed(0);
  if (Math.abs(n) >= 1) return n.toFixed(2);
  return n.toFixed(4);
}

function formatInputValue(v: number | string | null | undefined): string {
  if (v === undefined || v === null) return "\u2014";
  if (typeof v === "number") {
    if (Math.abs(v) >= 1000) return v.toFixed(0);
    if (Math.abs(v) >= 1) return v.toFixed(2);
    return v.toFixed(4);
  }
  return String(v).length > 20 ? String(v).slice(0, 20) + "..." : String(v);
}

export function SHAPWaterfallChart({
  base_value,
  contributions,
  prediction,
  className,
}: SHAPWaterfallChartProps) {
  const sorted = [...contributions].sort((a, b) => Math.abs(b.shap_value) - Math.abs(a.shap_value));
  const maxAbs = Math.max(...sorted.map((c) => Math.abs(c.shap_value)), 0.001);
  const fullRange = Math.max(Math.abs(prediction - base_value), maxAbs);
  const topPositive = sorted.filter((c) => c.shap_value > 0).slice(0, 3);
  const topNegative = sorted.filter((c) => c.shap_value < 0).slice(0, 3);

  let runningTotal = base_value;

  return (
    <Card className={cn("border-border/60", className)}>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-[15px] font-semibold">SHAP Waterfall</CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              How each feature pushes the prediction from the base value
            </p>
          </div>
          <Badge variant="secondary" className="text-[11px] font-mono">
            {sorted.length} features
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        {/* Summary bar: base → prediction */}
        <div className="flex items-center justify-between mb-5 bg-muted/40 rounded-lg px-4 py-2.5">
          <div className="text-center">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Base</p>
            <p className="text-sm font-semibold font-mono tabular-nums">{formatNum(base_value)}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <TrendingUp className={cn(
              "h-4 w-4",
              prediction >= base_value ? "text-emerald-500" : "text-rose-500"
            )} />
            <span className={cn(
              "text-[11px] font-medium",
              prediction >= base_value ? "text-emerald-500" : "text-rose-500"
            )}>
              {prediction >= base_value ? "+" : ""}{formatNum(prediction - base_value)}
            </span>
          </div>
          <div className="text-center">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Prediction</p>
            <p className="text-sm font-semibold font-mono tabular-nums">{formatNum(prediction)}</p>
          </div>
        </div>

        {/* Top positive / negative contributors */}
        {(topPositive.length > 0 || topNegative.length > 0) && (
          <div className="grid grid-cols-2 gap-3 mb-5">
            {topPositive.length > 0 && (
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
                <div className="flex items-center gap-1 mb-1.5">
                  <ArrowUp className="h-3 w-3 text-emerald-500" />
                  <span className="text-[10px] font-semibold text-emerald-500 uppercase tracking-wider">
                    Top Drivers Up
                  </span>
                </div>
                {topPositive.map((c) => (
                  <div key={c.feature} className="flex justify-between text-[11px] py-0.5">
                    <span className="text-muted-foreground truncate mr-2">{c.feature.replace(/_/g, " ")}</span>
                    <span className="font-mono text-emerald-400 tabular-nums shrink-0">+{formatNum(c.shap_value)}</span>
                  </div>
                ))}
              </div>
            )}
            {topNegative.length > 0 && (
              <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 px-3 py-2">
                <div className="flex items-center gap-1 mb-1.5">
                  <ArrowDown className="h-3 w-3 text-rose-500" />
                  <span className="text-[10px] font-semibold text-rose-500 uppercase tracking-wider">
                    Top Drivers Down
                  </span>
                </div>
                {topNegative.map((c) => (
                  <div key={c.feature} className="flex justify-between text-[11px] py-0.5">
                    <span className="text-muted-foreground truncate mr-2">{c.feature.replace(/_/g, " ")}</span>
                    <span className="font-mono text-rose-400 tabular-nums shrink-0">{formatNum(c.shap_value)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Waterfall bars */}
        <div className="space-y-0.5">
          {/* Header */}
          <div className="flex items-center text-[10px] text-muted-foreground font-medium mb-2 px-1">
            <span className="w-1/4">Feature</span>
            <span className="w-1/6 text-right">Input</span>
            <span className="w-2/5">Contribution</span>
            <span className="w-1/5 text-right">Running</span>
          </div>

          {/* Base value row */}
          <div className="flex items-center h-7 px-1 border-b border-border/30 mb-1">
            <span className="text-[11px] text-muted-foreground font-medium w-1/4">Base value</span>
            <span className="w-1/6" />
            <span className="w-2/5" />
            <span className="text-[11px] font-mono tabular-nums w-1/5 text-right text-muted-foreground">{formatNum(base_value)}</span>
          </div>

          {sorted.map((c, i) => {
            const isPositive = c.shap_value >= 0;
            const barWidthRatio = Math.abs(c.shap_value) / fullRange;
            const barWidthPct = Math.max(barWidthRatio * 100, 1);
            runningTotal = runningTotal + c.shap_value;

            return (
              <div
                key={c.feature}
                className={cn(
                  "flex items-center h-8 px-1 rounded transition-colors",
                  i % 2 === 0 ? "bg-transparent" : "bg-muted/15"
                )}
              >
                {/* Feature name */}
                <span className="text-[12px] font-medium text-foreground w-1/4 truncate pr-2" title={c.feature}>
                  {c.feature.replace(/_/g, " ")}
                </span>

                {/* Input value */}
                <span className="text-[10px] font-mono text-muted-foreground w-1/6 text-right pr-2 truncate tabular-nums">
                  {formatInputValue(c.input_value)}
                </span>

                {/* Contribution bar */}
                <div className="w-2/5 flex items-center h-6">
                  <div className="relative w-full h-5 flex items-center">
                    <div className="absolute left-1/2 top-0 bottom-0 w-px bg-border/40" />
                    {isPositive ? (
                      <div
                        className="absolute left-1/2 top-0.5 h-[18px] rounded-r-sm bg-gradient-to-r from-emerald-500/60 to-emerald-500/80 transition-all"
                        style={{ width: `${Math.min(barWidthPct / 2, 48)}%` }}
                      />
                    ) : (
                      <div
                        className="absolute right-1/2 top-0.5 h-[18px] rounded-l-sm bg-gradient-to-l from-rose-500/60 to-rose-500/80 transition-all"
                        style={{ width: `${Math.min(barWidthPct / 2, 48)}%` }}
                      />
                    )}
                  </div>
                  <span
                    className={cn(
                      "text-[10px] font-mono tabular-nums ml-1 w-14 text-right shrink-0",
                      isPositive ? "text-emerald-400" : "text-rose-400"
                    )}
                  >
                    {isPositive ? "+" : ""}{formatNum(c.shap_value)}
                  </span>
                </div>

                {/* Running total */}
                <span className="text-[10px] font-mono tabular-nums w-1/5 text-right text-muted-foreground">
                  {formatNum(runningTotal)}
                </span>
              </div>
            );
          })}
        </div>

        {/* Legend */}
        <div className="flex items-center gap-4 mt-4 pt-3 border-t border-border/50">
          <div className="flex items-center gap-1.5">
            <div className="w-3 h-2.5 rounded-sm bg-gradient-to-r from-emerald-500/60 to-emerald-500/80" />
            <span className="text-[10px] text-muted-foreground">Increases prediction</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-3 h-2.5 rounded-sm bg-gradient-to-l from-rose-500/60 to-rose-500/80" />
            <span className="text-[10px] text-muted-foreground">Decreases prediction</span>
          </div>
          <div className="flex items-center gap-1.5 ml-auto">
            <span className="text-[10px] text-muted-foreground">
              Contribution = feature pushes value {prediction >= base_value ? "up" : "down"}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
