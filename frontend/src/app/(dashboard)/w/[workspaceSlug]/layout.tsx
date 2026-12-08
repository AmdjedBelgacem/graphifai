"use client";

import { useParams } from "next/navigation";
import { useEffect } from "react";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { apiClient } from "@/lib/api-client";
import { Sidebar } from "@/components/workbench";
import { PhoneTabBar } from "@/components/shell/PhoneTabBar";
import { FloatingActions } from "@/components/dashboard/FloatingActions";
import { GraphaiProvider } from "@/contexts/GraphaiContext";
import { GraphaiPanel } from "@/components/dashboard/graphai/GraphaiPanel";
import { TutorialRoot } from "@/components/tutorial/TutorialRoot";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const params = useParams();
  const slug = params.workspaceSlug as string;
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

  // The workbench: full height, no body scroll; every pane scrolls itself.
  return (
    <GraphaiProvider>
      <div className="flex h-dvh overflow-hidden bg-background">
        <Sidebar slug={slug} />
        <main className="flex h-full min-h-0 min-w-0 flex-1">
          <ErrorBoundary>{children}</ErrorBoundary>
        </main>
        <FloatingActions />
        <GraphaiPanel />
        <PhoneTabBar slug={slug} />
        <TutorialRoot slug={slug} />
      </div>
    </GraphaiProvider>
  );
}
