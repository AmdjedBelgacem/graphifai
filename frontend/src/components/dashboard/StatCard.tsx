"use client";

import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { TrendingUp, TrendingDown, type LucideIcon } from "lucide-react";
import { memo } from "react";

interface StatCardProps {
  title: string;
  value: string;
  trend?: { value: string; positive: boolean };
  badge?: {
    label: string;
    color: "green" | "yellow" | "red" | "blue" | "purple";
  };
  sparklineData?: number[];
  sparklineColor?: string;
  icon?: LucideIcon;
  circularProgress?: number;
  className?: string;
}

const badgeStyles = {
  green: "bg-success/10 text-success border border-success/20",
  yellow: "bg-warning/10 text-warning border border-warning/20",
  red: "bg-destructive/10 text-destructive border border-destructive/20",
  blue: "bg-info/10 text-info border border-info/20",
  purple: "bg-primary/10 text-primary border border-primary/20",
};

function MiniSparkline({
  data,
  color = "#71717a",
}: {
  data: number[];
  color?: string;
}) {
  if (!data.length) return null;
  const width = 88;
  const height = 36;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const points = data
    .map((val, i) => {
      const x = (i / (data.length - 1)) * width;
      const y = height - 4 - ((val - min) / range) * (height - 8);
      return `${x},${y}`;
    })
    .join(" ");
  const areaPoints = `0,${height} ${points} ${width},${height}`;
  const gradientId = `sp-${color.replace("#", "")}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0"
      role="img"
      aria-label="Trend sparkline chart"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.15" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={areaPoints} fill={`url(#${gradientId})`} />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CircularProgressBar({
  percentage,
  size = 48,
  strokeWidth = 4,
  color = "#71717a",
}: {
  percentage: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percentage / 100) * circumference;

  return (
    <div
      className="relative shrink-0"
      role="progressbar"
      aria-valuenow={percentage}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={`${percentage}% of quota used`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-muted/50"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-medium text-muted-foreground">
        {percentage}%
      </span>
    </div>
  );
}

export const StatCard = memo(function StatCard({
  title,
  value,
  trend,
  badge,
  sparklineData,
  sparklineColor = "#71717a",
  icon: Icon,
  circularProgress,
  className,
}: StatCardProps) {
  return (
    <Card
      className={cn("relative overflow-hidden", className)}
      role="region"
      aria-label={`${title}: ${value}`}
    >
      <CardContent className="p-6">
        <div className="flex items-center justify-between mb-3">
          <p className="text-sm font-medium text-muted-foreground">
            {title}
          </p>
          {badge && (
            <span
              className={cn(
                "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
                badgeStyles[badge.color]
              )}
              aria-label={badge.label}
            >
              {badge.label}
            </span>
          )}
          {Icon && !badge && (
            <div className="h-8 w-8 rounded-lg bg-muted flex items-center justify-center" aria-hidden="true">
              <Icon className="h-4 w-4 text-muted-foreground" />
            </div>
          )}
        </div>
        <div className="flex items-end justify-between">
          <div>
            <p className="text-3xl font-semibold tracking-tight text-foreground">
              {value}
            </p>
            {trend && (
              <div className="flex items-center gap-1 mt-2 text-xs">
                {trend.positive ? (
                  <TrendingUp className="h-3 w-3 text-success" aria-hidden="true" />
                ) : (
                  <TrendingDown className="h-3 w-3 text-destructive" aria-hidden="true" />
                )}
                <span
                  className={
                    trend.positive ? "text-success" : "text-destructive"
                  }
                >
                  {trend.value}
                </span>
              </div>
            )}
          </div>
          {circularProgress !== undefined ? (
            <CircularProgressBar percentage={circularProgress} />
          ) : (
            sparklineData && (
              <MiniSparkline data={sparklineData} color={sparklineColor} />
            )
          )}
        </div>
      </CardContent>
    </Card>
  );
});

export { MiniSparkline, CircularProgressBar, type StatCardProps };
