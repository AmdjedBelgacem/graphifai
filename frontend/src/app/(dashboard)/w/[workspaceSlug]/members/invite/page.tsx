"use client";

import { useParams, useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { workspaceSchema, type InviteMemberInput } from "@/lib/validations/workspace";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import { ChevronRight, UserPlus } from "lucide-react";

export default function InviteMemberPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<InviteMemberInput>({
    resolver: zodResolver(workspaceSchema.invite),
    defaultValues: { role: "viewer" },
  });

  async function onSubmit(data: InviteMemberInput) {
    try {
      await apiClient.post(`/workspaces/${slug}/invite`, { body: data });
      toast.success("Invitation sent!");
      router.push(`/w/${slug}/members`);
    } catch (err: any) {
      toast.error(err.message || "Failed to send invitation");
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <button
          onClick={() => router.push(`/w/${slug}/members`)}
          className="hover:text-foreground transition-smooth"
        >
          Members
        </button>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="text-foreground font-medium">Invite</span>
      </nav>

      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Invite Member
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Send an invitation to join this workspace
        </p>
      </div>

      {/* Form */}
      <Card>
        <CardContent className="p-6">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">Email</label>
              <Input type="email" placeholder="colleague@company.com" {...register("email")} />
              {errors.email && (
                <p className="text-xs text-destructive">{errors.email.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">Role</label>
              <select
                className="flex h-10 w-full rounded-xl border bg-background px-3 py-2 text-sm transition-smooth focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
                {...register("role")}
              >
                <option value="viewer">Viewer</option>
                <option value="analyst">Analyst</option>
                <option value="modeler">Modeler</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">Message (optional)</label>
              <textarea
                className="flex min-h-[80px] w-full rounded-xl border bg-background px-3 py-2 text-sm transition-smooth focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
                {...register("message")}
              />
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              <UserPlus className="mr-2 h-4 w-4" />
              {isSubmitting ? "Sending..." : "Send Invitation"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
