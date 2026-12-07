"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Lightbulb } from "lucide-react";
import { memo } from "react";

interface AnalyzerInsightCardProps {
  message: string;
  className?: string;
}

export const AnalyzerInsightCard = memo(function AnalyzerInsightCard({
  message,
  className,
}: AnalyzerInsightCardProps) {
  return (
    <Card className={cn("border-primary/20 bg-primary/5", className)}>
      <CardContent className="p-5">
        <div className="flex items-start gap-3">
          <div className="shrink-0 mt-0.5">
            <Lightbulb className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[14px] font-bold text-foreground mb-1">Analyzer Insight</p>
            <p className="text-[13px] text-muted-foreground leading-relaxed">{message}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
});
