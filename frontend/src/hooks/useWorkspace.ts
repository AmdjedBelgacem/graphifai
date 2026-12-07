"use client";

import { useWorkspaceStore } from "@/stores/workspaceStore";
import { apiClient } from "@/lib/api-client";
import { useCallback } from "react";

export function useWorkspace() {
  const { currentWorkspace, workspaces, setCurrentWorkspace, setWorkspaces } = useWorkspaceStore();

  const fetchWorkspaces = useCallback(async () => {
    const res = await apiClient.get<{ data: any[] }>("/workspaces");
    setWorkspaces(res.data);
    return res.data;
  }, [setWorkspaces]);

  const switchWorkspace = useCallback(
    (slug: string) => {
      const ws = workspaces.find((w) => w.slug === slug);
      if (ws) setCurrentWorkspace(ws);
    },
    [workspaces, setCurrentWorkspace],
  );

  return {
    currentWorkspace,
    workspaces,
    fetchWorkspaces,
    switchWorkspace,
  };
}
