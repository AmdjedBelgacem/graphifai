"use client";

import { cn } from "@/lib/utils";
import { memo } from "react";

interface WhatIfSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  prefix?: string;
  icon?: React.ReactNode;
  onChange: (value: number) => void;
  className?: string;
}

export const WhatIfSlider = memo(function WhatIfSlider({
  label,
  value,
  min,
  max,
  step,
  unit = "",
  prefix = "",
  icon,
  onChange,
  className,
}: WhatIfSliderProps) {
  const effectiveStep = step ?? ((max - min) / 200 || 0.1);
  const displayVal = prefix + value.toFixed(value % 1 === 0 ? 0 : 2) + (unit ? " " + unit : "");
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 50;

  return (
    <div className={cn("rounded-xl border border-border/40 bg-card/60 p-4", className)}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          {icon && <div className="text-muted-foreground">{icon}</div>}
          <span className="text-[14px] font-semibold text-foreground">{label}</span>
        </div>
        <span className="text-[14px] font-bold text-primary tabular-nums">
          {displayVal}
        </span>
      </div>
      <div className="relative">
        <input
          type="range"
          min={min}
          max={max}
          step={effectiveStep}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="what-if-slider w-full"
          aria-label={`${label}: ${displayVal}`}
        />
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground mt-1">
        <span>{prefix}{min.toLocaleString()}{unit ? " " + unit : ""}</span>
        <span>{prefix}{max.toLocaleString()}{unit ? " " + unit : ""}</span>
      </div>
    </div>
  );
});
