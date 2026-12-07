"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/lib/utils";
import { Target, Brain, Activity, ArrowRight, Database, CheckCircle2 } from "lucide-react";
import { memo } from "react";

interface ModelConfigSidebarProps {
  targetColumn?: string;
  strategy?: string;
  primaryMetric?: string;
  rowCount?: number;
  featureSpace?: number;
  storageBytes?: number;
  estimatedTime?: string;
  onContinue?: () => void;
  continueDisabled?: boolean;
  continueLabel?: string;
  className?: string;
}

export const ModelConfigSidebar = memo(function ModelConfigSidebar({
  targetColumn = "churn_status",
  strategy = "Binary Classification",
  primaryMetric = "Log Loss (Recommended)",
  rowCount,
  featureSpace,
  storageBytes,
  estimatedTime = "~14 mins",
  onContinue,
  continueDisabled = false,
  continueLabel = "Continue to Features",
  className,
}: ModelConfigSidebarProps) {
  const rowDisplay = rowCount
    ? rowCount >= 1_000_000
      ? (rowCount / 1_000_000).toFixed(1) + "M"
      : rowCount >= 1_000
        ? (rowCount / 1_000).toFixed(0) + "K"
        : String(rowCount)
    : "—";

  const storageDisplay = storageBytes ? formatBytes(storageBytes) : "—";

  return (
    <Card className={cn("border-border/60 bg-card/80", className)}>
      <CardContent className="p-5">
        <h3 className="text-[17px] font-bold text-foreground mb-5">Model Configuration</h3>

        <div className="space-y-5">
          <div className="space-y-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Selected Target
              </p>
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-primary" aria-hidden="true" />
                <span className="text-[14px] font-bold text-foreground">{targetColumn}</span>
              </div>
            </div>

            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Model Strategy
              </p>
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span className="text-[14px] font-semibold text-foreground">{strategy}</span>
              </div>
            </div>

            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Primary Metric
              </p>
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span className="text-[14px] font-semibold text-foreground">{primaryMetric}</span>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border/40 bg-muted/20 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Database className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span className="text-[12px] font-bold text-foreground">Dataset Snapshot</span>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 ml-auto" aria-label="Validated" />
            </div>
            <div className="space-y-1.5 text-[12px]">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Row Count</span>
                <span className="font-bold text-foreground">{rowDisplay}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Feature Space</span>
                <span className="font-bold text-foreground">{featureSpace ?? "—"} Columns</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Storage Size</span>
                <span className="font-bold text-foreground">{storageDisplay}</span>
              </div>
            </div>
          </div>

          <div>
            <Button
              className="w-full"
              size="lg"
              onClick={onContinue}
              disabled={continueDisabled}
            >
              {continueLabel}
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
            <p className="text-center text-[11px] text-muted-foreground mt-2">
              Estimated training time: {estimatedTime}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
});
