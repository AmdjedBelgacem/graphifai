"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ReactNode } from "react";

interface BatchStatCardProps {
  label: string;
  value: string;
  suffix?: string;
  badge?: { text: string; color?: string };
  trend?: string;
  trendUp?: boolean;
  percentage?: number;
  sparkBars?: number[];
  avatars?: string[];
  icon?: ReactNode;
  className?: string;
}

export function BatchStatCard({
  label,
  value,
  suffix,
  badge,
  trend,
  trendUp = true,
  percentage,
  sparkBars,
  avatars,
  icon,
  className,
}: BatchStatCardProps) {
  return (
    <Card className={cn("border border-border/60 bg-card", className)}>
      <CardContent className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            {label}
          </span>
          {badge && (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                badge.color ||
                  "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
              )}
            >
              {trendUp ? "\u2191" : "\u2193"}
              {badge.text}
            </span>
          )}
          {icon && (
            <span className="text-muted-foreground">{icon}</span>
          )}
        </div>

        <div className="flex items-end justify-between">
          <div className="flex items-baseline gap-1.5">
            <span className="text-3xl font-bold tracking-tight">{value}</span>
            {suffix && (
              <span className="text-sm text-muted-foreground">{suffix}</span>
            )}
          </div>
          {percentage != null && (
            <div
              className="relative"
              style={{ width: 48, height: 48 }}
            >
              <svg width={48} height={48} className="-rotate-90" aria-label={`${percentage}%`}>
                <circle
                  cx={24}
                  cy={24}
                  r={20}
                  fill="none"
                  stroke="hsl(var(--muted))"
                  strokeWidth={4}
                />
                <circle
                  cx={24}
                  cy={24}
                  r={20}
                  fill="none"
                  stroke="hsl(var(--primary))"
                  strokeWidth={4}
                  strokeDasharray={2 * Math.PI * 20}
                  strokeDashoffset={
                    2 * Math.PI * 20 - (percentage / 100) * 2 * Math.PI * 20
                  }
                  strokeLinecap="round"
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold">
                {percentage}%
              </span>
            </div>
          )}
        </div>

        {sparkBars && (
          <div className="flex items-end gap-1 h-8">
            {sparkBars.map((v, i) => (
              <div
                key={i}
                className="flex-1 rounded-sm bg-cyan-400/80 transition-all"
                style={{ height: `${Math.max((v / Math.max(...sparkBars)) * 100, 15)}%` }}
              />
            ))}
          </div>
        )}

        {avatars && (
          <div className="flex items-center gap-1.5">
            {avatars.map((color, i) => (
              <span
                key={i}
                className="h-5 w-5 rounded-full border-2 border-card"
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
        )}

        {trend && (
          <p className="text-xs text-muted-foreground">{trend}</p>
        )}
      </CardContent>
    </Card>
  );
}
