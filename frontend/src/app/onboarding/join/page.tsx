"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { apiClient } from "@/lib/api-client";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { useState } from "react";
import { toast } from "sonner";

export default function JoinWorkspacePage() {
  const router = useRouter();
  const [inviteCode, setInviteCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const setCurrentWorkspace = useWorkspaceStore((s) => s.setCurrentWorkspace);

  async function handleJoin() {
    if (!inviteCode.trim()) {
      toast.error("Please enter an invite code");
      return;
    }
    setIsLoading(true);
    try {
      const workspace = await apiClient.post<any>(`/workspaces/join-by-code`, {
        body: { code: inviteCode },
      });
      setCurrentWorkspace(workspace);
      toast.success("Joined workspace!");
      router.push(`/w/${workspace.slug}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to join workspace");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background to-muted p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Join Workspace</CardTitle>
          <CardDescription>
            Enter an invite link or code to join a workspace
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label className="text-sm font-medium">Invite Code</label>
            <Input
              placeholder="Paste invite code or link"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
            />
          </div>
          <Button
            className="w-full"
            onClick={handleJoin}
            disabled={isLoading}
          >
            {isLoading ? "Joining..." : "Join Workspace"}
          </Button>
          <div className="text-center text-sm text-muted-foreground">
            <Link href="/onboarding" className="text-primary hover:underline">
              Back to selection
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
