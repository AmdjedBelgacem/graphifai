"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { TrendingUp, TrendingDown } from "lucide-react";
import { memo } from "react";

interface BaselineComparisonCardProps {
  changePercent: number;
  baselineValue?: number;
  currentValue?: number;
  className?: string;
}

export const BaselineComparisonCard = memo(function BaselineComparisonCard({
  changePercent,
  baselineValue,
  currentValue,
  className,
}: BaselineComparisonCardProps) {
  const isPositive = changePercent >= 0;

  return (
    <Card className={cn("border-border/60 bg-card/80", className)}>
      <CardContent className="p-5 text-center">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-3">
          Baseline Comparison
        </p>
        <div className="flex items-center justify-center gap-2 mb-2">
          {isPositive ? (
            <TrendingUp className="h-5 w-5 text-red-400" aria-hidden="true" />
          ) : (
            <TrendingDown className="h-5 w-5 text-emerald-400" aria-hidden="true" />
          )}
          <span
            className={cn(
              "text-[32px] font-bold leading-none tracking-tight",
              isPositive ? "text-red-400" : "text-emerald-400",
            )}
          >
            {isPositive ? "+" : ""}{changePercent.toFixed(1)}%
          </span>
        </div>
        <p className="text-[12px] text-muted-foreground leading-relaxed">
          {isPositive ? "Higher" : "Lower"} than user
          <br />
          profile average
          {baselineValue !== undefined && (
            <span className="font-medium text-foreground">
              {" "}({baselineValue.toFixed(1)}%)
            </span>
          )}
        </p>
      </CardContent>
    </Card>
  );
});
