"use client";

import * as React from "react";
import { useSelectedLayoutSegment } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * List pane + main pane. From 1024 px both are visible. Below that it drills down:
 * with nothing selected (no route segment under the section) you see the list,
 * with something selected you see the main pane, which has a back button.
 *
 * `selected` overrides the route check (Compare keeps its selection in state).
 */
export function SplitView({
  list,
  children,
  selected,
}: {
  list: React.ReactNode;
  children: React.ReactNode;
  selected?: boolean;
}) {
  const segment = useSelectedLayoutSegment();
  const isSelected = selected ?? segment !== null;
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1">
      <div
        className={cn(
          "h-full min-h-0 w-full shrink-0 flex-col bg-background lg:w-[280px] lg:shadow-[inset_-0.5px_0_0_var(--separator)]",
          isSelected ? "hidden lg:flex" : "flex"
        )}
      >
        {list}
      </div>
      <div className={cn("h-full min-h-0 min-w-0 flex-1", isSelected ? "flex" : "hidden lg:flex")}>{children}</div>
    </div>
  );
}
