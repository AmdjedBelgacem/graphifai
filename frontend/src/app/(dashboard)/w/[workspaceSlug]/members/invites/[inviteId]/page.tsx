"use client";

import { useParams, useRouter } from "next/navigation";
import { Loader2, Mail, RotateCw, Trash2 } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MainPane, Section, Group, Notice, EmptyState, Tag } from "@/components/workbench";
import { capitalize, inviteExpiry, inviteTimeAgo, useInvitations, useTeamMutations } from "@/components/dashboard/MemberCard";

function formatDate(d?: string | null) {
  if (!d) return "—";
  const p = new Date(d);
  return isNaN(p.getTime()) ? "—" : p.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** One pending invitation: who, which role, when it expires; resend or revoke. */
export default function InviteDetailPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const inviteId = params.inviteId as string;
  const { canManageMembers } = usePermissions();
  const { data: invitations, isLoading } = useInvitations(slug);
  const { revokeInvite, resendInvite } = useTeamMutations(slug);
  const invite = Array.isArray(invitations) ? invitations.find((i) => i.id === inviteId) : undefined;
  const back = { href: `/w/${slug}/members`, label: "Team" };

  if (isLoading) {
    return (
      <MainPane title={<Skeleton className="h-7 w-56" />} back={back}>
        <Skeleton className="h-32 rounded-[12px]" />
      </MainPane>
    );
  }

  if (!invite) {
    return (
      <MainPane title="Invitation not found" back={back}>
        <EmptyState icon={Mail} title="No pending invitation here" description="It may have been accepted or revoked." />
      </MainPane>
    );
  }

  const expiry = inviteExpiry(invite.expires_at);

  return (
    <MainPane
      title={invite.email}
      meta={
        <>
          <span>Invited as {capitalize(invite.role)}</span>
          <span>{inviteTimeAgo(invite.created_at)}</span>
        </>
      }
      back={back}
      actions={
        canManageMembers && (
          <>
            <Button size="sm" variant="secondary" onClick={() => resendInvite.mutate(invite.id)} disabled={resendInvite.isPending}>
              {resendInvite.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCw className="h-3.5 w-3.5" />}
              Resend
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={revokeInvite.isPending}
              onClick={() => revokeInvite.mutate(invite.id, { onSuccess: () => router.push(`/w/${slug}/members`) })}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Revoke
            </Button>
          </>
        )
      }
    >
      {expiry === "Expired" && (
        <Notice tone="warning" title="This invitation has expired">
          Resend it to give them another seven days.
        </Notice>
      )}
      <Section title="Invitation" tour="invite-detail">
        <Group rows>
          <div className="flex items-center justify-between gap-4 px-4 py-2.5 text-callout">
            <span className="text-muted-foreground">Status</span>
            <Tag tone={expiry === "Expired" ? "warning" : "primary"}>{expiry === "Expired" ? "Expired" : "Pending"}</Tag>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-2.5 text-callout">
            <span className="text-muted-foreground">Role</span>
            <span className="text-foreground">{capitalize(invite.role)}</span>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-2.5 text-callout">
            <span className="text-muted-foreground">Sent</span>
            <span className="tabular-nums text-foreground">{formatDate(invite.created_at)}</span>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-2.5 text-callout">
            <span className="text-muted-foreground">Expires</span>
            <span className="tabular-nums text-foreground">{formatDate(invite.expires_at)}</span>
          </div>
        </Group>
      </Section>
    </MainPane>
  );
}
