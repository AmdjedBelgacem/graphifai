"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { LayoutDashboard, FlaskConical, Database, BarChart3 } from "lucide-react";

interface MobileBottomNavProps {
  slug: string;
  section?: "studio";
}

export function MobileBottomNav({ slug }: MobileBottomNavProps) {
  const pathname = usePathname();

  const items = [
    { href: `/w/${slug}/studio`, label: "Overview", icon: LayoutDashboard, exact: true },
    { href: `/w/${slug}/studio/models`, label: "Models", icon: FlaskConical },
    { href: `/w/${slug}/studio/data`, label: "Datasets", icon: Database },
    { href: `/w/${slug}/studio/predictions`, label: "Predictions", icon: BarChart3 },
  ];

  return (
    <nav className="mobile-bottom-nav fixed bottom-0 inset-x-0 z-50 border-t border-border/50 bg-background/95 backdrop-blur-xl safe-area-bottom md:hidden">
      <div className="flex items-center justify-around py-2">
        {items.map((item) => {
          const isActive = item.exact
            ? pathname === item.href || pathname === `${item.href}/`
            : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center gap-1 px-3 py-1.5 rounded-lg transition-smooth",
                isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
              aria-label={item.label}
            >
              <item.icon className="h-5 w-5" aria-hidden="true" />
              <span className="text-[10px] font-medium">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
