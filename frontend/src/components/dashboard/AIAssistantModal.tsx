"use client";

import { useEffect } from "react";
import { Sparkles, Zap, Command, SquareGanttChart, Search, ArrowRight } from "lucide-react";

export function AIAssistantModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (open) {
      const handler = (e: KeyboardEvent) => {
        if (e.key === "Escape") onClose();
      };
      document.addEventListener("keydown", handler);
      return () => document.removeEventListener("keydown", handler);
    }
  }, [open, onClose]);

  if (!open) return null;

  const tips = [
    {
      icon: Command,
      label: "Command Palette",
      desc: "Press Cmd+K or click the grid icon to quickly navigate anywhere",
    },
    {
      icon: Zap,
      label: "AutoML Training",
      desc: "Use AutoML on the training page to automatically find the best algorithm",
    },
    {
      icon: Search,
      label: "SHAP Explanations",
      desc: "Generate per-prediction SHAP waterfall charts on batch results",
    },
    {
      icon: SquareGanttChart,
      label: "Dataset Chat",
      desc: "Ask natural language questions about your dataset in the Chat tab",
    },
    {
      icon: Sparkles,
      label: "AI Summaries",
      desc: "Dataset analysis generates automatic summaries, charts, and column profiles",
    },
    {
      icon: ArrowRight,
      label: "Feature Importance",
      desc: "Model detail pages show feature importance and AutoML leaderboard",
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-md rounded-xl border border-border/40 bg-card shadow-2xl p-5 animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 mb-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
            <Sparkles className="h-4 w-4 text-primary" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Quick Tips</h2>
            <p className="text-[10px] text-muted-foreground/60">
              Keyboard shortcuts &amp; features
            </p>
          </div>
        </div>

        <div className="space-y-2">
          {tips.map((tip, i) => {
            const Icon = tip.icon;
            return (
              <div
                key={i}
                className="flex items-start gap-2.5 rounded-lg bg-muted/20 px-3 py-2"
              >
                <Icon className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="text-[11px] font-medium text-foreground">{tip.label}</p>
                  <p className="text-[10px] text-muted-foreground/60 leading-relaxed">{tip.desc}</p>
                </div>
              </div>
            );
          })}
        </div>

        <button
          onClick={onClose}
          className="mt-4 w-full py-2 text-[11px] text-muted-foreground/50 hover:text-foreground bg-muted/20 hover:bg-muted/40 rounded-lg transition-colors"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
