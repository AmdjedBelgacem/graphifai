export interface PermissionDef {
  id: string
  label: string
  description: string
  group: string
  icon: string
}

export const ALL_PERMISSIONS: PermissionDef[] = [
  { id: "view_data", label: "View datasets", description: "Browse and explore datasets in the workspace", group: "Data", icon: "Database" },
  { id: "upload_data", label: "Upload datasets", description: "Upload new CSV, Excel, Parquet, or JSON files", group: "Data", icon: "Upload" },
  { id: "delete_data", label: "Delete datasets", description: "Permanently remove datasets from storage", group: "Data", icon: "Trash2" },
  { id: "export_data", label: "Export datasets", description: "Download datasets in various formats", group: "Data", icon: "Download" },
  { id: "run_analysis", label: "Run analysis", description: "Profile data, run statistics, and generate summaries", group: "Data", icon: "BarChart3" },

  { id: "view_models", label: "View models", description: "Browse trained models and their configurations", group: "Models", icon: "BrainCircuit" },
  { id: "train_models", label: "Train models", description: "Start training jobs with custom algorithms", group: "Models", icon: "GraduationCap" },
  { id: "deploy_models", label: "Deploy models", description: "Deploy models to API serving endpoints", group: "Models", icon: "Rocket" },
  { id: "delete_models", label: "Delete models", description: "Remove trained models and their artifacts", group: "Models", icon: "Trash2" },

  { id: "view_predictions", label: "View predictions", description: "View batch and real-time prediction results", group: "Predictions", icon: "Eye" },
  { id: "run_predictions", label: "Run predictions", description: "Execute batch predictions and single-row queries", group: "Predictions", icon: "Play" },
  { id: "export_predictions", label: "Export predictions", description: "Download prediction results as CSV/Parquet", group: "Predictions", icon: "Download" },

  { id: "view_members", label: "View members", description: "See the list of workspace team members", group: "Members", icon: "Users" },
  { id: "manage_members", label: "Manage members", description: "Invite, remove, and update member roles", group: "Members", icon: "UserPlus" },
  { id: "manage_roles", label: "Manage roles", description: "Create, edit, and delete custom permission roles", group: "Members", icon: "Shield" },

  { id: "manage_workspace", label: "Manage workspace", description: "Edit workspace name, description, and settings", group: "Workspace", icon: "Settings" },
  { id: "manage_billing", label: "Manage billing", description: "View invoices, change plan, update payment method", group: "Workspace", icon: "CreditCard" },
  { id: "delete_workspace", label: "Delete workspace", description: "Archive or permanently delete the workspace", group: "Workspace", icon: "AlertTriangle" },
]

export const PERMISSION_GROUPS = [
  {
    name: "Data",
    icon: "Database",
    description: "Control access to datasets and data operations",
    permissions: ALL_PERMISSIONS.filter((p) => p.group === "Data"),
  },
  {
    name: "Models",
    icon: "BrainCircuit",
    description: "Manage model training, deployment, and lifecycle",
    permissions: ALL_PERMISSIONS.filter((p) => p.group === "Models"),
  },
  {
    name: "Predictions",
    icon: "Eye",
    description: "Run and view predictions from deployed models",
    permissions: ALL_PERMISSIONS.filter((p) => p.group === "Predictions"),
  },
  {
    name: "Members",
    icon: "Users",
    description: "Manage team membership and role assignments",
    permissions: ALL_PERMISSIONS.filter((p) => p.group === "Members"),
  },
  {
    name: "Workspace",
    icon: "Settings",
    description: "Configure workspace settings and billing",
    permissions: ALL_PERMISSIONS.filter((p) => p.group === "Workspace"),
  },
]

export const PRESETS = [
  {
    id: "full_access",
    label: "Full Access",
    description: "All permissions — unrestricted workspace access",
    permissions: ALL_PERMISSIONS.map((p) => p.id),
  },
  {
    id: "admin",
    label: "Admin",
    description: "Full access except billing and workspace deletion",
    permissions: ALL_PERMISSIONS.filter((p) => !["manage_billing", "delete_workspace"].includes(p.id)).map((p) => p.id),
  },
  {
    id: "modeler",
    label: "Data Scientist",
    description: "Train models, run predictions, manage data",
    permissions: ALL_PERMISSIONS.filter((p) => !["delete_data", "delete_models", "manage_members", "manage_roles", "manage_workspace", "manage_billing", "delete_workspace"].includes(p.id)).map((p) => p.id),
  },
  {
    id: "analyst",
    label: "Analyst",
    description: "Explore data, view models, run predictions",
    permissions: ALL_PERMISSIONS.filter((p) => !["delete_data", "train_models", "deploy_models", "delete_models", "manage_members", "manage_roles", "manage_workspace", "manage_billing", "delete_workspace"].includes(p.id)).map((p) => p.id),
  },
  {
    id: "read_only",
    label: "Read Only",
    description: "View-only access to data, models, and predictions",
    permissions: ["view_data", "view_models", "view_predictions", "view_members"],
  },
]

export const BUILTIN_ROLE_COLORS: Record<string, string> = {
  owner: "#f59e0b",
  admin: "#8b5cf6",
  modeler: "#0ea5e9",
  analyst: "#14b8a6",
  viewer: "#6b7280",
}

export const BUILTIN_ROLES = ["owner", "admin", "modeler", "analyst", "viewer"]

export interface RoleData {
  id: string
  workspaceId: string
  name: string
  permissions: string[]
  isSystem: boolean
  color: string | null
  memberCount: number
  createdAt: string
  updatedAt: string
}
