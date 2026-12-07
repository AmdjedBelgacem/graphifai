"use client";

import { memo } from "react";
import { cn } from "@/lib/utils";

interface QualityRingProps {
  score: number;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export function getQualityColor(score: number): string {
  if (score >= 95) return "hsl(142, 76%, 36%)";
  if (score >= 80) return "hsl(38, 92%, 50%)";
  return "hsl(0, 72%, 51%)";
}

export function getQualityLabel(score: number): string {
  if (score >= 95) return "Excellent";
  if (score >= 80) return "Good";
  if (score >= 60) return "Fair";
  return "Poor";
}

export const QualityRing = memo(function QualityRing({
  score,
  size = 120,
  strokeWidth = 8,
  className,
}: QualityRingProps) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  const color = getQualityColor(score);

  return (
    <div className={cn("relative inline-flex items-center justify-center", className)}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        {/* Track */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="hsl(var(--muted))"
          strokeWidth={strokeWidth}
        />
        {/* Fill */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="quality-ring-fill"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-bold tracking-tight text-foreground" style={{ fontSize: size * 0.18 }}>
          {score.toFixed(0)}%
        </span>
        <span className="font-medium text-muted-foreground" style={{ fontSize: Math.max(size * 0.085, 8) }}>
          {getQualityLabel(score)}
        </span>
      </div>
    </div>
  );
});
