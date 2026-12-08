"use client";

import { memo } from "react";
import { cn } from "@/lib/utils";

interface WhatIfButtonGroupProps {
  label: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}

/** A What-If input with a few values: pill choices that wrap. */
export const WhatIfButtonGroup = memo(function WhatIfButtonGroup({
  label,
  options,
  value,
  onChange,
  className,
}: WhatIfButtonGroupProps) {
  return (
    <div className={cn("min-w-0 space-y-2", className)} data-tour="whatif-choice">
      <p className="text-callout font-medium text-foreground">{label}</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {options.map((opt) => {
          const active = value === opt;
          return (
            <button
              key={opt}
              type="button"
              onClick={() => onChange(opt)}
              role="radio"
              aria-checked={active}
              className={cn(
                "inline-flex h-8 max-w-full items-center rounded-full px-3 text-subhead font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40",
                active ? "bg-primary text-primary-foreground" : "bg-fill text-foreground hover:bg-fill-strong",
              )}
            >
              <span className="truncate">{opt}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
});
