"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Sparkles, AlertTriangle, Lightbulb, FileText } from "lucide-react";
import { memo } from "react";

interface IntelligentSummaryProps {
  qualityScore?: number;
  anomalies?: Array<{ text: string; column: string; detail?: string }>;
  suggestedFeatures?: string[];
  isFallback?: boolean;
  className?: string;
}

export const IntelligentSummary = memo(function IntelligentSummary({
  qualityScore = 98.2,
  anomalies = [],
  suggestedFeatures = [],
  isFallback = false,
  className,
}: IntelligentSummaryProps) {
  return (
    <Card className={cn("border-border/60 bg-card/80 overflow-hidden", className)}>
      <CardContent className="p-5">
        <div className="flex items-center gap-2 mb-4">
          <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
          <h3 className="text-[17px] font-bold text-foreground leading-tight">
            Intelligent
            <br />
            Summary
          </h3>
        </div>

        <div className="space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[13px] font-medium text-muted-foreground">Data Health</span>
              <span className="text-[13px] font-bold text-emerald-400">
                Excellent {qualityScore}%
              </span>
            </div>
            <Progress
              value={qualityScore}
              className="h-2"
              indicatorClassName="bg-emerald-500"
            />
          </div>

          {anomalies.length > 0 && (
            <div className="rounded-lg border border-border/40 bg-muted/20 p-4">
              <div className="flex items-center gap-2 mb-3">
                <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <span className="text-[13px] font-bold text-foreground">
                  Anomalies Detected
                </span>
              </div>
              <ul className="space-y-2.5">
                {anomalies.map((a, i) => (
                  <li key={i} className="flex items-start gap-2 text-[12px] text-muted-foreground">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/40" aria-hidden="true" />
                    <span>
                      {a.text}{" "}
                      <code className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-mono text-foreground">
                        {a.column}
                      </code>
                      {a.detail && (
                        <span className="text-muted-foreground"> {a.detail}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {suggestedFeatures.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Lightbulb className="h-4 w-4 text-primary" aria-hidden="true" />
                <span className="text-[13px] font-bold text-foreground">
                  Suggested Features
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {suggestedFeatures.map((f, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center rounded-md border border-border/60 bg-muted/30 px-2.5 py-1 text-[12px] text-muted-foreground"
                  >
                    &apos;{f}&apos;
                  </span>
                ))}
              </div>
            </div>
          )}

          <Button variant="outline" className="w-full" size="sm">
            <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
            Generate Full Audit Report
          </Button>
        </div>
      </CardContent>
    </Card>
  );
});
