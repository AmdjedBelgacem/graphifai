"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { UserPlus } from "lucide-react";

export interface PendingInvite {
  id: string;
  email: string;
  role: string;
  expiresAt?: string;
  createdAt: string;
}

interface PendingInvitesCardProps {
  invites: PendingInvite[];
  onRevoke?: (id: string) => void;
  onResend?: (id: string) => void;
  onViewAll?: () => void;
  className?: string;
}

export function PendingInvitesCard({
  invites,
  onRevoke,
  onResend,
  onViewAll,
  className,
}: PendingInvitesCardProps) {
  function getTimeAgo(dateStr: string): string {
    try {
      const now = new Date();
      const date = new Date(dateStr);
      const diffMs = now.getTime() - date.getTime();
      const diffHrs = Math.floor(diffMs / (1000 * 60 * 60));
      if (diffHrs < 1) return "Just now";
      if (diffHrs < 24) return `Sent ${diffHrs}h ago`;
      const diffDays = Math.floor(diffHrs / 24);
      return `Sent ${diffDays}d ago`;
    } catch {
      return "";
    }
  }

  function getExpiryText(expiresAt?: string): string {
    if (!expiresAt) return "";
    try {
      const now = new Date();
      const exp = new Date(expiresAt);
      const diffMs = exp.getTime() - now.getTime();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays <= 0) return "Expired";
      if (diffDays === 1) return "Expires tomorrow";
      return `Expires in ${diffDays} days`;
    } catch {
      return "";
    }
  }

  return (
    <Card className={cn("border border-border/60", className)}>
      <CardHeader className="pb-3">
        <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-widest">
          Pending Invites
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {invites.length === 0 && (
          <p className="text-sm text-muted-foreground py-2">No pending invitations.</p>
        )}
        {invites.map((invite) => (
          <div
            key={invite.id}
            className="flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted">
                <UserPlus className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{invite.email}</p>
                <p className="text-xs text-muted-foreground">
                  {getExpiryText(invite.expiresAt) || getTimeAgo(invite.createdAt)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button
                variant="ghost"
                size="sm"
                className="text-[11px] font-semibold text-destructive hover:text-destructive h-7 px-2"
                onClick={() => onRevoke?.(invite.id)}
              >
                REVOKE
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-[11px] font-semibold text-muted-foreground hover:text-foreground h-7 px-2"
                onClick={() => onResend?.(invite.id)}
              >
                RESEND
              </Button>
            </div>
          </div>
        ))}
        {invites.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="w-full mt-2"
            onClick={onViewAll}
          >
            View All Invitations
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
