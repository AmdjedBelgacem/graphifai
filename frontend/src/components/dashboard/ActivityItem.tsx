"use client";

import { cn } from "@/lib/utils";
import { memo, type ReactNode } from "react";

interface ActivityItemProps {
  title: string | ReactNode;
  description?: string;
  time: string;
  icon?: ReactNode;
  iconBg?: string;
  className?: string;
}

export const ActivityItem = memo(function ActivityItem({
  title,
  description,
  time,
  icon,
  iconBg = "bg-muted",
  className,
}: ActivityItemProps) {
  return (
    <div
      className={cn(
        "flex items-start gap-3 px-6 py-4 transition-smooth hover:bg-accent/50",
        className
      )}
    >
      {icon && (
        <div
          className={cn(
            "h-8 w-8 rounded-lg flex items-center justify-center shrink-0",
            iconBg
          )}
        >
          {icon}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground truncate">{title}</p>
        {description && (
          <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
            {description}
          </p>
        )}
      </div>
      <span className="text-xs text-muted-foreground whitespace-nowrap">
        {time}
      </span>
    </div>
  );
});
