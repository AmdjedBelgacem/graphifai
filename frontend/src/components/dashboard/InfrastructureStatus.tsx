"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { memo } from "react";

interface ResourceBarProps {
  label: string;
  used: string;
  total?: string;
  percentage: number;
  color?: string;
}

function ResourceBar({
  label,
  used,
  total,
  percentage,
  color = "#71717a",
}: ResourceBarProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">
          {label}:{" "}
          <span className="font-medium text-foreground">{used}</span>
          {total && (
            <span className="text-muted-foreground"> / {total}</span>
          )}
        </span>
        <span className="font-medium text-foreground">{percentage}%</span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuenow={percentage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label}: ${used}${total ? ` / ${total}` : ""} (${percentage}%)`}
      >
        <div
          className="h-full rounded-full transition-all duration-700 ease-out"
          style={{
            width: `${Math.min(percentage, 100)}%`,
            backgroundColor: color,
          }}
        />
      </div>
    </div>
  );
}

interface InfrastructureStatusProps {
  cpuPercentage?: number;
  cpuUsed?: string;
  ramUsed?: string;
  ramTotal?: string;
  ramPercentage?: number;
  className?: string;
}

export const InfrastructureStatus = memo(function InfrastructureStatus({
  cpuPercentage = 42,
  cpuUsed = "42%",
  ramUsed = "14.26 GB",
  ramTotal = "32 GB",
  ramPercentage = 45,
  className,
}: InfrastructureStatusProps) {
  return (
    <Card className={cn(className)} role="region" aria-label="Infrastructure status">
      <CardContent className="p-6">
        <h3 className="mb-4 text-sm font-medium text-foreground">
          System Resources
        </h3>
        <div className="space-y-4">
          <ResourceBar
            label="CPU"
            used={cpuUsed}
            percentage={cpuPercentage}
            color="hsl(var(--foreground))"
          />
          <ResourceBar
            label="Memory"
            used={ramUsed}
            total={ramTotal}
            percentage={ramPercentage}
            color="hsl(var(--muted-foreground))"
          />
        </div>
      </CardContent>
    </Card>
  );
});
