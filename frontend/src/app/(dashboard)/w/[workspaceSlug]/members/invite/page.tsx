"use client";

import { useParams, useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { workspaceSchema, type InviteMemberInput } from "@/lib/validations/workspace";
import { apiClient } from "@/lib/api-client";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { MainPane, Section, Field, NativeSelect, TextArea, TextInput, Notice } from "@/components/workbench";

const ROLES: [string, string, string][] = [
  ["viewer", "Viewer", "Reads data, models and predictions."],
  ["analyst", "Analyst", "Uploads and analyses data, runs and exports predictions."],
  ["modeler", "Modeler", "Everything an analyst does, plus training and deploying models."],
  ["admin", "Admin", "Everything except billing and deleting the workspace; manages members and roles."],
];

export default function InviteMemberPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const slug = params.workspaceSlug as string;
  const { canManageMembers } = usePermissions();

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<InviteMemberInput>({
    resolver: zodResolver(workspaceSchema.invite),
    defaultValues: { role: "viewer" },
  });
  const role = watch("role");

  async function onSubmit(data: InviteMemberInput) {
    try {
      await apiClient.post(`/workspaces/${slug}/invite`, { body: data });
      toast.success("Invitation sent!");
      queryClient.invalidateQueries({ queryKey: ["invitations", slug] });
      router.push(`/w/${slug}/members`);
    } catch (err: unknown) {
      toast.error(err instanceof Error && err.message ? err.message : "Failed to send invitation");
    }
  }

  return (
    <MainPane
      title="Invite a member"
      meta="They get an email link that is valid for seven days"
      back={{ href: `/w/${slug}/members`, label: "Team" }}
      actions={
        <Button size="sm" variant="primary" type="submit" form="invite-form" data-tour="invite-send" disabled={isSubmitting || !canManageMembers}>
          {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
          {isSubmitting ? "Sending…" : "Send invitation"}
        </Button>
      }
    >
      {!canManageMembers && <Notice tone="warning">Only admins and the owner can invite people.</Notice>}
      <form id="invite-form" onSubmit={handleSubmit(onSubmit)} className="grid max-w-xl gap-8">
        <Section title="Who">
          <Field tour="invite-email" label="Email" htmlFor="invite-email" hint={errors.email ? <span className="text-destructive">{errors.email.message}</span> : undefined}>
            <TextInput id="invite-email" type="email" placeholder="colleague@company.com" autoComplete="off" {...register("email")} />
          </Field>
        </Section>

        <Section title="Role" description="You can change it later from their page.">
          <Field tour="invite-role" label="Role" htmlFor="invite-role" hint={ROLES.find((r) => r[0] === role)?.[2]}>
            <NativeSelect id="invite-role" {...register("role")}>
              {ROLES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </Section>

        <Section title="Message" description="Optional. Shown in the invitation.">
          <Field tour="invite-message" label="Note" htmlFor="invite-message">
            <TextArea id="invite-message" rows={3} maxLength={500} placeholder="Why you are inviting them…" {...register("message")} />
          </Field>
        </Section>
      </form>
    </MainPane>
  );
}
