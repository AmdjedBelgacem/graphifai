"use client";

import { cn } from "@/lib/utils";
import { memo } from "react";

interface WhatIfButtonGroupProps {
  label: string;
  options: string[];
  value: string;
  icon?: React.ReactNode;
  onChange: (value: string) => void;
  className?: string;
}

export const WhatIfButtonGroup = memo(function WhatIfButtonGroup({
  label,
  options,
  value,
  icon,
  onChange,
  className,
}: WhatIfButtonGroupProps) {
  return (
    <div className={cn("rounded-xl border border-border/40 bg-card/60 p-4", className)}>
      <div className="flex items-center gap-2 mb-3">
        {icon && <div className="text-muted-foreground">{icon}</div>}
        <span className="text-[14px] font-semibold text-foreground">{label}</span>
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {options.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(opt)}
            role="radio"
            aria-checked={value === opt}
            className={cn(
              "px-4 py-2 rounded-lg text-[13px] font-medium transition-all duration-150",
              "border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
              value === opt
                ? "border-primary bg-primary/10 text-primary"
                : "border-border/40 bg-muted/20 text-muted-foreground hover:border-border/80 hover:text-foreground",
            )}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
});
