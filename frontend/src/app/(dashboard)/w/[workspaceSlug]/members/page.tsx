"use client";

import { useParams, useRouter } from "next/navigation";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Users,
  UserPlus,
  Download,
  Search,
  ChevronLeft,
  ChevronRight,
  Trash2,
} from "lucide-react";
import {
  PlanUtilizationCard,
} from "@/components/dashboard/PlanUtilizationCard";
import {
  MemberTableRow,
  MemberRowData,
} from "@/components/dashboard/MemberTableRow";
import {
  SecurityHardeningCard,
} from "@/components/dashboard/SecurityHardeningCard";
import {
  PendingInvitesCard,
  PendingInvite,
} from "@/components/dashboard/PendingInvitesCard";
import {
  MemberCard,
  MemberCardData,
  PendingInviteCard,
} from "@/components/dashboard/MemberCard";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "sonner";

const PAGE_SIZE = 5;

export default function MembersPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const slug = params.workspaceSlug as string;
  const { canManageMembers } = usePermissions();

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [page, setPage] = useState(1);

  const { data: members, isLoading } = useQuery({
    queryKey: ["members", slug],
    queryFn: () => apiClient.get<any[]>(`/workspaces/${slug}/members`),
  });

  const { data: invitations } = useQuery({
    queryKey: ["invitations", slug],
    queryFn: () =>
      apiClient.get<any[]>(`/workspaces/${slug}/invitations`),
  });

  const { data: workspace } = useQuery({
    queryKey: ["workspace", slug],
    queryFn: () => apiClient.get<any>(`/workspaces/${slug}`),
  });

  const { data: roles } = useQuery({
    queryKey: ["roles", slug],
    queryFn: () => apiClient.get<any[]>(`/workspaces/${slug}/roles`),
  });

  const updateRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      apiClient.patch(`/workspaces/${slug}/members/${userId}`, {
        body: { role },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["members", slug] });
      toast.success("Role updated");
    },
    onError: (err: any) => toast.error(err.message || "Failed to update role"),
  });

  const removeMember = useMutation({
    mutationFn: (userId: string) =>
      apiClient.delete(`/workspaces/${slug}/members/${userId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["members", slug] });
      toast.success("Member removed");
    },
    onError: (err: any) => toast.error(err.message || "Failed to remove member"),
  });

  const revokeInvite = useMutation({
    mutationFn: (inviteId: string) =>
      apiClient.delete(`/workspaces/${slug}/invitations/${inviteId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["invitations", slug] });
      toast.success("Invitation revoked");
    },
    onError: (err: any) => toast.error(err.message || "Failed to revoke"),
  });

  const resendInvite = useMutation({
    mutationFn: (inviteId: string) =>
      apiClient.post(`/workspaces/${slug}/invitations/${inviteId}/resend`),
    onSuccess: () => toast.success("Invitation resent"),
    onError: (err: any) => toast.error(err.message || "Failed to resend"),
  });

  const filteredMembers = useMemo(() => {
    if (!members) return [];
    return members.filter((m: any) => {
      const name = m.user?.display_name || m.user?.email || "";
      const email = m.user?.email || "";
      const role = m.role || "";
      const matchSearch =
        !search ||
        name.toLowerCase().includes(search.toLowerCase()) ||
        email.toLowerCase().includes(search.toLowerCase()) ||
        role.toLowerCase().includes(search.toLowerCase());
      const matchRole = roleFilter === "all" || role === roleFilter || m.custom_role_name === roleFilter;
      return matchSearch && matchRole;
    });
  }, [members, search, roleFilter]);

  const totalPages = Math.ceil(filteredMembers.length / PAGE_SIZE);
  const paginatedMembers = filteredMembers.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE
  );

  const memberCount = workspace?.member_count ?? members?.length ?? 0;
  const seatLimit = 20;

  const pendingInvites: PendingInvite[] = useMemo(() => {
    if (!invitations) return [];
    return invitations.map((inv: any) => ({
      id: inv.id,
      email: inv.email,
      role: inv.role,
      expiresAt: inv.expires_at,
      createdAt: inv.created_at,
    }));
  }, [invitations]);

  function getActivityStatus(member: any): "online" | "away" | "offline" {
    if (member.user?.last_login) {
      const lastLogin = new Date(member.user.last_login);
      const now = new Date();
      const diffMin = (now.getTime() - lastLogin.getTime()) / 60000;
      if (diffMin < 15) return "online";
      if (diffMin < 60) return "away";
    }
    return "offline";
  }

  function exportCSV() {
    if (!filteredMembers.length) return;
    const header = "Name,Email,Role,Joined At";
    const rows = filteredMembers.map((m: any) => {
      const name = m.user?.display_name || "";
      const email = m.user?.email || "";
      const role = m.role || "";
      const joined = m.joined_at || "";
      return `"${name}","${email}","${role}","${joined}"`;
    });
    const csv = [header, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}-members.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (isLoading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-48 rounded-lg bg-muted" />
        <div className="h-4 w-72 rounded-lg bg-muted" />
        <div className="h-96 rounded-xl border bg-card" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Team Members
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage access and collaborate with your team
          </p>
        </div>
        {canManageMembers && (
          <Button onClick={() => router.push(`/w/${slug}/members/invite`)}>
            <UserPlus className="mr-2 h-4 w-4" />
            Invite
          </Button>
        )}
      </div>

      {/* Stats */}
      <PlanUtilizationCard used={memberCount} total={seatLimit} />

      {/* Search & Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="flex items-center gap-2 flex-1 bg-muted/50 rounded-lg px-3 py-2">
              <Search className="h-4 w-4 text-muted-foreground shrink-0" />
              <input
                type="text"
                placeholder="Search members..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="bg-transparent text-sm w-full outline-none placeholder:text-muted-foreground"
                aria-label="Search members"
              />
            </div>
            <div className="flex items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => {
                  setRoleFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-lg border border-input bg-transparent px-3 text-sm outline-none"
                aria-label="Filter by role"
              >
                <option value="all">All Roles</option>
                <optgroup label="Built-in Roles">
                  <option value="owner">Owner</option>
                  <option value="admin">Admin</option>
                  <option value="modeler">Modeler</option>
                  <option value="analyst">Analyst</option>
                  <option value="viewer">Viewer</option>
                </optgroup>
                {roles && roles.length > 5 && (
                  <optgroup label="Custom Roles">
                    {roles.filter((r: any) => !r.isSystem).map((r: any) => (
                      <option key={r.id} value={r.name}>{r.name}</option>
                    ))}
                  </optgroup>
                )}
              </select>
              <Button variant="outline" size="sm" onClick={exportCSV}>
                <Download className="mr-2 h-4 w-4" />
                Export
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Members Table */}
      <Card>
        <CardContent className="p-0">
          <div className="hidden md:grid grid-cols-[1fr_8rem_8rem_2.5rem] px-6 py-3 border-b border-border/50 text-xs font-medium text-muted-foreground uppercase tracking-wider">
            <span>Member</span>
            <span>Role</span>
            <span>Status</span>
            <span></span>
          </div>

          {paginatedMembers.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-12 text-muted-foreground">
              <Users className="h-8 w-8" />
              <p className="text-sm">No members found</p>
            </div>
          )}

          <div className="hidden md:block">
            {paginatedMembers.map((member: any) => (
              <MemberTableRow
                key={member.id}
                member={{
                  id: member.id,
                  userId: member.user_id,
                  name:
                    member.user?.display_name ||
                    member.user?.email?.split("@")[0] ||
                    member.user_id.slice(0, 8),
                  email: member.user?.email || "",
                  avatarUrl: member.user?.avatar_url,
                  role: member.role,
                  customRoleName: member.custom_role_name,
                  customRoleColor: roles?.find((r: any) => r.id === member.custom_role_id)?.color || null,
                  activityStatus: getActivityStatus(member),
                  joinedAt: member.joined_at,
                }}
                canManage={canManageMembers}
                onRoleChange={(userId, role) =>
                  updateRole.mutate({ userId, role })
                }
                onRemove={(userId) => {
                  if (confirm("Remove this member from the workspace?"))
                    removeMember.mutate(userId);
                }}
              />
            ))}
          </div>

          <div className="md:hidden divide-y divide-border/50">
            {paginatedMembers.map((member: any) => (
              <div key={member.id} className="p-4">
                <MemberCard
                  member={{
                    id: member.id,
                    userId: member.user_id,
                    name:
                      member.user?.display_name ||
                      member.user?.email?.split("@")[0] ||
                      member.user_id.slice(0, 8),
                    email: member.user?.email || "",
                    avatarUrl: member.user?.avatar_url,
                    role: member.role,
                    customRoleName: member.custom_role_name,
                    customRoleColor: roles?.find((r: any) => r.id === member.custom_role_id)?.color || null,
                    activityStatus: getActivityStatus(member),
                  }}
                />
              </div>
            ))}
          </div>

          {/* Pagination */}
          {filteredMembers.length > 0 && (
            <div className="flex items-center justify-between px-6 py-3 border-t border-border/50">
              <p className="text-xs text-muted-foreground">
                Showing{" "}
                <span className="font-medium text-foreground">
                  {(page - 1) * PAGE_SIZE + 1}-
                  {Math.min(page * PAGE_SIZE, filteredMembers.length)}
                </span>{" "}
                of{" "}
                <span className="font-medium text-foreground">
                  {filteredMembers.length}
                </span>
              </p>
              {totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                    (p) => (
                      <Button
                        key={p}
                        variant={p === page ? "default" : "ghost"}
                        size="icon-sm"
                        className="text-xs"
                        onClick={() => setPage(p)}
                        aria-label={`Page ${p}`}
                        aria-current={p === page ? "page" : undefined}
                      >
                        {p}
                      </Button>
                    )
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    aria-label="Next page"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bottom Grid */}
      <div className="members-bottom-grid">
        <SecurityHardeningCard />
        <PendingInvitesCard
          invites={pendingInvites}
          onRevoke={(id) => revokeInvite.mutate(id)}
          onResend={(id) => resendInvite.mutate(id)}
          onViewAll={() => {}}
        />
      </div>
    </div>
  );
}
