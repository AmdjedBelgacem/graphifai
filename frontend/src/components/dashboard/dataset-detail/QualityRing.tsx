"use client";

import { memo } from "react";
import { AnimatedRing } from "@/components/motion";

interface QualityRingProps {
  score: number;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/** Status colours from the theme (light and dark validated separately). */
export function getQualityColor(score: number): string {
  if (score >= 95) return "hsl(var(--success))";
  if (score >= 80) return "hsl(var(--warning))";
  return "hsl(var(--destructive))";
}

export function getQualityLabel(score: number): string {
  if (score >= 95) return "Excellent";
  if (score >= 80) return "Good";
  if (score >= 60) return "Fair";
  return "Poor";
}

/** The ring fills to the score once; big rings also name the grade. */
export const QualityRing = memo(function QualityRing({ score, size = 120, strokeWidth = 8, className }: QualityRingProps) {
  return (
    <AnimatedRing
      value={score / 100}
      size={size}
      stroke={strokeWidth}
      color={getQualityColor(score)}
      className={className}
      label={`Quality ${score.toFixed(0)} out of 100, ${getQualityLabel(score)}`}
    >
      <span className="font-bold tabular-nums tracking-tight text-foreground" style={{ fontSize: size * 0.24 }}>
        {score.toFixed(0)}
      </span>
      {size >= 100 && (
        <span className="font-medium text-muted-foreground" style={{ fontSize: Math.max(size * 0.09, 11) }}>
          {getQualityLabel(score)}
        </span>
      )}
    </AnimatedRing>
  );
});
