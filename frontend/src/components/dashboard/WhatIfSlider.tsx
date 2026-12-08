"use client";

import { memo, useId } from "react";
import { cn } from "@/lib/utils";

interface WhatIfSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  prefix?: string;
  onChange: (value: number) => void;
  className?: string;
}

/** One numeric What-If input: label and value on a line, the slider, then the range seen in training. */
export const WhatIfSlider = memo(function WhatIfSlider({
  label,
  value,
  min,
  max,
  step,
  unit = "",
  prefix = "",
  onChange,
  className,
}: WhatIfSliderProps) {
  const id = useId();
  const effectiveStep = step ?? ((max - min) / 200 || 0.1);
  const displayVal = prefix + value.toFixed(value % 1 === 0 ? 0 : 2) + (unit ? " " + unit : "");

  return (
    <div className={cn("min-w-0 space-y-2", className)} data-tour="whatif-slider">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="truncate text-callout font-medium text-foreground">
          {label}
        </label>
        <span className="shrink-0 text-callout font-semibold tabular-nums text-primary">{displayVal}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={effectiveStep}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="what-if-slider w-full"
        aria-valuetext={displayVal}
      />
      <div className="flex justify-between text-[11px] tabular-nums text-muted-foreground">
        <span>{prefix}{min.toLocaleString()}{unit ? " " + unit : ""}</span>
        <span>{prefix}{max.toLocaleString()}{unit ? " " + unit : ""}</span>
      </div>
    </div>
  );
});
