"use client";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { memo } from "react";

interface MetadataField {
  label: string;
  value: string;
  bold?: boolean;
}

interface MetadataContextProps {
  fields?: MetadataField[];
  className?: string;
}

export const MetadataContext = memo(function MetadataContext({
  fields = [],
  className,
}: MetadataContextProps) {
  return (
    <Card className={cn("border-border/60 bg-card/80", className)}>
      <CardContent className="p-5">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-4">
          Metadata Context
        </h3>
        <div className="space-y-3">
          {fields.map((f) => (
            <div key={f.label} className="flex items-center justify-between text-[13px]">
              <span className="text-muted-foreground">{f.label}</span>
              <span className={cn("text-foreground", f.bold && "font-semibold")}>
                {f.value}
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
});
