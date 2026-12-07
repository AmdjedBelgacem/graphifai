"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Database,
  BarChart3,
  MessageSquare,
  Settings,
  Users,
  GitCompare,
  LayoutDashboard,
  Upload,
  Search,
  Zap,
  Command,
} from "lucide-react";

interface NavItem {
  label: string;
  path: string;
  icon: React.ElementType;
  shortcut?: string;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Workspace Overview", path: "", icon: LayoutDashboard },
  { label: "Datasets", path: "/data", icon: Database, shortcut: "G D" },
  { label: "Upload Dataset", path: "/data/upload", icon: Upload },
  { label: "Models", path: "/models", icon: BarChart3, shortcut: "G M" },
  { label: "Train Model", path: "/models/train", icon: Zap },
  { label: "Predictions", path: "/predictions", icon: MessageSquare, shortcut: "G P" },
  { label: "Team", path: "/members", icon: Users },
  { label: "Compare Models", path: "/compare", icon: GitCompare },
  { label: "Settings", path: "/settings", icon: Settings, shortcut: "G S" },
];

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = query
    ? NAV_ITEMS.filter((item) =>
        item.label.toLowerCase().includes(query.toLowerCase()),
      )
    : NAV_ITEMS;

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  const handleSelect = useCallback(
    (item: NavItem) => {
      onClose();
      router.push(`/w/${slug}${item.path}`);
    },
    [onClose, router, slug],
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((prev) => Math.min(prev + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((prev) => Math.max(prev - 1, 0));
    } else if (e.key === "Enter" && filtered[selectedIdx]) {
      handleSelect(filtered[selectedIdx]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh]" onClick={onClose}>
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />

      {/* Dialog */}
      <div
        className="relative w-full max-w-lg rounded-xl border border-border/40 bg-card shadow-2xl overflow-hidden animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search */}
        <div className="flex items-center gap-2.5 px-4 border-b border-border/20">
          <Search className="h-4 w-4 text-muted-foreground/50 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search pages..."
            className="flex-1 h-11 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground/30 outline-none"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded border border-border/30 bg-muted/40 px-1.5 py-0.5 text-[9px] text-muted-foreground/50 font-mono">
            <Command className="h-2.5 w-2.5" />K
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-72 overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <p className="py-6 text-center text-[12px] text-muted-foreground/50">
              No pages found
            </p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.path}
                  onClick={() => handleSelect(item)}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  className={`flex items-center gap-3 w-full text-left px-4 py-2.5 transition-colors ${
                    idx === selectedIdx
                      ? "bg-primary/10 text-foreground"
                      : "text-muted-foreground hover:bg-muted/30 hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="text-[12px] font-medium flex-1">{item.label}</span>
                  {item.shortcut && (
                    <kbd className="text-[8px] text-muted-foreground/30 font-mono tracking-wider">
                      {item.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
