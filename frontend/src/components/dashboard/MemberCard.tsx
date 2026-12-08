"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";

/*
 * Team building blocks shared by the members list pane, the team summary,
 * the member detail and the invite detail: the queries and mutations the
 * members page always used (same keys, same endpoints, same toasts), plus
 * the avatar and a few formatting helpers.
 */

export interface MemberUser {
  id?: string;
  email?: string;
  username?: string;
  display_name?: string | null;
  avatar_url?: string | null;
  last_login?: string | null;
}

export interface Member {
  id: string;
  user_id: string;
  role: string;
  custom_role_id?: string | null;
  custom_role_name?: string | null;
  joined_at?: string;
  user?: MemberUser | null;
}

export interface Invitation {
  id: string;
  email: string;
  role: string;
  expires_at?: string;
  is_expired?: boolean;
  created_at: string;
}

export interface WorkspaceRole {
  id: string;
  name: string;
  color?: string | null;
  isSystem?: boolean;
}

export const BUILT_IN_ROLES = ["owner", "admin", "modeler", "analyst", "viewer"] as const;

export function capitalize(s: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export function memberName(m: Member): string {
  return m.user?.display_name || m.user?.email?.split("@")[0] || m.user_id.slice(0, 8);
}

export function roleLabel(m: Member): string {
  return m.custom_role_name ? capitalize(m.custom_role_name) : capitalize(m.role);
}

export function activityStatus(member: Member): "online" | "away" | "offline" {
  if (member.user?.last_login) {
    const lastLogin = new Date(member.user.last_login);
    const now = new Date();
    const diffMin = (now.getTime() - lastLogin.getTime()) / 60000;
    if (diffMin < 15) return "online";
    if (diffMin < 60) return "away";
  }
  return "offline";
}

export const ACTIVITY = {
  online: { tone: "success" as const, label: "Online" },
  away: { tone: "warning" as const, label: "Away" },
  offline: { tone: "muted" as const, label: "Offline" },
};

export function inviteTimeAgo(dateStr: string): string {
  try {
    const diffHrs = Math.floor((Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60));
    if (diffHrs < 1) return "Sent just now";
    if (diffHrs < 24) return `Sent ${diffHrs} h ago`;
    return `Sent ${Math.floor(diffHrs / 24)} d ago`;
  } catch {
    return "";
  }
}

export function inviteExpiry(expiresAt?: string): string {
  if (!expiresAt) return "";
  try {
    const diffDays = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0) return "Expired";
    if (diffDays === 1) return "Expires tomorrow";
    return `Expires in ${diffDays} days`;
  } catch {
    return "";
  }
}

function initials(name: string): string {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

const avatarColors = [
  "bg-[var(--viz-cat-1)]",
  "bg-[var(--viz-cat-2)]",
  "bg-[var(--viz-cat-3)]",
  "bg-[var(--viz-cat-4)]",
  "bg-[var(--viz-cat-5)]",
  "bg-[var(--viz-cat-6)]",
];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return avatarColors[Math.abs(hash) % avatarColors.length];
}

/** Photo or initials on a categorical colour. */
export function MemberAvatar({ name, url, size = 28, className }: { name: string; url?: string | null; size?: number; className?: string }) {
  const style = { width: size, height: size };
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" style={style} className={cn("shrink-0 rounded-full object-cover", className)} />;
  }
  return (
    <span
      style={{ ...style, fontSize: Math.max(11, Math.round(size * 0.38)) }}
      className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold text-primary-foreground", avatarColor(name), className)}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

/* ------------------------------------------------------------------ queries */

export function useMembers(slug: string) {
  return useQuery({
    queryKey: ["members", slug],
    queryFn: () => apiClient.get<Member[]>(`/workspaces/${slug}/members`),
  });
}

export function useInvitations(slug: string) {
  return useQuery({
    queryKey: ["invitations", slug],
    queryFn: () => apiClient.get<Invitation[]>(`/workspaces/${slug}/invitations`),
  });
}

export function useWorkspaceRoles(slug: string) {
  return useQuery({
    queryKey: ["roles", slug],
    queryFn: () => apiClient.get<WorkspaceRole[]>(`/workspaces/${slug}/roles`),
  });
}

/* ---------------------------------------------------------------- mutations */

export function useTeamMutations(slug: string) {
  const queryClient = useQueryClient();

  const updateRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      apiClient.patch(`/workspaces/${slug}/members/${userId}`, {
        body: { role },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["members", slug] });
      toast.success("Role updated");
    },
    onError: (err: Error) => toast.error(err.message || "Failed to update role"),
  });

  const removeMember = useMutation({
    mutationFn: (userId: string) => apiClient.delete(`/workspaces/${slug}/members/${userId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["members", slug] });
      toast.success("Member removed");
    },
    onError: (err: Error) => toast.error(err.message || "Failed to remove member"),
  });

  const revokeInvite = useMutation({
    mutationFn: (inviteId: string) => apiClient.delete(`/workspaces/${slug}/invitations/${inviteId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["invitations", slug] });
      toast.success("Invitation revoked");
    },
    onError: (err: Error) => toast.error(err.message || "Failed to revoke"),
  });

  const resendInvite = useMutation({
    mutationFn: (inviteId: string) => apiClient.post(`/workspaces/${slug}/invitations/${inviteId}/resend`),
    onSuccess: () => toast.success("Invitation resent"),
    onError: (err: Error) => toast.error(err.message || "Failed to resend"),
  });

  return { updateRole, removeMember, revokeInvite, resendInvite };
}
