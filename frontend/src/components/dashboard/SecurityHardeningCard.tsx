"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ShieldCheck } from "lucide-react";

interface SecurityHardeningCardProps {
  className?: string;
}

export function SecurityHardeningCard({ className }: SecurityHardeningCardProps) {
  return (
    <Card className={cn("border border-border/60", className)}>
      <CardContent className="p-6 flex flex-col sm:flex-row items-start gap-5">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary/10">
          <ShieldCheck className="h-8 w-8 text-primary" />
        </div>
        <div className="flex-1 space-y-3">
          <h3 className="text-lg font-bold">Advanced Security Hardening</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Protect your data assets by enforcing Two-Factor Authentication
            (2FA) for all members with &quot;Admin&quot; or &quot;Editor&quot;
            privileges.
          </p>
          <div className="flex items-center gap-3 pt-1">
            <Button size="sm" variant="default">
              Enable Global 2FA
            </Button>
            <Button size="sm" variant="ghost" className="text-muted-foreground">
              Review Security Logs
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
