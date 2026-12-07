"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface HealthMetric {
  label: string;
  value: string;
  percentage: number;
  color: string;
}

interface EnvironmentHealthCardProps {
  metrics?: HealthMetric[];
  status?: string;
  className?: string;
}

const defaultMetrics: HealthMetric[] = [
  { label: "CPU Load", value: "32%", percentage: 32, color: "bg-emerald-500" },
  {
    label: "P99 Latency",
    value: "142ms",
    percentage: 47,
    color: "bg-amber-500",
  },
];

export function EnvironmentHealthCard({
  metrics = defaultMetrics,
  status = "NODE HEALTHY",
  className,
}: EnvironmentHealthCardProps) {
  return (
    <Card className={cn("border border-border/60", className)}>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">
          Environment Health
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {metrics.map((m) => (
          <div key={m.label} className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{m.label}</span>
              <span className="text-xs font-semibold tabular-nums">
                {m.value}
              </span>
            </div>
            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-500",
                  m.color,
                )}
                style={{ width: `${m.percentage}%` }}
                role="progressbar"
                aria-valuenow={m.percentage}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${m.label}: ${m.value}`}
              />
            </div>
          </div>
        ))}
        <div className="flex items-center gap-2 pt-1">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            {status}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
