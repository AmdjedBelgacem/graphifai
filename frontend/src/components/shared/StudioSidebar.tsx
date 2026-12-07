"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  FlaskConical,
  Database,
  BarChart3,
  GitCompareArrows,
  ArrowLeft,
} from "lucide-react";
import { useState } from "react";
import { useAuthStore } from "@/stores/authStore";

interface StudioSidebarProps {
  workspaceSlug: string;
}

export function StudioSidebar({ workspaceSlug }: StudioSidebarProps) {
  const pathname = usePathname();
  const [hovered, setHovered] = useState(false);
  const user = useAuthStore((s) => s.user);

  const expanded = hovered;
  const base = `/w/${workspaceSlug}/studio`;

  const navItems = [
    { href: base, label: "Overview", icon: LayoutDashboard, exact: true },
    { href: `${base}/data`, label: "Datasets", icon: Database },
    { href: `${base}/models`, label: "Models", icon: FlaskConical },
    { href: `${base}/predictions`, label: "Predictions", icon: BarChart3 },
    { href: `${base}/compare`, label: "Compare", icon: GitCompareArrows },
  ];

  const initials = user?.displayName
    ?.split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || user?.email?.charAt(0)?.toUpperCase() || "U";

  return (
    <aside
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        "hidden md:flex fixed left-4 top-4 bottom-4 flex-col",
        "bg-card border rounded-2xl shadow-lg z-50 transition-[width] duration-200",
        expanded ? "w-[220px]" : "w-[68px]"
      )}
    >
      {/* Logo */}
      <div className={cn("flex items-center h-14 shrink-0 border-b border-border/50", expanded ? "gap-2.5 px-5" : "justify-center px-0")}>
        <div className="h-7 w-7 rounded-lg bg-foreground flex items-center justify-center shrink-0">
          <span className="text-[11px] font-bold text-background">G</span>
        </div>
        {expanded && (
          <span className="text-[15px] font-semibold text-foreground tracking-tight whitespace-nowrap">
            Studio
          </span>
        )}
      </div>

      {/* Navigation */}
      <nav
        className="flex-1 px-3 py-3 space-y-0.5 overflow-y-auto scrollbar-none"
        role="navigation"
        aria-label="Studio navigation"
      >
        {navItems.map((item) => {
          const isActive = item.exact
            ? pathname === item.href || pathname === `${item.href}/`
            : pathname.startsWith(item.href);
          return (
            <Link
              key={item.label}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] transition-smooth",
                isActive
                  ? "text-foreground font-semibold"
                  : "text-muted-foreground font-medium hover:text-foreground hover:bg-accent",
                !expanded && "justify-center px-2"
              )}
              aria-current={isActive ? "page" : undefined}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              {expanded && <span>{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      {/* Back to Hub */}
      <div className="px-3 pb-3">
        <Link
          href={`/w/${workspaceSlug}`}
          className={cn(
            "flex items-center rounded-lg transition-smooth text-muted-foreground hover:text-foreground hover:bg-accent",
            expanded ? "gap-2 px-3 py-2" : "justify-center py-2"
          )}
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          {expanded && <span className="text-[12px] font-medium">Back to Hub</span>}
        </Link>
      </div>

      {/* User */}
      <div className="px-3 pb-3">
        <Link
          href={`/w/${workspaceSlug}/settings`}
          className={cn(
            "flex items-center rounded-lg transition-smooth",
            expanded
              ? "gap-2.5 px-2 py-2 bg-accent/50 hover:bg-accent"
              : "justify-center py-2"
          )}
        >
          <div className="h-8 w-8 rounded-full bg-foreground flex items-center justify-center text-[11px] font-bold text-background shrink-0 overflow-hidden">
            {user?.avatarUrl ? (
              <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <span>{initials}</span>
            )}
          </div>
          {expanded && (
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-medium text-foreground leading-tight truncate">
                {user?.displayName || "User"}
              </p>
              <p className="text-[11px] text-muted-foreground leading-tight truncate">
                {user?.email || ""}
              </p>
            </div>
          )}
        </Link>
      </div>
    </aside>
  );
}
