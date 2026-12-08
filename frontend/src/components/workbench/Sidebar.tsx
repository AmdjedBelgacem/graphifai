"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { GraduationCap, Search, Sparkles } from "lucide-react";
import { useGraphai } from "@/contexts/GraphaiContext";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { openTutorial } from "@/stores/tutorialStore";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { NotificationBell } from "@/components/dashboard/NotificationBell";
import { navGroups, isActive } from "@/components/shell/nav";
import { initialsOf, openCommandPalette } from "@/components/shell/util";
import { LogoTile } from "@/components/brand/Logo";

/**
 * The source list. Hidden on phones (the tab bar takes over), a 64 px icon rail
 * from 768 px, the full 220 px list from 1280 px. It holds everything global:
 * workspace, search, places, notifications, appearance and you. There is no top bar.
 */
export function Sidebar({ slug }: { slug: string }) {
  const pathname = usePathname();
  const user = useAuthStore((s) => s.user);
  const workspace = useWorkspaceStore((s) => s.currentWorkspace);
  const groups = navGroups(slug);
  const name = workspace?.name || "Workspace";
  const { isOpen: aiOpen, togglePanel: toggleAi } = useGraphai();

  return (
    <aside
      data-tour="sidebar"
      className="material relative z-20 hidden h-full w-16 shrink-0 flex-col shadow-[inset_-0.5px_0_0_var(--separator)] md:flex xl:w-[220px]"
      aria-label="Main navigation"
    >
      <div className="flex h-[52px] shrink-0 items-center justify-center gap-2.5 px-3 xl:justify-start xl:px-4">
        <Link
          href={`/w/${slug}/studio`}
          className="shrink-0"
          data-tour="sidebar-logo"
          aria-label={`${name}: overview`}
        >
          <LogoTile size={28} />
        </Link>
        <div className="hidden min-w-0 xl:block">
          <p className="truncate text-subhead font-semibold text-foreground">{name}</p>
        </div>
      </div>

      <div className="px-2 pb-2 xl:px-3">
        <button
          type="button"
          onClick={openCommandPalette}
          title="Search (⌘K)"
          data-tour="sidebar-search"
          className="mx-auto flex h-9 w-10 items-center justify-center gap-2 rounded-[8px] text-muted-foreground transition-colors hover:bg-fill xl:mx-0 xl:h-7 xl:w-full xl:justify-start xl:bg-fill xl:px-2 xl:hover:bg-fill-strong"
        >
          <Search className="h-4 w-4 xl:h-3.5 xl:w-3.5" aria-hidden="true" />
          <span className="hidden flex-1 text-left text-subhead xl:inline">Search</span>
          <kbd className="hidden font-sans text-[11px] text-muted-foreground xl:inline">⌘K</kbd>
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-2 py-2 scrollbar-none xl:px-3">
        {groups.map((group) => (
          <div key={group.label} data-tour={`nav-group-${group.label.toLowerCase()}`}>
            <p className="hidden px-2 pb-1 text-[11px] font-semibold text-muted-foreground xl:block">{group.label}</p>
            <div className="space-y-px">
              {group.items.map((item) => {
                const active = isActive(item, pathname);
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    title={item.label}
                    data-tour={`nav-${item.key}`}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative mx-auto flex h-10 w-10 items-center justify-center rounded-[8px] text-callout text-foreground transition-colors",
                      "xl:mx-0 xl:h-7 xl:w-full xl:justify-start xl:gap-2 xl:px-2",
                      !active && "hover:bg-fill"
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="wb-sidebar-active"
                        className="absolute inset-0 rounded-[inherit] bg-fill-strong"
                        transition={{ type: "spring", stiffness: 500, damping: 38 }}
                        aria-hidden="true"
                      />
                    )}
                    <item.icon
                      className={cn("relative h-[18px] w-[18px] shrink-0 xl:h-4 xl:w-4", active ? "text-primary" : "text-muted-foreground")}
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <span className={cn("relative hidden truncate xl:inline", active && "font-medium")}>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
        <div className="space-y-px">
          <button
            type="button"
            onClick={toggleAi}
            title="Assistant"
            data-tour="sidebar-assistant"
            aria-pressed={aiOpen}
            className={cn(
              "relative mx-auto flex h-10 w-10 items-center justify-center rounded-[8px] text-callout text-foreground transition-colors",
              "xl:mx-0 xl:h-7 xl:w-full xl:justify-start xl:gap-2 xl:px-2",
              aiOpen ? "bg-fill-strong" : "hover:bg-fill"
            )}
          >
            <Sparkles className="h-[18px] w-[18px] shrink-0 text-primary xl:h-4 xl:w-4" aria-hidden="true" />
            <span className="hidden truncate xl:inline">Assistant</span>
          </button>
          <button
            type="button"
            onClick={openTutorial}
            title="Tutorial: a guided tour of the app"
            data-tour="sidebar-tutorial"
            className={cn(
              "relative mx-auto flex h-10 w-10 items-center justify-center rounded-[8px] text-callout text-foreground transition-colors hover:bg-fill",
              "xl:mx-0 xl:h-7 xl:w-full xl:justify-start xl:gap-2 xl:px-2"
            )}
          >
            <GraduationCap className="h-[18px] w-[18px] shrink-0 text-muted-foreground xl:h-4 xl:w-4" aria-hidden="true" />
            <span className="hidden truncate xl:inline">Tutorial</span>
          </button>
        </div>
      </nav>

      <div className="flex shrink-0 flex-col items-center gap-1 px-2 py-2 hairline-t xl:flex-row xl:px-3">
        <Link
          href={`/w/${slug}/settings/profile`}
          title="Your profile"
          data-tour="sidebar-profile"
          className="flex min-w-0 items-center gap-2 rounded-[8px] p-1 transition-colors hover:bg-fill xl:flex-1"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-fill-strong text-[11px] font-semibold text-foreground">
            {user?.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : initialsOf(user)}
          </span>
          <span className="hidden min-w-0 xl:block">
            <span className="block truncate text-subhead font-medium text-foreground">{user?.displayName || "You"}</span>
            <span className="block truncate text-[11px] capitalize text-muted-foreground">{workspace?.role || ""}</span>
          </span>
        </Link>
        <span data-tour="sidebar-notifications" className="inline-flex">
          <NotificationBell />
        </span>
        <span data-tour="sidebar-theme" className="inline-flex">
          <ThemeToggle />
        </span>
      </div>
    </aside>
  );
}
