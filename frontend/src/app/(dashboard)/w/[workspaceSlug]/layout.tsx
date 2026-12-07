"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { apiClient } from "@/lib/api-client";
import { Search, Settings } from "lucide-react";
import { NotificationBell } from "@/components/dashboard/NotificationBell";
import { FloatingActions } from "@/components/dashboard/FloatingActions";
import { GraphaiProvider } from "@/contexts/GraphaiContext";
import { GraphaiPanel } from "@/components/dashboard/graphai/GraphaiPanel";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const user = useAuthStore((s) => s.user);
  const { currentWorkspace, setCurrentWorkspace, setWorkspaces } = useWorkspaceStore();

  useEffect(() => {
    apiClient.get<any>(`/workspaces/${slug}`).then((ws) => {
      if (ws) {
        setCurrentWorkspace({
          id: ws.id,
          name: ws.name,
          slug: ws.slug,
          description: ws.description || null,
          workspaceType: ws.workspace_type,
          ownerId: ws.owner_id,
          memberCount: ws.member_count || 0,
          role: ws.role,
          permissions: ws.permissions,
        });
      }
    }).catch(() => {
      if (!currentWorkspace?.role) {
        apiClient.get<{ data: any[] }>("/workspaces").then((res) => {
          if (res.data) {
            setWorkspaces(res.data);
            const ws = res.data.find((w: any) => w.slug === slug);
            if (ws) setCurrentWorkspace(ws);
          }
        }).catch(() => {});
      }
    });
  }, [slug]);

  return (
    <GraphaiProvider>
      <div className="flex h-screen overflow-hidden">
        <div className="flex flex-1 flex-col overflow-hidden min-w-0">
          <header className="dashboard-topbar h-14 shrink-0 items-center gap-4 border-b border-border/50 bg-background/80 backdrop-blur-xl px-6">
            <div className="relative flex-1 max-w-lg">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                placeholder="Search..."
                className="w-full h-9 pl-10 pr-4 rounded-lg bg-muted/50 border-0 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:ring-2 focus:ring-ring/20 transition-smooth"
                aria-label="Search workspace"
              />
            </div>
            <div className="flex items-center gap-1">
              <NotificationBell />
              <button
                onClick={() => router.push(`/w/${slug}/settings`)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-smooth"
                aria-label="Settings"
              >
                <Settings className="h-4 w-4" />
              </button>
              <ThemeToggle />
              <div className="ml-1 flex h-8 w-8 items-center justify-center rounded-full bg-foreground text-[11px] font-bold text-background cursor-pointer">
                {user?.displayName
                  ?.split(" ")
                  .map((n) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase() ||
                  user?.email?.charAt(0)?.toUpperCase() ||
                  "U"}
              </div>
            </div>
          </header>
          <main className="flex-1 overflow-auto">
            <ErrorBoundary>{children}</ErrorBoundary>
          </main>
          <FloatingActions />
          <GraphaiPanel />
        </div>
      </div>
    </GraphaiProvider>
  );
}
