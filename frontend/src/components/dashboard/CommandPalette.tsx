"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Database,
  FlaskConical,
  LineChart,
  Settings,
  Users,
  GitCompareArrows,
  LayoutGrid,
  Upload,
  Search,
  Plus,
  Sigma,
  Command,
  UserCircle,
  GraduationCap,
} from "lucide-react";
import { openTutorial } from "@/stores/tutorialStore";

interface NavItem {
  label: string;
  path: string;
  icon: React.ElementType;
  /** An action instead of a page (the path is then unused). */
  run?: () => void;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Overview", path: "/studio", icon: LayoutGrid },
  { label: "Data", path: "/studio/data", icon: Database },
  { label: "Upload data", path: "/studio/data/upload", icon: Upload },
  { label: "Models", path: "/studio/models", icon: FlaskConical },
  { label: "Train a model", path: "/studio/models/train", icon: Plus },
  { label: "Predictions", path: "/studio/predictions", icon: LineChart },
  { label: "New batch prediction", path: "/studio/predictions/new", icon: Plus },
  { label: "Compare models", path: "/studio/compare", icon: GitCompareArrows },
  { label: "Statistics", path: "/studio/statistics", icon: Sigma },
  { label: "Team", path: "/members", icon: Users },
  { label: "Settings", path: "/settings", icon: Settings },
  { label: "Your profile", path: "/settings/profile", icon: UserCircle },
  { label: "Tutorial: guided tour of the app", path: "", icon: GraduationCap, run: openTutorial },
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
      if (item.run) item.run();
      else router.push(`/w/${slug}${item.path}`);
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
      <div className="absolute inset-0 bg-black/25 dark:bg-black/50" />

      {/* Dialog */}
      <div
        role="dialog"
        aria-label="Go to"
        data-tour="command-palette"
        className="relative mx-4 w-full max-w-lg rounded-[18px] material-bar shadow-xl ring-1 ring-separator overflow-hidden animate-[dialog-in_.28s_cubic-bezier(.22,1,.36,1)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search */}
        <div className="flex items-center gap-2.5 px-4 hairline-b">
          <Search className="h-4 w-4 text-muted-foreground/50 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Go to…"
            className="flex-1 h-12 bg-transparent text-[15px] text-foreground placeholder:text-muted-foreground/70 outline-none"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded-[5px] bg-fill px-1.5 py-0.5 text-[11px] text-muted-foreground font-sans">
            <Command className="h-2.5 w-2.5" />K
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-72 overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-callout text-muted-foreground">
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
                      : "text-foreground hover:bg-fill"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="text-callout flex-1">{item.label}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
