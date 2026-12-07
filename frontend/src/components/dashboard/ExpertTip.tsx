"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Lightbulb } from "lucide-react";
import { memo } from "react";

interface ExpertTipProps {
  title?: string;
  message: string;
  className?: string;
}

export const ExpertTip = memo(function ExpertTip({
  title = "Expert Tip",
  message,
  className,
}: ExpertTipProps) {
  return (
    <Card
      className={cn(
        "border-amber-500/40 bg-amber-500/5",
        className,
      )}
    >
      <CardContent className="p-5">
        <div className="flex items-start gap-3">
          <div className="shrink-0 mt-0.5">
            <Lightbulb className="h-5 w-5 text-amber-400" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[14px] font-bold text-foreground mb-1">{title}</p>
            <p className="text-[13px] text-muted-foreground leading-relaxed">{message}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
});
