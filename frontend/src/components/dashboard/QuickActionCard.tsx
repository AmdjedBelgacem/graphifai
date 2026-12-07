"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { type LucideIcon } from "lucide-react";
import { memo } from "react";

interface QuickActionCardProps {
  label: string;
  icon: LucideIcon;
  href: string;
  iconColor?: string;
  iconBg?: string;
  className?: string;
}

export const QuickActionCard = memo(function QuickActionCard({
  label,
  icon: Icon,
  href,
  iconColor = "text-muted-foreground",
  iconBg = "bg-muted",
  className,
}: QuickActionCardProps) {
  return (
    <Link
      href={href}
      className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
      aria-label={label}
    >
      <Card
        className={cn(
          "flex flex-col items-center justify-center gap-3 py-7 px-4 transition-smooth",
          "hover:bg-accent hover:border-border/80 cursor-pointer",
          className
        )}
      >
        <div
          className={cn(
            "h-10 w-10 rounded-xl flex items-center justify-center transition-smooth",
            "group-hover:scale-110",
            iconBg
          )}
          aria-hidden="true"
        >
          <Icon className={cn("h-5 w-5", iconColor)} />
        </div>
        <span className="text-sm font-medium text-muted-foreground group-hover:text-foreground transition-smooth">
          {label}
        </span>
      </Card>
    </Link>
  );
});
