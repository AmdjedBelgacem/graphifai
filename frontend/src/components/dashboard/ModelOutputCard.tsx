"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { ShieldCheck, Trophy, Gauge } from "lucide-react";
import { memo } from "react";

interface ModelOutputCardProps {
  prediction: number;
  confidence?: number | null;
  /** Regression: conformal range expected to contain the true value `level` of the time. */
  interval?: { lower: number; upper: number; level: number } | null;
  label?: string;
  task?: string;
  targetColumn?: string;
  className?: string;
}

function humanizeColumnName(col: string | undefined): string {
  if (!col) return "Predicted Value";
  return "Predicted " + col
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function formatPrediction(value: number): string {
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return (value / 1_000_000_000).toFixed(1) + "B";
  if (abs >= 1_000_000) return (value / 1_000_000).toFixed(1) + "M";
  if (abs >= 1_000) return value.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (Number.isInteger(value)) return value.toString();
  if (abs >= 1) return value.toFixed(2);
  return value.toFixed(4);
}

export const ModelOutputCard = memo(function ModelOutputCard({
  prediction,
  confidence,
  interval,
  label,
  task,
  targetColumn,
  className,
}: ModelOutputCardProps) {
  const isClassification = task === "classification";
  const hasConfidence = confidence !== undefined && confidence !== null;
  const isHighConfidence = hasConfidence && confidence >= 0.8;
  const confPct = hasConfidence ? Math.round(confidence * 100) : null;

  if (isClassification) {
    const predictedClass = label || "—";
    return (
      <Card className={cn("border-border/60 bg-card/80", className)}>
        <CardContent className="p-5">
          <div className="flex items-start justify-between mb-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Model Output
            </p>
            {isHighConfidence && (
              <Badge
                variant="outline"
                className="text-[10px] font-bold uppercase tracking-wider px-2 py-0 h-5 rounded-md border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
              >
                <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
                High Confidence
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-3 mt-3">
            <div className="flex items-center justify-center h-10 w-10 rounded-xl bg-gradient-to-br from-violet-500/20 to-violet-500/5">
              <Trophy className="h-5 w-5 text-violet-400" />
            </div>
            <div>
              <p className="text-[26px] font-bold leading-none tracking-tight capitalize">
                {predictedClass}
              </p>
              <p className="text-[12px] text-muted-foreground mt-1">Predicted Class</p>
            </div>
          </div>
          {confPct !== null && (
            <div className="mt-4">
              <div className="flex items-center justify-between text-[12px] mb-1.5">
                <span className="text-muted-foreground">Confidence</span>
                <span className="font-semibold text-foreground">{confPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-violet-400 transition-all duration-500"
                  style={{ width: `${confPct}%` }}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  const formattedValue = formatPrediction(prediction);
  const subtitle = humanizeColumnName(targetColumn);

  return (
    <Card className={cn("border-border/60 bg-card/80", className)}>
      <CardContent className="p-5">
        <div className="flex items-start justify-between mb-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Model Output
          </p>
        </div>
        <div className="flex items-center gap-3 mt-3">
          <div className="flex items-center justify-center h-10 w-10 rounded-xl bg-gradient-to-br from-amber-500/20 to-amber-500/5">
            <Gauge className="h-5 w-5 text-amber-400" />
          </div>
          <div className="min-w-0">
            <p className="text-[32px] font-bold leading-none tracking-tight tabular-nums">
              {formattedValue}
            </p>
            <p className="text-[12px] text-muted-foreground mt-1">{subtitle}</p>
          </div>
        </div>
        {interval && (
          <div className="mt-4 rounded-lg border border-border/50 px-3 py-2">
            <p className="text-[12px] text-muted-foreground">
              {Math.round(interval.level * 100)}% prediction range
            </p>
            <p className="text-[15px] font-semibold tabular-nums">
              {formatPrediction(interval.lower)} – {formatPrediction(interval.upper)}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Built to contain the true value {Math.round(interval.level * 100)}% of the time; the model page shows the rate achieved on held-out rows.
            </p>
          </div>
        )}
        {confPct !== null && (
          <div className="mt-4">
            <div className="flex items-center justify-between text-[12px] mb-1.5">
              <span className="text-muted-foreground">Confidence</span>
              <span className="font-semibold text-foreground">{confPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400 transition-all duration-500"
                style={{ width: `${confPct}%` }}
              />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
});
