"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MoreHorizontal, UserPlus } from "lucide-react";

export interface MemberCardData {
  id: string;
  userId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  role: string;
  customRoleName?: string | null;
  customRoleColor?: string | null;
  activityStatus: "online" | "away" | "offline";
  jobTitle?: string;
}

interface MemberCardProps {
  member: MemberCardData;
  className?: string;
}

const roleBadgeColor: Record<string, string> = {
  owner: "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400",
  admin: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
  modeler: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  analyst: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
  viewer: "bg-muted text-muted-foreground",
};

const activityConfig: Record<string, { dot: string }> = {
  online: { dot: "bg-emerald-500" },
  away: { dot: "bg-amber-500" },
  offline: { dot: "bg-gray-400" },
};

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

const avatarColors = [
  "bg-violet-500",
  "bg-sky-500",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-rose-500",
  "bg-cyan-500",
];

function getAvatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return avatarColors[Math.abs(hash) % avatarColors.length];
}

export function MemberCard({ member, className }: MemberCardProps) {
  const activity = activityConfig[member.activityStatus] || activityConfig.offline;
  const badgeColor = member.customRoleColor
    ? ""
    : roleBadgeColor[member.role] || roleBadgeColor.viewer;
  const badgeStyle: React.CSSProperties = member.customRoleColor
    ? { backgroundColor: `${member.customRoleColor}20`, color: member.customRoleColor, borderColor: `${member.customRoleColor}40` }
    : {};
  const avatarColor = getAvatarColor(member.name);

  return (
    <Card className={cn("border border-border/60", className)}>
      <CardContent className="p-4 flex items-center gap-3">
        <div className="relative shrink-0">
          {member.avatarUrl ? (
            <img
              src={member.avatarUrl}
              alt={member.name}
              className="h-12 w-12 rounded-full object-cover"
            />
          ) : (
            <div
              className={cn(
                "flex h-12 w-12 items-center justify-center rounded-full text-sm font-bold text-white",
                avatarColor,
              )}
            >
              {getInitials(member.name)}
            </div>
          )}
          <span
            className={cn(
              "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card",
              activity.dot,
            )}
          />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="font-semibold truncate">{member.name}</p>
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <Badge
              variant="secondary"
              className={cn("text-[10px] font-semibold", badgeColor || "")}
              style={badgeStyle}
            >
              {(member.customRoleName || member.role).toUpperCase()}
            </Badge>
            {member.jobTitle && (
              <span className="text-xs text-muted-foreground">{member.jobTitle}</span>
            )}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          aria-label={`Actions for ${member.name}`}
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </CardContent>
    </Card>
  );
}

interface PendingInviteCardProps {
  email: string;
  timeAgo: string;
  onResend?: () => void;
  className?: string;
}

export function PendingInviteCard({
  email,
  timeAgo,
  onResend,
  className,
}: PendingInviteCardProps) {
  return (
    <Card className={cn("border border-border/60", className)}>
      <CardContent className="p-4 flex items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-muted border border-dashed border-border">
          <UserPlus className="h-5 w-5 text-muted-foreground" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold truncate">{email}</p>
          <div className="flex items-center gap-2 mt-0.5">
            <Badge variant="secondary" className="text-[10px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400">
              PENDING
            </Badge>
            <span className="text-xs text-muted-foreground">Invited {timeAgo}</span>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 text-xs"
          onClick={onResend}
        >
          Resend
        </Button>
      </CardContent>
    </Card>
  );
}
