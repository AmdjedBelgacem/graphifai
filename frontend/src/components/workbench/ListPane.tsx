"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The middle column: a titled, searchable list of the section's items.
 * On phones it is the section's first screen, so its title is large there.
 */
export function ListPane({
  title,
  count,
  actions,
  search,
  filter,
  children,
  footer,
  tour,
}: {
  tour?: string;
  title: string;
  count?: number;
  actions?: React.ReactNode;
  search?: { value: string; onChange: (v: string) => void; placeholder?: string };
  filter?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div data-tour={tour ?? "list-pane"} className="flex h-full min-h-0 w-full flex-col">
      <div className="shrink-0 space-y-2.5 px-4 pt-4 pb-3 lg:px-3 lg:pt-3">
        <div className="flex min-h-8 items-center gap-2">
          <h1 className="flex-1 truncate text-large-title lg:text-section">
            {title}
            {count != null && <span className="ml-1.5 font-normal text-muted-foreground lg:text-subhead">{count}</span>}
          </h1>
          {actions}
        </div>
        {search && (
          <label className="relative block" data-tour="list-search">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              value={search.value}
              onChange={(e) => search.onChange(e.target.value)}
              placeholder={search.placeholder ?? "Search"}
              aria-label={search.placeholder ?? "Search"}
              className="h-9 w-full rounded-[8px] bg-fill pl-8 pr-2.5 text-callout text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40 lg:h-7"
            />
          </label>
        )}
        {filter}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-28 md:pb-4 lg:px-2">{children}</div>
      {footer && <div className="shrink-0 px-3 py-2 hairline-t">{footer}</div>}
    </div>
  );
}

/** A small heading inside a list (e.g. "Pending invites"). */
export function ListHeading({ children }: { children: React.ReactNode }) {
  return <p className="px-2.5 pt-4 pb-1 text-[11px] font-semibold text-muted-foreground">{children}</p>;
}

/**
 * One row. Selected (its href matches the URL, or `selected`) = the accent fill,
 * as in Mail or Finder; its secondary text and trailing value switch to white.
 */
export function ListRow({
  href,
  onClick,
  selected,
  leading,
  title,
  subtitle,
  trailing,
  exact,
  tour,
}: {
  tour?: string;
  href?: string;
  onClick?: () => void;
  selected?: boolean;
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  exact?: boolean;
}) {
  const pathname = usePathname();
  const isSel =
    selected ?? (href ? (exact ? pathname === href : pathname === href || pathname.startsWith(href + "/")) : false);
  const cls = cn(
    "group flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left transition-colors",
    isSel ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-fill"
  );
  const body = (
    <>
      {leading && <span className={cn("shrink-0", isSel ? "text-primary-foreground" : "text-muted-foreground")}>{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-callout font-medium">{title}</span>
        {subtitle && (
          <span className={cn("mt-px block truncate text-subhead", isSel ? "text-primary-foreground/80" : "text-muted-foreground")}>
            {subtitle}
          </span>
        )}
      </span>
      {trailing && (
        <span className={cn("shrink-0 text-subhead tabular-nums", isSel ? "text-primary-foreground/90" : "text-muted-foreground")}>
          {trailing}
        </span>
      )}
    </>
  );
  return href ? (
    <Link href={href} className={cls} aria-current={isSel ? "page" : undefined} data-selected={isSel} data-tour={tour ?? "list-row"}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls} aria-pressed={isSel} data-selected={isSel} data-tour={tour ?? "list-row"}>
      {body}
    </button>
  );
}

/** A status dot that stays readable on the selected (blue) row. */
export function RowDot({ tone }: { tone: "success" | "warning" | "destructive" | "info" | "muted" }) {
  const map = {
    success: "bg-success",
    warning: "bg-warning",
    destructive: "bg-destructive",
    info: "bg-primary animate-pulse group-data-[selected=true]:bg-primary-foreground",
    muted: "bg-muted-foreground/50",
  } as const;
  return (
    <span
      className={cn("inline-block h-2 w-2 rounded-full ring-2 ring-transparent group-data-[selected=true]:ring-primary-foreground/70", map[tone])}
      aria-hidden="true"
    />
  );
}

export function statusTone(status?: string | null): "success" | "warning" | "destructive" | "info" | "muted" {
  switch (status) {
    case "completed":
    case "deployed":
      return "success";
    case "failed":
    case "error":
      return "destructive";
    case "running":
    case "pending":
    case "processing":
    case "uploading":
      return "info";
    default:
      return "muted";
  }
}
