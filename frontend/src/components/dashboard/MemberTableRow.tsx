"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MoreHorizontal } from "lucide-react";

export interface MemberRowData {
  id: string;
  userId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  role: string;
  customRoleName?: string | null;
  customRoleColor?: string | null;
  activityStatus: "online" | "away" | "offline";
  joinedAt?: string;
}

interface MemberTableRowProps {
  member: MemberRowData;
  canManage: boolean;
  onRoleChange?: (userId: string, role: string) => void;
  onRemove?: (userId: string) => void;
  className?: string;
}

const roleBadgeColor: Record<string, string> = {
  owner: "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/20",
  admin: "bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20",
  modeler: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
  analyst: "bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20",
  viewer: "bg-muted text-muted-foreground border-border",
};

const activityConfig: Record<string, { dot: string; label: string }> = {
  online: { dot: "bg-emerald-500", label: "Online" },
  away: { dot: "bg-amber-500", label: "Away" },
  offline: { dot: "bg-gray-400", label: "Offline" },
};

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function roleBadgeClass(role: string, customRoleColor?: string | null): string {
  if (customRoleColor) return "";
  return roleBadgeColor[role] || roleBadgeColor.viewer;
}

function roleBadgeStyle(customRoleColor?: string | null): React.CSSProperties {
  if (!customRoleColor) return {};
  return {
    backgroundColor: `${customRoleColor}20`,
    color: customRoleColor,
    borderColor: `${customRoleColor}40`,
  };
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

export function MemberTableRow({
  member,
  canManage,
  onRoleChange,
  onRemove,
  className,
}: MemberTableRowProps) {
  const activity = activityConfig[member.activityStatus] || activityConfig.offline;
  const badgeColor = roleBadgeClass(member.role, member.customRoleColor);
  const badgeStyle = roleBadgeStyle(member.customRoleColor);
  const avatarColor = getAvatarColor(member.name);

  return (
    <div
      className={cn(
        "flex items-center border-b border-border/50 px-5 py-4 transition-colors hover:bg-muted/20",
        className,
      )}
      role="row"
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="relative shrink-0">
          {member.avatarUrl ? (
            <img
              src={member.avatarUrl}
              alt={member.name}
              className="h-10 w-10 rounded-full object-cover"
            />
          ) : (
            <div
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold text-white",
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
        <div className="min-w-0">
          <p className="font-medium truncate">{member.name}</p>
          <p className="text-sm text-muted-foreground truncate">{member.email}</p>
        </div>
      </div>

      <div className="w-32 shrink-0 hidden sm:block">
        <Badge
          variant="outline"
          className={cn("text-[11px] font-semibold", badgeColor || "")}
          style={badgeStyle}
        >
          {member.customRoleName
            ? member.customRoleName.charAt(0).toUpperCase() + member.customRoleName.slice(1)
            : member.role.charAt(0).toUpperCase() + member.role.slice(1)}
        </Badge>
      </div>

      <div className="w-32 shrink-0 hidden md:flex items-center gap-1.5">
        <span className={cn("h-2 w-2 rounded-full", activity.dot)} />
        <span className="text-sm">{activity.label}</span>
      </div>

      <div className="w-10 shrink-0 flex justify-end">
        {canManage && member.role !== "owner" && (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label={`Actions for ${member.name}`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
