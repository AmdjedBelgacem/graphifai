"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { workspaceSchema, type CreateWorkspaceInput } from "@/lib/validations/workspace";
import { apiClient } from "@/lib/api-client";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { Button } from "@/components/ui/button";
import { Field, TextArea, TextInput } from "@/components/workbench";
import { AuthPanel, FieldError, linkCls } from "@/components/auth/AuthPanel";
import { toast } from "sonner";

export default function CreateWorkspacePage() {
  const router = useRouter();
  const setCurrentWorkspace = useWorkspaceStore((s) => s.setCurrentWorkspace);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateWorkspaceInput>({
    resolver: zodResolver(workspaceSchema.create),
    defaultValues: { type: "private" },
  });

  async function onSubmit(data: CreateWorkspaceInput) {
    try {
      const workspace = await apiClient.post<any>("/workspaces", {
        body: {
          name: data.name,
          slug: data.slug,
          workspace_type: data.type,
          description: data.description,
        },
      });
      setCurrentWorkspace(workspace);
      toast.success("Workspace created!");
      router.push(`/w/${workspace.slug}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to create workspace");
    }
  }

  return (
    <AuthPanel
      title="Create workspace"
      description="Set up your collaborative data science environment"
      footer={
        <Link href="/onboarding" className={linkCls}>
          Back to selection
        </Link>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Field label="Workspace name" htmlFor="ws-name">
          <TextInput id="ws-name" placeholder="My ML Project" {...register("name")} />
          <FieldError>{errors.name?.message}</FieldError>
        </Field>
        <Field label="Workspace URL" htmlFor="ws-slug" hint="graphifai.com/w/ followed by this">
          <TextInput id="ws-slug" placeholder="my-ml-project" {...register("slug")} />
          <FieldError>{errors.slug?.message}</FieldError>
        </Field>
        <Field label="Description" htmlFor="ws-description">
          <TextArea
            id="ws-description"
            rows={3}
            placeholder="What's this workspace about?"
            {...register("description")}
          />
        </Field>
        <fieldset className="space-y-1.5">
          <legend className="text-subhead font-medium text-foreground">Visibility</legend>
          <div className="flex gap-5 pt-1">
            <label className="flex items-center gap-2 text-callout text-foreground">
              <input type="radio" value="private" {...register("type")} className="h-4 w-4 accent-primary" />
              Private
            </label>
            <label className="flex items-center gap-2 text-callout text-foreground">
              <input type="radio" value="public" {...register("type")} className="h-4 w-4 accent-primary" />
              Public
            </label>
          </div>
        </fieldset>
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? "Creating..." : "Create workspace"}
        </Button>
      </form>
    </AuthPanel>
  );
}
