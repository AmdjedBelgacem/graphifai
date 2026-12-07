"use client";

import { useWorkspaceStore } from "@/stores/workspaceStore";

const ROLE_HIERARCHY: Record<string, number> = {
  viewer: 0,
  analyst: 1,
  modeler: 2,
  admin: 3,
  owner: 4,
};

const ROLE_PERMISSIONS: Record<string, string[]> = {
  viewer: ["view_data", "view_models", "view_predictions", "view_members"],
  analyst: [
    "view_data", "upload_data", "export_data", "run_analysis",
    "view_models",
    "view_predictions", "run_predictions", "export_predictions",
    "view_members",
  ],
  modeler: [
    "view_data", "upload_data", "export_data", "run_analysis",
    "view_models", "train_models", "deploy_models",
    "view_predictions", "run_predictions", "export_predictions",
    "view_members",
  ],
  admin: [
    "view_data", "upload_data", "delete_data", "export_data", "run_analysis",
    "view_models", "train_models", "deploy_models", "delete_models",
    "view_predictions", "run_predictions", "export_predictions",
    "view_members", "manage_members", "manage_roles",
  ],
  owner: [
    "view_data", "upload_data", "delete_data", "export_data", "run_analysis",
    "view_models", "train_models", "deploy_models", "delete_models",
    "view_predictions", "run_predictions", "export_predictions",
    "view_members", "manage_members", "manage_roles",
    "manage_workspace", "manage_billing", "delete_workspace",
  ],
};

export function usePermissions() {
  const currentWorkspace = useWorkspaceStore((s) => s.currentWorkspace);
  const role = (currentWorkspace?.role ?? "viewer") as string;

  // Use custom permissions from the workspace store if available
  const effectivePermissions =
    currentWorkspace?.permissions ?? ROLE_PERMISSIONS[role] ?? [];

  const hasPermission = (permission: string): boolean => {
    return effectivePermissions.includes(permission);
  };

  const hasRole = (minimumRole: string): boolean => {
    const userLevel = ROLE_HIERARCHY[role] ?? 0;
    const requiredLevel = ROLE_HIERARCHY[minimumRole] ?? 0;
    return userLevel >= requiredLevel;
  };

  const isOwner = role === "owner";
  const isAdmin = role === "admin" || role === "owner";

  return {
    role,
    hasPermission,
    hasRole,
    isOwner,
    isAdmin,
    isModeler: hasRole("modeler"),
    isAnalyst: hasRole("analyst"),
    canTrain: hasPermission("train_models"),
    canDeploy: hasPermission("deploy_models"),
    canManageMembers: hasPermission("manage_members"),
    canManageRoles: hasPermission("manage_roles"),
    canUploadData: hasPermission("upload_data"),
    canExport: hasPermission("export_data"),
    canDelete: hasPermission("delete_data"),
  };
}
