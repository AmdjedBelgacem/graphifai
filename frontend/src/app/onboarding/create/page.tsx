"use client";

import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { workspaceSchema, type CreateWorkspaceInput } from "@/lib/validations/workspace";
import { apiClient } from "@/lib/api-client";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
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
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background to-muted p-4">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>Create Workspace</CardTitle>
          <CardDescription>
            Set up your collaborative data science environment
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Workspace Name</label>
              <Input placeholder="My ML Project" {...register("name")} />
              {errors.name && (
                <p className="text-xs text-destructive">{errors.name.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Workspace URL</label>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">graphifai.com/w/</span>
                <Input placeholder="my-ml-project" {...register("slug")} />
              </div>
              {errors.slug && (
                <p className="text-xs text-destructive">{errors.slug.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Description</label>
              <Textarea
                placeholder="What's this workspace about?"
                {...register("description")}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Visibility</label>
              <div className="flex gap-4">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    value="private"
                    {...register("type")}
                    className="h-4 w-4"
                  />
                  <span className="text-sm">Private</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    value="public"
                    {...register("type")}
                    className="h-4 w-4"
                  />
                  <span className="text-sm">Public</span>
                </label>
              </div>
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Creating..." : "Create Workspace"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
