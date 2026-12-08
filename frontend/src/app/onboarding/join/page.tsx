"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/workbench";
import { AuthPanel, linkCls } from "@/components/auth/AuthPanel";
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
    <AuthPanel
      title="Join workspace"
      description="Enter an invite link or code to join a workspace"
      footer={
        <Link href="/onboarding" className={linkCls}>
          Back to selection
        </Link>
      }
    >
      <div className="space-y-4">
        <Field label="Invite code" htmlFor="invite-code">
          <TextInput
            id="invite-code"
            placeholder="Paste invite code or link"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
          />
        </Field>
        <Button className="w-full" onClick={handleJoin} disabled={isLoading}>
          {isLoading ? "Joining..." : "Join workspace"}
        </Button>
      </div>
    </AuthPanel>
  );
}
