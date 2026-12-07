"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { TrendingUp, TrendingDown } from "lucide-react";

interface MetricRingCardProps {
  label: string;
  value: string;
  trend?: string;
  trendUp?: boolean;
  percentage?: number;
  sublabel?: string;
  className?: string;
}

export function MetricRingCard({
  label,
  value,
  trend,
  trendUp = true,
  percentage = 0,
  sublabel,
  className,
}: MetricRingCardProps) {
  const size = 64;
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percentage / 100) * circumference;

  return (
    <Card className={cn("border border-border/60", className)}>
      <CardContent className="p-5 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-widest">
            {label}
          </p>
          <p className="text-3xl font-bold tracking-tight leading-none">
            {value}
          </p>
          {trend && (
            <div
              className={cn(
                "inline-flex items-center gap-1 text-xs font-semibold",
                trendUp ? "text-emerald-500" : "text-red-500",
              )}
            >
              {trendUp ? (
                <TrendingUp className="h-3.5 w-3.5" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5" />
              )}
              {trend}
            </div>
          )}
          {sublabel && (
            <p className="text-xs text-muted-foreground pt-0.5">{sublabel}</p>
          )}
        </div>
        {percentage > 0 && (
          <div
            className="relative shrink-0"
            style={{ width: size, height: size }}
          >
            <svg
              width={size}
              height={size}
              className="-rotate-90"
              aria-label={`${percentage}% progress`}
            >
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
                className="transition-all duration-700 ease-out"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-xs font-bold">
              {percentage}%
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
