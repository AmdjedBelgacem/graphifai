"use client";

import { Search } from "lucide-react";

export function MobileTopBar() {
  return (
    <header className="mobile-topbar flex h-14 items-center justify-between border-b border-border/50 bg-background/80 backdrop-blur-xl px-4">
      <div className="flex items-center gap-2.5">
        <div className="h-7 w-7 rounded-lg bg-foreground flex items-center justify-center">
          <span className="text-[10px] font-bold text-background">G</span>
        </div>
        <span className="text-[14px] font-semibold tracking-tight text-foreground">
          Graphifai
        </span>
      </div>
      <div className="flex items-center gap-1">
        <button
          className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-smooth"
          aria-label="Search"
        >
          <Search className="h-4 w-4" />
        </button>
        <div
          className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground text-[11px] font-bold text-background"
          aria-label="User menu"
          role="button"
          tabIndex={0}
        >
          U
        </div>
      </div>
    </header>
  );
}
