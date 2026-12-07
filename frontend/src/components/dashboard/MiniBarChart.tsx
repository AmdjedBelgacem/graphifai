"use client";

import { cn } from "@/lib/utils";

interface MiniBarChartProps {
  data: number[];
  color?: string;
  className?: string;
}

export function MiniBarChart({
  data,
  color = "bg-cyan-400",
  className,
}: MiniBarChartProps) {
  const max = Math.max(...data, 1);

  return (
    <div
      className={cn("flex items-end gap-1 h-8", className)}
      aria-label="Mini bar chart"
    >
      {data.map((v, i) => (
        <div
          key={i}
          className={cn("flex-1 rounded-sm transition-all", color)}
          style={{
            height: `${Math.max((v / max) * 100, 15)}%`,
          }}
        />
      ))}
    </div>
  );
}
