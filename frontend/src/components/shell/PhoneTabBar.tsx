"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { GraduationCap, MoreHorizontal, Search, Sparkles, X } from "lucide-react";
import { openTutorial } from "@/stores/tutorialStore";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { useGraphai } from "@/contexts/GraphaiContext";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { NotificationBell } from "@/components/dashboard/NotificationBell";
import { initialsOf, openCommandPalette } from "./util";
import { cn } from "@/lib/utils";
import { navGroups, isActive } from "./nav";

/**
 * Phone (< 768 px): a translucent tab bar with the four main places and More.
 * More opens a sheet with everything else (places, search, assistant, notifications,
 * appearance and you), since phones have no sidebar.
 */
export function PhoneTabBar({ slug }: { slug: string }) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = React.useState(false);
  const all = navGroups(slug).flatMap((g) => g.items);
  const tabs = all.filter((i) => i.tab);
  const rest = all.filter((i) => !i.tab);
  const moreActive = rest.some((i) => isActive(i, pathname));
  const user = useAuthStore((st) => st.user);
  const workspace = useWorkspaceStore((st) => st.currentWorkspace);
  const { togglePanel: toggleAi } = useGraphai();

  React.useEffect(() => setMoreOpen(false), [pathname]);

  return (
    <>
      <nav
        className="material-bar fixed inset-x-0 bottom-0 z-50 shadow-[inset_0_0.5px_0_var(--separator)] md:hidden"
        aria-label="Main navigation"
        data-tour="phone-tabbar"
      >
        <div className="safe-bottom flex items-stretch justify-around px-1">
          {tabs.map((item) => {
            const active = isActive(item, pathname);
            return (
              <Link
                key={item.key}
                data-tour={`nav-${item.key}`}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-[50px] min-w-[64px] flex-1 flex-col items-center justify-center gap-0.5 pt-1.5 pb-1 transition-colors active:opacity-60",
                  active ? "text-primary" : "text-muted-foreground"
                )}
              >
                <item.icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
                <span className="text-[11px] font-medium leading-none">{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            data-tour="phone-more"
            aria-expanded={moreOpen}
            className={cn(
              "flex min-h-[50px] min-w-[64px] flex-1 flex-col items-center justify-center gap-0.5 pt-1.5 pb-1 active:opacity-60",
              moreActive ? "text-primary" : "text-muted-foreground"
            )}
          >
            <MoreHorizontal className="h-[22px] w-[22px]" aria-hidden="true" />
            <span className="text-[11px] font-medium leading-none">More</span>
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {moreOpen && (
          <div className="fixed inset-0 z-[60] md:hidden" role="dialog" aria-modal="true" aria-label="More">
            <motion.div
              className="absolute inset-0 bg-black/30"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMoreOpen(false)}
            />
            <motion.div
              className="absolute inset-x-0 bottom-0 rounded-t-[22px] bg-popover pb-[max(16px,env(safe-area-inset-bottom))] shadow-xl"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 36 }}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_, info) => {
                if (info.offset.y > 80) setMoreOpen(false);
              }}
            >
              <div className="mx-auto mt-2 h-1.5 w-9 rounded-full bg-fill-strong" aria-hidden="true" />
              <div className="flex items-center justify-between px-5 pt-3 pb-2">
                <h2 className="text-section">More</h2>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-fill text-muted-foreground"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-[70dvh] space-y-4 overflow-y-auto px-4 pb-1">
                <Link
                  href={`/w/${slug}/settings/profile`}
                  className="flex min-h-[56px] items-center gap-3 rounded-[14px] bg-card px-4 active:bg-fill"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-fill-strong text-subhead font-semibold">
                    {initialsOf(user)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-callout font-medium">{user?.displayName || "You"}</span>
                    <span className="block truncate text-subhead capitalize text-muted-foreground">
                      {workspace?.name}{workspace?.role ? ` · ${workspace.role}` : ""}
                    </span>
                  </span>
                </Link>
                <ul className="overflow-hidden rounded-[14px] bg-card">
                  {[
                    { key: "search", label: "Search", icon: Search, onClick: () => { setMoreOpen(false); openCommandPalette(); } },
                    { key: "assistant", label: "Assistant", icon: Sparkles, onClick: () => { setMoreOpen(false); toggleAi(); } },
                    { key: "tutorial", label: "Tutorial", icon: GraduationCap, onClick: () => { setMoreOpen(false); openTutorial(); } },
                  ].map((a, i) => (
                    <li key={a.key} className={cn(i > 0 && "hairline-t")}>
                      <button type="button" data-tour={`phone-${a.key}`} onClick={a.onClick} className="flex min-h-[48px] w-full items-center gap-3 px-4 text-left text-[15px] text-foreground active:bg-fill">
                        <span className="flex h-7 w-7 items-center justify-center rounded-[7px] bg-primary text-primary-foreground">
                          <a.icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="flex-1">{a.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <ul className="overflow-hidden rounded-[14px] bg-card">
                  {rest.map((item, i) => {
                    const active = isActive(item, pathname);
                    return (
                      <li key={item.key} className={cn(i > 0 && "hairline-t")}>
                        <Link
                          data-tour={`nav-${item.key}`}
                          href={item.href}
                          className="flex min-h-[48px] items-center gap-3 px-4 text-[15px] text-foreground active:bg-fill"
                          aria-current={active ? "page" : undefined}
                        >
                          <span className="flex h-7 w-7 items-center justify-center rounded-[7px] bg-primary text-primary-foreground">
                            <item.icon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span className={cn("flex-1", active && "font-semibold")}>{item.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                <div className="flex min-h-[48px] items-center justify-between rounded-[14px] bg-card px-4">
                  <span className="text-[15px]">Notifications and appearance</span>
                  <span className="flex items-center gap-1">
                    <NotificationBell />
                    <ThemeToggle />
                  </span>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
