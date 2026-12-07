"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/lib/utils";

interface WorkspaceStorageProps {
  usedBytes?: number;
  totalBytes?: number;
  csvJsonBytes?: number;
  otherBytes?: number;
  className?: string;
}

export function WorkspaceStorage({
  usedBytes = 1.2 * 1024 * 1024 * 1024 * 1024,
  totalBytes = 2 * 1024 * 1024 * 1024 * 1024,
  csvJsonBytes = 740 * 1024 * 1024 * 1024,
  otherBytes = 460 * 1024 * 1024 * 1024,
  className,
}: WorkspaceStorageProps) {
  const usedTB = (usedBytes / (1024 * 1024 * 1024 * 1024)).toFixed(1);
  const totalTB = (totalBytes / (1024 * 1024 * 1024 * 1024)).toFixed(1);
  const percentage = Math.round((usedBytes / totalBytes) * 100);

  return (
    <Card className={cn("border-border/60 bg-card/80", className)}>
      <CardContent className="p-5">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-3">
          Workspace Storage
        </h3>
        <div className="flex items-baseline gap-1.5 mb-3">
          <span className="text-[28px] font-bold leading-none tracking-tight">{usedTB}</span>
          <span className="text-[14px] text-muted-foreground font-medium">
            TB / {totalTB} TB
          </span>
        </div>
        <Progress
          value={percentage}
          className="h-2.5 mb-4"
          indicatorClassName="bg-primary"
        />
        <div className="flex items-center gap-4 text-[12px]">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
            <span className="text-muted-foreground">CSV/JSON ({formatBytes(csvJsonBytes)})</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-muted-foreground/40" aria-hidden="true" />
            <span className="text-muted-foreground">Other ({formatBytes(otherBytes)})</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
