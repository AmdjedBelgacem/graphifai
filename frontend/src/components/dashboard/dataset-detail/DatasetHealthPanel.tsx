"use client";

import { memo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { QualityRing } from "./QualityRing";
import { humanizeColumnName } from "@/lib/utils";
import { AlertTriangle, Lightbulb, Sparkles } from "lucide-react";

interface DatasetHealthPanelProps {
  qualityScore: number;
  anomalies: Array<{ text: string; column: string; detail?: string }>;
  suggestedFeatures: string[];
  isFallback?: boolean;
}

export const DatasetHealthPanel = memo(function DatasetHealthPanel({
  qualityScore,
  anomalies,
  suggestedFeatures,
  isFallback,
}: DatasetHealthPanelProps) {
  return (
    <Card className="border-border/40 bg-card/60 overflow-hidden animate-fade-in-up" style={{ animationDelay: "200ms" }}>
      <CardContent className="p-4">
        {/* Header */}
        <div className="flex items-center gap-2 mb-4">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
          </div>
          <h3 className="text-[12px] font-bold text-foreground">Data Health</h3>
        </div>

        {/* Quality Ring */}
        <div className="flex justify-center mb-4">
          <QualityRing score={qualityScore} size={100} strokeWidth={7} />
        </div>

        {/* Fallback warning */}
        {isFallback && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5 mb-3">
            <Sparkles className="h-3 w-3 text-amber-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] font-medium text-amber-600 dark:text-amber-400">Fallback Mode</p>
              <p className="text-[9px] text-muted-foreground mt-0.5">
                Set <code className="rounded bg-muted px-0.5 font-mono">LLM_API_KEY</code> for live analysis.
              </p>
            </div>
          </div>
        )}

        {/* Anomalies */}
        {anomalies.length > 0 && (
          <div className="mb-3">
            <div className="flex items-center gap-1.5 mb-2">
              <AlertTriangle className="h-3 w-3 text-amber-400" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Anomalies ({anomalies.length})
              </span>
            </div>
            <div className="space-y-1.5">
              {anomalies.map((a, i) => (
                <div
                  key={i}
                  className="flex items-start gap-1.5 text-[10px] text-muted-foreground rounded-md bg-muted/30 px-2 py-1.5"
                >
                  <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-amber-400/60" />
                  <span className="leading-tight">
                    {a.text}{" "}
                    <code className="rounded bg-muted/80 px-1 font-mono text-foreground" title={a.column}>
                      {humanizeColumnName(a.column)}
                    </code>
                    {a.detail && <span className="text-muted-foreground/60"> {a.detail}</span>}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Suggested Features */}
        {suggestedFeatures.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <Lightbulb className="h-3 w-3 text-primary/70" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Suggestions
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {suggestedFeatures.map((f, i) => (
                <span
                  key={i}
                  className="inline-flex items-center rounded-md border border-border/40 bg-muted/20 px-1.5 py-0.5 text-[9px] text-muted-foreground font-mono"
                >
                  {f}
                </span>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
});
