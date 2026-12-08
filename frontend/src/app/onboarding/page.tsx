"use client";

import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/workbench";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { Plus, Users, ArrowRight, LogIn, FolderOpen } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export default function OnboardingPage() {
  const router = useRouter();
  const { setCurrentWorkspace, setWorkspaces } = useWorkspaceStore();
  const [existingWorkspaces, setExistingWorkspaces] = useState<any[]>([]);
  const [slugInput, setSlugInput] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiClient
      .get<{ data: any[] }>("/workspaces")
      .then((res) => {
        if (res.data) {
          setExistingWorkspaces(res.data);
          setWorkspaces(res.data);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  function handleJoinExisting(slug: string) {
    const ws = existingWorkspaces.find((w) => w.slug === slug);
    if (ws) {
      setCurrentWorkspace(ws);
      router.push(`/w/${ws.slug}`);
    } else {
      router.push(`/w/${slug}`);
    }
  }

  function handleEnterSlug() {
    const slug = slugInput.trim().toLowerCase().replace(/[^a-z0-9-]/g, "-");
    if (!slug) return;
    handleJoinExisting(slug);
  }

  return (
    <AuthPanel
      title="Welcome to Graphifai"
      description="Get started by selecting an existing workspace or creating a new one."
    >
      <div className="space-y-6">
        {/* Existing workspaces */}
        {existingWorkspaces.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-subhead font-medium text-foreground">Your workspaces</p>
            <div className="-mx-2 divide-y divide-separator">
              {existingWorkspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => handleJoinExisting(ws.slug)}
                  className="group flex w-full items-center gap-3 rounded-[9px] px-2 py-2.5 text-left transition-colors hover:bg-fill"
                >
                  <FolderOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-callout font-medium text-foreground">{ws.name}</span>
                    <span className="block truncate text-subhead text-muted-foreground">/w/{ws.slug}</span>
                  </span>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Enter a workspace slug */}
        <Field label="Or enter a workspace slug" htmlFor="workspace-slug">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 select-none text-callout text-muted-foreground">
                /w/
              </span>
              <TextInput
                id="workspace-slug"
                type="text"
                value={slugInput}
                onChange={(e) => setSlugInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleEnterSlug()}
                placeholder="workspace-slug"
                className="pl-9"
              />
            </div>
            <Button onClick={handleEnterSlug} disabled={!slugInput.trim()} size="icon" aria-label="Open workspace">
              <LogIn className="h-4 w-4" />
            </Button>
          </div>
        </Field>

        {/* Create or join */}
        <div className="space-y-2 pt-6 hairline-t">
          <Button className="w-full" onClick={() => router.push("/onboarding/create")}>
            <Plus className="h-4 w-4" />
            Create workspace
          </Button>
          <Button variant="secondary" className="w-full" onClick={() => router.push("/onboarding/join")}>
            <Users className="h-4 w-4" />
            Join with an invite code
          </Button>
        </div>
      </div>
    </AuthPanel>
  );
}
