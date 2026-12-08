"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Loader2, Trash2, UserX } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MainPane, Section, Group, Field, NativeSelect, Notice, EmptyState, RowDot, Tag } from "@/components/workbench";
import {
  ACTIVITY,
  MemberAvatar,
  activityStatus,
  memberName,
  roleLabel,
  useMembers,
  useTeamMutations,
} from "@/components/dashboard/MemberCard";

const ROLE_HELP: Record<string, string> = {
  admin: "Everything except billing and deleting the workspace; manages members and roles.",
  modeler: "Uploads data, trains, deploys and runs predictions.",
  analyst: "Uploads and analyses data, runs and exports predictions.",
  viewer: "Reads data, models and predictions.",
};

function formatDate(d?: string | null) {
  if (!d) return "—";
  const p = new Date(d);
  return isNaN(p.getTime()) ? "—" : p.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function MemberDetailPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const userId = params.userId as string;
  const { canManageMembers } = usePermissions();

  const { data: members, isLoading } = useMembers(slug);
  const { updateRole, removeMember } = useTeamMutations(slug);
  const member = Array.isArray(members) ? members.find((m) => m.user_id === userId) : undefined;

  const [role, setRole] = useState(member?.role ?? "viewer");
  useEffect(() => {
    if (member?.role) setRole(member.role);
  }, [member?.role]);

  const back = { href: `/w/${slug}/members`, label: "Team" };

  if (isLoading) {
    return (
      <MainPane title={<Skeleton className="h-7 w-48" />} back={back}>
        <Skeleton className="h-40 rounded-[12px]" />
      </MainPane>
    );
  }

  if (!member) {
    return (
      <MainPane title="Member not found" back={back}>
        <EmptyState icon={UserX} title="This person is not in the workspace" description="They may have been removed, or the link is out of date." />
      </MainPane>
    );
  }

  const name = memberName(member);
  const act = ACTIVITY[activityStatus(member)];
  const isOwner = member.role === "owner";
  const canEdit = canManageMembers && !isOwner;

  return (
    <MainPane
      title={
        <span className="flex items-center gap-3">
          <MemberAvatar name={name} url={member.user?.avatar_url} size={36} />
          <span className="min-w-0 truncate">{name}</span>
        </span>
      }
      meta={
        <>
          {member.user?.email && <span>{member.user.email}</span>}
          <span className="inline-flex items-center gap-1.5">
            <RowDot tone={act.tone} />
            {act.label}
          </span>
        </>
      }
      back={back}
    >
      <Section title="Details" tour="member-details">
        <Group rows>
          <div className="flex items-center justify-between gap-4 px-4 py-2.5 text-callout">
            <span className="text-muted-foreground">Role</span>
            <span className="flex items-center gap-2 text-foreground">
              {roleLabel(member)}
              {member.custom_role_name && member.custom_role_name !== member.role && <Tag>Custom</Tag>}
            </span>
          </div>
          {member.user?.username && (
            <div className="flex items-center justify-between gap-4 px-4 py-2.5 text-callout">
              <span className="text-muted-foreground">Username</span>
              <span className="truncate text-foreground">@{member.user.username}</span>
            </div>
          )}
          <div className="flex items-center justify-between gap-4 px-4 py-2.5 text-callout">
            <span className="text-muted-foreground">Joined</span>
            <span className="tabular-nums text-foreground">{formatDate(member.joined_at)}</span>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-2.5 text-callout">
            <span className="text-muted-foreground">Last sign-in</span>
            <span className="tabular-nums text-foreground">{formatDate(member.user?.last_login)}</span>
          </div>
        </Group>
      </Section>

      <Section tour="member-role" title="Role" description="What this person can do in the workspace.">
        {isOwner ? (
          <Notice tone="info">The owner&rsquo;s role can&rsquo;t be changed here.</Notice>
        ) : !canManageMembers ? (
          <Notice tone="info">Only admins and the owner can change roles.</Notice>
        ) : (
          <div className="flex max-w-lg flex-wrap items-end gap-3">
            <Field label="Built-in role" htmlFor="member-role" hint={ROLE_HELP[role]} className="min-w-48 flex-1">
              <NativeSelect id="member-role" value={role} onChange={(e) => setRole(e.target.value)} disabled={!canEdit}>
                <option value="admin">Admin</option>
                <option value="modeler">Modeler</option>
                <option value="analyst">Analyst</option>
                <option value="viewer">Viewer</option>
              </NativeSelect>
            </Field>
            <Button
              size="sm"
              variant="primary"
              disabled={!canEdit || role === member.role || updateRole.isPending}
              onClick={() => updateRole.mutate({ userId: member.user_id, role })}
            >
              {updateRole.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save role
            </Button>
          </div>
        )}
      </Section>

      {canEdit && (
        <Section tour="member-remove" title="Remove from workspace" description="They lose access at once. Their datasets and models stay.">
          <div>
            <Button
              size="sm"
              variant="destructive"
              disabled={removeMember.isPending}
              onClick={() => {
                if (confirm("Remove this member from the workspace?"))
                  removeMember.mutate(member.user_id, { onSuccess: () => router.push(`/w/${slug}/members`) });
              }}
            >
              {removeMember.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              Remove {name}
            </Button>
          </div>
        </Section>
      )}
    </MainPane>
  );
}
