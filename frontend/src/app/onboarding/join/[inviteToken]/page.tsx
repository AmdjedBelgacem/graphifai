"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
      <div className="flex min-h-screen items-center justify-center">
        <Card>
          <CardContent className="p-8">
            <p>Accepting invitation...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center">
      <Card>
        <CardHeader>
          <CardTitle>Welcome!</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p>You have joined <strong>{workspaceName}</strong></p>
          <Button onClick={() => router.push("/onboarding")} className="w-full">
            Go to Workspaces
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
