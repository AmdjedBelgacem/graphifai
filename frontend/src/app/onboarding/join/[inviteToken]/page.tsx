"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/workbench";
import { AuthPanel, Spinner } from "@/components/auth/AuthPanel";
import { toast } from "sonner";

export default function AcceptInvitePage() {
  const params = useParams();
  const router = useRouter();
  const token = params.inviteToken as string;
  const [isLoading, setIsLoading] = useState(true);
  const [workspaceName, setWorkspaceName] = useState("");
  const setCurrentWorkspace = useWorkspaceStore((s) => s.setCurrentWorkspace);

  useEffect(() => {
    async function accept() {
      try {
        const res = await apiClient.post<any>(`/workspaces/accept-invite/${token}`);
        setCurrentWorkspace(res.workspace);
        setWorkspaceName(res.workspace.name);
        toast.success("Welcome to the workspace!");
      } catch (err: any) {
        toast.error("Invalid or expired invitation");
      } finally {
        setIsLoading(false);
      }
    }
    accept();
  }, [token, setCurrentWorkspace]);

  if (isLoading) {
    return (
      <AuthPanel title="Accepting invitation…">
        <div className="flex items-center justify-center gap-2 text-callout text-muted-foreground">
          <Spinner />
          This only takes a moment.
        </div>
      </AuthPanel>
    );
  }

  return (
    <AuthPanel title="Welcome!">
      <div className="space-y-4">
        {workspaceName ? (
          <Notice tone="success" title="Invitation accepted">
            You have joined <span className="font-medium text-foreground">{workspaceName}</span>
          </Notice>
        ) : (
          <Notice tone="destructive" title="Invitation not accepted">
            Invalid or expired invitation
          </Notice>
        )}
        <Button onClick={() => router.push("/onboarding")} className="w-full">
          Go to Workspaces
        </Button>
      </div>
    </AuthPanel>
  );
}
