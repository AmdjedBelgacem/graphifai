"use client";

import { useState, useEffect } from "react";
import { Search, Activity, Sparkles } from "lucide-react";
import { CommandPalette } from "./CommandPalette";
import { ActivityPopover } from "./ActivityPopover";
import { useGraphai } from "@/contexts/GraphaiContext";

export function FloatingActions() {
  const [commandOpen, setCommandOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const { isOpen: aiOpen, togglePanel: toggleAi } = useGraphai();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        setActivityOpen(false);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  return (
    <>
      <div
        className="fixed bottom-6 right-6 z-40 hidden md:flex items-center gap-1 bg-card/90 backdrop-blur-xl border border-border/50 rounded-full px-2 py-1.5 shadow-lg"
        role="toolbar"
        aria-label="Quick actions"
      >
        <button
          className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-accent transition-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Command palette"
          onClick={() => { setCommandOpen(true); setActivityOpen(false); }}
        >
          <Search className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="relative">
          <button
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-accent transition-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Activity"
            onClick={() => { setActivityOpen((prev) => !prev); setCommandOpen(false); }}
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
          </button>
          <ActivityPopover open={activityOpen} onClose={() => setActivityOpen(false)} />
        </div>
        <button
          className={`flex h-9 w-9 items-center justify-center rounded-full transition-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            aiOpen ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20" : "text-muted-foreground hover:text-foreground hover:bg-accent"
          }`}
          aria-label="Graphai assistant"
          onClick={() => { toggleAi(); setCommandOpen(false); setActivityOpen(false); }}
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
    </>
  );
}
