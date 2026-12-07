"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { TrendingUp } from "lucide-react";

interface PlanUtilizationCardProps {
  used: number;
  total: number;
  label?: string;
  className?: string;
}

export function PlanUtilizationCard({
  used,
  total,
  label = "PLAN UTILIZATION",
  className,
}: PlanUtilizationCardProps) {
  const pct = total > 0 ? Math.round((used / total) * 100) : 0;
  const available = Math.max(total - used, 0);
  const size = 48;
  const stroke = 5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  return (
    <Card className={cn("border border-border/60 bg-card", className)}>
      <CardContent className="p-4 flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">
            {label}
          </p>
          <p className="text-2xl font-bold tracking-tight">
            {used} <span className="text-muted-foreground font-normal">/ {total}</span>
          </p>
          <div className="flex items-center gap-1 text-xs text-emerald-500 font-medium">
            <TrendingUp className="h-3 w-3" />
            {available} Seats Available
          </div>
        </div>
        <div className="relative" style={{ width: size, height: size }}>
          <svg width={size} height={size} className="-rotate-90" aria-label={`${pct}% utilized`}>
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="hsl(var(--muted))"
              strokeWidth={stroke}
            />
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="hsl(var(--primary))"
              strokeWidth={stroke}
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              strokeLinecap="round"
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold">
            {pct}%
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
