"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MoreHorizontal } from "lucide-react";

interface PredictionHistoryCardProps {
  predictionId: string;
  timeAgo: string;
  result: "APPROVED" | "REJECTED" | string;
  confidence: number;
  modelAvatarColor?: string;
  modelInitial?: string;
  onClick?: () => void;
  className?: string;
}

export function PredictionHistoryCard({
  predictionId,
  timeAgo,
  result,
  confidence,
  modelAvatarColor = "#6366f1",
  modelInitial = "M",
  onClick,
  className,
}: PredictionHistoryCardProps) {
  const isApproved = result.toUpperCase() === "APPROVED";

  return (
    <Card
      className={cn(
        "border border-border/60 transition-colors",
        onClick && "cursor-pointer hover:bg-muted/30",
        className,
      )}
      onClick={onClick}
    >
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <p className="font-mono text-sm font-semibold">{predictionId}</p>
          <span className="text-xs text-muted-foreground">{timeAgo}</span>
        </div>

        <div className="flex items-center gap-8">
          <div>
            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              Result
            </p>
            <p
              className={cn(
                "text-sm font-bold",
                isApproved ? "text-emerald-500" : "text-red-500",
              )}
            >
              {result.toUpperCase()}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              Confidence
            </p>
            <p className="text-sm font-bold">
              {confidence.toFixed(1)}%
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-1.5">
            <span
              className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
              style={{ backgroundColor: modelAvatarColor }}
            >
              {modelInitial}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            aria-label={`Actions for prediction ${predictionId}`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
