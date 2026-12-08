"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Mail, Plus, Users } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { Skeleton } from "@/components/ui/skeleton";
import { SplitView, ListPane, ListRow, ListHeading, RowDot, EmptyState, NativeSelect } from "@/components/workbench";
import {
  ACTIVITY,
  MemberAvatar,
  activityStatus,
  capitalize,
  inviteExpiry,
  inviteTimeAgo,
  memberName,
  roleLabel,
  useInvitations,
  useMembers,
  useWorkspaceRoles,
} from "@/components/dashboard/MemberCard";

export default function MembersLayout({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const { canManageMembers } = usePermissions();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");

  const { data: members, isLoading } = useMembers(slug);
  const { data: invitations } = useInvitations(slug);
  const { data: roles } = useWorkspaceRoles(slug);

  const all = useMemo(() => (Array.isArray(members) ? members : []), [members]);
  const invites = useMemo(() => (Array.isArray(invitations) ? invitations : []), [invitations]);
  const customRoles = useMemo(() => (Array.isArray(roles) ? roles.filter((r) => !r.isSystem) : []), [roles]);

  const filtered = useMemo(
    () =>
      all.filter((m) => {
        const name = m.user?.display_name || m.user?.email || "";
        const email = m.user?.email || "";
        const role = m.role || "";
        const q = search.toLowerCase();
        const matchSearch = !search || name.toLowerCase().includes(q) || email.toLowerCase().includes(q) || role.toLowerCase().includes(q);
        const matchRole = roleFilter === "all" || role === roleFilter || m.custom_role_name === roleFilter;
        return matchSearch && matchRole;
      }),
    [all, search, roleFilter]
  );

  const base = `/w/${slug}/members`;

  const list = (
    <ListPane
      title="Team"
      count={all.length || undefined}
      search={all.length > 0 ? { value: search, onChange: setSearch, placeholder: "Search members" } : undefined}
      filter={
        all.length > 1 ? (
          <NativeSelect data-tour="members-role-filter" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Filter by role" className="h-8 lg:h-7">
            <option value="all">All roles</option>
            <optgroup label="Built-in roles">
              <option value="owner">Owner</option>
              <option value="admin">Admin</option>
              <option value="modeler">Modeler</option>
              <option value="analyst">Analyst</option>
              <option value="viewer">Viewer</option>
            </optgroup>
            {customRoles.length > 0 && (
              <optgroup label="Custom roles">
                {customRoles.map((r) => (
                  <option key={r.id} value={r.name}>
                    {r.name}
                  </option>
                ))}
              </optgroup>
            )}
          </NativeSelect>
        ) : undefined
      }
      actions={
        canManageMembers && (
          <Link
            href={`${base}/invite`}
            data-tour="members-invite"
            className="flex h-8 w-8 items-center justify-center rounded-full text-primary transition-colors hover:bg-primary/10 lg:h-7 lg:w-7"
            aria-label="Invite a member"
            title="Invite a member"
          >
            <Plus className="h-[18px] w-[18px]" />
          </Link>
        )
      }
    >
      {/* The summary is the section's index page on desktop; phones (list first) reach it at /summary. */}
      <div className="hidden lg:block">
        <ListRow tour="members-summary-row" href={base} exact leading={<Users className="h-4 w-4" />} title="Team summary" subtitle="Seats, roles and invitations" />
      </div>
      <div className="lg:hidden">
        <ListRow tour="members-summary-row" href={`${base}/summary`} leading={<Users className="h-4 w-4" />} title="Team summary" subtitle="Seats, roles and invitations" />
      </div>
      <ListHeading>Members</ListHeading>
      {isLoading ? (
        <div className="space-y-1 px-1 pt-1">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 rounded-[8px]" />
          ))}
        </div>
      ) : all.length === 0 ? (
        <EmptyState icon={Users} title="No members" />
      ) : (
        <div className="space-y-px">
          {filtered.map((m) => {
            const name = memberName(m);
            const act = ACTIVITY[activityStatus(m)];
            return (
              <ListRow
                key={m.id}
                tour="members-row"
                href={`${base}/${m.user_id}`}
                leading={<MemberAvatar name={name} url={m.user?.avatar_url} />}
                title={name}
                subtitle={
                  <span className="flex items-center gap-1.5">
                    <RowDot tone={act.tone} />
                    {roleLabel(m)} · {act.label}
                  </span>
                }
              />
            );
          })}
          {filtered.length === 0 && <p className="px-3 py-8 text-center text-callout text-muted-foreground">No members match.</p>}
        </div>
      )}

      {invites.length > 0 && (
        <>
          <ListHeading>Pending invites</ListHeading>
          <div className="space-y-px">
            {invites.map((inv) => (
              <ListRow
                key={inv.id}
                tour="members-invite-row"
                href={`${base}/invites/${inv.id}`}
                leading={<Mail className="h-4 w-4" />}
                title={inv.email}
                subtitle={`${capitalize(inv.role)} · ${inviteExpiry(inv.expires_at) || inviteTimeAgo(inv.created_at)}`}
              />
            ))}
          </div>
        </>
      )}
    </ListPane>
  );

  return <SplitView list={list}>{children}</SplitView>;
}
