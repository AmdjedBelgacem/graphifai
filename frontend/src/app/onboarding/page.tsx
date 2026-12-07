"use client";

import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Plus, Users, ArrowRight, LogIn, FolderOpen } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { toast } from "sonner";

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
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="mx-auto max-w-3xl space-y-8 text-center">
        {/* Logo */}
        <div className="flex flex-col items-center space-y-2">
          <div className="h-12 w-12 rounded-2xl bg-foreground flex items-center justify-center">
            <span className="text-lg font-bold text-background">G</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Welcome to Graphifai
          </h1>
          <p className="text-sm text-muted-foreground max-w-sm">
            Get started by selecting an existing workspace or creating a new one.
          </p>
        </div>

        {/* Existing Workspaces */}
        {existingWorkspaces.length > 0 && (
          <div className="space-y-3 text-left">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider text-center">
              Your Workspaces
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {existingWorkspaces.map((ws) => (
                <button
                  key={ws.id}
                  onClick={() => handleJoinExisting(ws.slug)}
                  className="flex items-center gap-3 rounded-xl border border-border/50 bg-card p-4 text-left transition-smooth hover:border-foreground/20 hover:shadow-md group"
                >
                  <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center shrink-0 group-hover:bg-foreground/5 transition-smooth">
                    <FolderOpen className="h-5 w-5 text-muted-foreground group-hover:text-foreground transition-smooth" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">
                      {ws.name}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      /w/{ws.slug}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground transition-smooth shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Enter Workspace Slug */}
        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Or enter a workspace slug
          </p>
          <div className="flex gap-2 max-w-sm mx-auto">
            <div className="flex items-center gap-1 flex-1 rounded-lg border border-border/50 bg-card px-3">
              <span className="text-sm text-muted-foreground select-none">/w/</span>
              <input
                type="text"
                value={slugInput}
                onChange={(e) => setSlugInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleEnterSlug()}
                placeholder="workspace-slug"
                className="flex-1 bg-transparent py-2.5 text-sm outline-none placeholder:text-muted-foreground/50"
              />
            </div>
            <Button
              onClick={handleEnterSlug}
              disabled={!slugInput.trim()}
              size="default"
            >
              <LogIn className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Divider */}
        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-border/50" />
          </div>
          <div className="relative flex justify-center text-xs">
            <span className="bg-background px-3 text-muted-foreground">or</span>
          </div>
        </div>

        {/* Options */}
        <div className="grid gap-4 md:grid-cols-2">
          <Card
            className="cursor-pointer transition-smooth hover:border-foreground/20 hover:shadow-md group"
            onClick={() => router.push("/onboarding/create")}
          >
            <CardContent className="p-6">
              <div className="flex flex-col items-center gap-4">
                <div className="h-12 w-12 rounded-xl bg-muted flex items-center justify-center group-hover:bg-foreground/5 transition-smooth">
                  <Plus className="h-6 w-6 text-muted-foreground group-hover:text-foreground transition-smooth" />
                </div>
                <div className="text-center">
                  <h3 className="text-sm font-semibold text-foreground">
                    Create Workspace
                  </h3>
                  <p className="text-xs text-muted-foreground mt-1">
                    Start a new data science project from scratch
                  </p>
                </div>
                <Button variant="outline" size="sm" className="w-full">
                  Create
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card
            className="cursor-pointer transition-smooth hover:border-foreground/20 hover:shadow-md group"
            onClick={() => router.push("/onboarding/join")}
          >
            <CardContent className="p-6">
              <div className="flex flex-col items-center gap-4">
                <div className="h-12 w-12 rounded-xl bg-muted flex items-center justify-center group-hover:bg-foreground/5 transition-smooth">
                  <Users className="h-6 w-6 text-muted-foreground group-hover:text-foreground transition-smooth" />
                </div>
                <div className="text-center">
                  <h3 className="text-sm font-semibold text-foreground">
                    Join Workspace
                  </h3>
                  <p className="text-xs text-muted-foreground mt-1">
                    Join an existing workspace via invite link
                  </p>
                </div>
                <Button variant="outline" size="sm" className="w-full">
                  Join
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
