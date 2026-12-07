"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { BarChart3 } from "lucide-react";
import { memo } from "react";

interface SHAPContribution {
  feature: string;
  value: number;
}

interface SHAPContributionsCardProps {
  contributions: SHAPContribution[];
  className?: string;
}

export const SHAPContributionsCard = memo(function SHAPContributionsCard({
  contributions,
  className,
}: SHAPContributionsCardProps) {
  const sorted = [...contributions].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const maxAbs = Math.max(...sorted.map((c) => Math.abs(c.value)), 0.01);

  return (
    <Card className={cn("border-border/60 bg-card/80", className)}>
      <CardContent className="p-5">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-primary" aria-hidden="true" />
            <h3 className="text-[15px] font-bold text-foreground">
              SHAP Feature Contributions
            </h3>
          </div>
          <div className="flex items-center gap-4 text-[11px]">
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-red-400" aria-hidden="true" />
              <span className="text-muted-foreground">Pushes Risk Up</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-cyan-400" aria-hidden="true" />
              <span className="text-muted-foreground">Pushes Risk Down</span>
            </div>
          </div>
        </div>

        <div className="space-y-4" role="list" aria-label="SHAP feature contributions">
          {sorted.map((c) => {
            const isPositive = c.value >= 0;
            const barWidth = (Math.abs(c.value) / maxAbs) * 100;

            return (
              <div key={c.feature} className="flex items-center gap-4" role="listitem">
                <span className="text-[13px] font-medium text-foreground w-32 truncate shrink-0">
                  {c.feature}
                </span>
                <div className="flex-1 flex items-center">
                  <div className="w-full relative h-5">
                    <div
                      className={cn(
                        "absolute top-0 h-5 rounded-sm transition-all duration-500",
                        isPositive ? "bg-red-400 left-1/2" : "bg-cyan-400 right-1/2",
                      )}
                      style={{ width: `${barWidth / 2}%` }}
                    />
                  </div>
                </div>
                <span
                  className={cn(
                    "text-[13px] font-bold tabular-nums w-14 text-right shrink-0",
                    isPositive ? "text-red-400" : "text-cyan-400",
                  )}
                >
                  {isPositive ? "+" : ""}{c.value.toFixed(2)}
                </span>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
});
