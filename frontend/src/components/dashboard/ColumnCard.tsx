"use client";

import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { BarChart3, Target, RefreshCw, CreditCard, CheckCircle2 } from "lucide-react";
import { memo } from "react";

interface ColumnCardProps {
  name: string;
  dtype: string;
  isSelected?: boolean;
  isTarget?: boolean;
  correlation?: number;
  missingPct?: number;
  uniqueCount?: number;
  mean?: number;
  stdDev?: number;
  distribution?: { labels: string[]; values: number[] };
  categoricalBars?: Array<{ label: string; pct: number }>;
  chiSquare?: number;
  onClick?: () => void;
  className?: string;
}

function MiniHistogram({ values }: { values: number[] }) {
  if (!values.length) return null;
  const max = Math.max(...values);
  return (
    <div className="flex items-end gap-[2px] h-8" aria-hidden="true">
      {values.map((v, i) => (
        <div
          key={i}
          className="flex-1 rounded-sm bg-primary/40 transition-all duration-300"
          style={{ height: `${max > 0 ? (v / max) * 100 : 0}%` }}
        />
      ))}
    </div>
  );
}

function DtypeIcon({ dtype }: { dtype: string }) {
  const d = dtype.toLowerCase();
  if (d.includes("categorical") || d.includes("object") || d.includes("string")) {
    return <BarChart3 className="h-5 w-5" aria-hidden="true" />;
  }
  if (d.includes("binary")) {
    return <Target className="h-5 w-5" aria-hidden="true" />;
  }
  if (d.includes("datetime") || d.includes("date")) {
    return <RefreshCw className="h-5 w-5" aria-hidden="true" />;
  }
  return <BarChart3 className="h-5 w-5" aria-hidden="true" />;
}

export const ColumnCard = memo(function ColumnCard({
  name,
  dtype,
  isSelected = false,
  isTarget = false,
  correlation,
  missingPct,
  uniqueCount,
  mean,
  stdDev,
  distribution,
  categoricalBars,
  chiSquare,
  onClick,
  className,
}: ColumnCardProps) {
  const isCategorical = dtype.toLowerCase().includes("categorical") || dtype.toLowerCase().includes("object");
  const isBinary = dtype.toLowerCase().includes("binary");
  const isNumerical = dtype.toLowerCase().includes("int") || dtype.toLowerCase().includes("float");

  const typeLabel = isBinary
    ? "CATEGORICAL"
    : isCategorical
      ? "CATEGORICAL"
      : "NUMERICAL";
  const typeDetail = isBinary
    ? "Binary (0/1)"
    : isCategorical
      ? `${dtype} LEVELS`
      : dtype.includes("float")
        ? "Float64"
        : "Int";

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full text-left rounded-xl border-2 p-5 transition-all duration-200",
        "hover:border-primary/40 hover:bg-card/80",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
        isSelected
          ? "border-primary bg-card/80 shadow-md shadow-primary/10"
          : "border-border/40 bg-card/40",
        className,
      )}
      role="radio"
      aria-checked={isTarget}
      aria-label={`Select ${name} as target column`}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted/50 text-muted-foreground">
            <DtypeIcon dtype={dtype} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <p className="text-[15px] font-bold text-foreground">{name}</p>
              {isTarget && (
                <CheckCircle2 className="h-4 w-4 text-primary" aria-label="Selected as target" />
              )}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <Badge
                variant="outline"
                className={cn(
                  "text-[9px] font-bold uppercase tracking-wider px-1.5 py-0 h-4 rounded",
                  isCategorical
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                    : "border-sky-500/30 bg-sky-500/10 text-sky-400",
                )}
              >
                {typeLabel}
              </Badge>
              <span className="text-[11px] text-muted-foreground">{typeDetail}</span>
            </div>
          </div>
        </div>
      </div>

      {correlation !== undefined && (
        <div className="mb-3">
          <div className="flex items-center justify-between text-[12px] mb-1">
            <span className="text-muted-foreground">Correlation Strength</span>
            <span className={cn(
              "font-bold",
              correlation >= 0.7 ? "text-emerald-400" : correlation >= 0.4 ? "text-amber-400" : "text-muted-foreground",
            )}>
              {correlation >= 0.7 ? "High " : correlation >= 0.4 ? "Medium " : ""}
              ({correlation.toFixed(2)})
            </span>
          </div>
          <Progress
            value={correlation * 100}
            className="h-2"
            indicatorClassName={cn(
              correlation >= 0.7 ? "bg-emerald-500" : correlation >= 0.4 ? "bg-amber-500" : "bg-muted-foreground/40",
            )}
          />
        </div>
      )}

      {isNumerical && distribution && (
        <div className="mb-3">
          <MiniHistogram values={distribution.values} />
        </div>
      )}

      {isCategorical && categoricalBars && (
        <div className="mb-3 space-y-1.5">
          {categoricalBars.slice(0, 3).map((bar) => (
            <div key={bar.label}>
              <div className="flex items-center justify-between text-[11px] mb-0.5">
                <span className="text-muted-foreground truncate max-w-[120px]">{bar.label}</span>
                <span className="text-muted-foreground">{bar.pct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary/60"
                  style={{ width: `${bar.pct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
        {mean !== undefined && (
          <span>Mean: <span className="text-foreground font-medium">{mean}</span></span>
        )}
        {stdDev !== undefined && (
          <span>Std Dev: <span className="text-foreground font-medium">{stdDev}</span></span>
        )}
        {correlation !== undefined && !isTarget && (
          <span>Correlation: <span className="text-foreground font-medium">{correlation}</span></span>
        )}
        {uniqueCount !== undefined && (
          <span>Uniqueness: <span className="text-foreground font-medium">{uniqueCount}%</span></span>
        )}
        {missingPct !== undefined && (
          <span>
            {isCategorical ? "Distribution" : "Missing Val"}:{" "}
            <span className={cn(
              "font-medium",
              missingPct === 0 ? "text-emerald-400" : "text-foreground",
            )}>
              {missingPct === 0 ? "0.00%" : `${missingPct}%`}
            </span>
          </span>
        )}
        {chiSquare !== undefined && (
          <span>Chi-Square: <span className="text-foreground font-medium">{chiSquare}</span></span>
        )}
      </div>

      {isCategorical && !categoricalBars && distribution && (
        <div className="mt-2 flex items-center gap-4 text-[11px] text-muted-foreground">
          {distribution.labels.map((l, i) => (
            <span key={l}>
              {l}: <span className="text-foreground font-medium">{distribution.values[i]}%</span>
            </span>
          ))}
        </div>
      )}
    </button>
  );
});
