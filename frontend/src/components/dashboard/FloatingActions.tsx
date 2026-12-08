"use client";

import { useState, useEffect } from "react";
import { CommandPalette } from "./CommandPalette";

export function FloatingActions() {
  const [commandOpen, setCommandOpen] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    const open = () => setCommandOpen(true);
    document.addEventListener("keydown", handler);
    window.addEventListener("graphifai:command", open);
    return () => {
      document.removeEventListener("keydown", handler);
      window.removeEventListener("graphifai:command", open);
    };
  }, []);

  // Search lives in the sidebar and the assistant has its own entry there; only the palette stays here.
  return <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />;
}
