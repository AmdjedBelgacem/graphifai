"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { type LucideIcon, TrendingUp } from "lucide-react";
import { memo } from "react";

interface DatasetStatCardProps {
  label: string;
  value: string;
  subtitle?: string;
  trend?: { value: string; positive: boolean };
  icon: LucideIcon;
  iconColor?: string;
  className?: string;
}

export const DatasetStatCard = memo(function DatasetStatCard({
  label,
  value,
  subtitle,
  trend,
  icon: Icon,
  iconColor = "text-muted-foreground",
  className,
}: DatasetStatCardProps) {
  return (
    <Card
      className={cn("border-border/60 bg-card/80", className)}
      role="region"
      aria-label={`${label}: ${value}`}
    >
      <CardContent className="p-3">
        <div className="flex items-start justify-between">
          <div className="space-y-0.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {label}
            </p>
            <div className="flex items-baseline gap-1.5">
              <p className="text-xl font-bold leading-none tracking-tight">
                {value}
              </p>
              {subtitle && (
                <span className="text-[11px] text-muted-foreground">{subtitle}</span>
              )}
            </div>
            {trend && (
              <div className="flex items-center gap-1 mt-0.5">
                <TrendingUp
                  className={cn(
                    "h-3 w-3",
                    trend.positive ? "text-emerald-400" : "text-red-400",
                  )}
                  aria-hidden="true"
                />
                <span
                  className={cn(
                    "text-[10px] font-semibold",
                    trend.positive ? "text-emerald-400" : "text-red-400",
                  )}
                >
                  {trend.value}
                </span>
              </div>
            )}
          </div>
          <div className={cn("text-muted-foreground/40", iconColor)}>
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
});
