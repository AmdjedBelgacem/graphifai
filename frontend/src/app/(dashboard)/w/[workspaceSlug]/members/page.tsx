"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Mail, UserPlus } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MainPane, Section, Group, Metric, MetricStrip, Table, Th, Td, InlineBar, EmptyState, Tag } from "@/components/workbench";
import {
  BUILT_IN_ROLES,
  activityStatus,
  capitalize,
  inviteExpiry,
  inviteTimeAgo,
  useInvitations,
  useMembers,
  useTeamMutations,
} from "@/components/dashboard/MemberCard";

/** The section's index: the team at a glance (seats, roles, pending invitations). */
export default function MembersPage() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const { canManageMembers } = usePermissions();

  const { data: members, isLoading } = useMembers(slug);
  const { data: invitations } = useInvitations(slug);
  const { data: workspace } = useQuery({
    queryKey: ["workspace", slug],
    queryFn: () => apiClient.get<{ member_count?: number }>(`/workspaces/${slug}`),
  });
  const { revokeInvite, resendInvite } = useTeamMutations(slug);

  const all = useMemo(() => (Array.isArray(members) ? members : []), [members]);
  const invites = useMemo(() => (Array.isArray(invitations) ? invitations : []), [invitations]);
  const memberCount = workspace?.member_count ?? all.length;
  const online = all.filter((m) => activityStatus(m) === "online").length;

  // Members per role: built-in roles in rank order, then custom roles.
  const byRole = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of all) {
      const key = m.custom_role_name && !BUILT_IN_ROLES.includes(m.custom_role_name as (typeof BUILT_IN_ROLES)[number]) ? m.custom_role_name : m.role;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const builtIn = BUILT_IN_ROLES.filter((r) => counts.has(r)).map((r) => ({ role: r, count: counts.get(r)!, custom: false }));
    const custom = [...counts.entries()]
      .filter(([r]) => !BUILT_IN_ROLES.includes(r as (typeof BUILT_IN_ROLES)[number]))
      .map(([role, count]) => ({ role, count, custom: true }));
    return [...builtIn, ...custom];
  }, [all]);

  function exportCSV() {
    if (!all.length) return;
    const header = "Name,Email,Role,Joined At";
    const rows = all.map((m) => {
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

  return (
    <MainPane
      title="Team"
      meta={`${memberCount} ${memberCount === 1 ? "member" : "members"} · roles decide who can train, deploy and manage the team`}
      back={{ href: `/w/${slug}/members`, label: "Team" }}
      actions={
        <>
          <Button size="sm" variant="secondary" onClick={exportCSV} disabled={!all.length} data-tour="members-export">
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          {canManageMembers && (
            <Button size="sm" variant="primary" asChild data-tour="members-invite-button">
              <Link href={`/w/${slug}/members/invite`}>
                <UserPlus className="h-3.5 w-3.5" />
                Invite
              </Link>
            </Button>
          )}
        </>
      }
    >
      {isLoading ? (
        <>
          <Skeleton className="h-[86px] rounded-[12px]" />
          <Skeleton className="h-48 rounded-[12px]" />
        </>
      ) : (
        <>
          <MetricStrip tour="members-metrics">
            <Metric label="Seats used" value={memberCount.toLocaleString()} />
            <Metric label="Online now" value={online.toLocaleString()} tone={online > 0 ? "success" : undefined} />
            <Metric label="Roles in use" value={byRole.length.toLocaleString()} />
            <Metric label="Pending invites" value={invites.length.toLocaleString()} tone={invites.length > 0 ? "warning" : undefined} />
          </MetricStrip>

          <Section tour="members-roles" title="Roles" description="Owner > admin > modeler > analyst > viewer. Custom roles are edited in Settings.">
            <Group>
              {byRole.length === 0 ? (
                <p className="px-4 py-8 text-center text-callout text-muted-foreground">No members yet.</p>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Role</Th>
                      <Th className="hidden w-1/2 @xl:table-cell">Share</Th>
                      <Th align="right">Members</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {byRole.map((r) => (
                      <tr key={r.role}>
                        <Td>
                          <span className="flex items-center gap-2">
                            {capitalize(r.role)}
                            {r.custom && <Tag>Custom</Tag>}
                          </span>
                        </Td>
                        <Td className="hidden @xl:table-cell">
                          <InlineBar value={all.length ? r.count / all.length : 0} />
                        </Td>
                        <Td align="right">{r.count}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Group>
          </Section>

          <Section tour="members-pending" title="Pending invitations" description="Invitations expire after seven days.">
            <Group rows>
              {invites.length === 0 ? (
                <EmptyState
                  icon={Mail}
                  title="No pending invitations"
                  className="py-10"
                  action={
                    canManageMembers && (
                      <Button size="sm" variant="secondary" asChild>
                        <Link href={`/w/${slug}/members/invite`}>Invite someone</Link>
                      </Button>
                    )
                  }
                />
              ) : (
                invites.map((inv) => {
                  const expiry = inviteExpiry(inv.expires_at);
                  return (
                    <div key={inv.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                      <Mail className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <Link href={`/w/${slug}/members/invites/${inv.id}`} className="min-w-0 flex-1 basis-48">
                        <span className="block truncate text-callout text-foreground hover:underline">{inv.email}</span>
                        <span className="block text-subhead text-muted-foreground">
                          {capitalize(inv.role)} · {expiry || inviteTimeAgo(inv.created_at)}
                        </span>
                      </Link>
                      {expiry === "Expired" && <Tag tone="warning">Expired</Tag>}
                      {canManageMembers && (
                        <span className="flex shrink-0 items-center gap-1" data-tour="members-invite-actions">
                          <Button size="sm" variant="ghost" onClick={() => resendInvite.mutate(inv.id)} disabled={resendInvite.isPending}>
                            Resend
                          </Button>
                          <Button size="sm" variant="destructive" onClick={() => revokeInvite.mutate(inv.id)} disabled={revokeInvite.isPending}>
                            Revoke
                          </Button>
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </Group>
          </Section>
        </>
      )}
    </MainPane>
  );
}
