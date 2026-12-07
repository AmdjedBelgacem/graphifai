"use client";

import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  ShieldCheck,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  Users,
  Search,
  ArrowLeft,
  Database,
  Upload,
  Download,
  BarChart3,
  BrainCircuit,
  GraduationCap,
  Rocket,
  Eye,
  Play,
  UserPlus,
  Shield,
  Settings,
  CreditCard,
  AlertTriangle,
  Trash2 as TrashIcon,
  ChevronDown,
  ChevronRight,
  Sparkles,
  Lock,
  Unlock,
  CheckCheck,
} from "lucide-react";
import { PERMISSION_GROUPS, ALL_PERMISSIONS, PRESETS, type RoleData, type PermissionDef } from "@/lib/permissions";

interface Props {
  slug: string;
}

const COLOR_PALETTE = [
  "#f59e0b", "#8b5cf6", "#0ea5e9", "#14b8a6",
  "#ef4444", "#f97316", "#84cc16", "#ec4899",
];

const PERMISSION_ICONS: Record<string, React.ElementType> = {
  Database, Upload, Trash2: TrashIcon, Download, BarChart3,
  BrainCircuit, GraduationCap, Rocket,
  Eye, Play,
  Users, UserPlus, Shield,
  Settings, CreditCard, AlertTriangle,
};

function getPermIcon(iconName: string): React.ElementType {
  return PERMISSION_ICONS[iconName] || ShieldCheck;
}

const GROUP_ICONS: Record<string, React.ElementType> = {
  Data: Database,
  Models: BrainCircuit,
  Predictions: Eye,
  Members: Users,
  Workspace: Settings,
};

export function SettingsRolesTab({ slug }: Props) {
  const queryClient = useQueryClient();
  const [editingRole, setEditingRole] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPermissions, setEditPermissions] = useState<Set<string>>(new Set());
  const [editColor, setEditColor] = useState(COLOR_PALETTE[0]);
  const [permSearch, setPermSearch] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set(["Data", "Models", "Predictions", "Members", "Workspace"]));
  const editorRef = useRef<HTMLDivElement>(null);

  const { data: roles, isLoading } = useQuery({
    queryKey: ["roles", slug],
    queryFn: () => apiClient.get<RoleData[]>(`/workspaces/${slug}/roles`),
  });

  const createRole = useMutation({
    mutationFn: (body: { name: string; permissions: string[]; color: string }) =>
      apiClient.post(`/workspaces/${slug}/roles`, { body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles", slug] });
      setCreating(false);
      toast.success("Role created");
    },
    onError: (err: any) => toast.error(err.message || "Failed to create role"),
  });

  const updateRole = useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      name?: string;
      permissions?: string[];
      color?: string;
    }) => apiClient.patch(`/workspaces/${slug}/roles/${id}`, { body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles", slug] });
      setEditingRole(null);
      toast.success("Role updated");
    },
    onError: (err: any) => toast.error(err.message || "Failed to update role"),
  });

  const deleteRole = useMutation({
    mutationFn: (id: string) =>
      apiClient.delete(`/workspaces/${slug}/roles/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles", slug] });
      toast.success("Role deleted");
    },
    onError: (err: any) => toast.error(err.message || "Failed to delete role"),
  });

  const isEditing = creating || editingRole !== null;
  const selectedCount = editPermissions.size;
  const totalPermissions = ALL_PERMISSIONS.length;
  const progressPct = totalPermissions > 0 ? (selectedCount / totalPermissions) * 100 : 0;

  const editingExisting = useMemo(() => {
    if (!editingRole || !roles) return null;
    return roles.find((r) => r.id === editingRole) || null;
  }, [editingRole, roles]);

  function startEdit(role: RoleData) {
    setEditingRole(role.id);
    setEditName(role.name);
    setEditPermissions(new Set(role.permissions));
    setEditColor(role.color || COLOR_PALETTE[0]);
    setPermSearch("");
    setExpandedGroups(new Set(["Data", "Models", "Predictions", "Members", "Workspace"]));
  }

  function startCreate() {
    setCreating(true);
    setEditName("");
    setEditPermissions(new Set(["view_data", "view_models", "view_predictions", "view_members"]));
    setEditColor(COLOR_PALETTE[0]);
    setPermSearch("");
    setExpandedGroups(new Set(["Data", "Models", "Predictions", "Members", "Workspace"]));
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  }

  function cancelEdit() {
    setEditingRole(null);
    setCreating(false);
  }

  function togglePermission(permId: string) {
    setEditPermissions((prev) => {
      const next = new Set(prev);
      if (next.has(permId)) next.delete(permId);
      else next.add(permId);
      return next;
    });
  }

  function toggleGroup(groupName: string, checked: boolean) {
    const groupPerms = PERMISSION_GROUPS.find((g) => g.name === groupName)?.permissions || [];
    setEditPermissions((prev) => {
      const next = new Set(prev);
      for (const p of groupPerms) {
        if (checked) next.add(p.id);
        else next.delete(p.id);
      }
      return next;
    });
  }

  function applyPreset(presetId: string) {
    const preset = PRESETS.find((p) => p.id === presetId);
    if (preset) {
      setEditPermissions(new Set(preset.permissions));
    }
  }

  function groupSelected(groupName: string): boolean {
    const groupPerms = PERMISSION_GROUPS.find((g) => g.name === groupName)?.permissions || [];
    return groupPerms.length > 0 && groupPerms.every((p) => editPermissions.has(p.id));
  }

  function groupPartial(groupName: string): boolean {
    const groupPerms = PERMISSION_GROUPS.find((g) => g.name === groupName)?.permissions || [];
    const selected = groupPerms.filter((p) => editPermissions.has(p.id)).length;
    return selected > 0 && selected < groupPerms.length;
  }

  function toggleGroupExpand(name: string) {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function handleSave() {
    if (!editName.trim()) {
      toast.error("Role name is required");
      return;
    }
    const perms = Array.from(editPermissions);
    const color = editColor;
    if (editingRole) {
      updateRole.mutate({ id: editingRole, name: editName.trim(), permissions: perms, color });
    } else {
      createRole.mutate({ name: editName.trim(), permissions: perms, color });
    }
  }

  function permissionSummary(role: RoleData): string {
    const count = role.permissions.length;
    return `${count}/${totalPermissions} permissions`;
  }

  function getActivePreset(): string | null {
    const current = Array.from(editPermissions).sort();
    for (const preset of PRESETS) {
      const presetSorted = [...preset.permissions].sort();
      if (current.length === presetSorted.length && current.every((v, i) => v === presetSorted[i])) {
        return preset.id;
      }
    }
    return null;
  }

  const activePreset = getActivePreset();

  const filteredGroups = useMemo(() => {
    if (!permSearch.trim()) return PERMISSION_GROUPS;
    const q = permSearch.toLowerCase();
    return PERMISSION_GROUPS
      .map((g) => ({
        ...g,
        permissions: g.permissions.filter(
          (p) => p.label.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
        ),
      }))
      .filter((g) => g.permissions.length > 0);
  }, [permSearch]);

  // Auto-expand groups that have matches when searching
  useEffect(() => {
    if (permSearch.trim()) {
      setExpandedGroups(new Set(filteredGroups.map((g) => g.name)));
    }
  }, [permSearch]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") cancelEdit();
    if ((e.metaKey || e.ctrlKey) && e.key === "s") {
      e.preventDefault();
      handleSave();
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 w-48 rounded-lg bg-muted" />
        <div className="h-8 w-72 rounded-lg bg-muted" />
        <div className="h-64 rounded-xl border bg-card" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Roles</h2>
          <p className="text-sm text-muted-foreground">
            Manage roles and permissions for your workspace
          </p>
        </div>
        {!isEditing && (
          <Button onClick={startCreate}>
            <Plus className="mr-2 h-4 w-4" />
            Create Role
          </Button>
        )}
      </div>

      {/* Editor Panel */}
      {isEditing && (
        <div
          ref={editorRef}
          tabIndex={-1}
          onKeyDown={handleKeyDown}
          className="rounded-2xl border-2 border-primary/20 bg-gradient-to-b from-card to-muted/30 overflow-hidden"
        >
          {/* Editor Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-border/50 bg-muted/20">
            <div className="flex items-center gap-3">
              <Button variant="ghost" size="icon-sm" onClick={cancelEdit} aria-label="Back">
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <div>
                <h3 className="font-semibold text-foreground">
                  {creating ? "Create Role" : `Edit "${editingExisting?.name}"`}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Configure role name, color, and permission set
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={cancelEdit}>
                <X className="mr-1.5 h-3.5 w-3.5" />
                Cancel
              </Button>
              <Button size="sm" onClick={handleSave} className="gap-1.5">
                <Check className="h-3.5 w-3.5" />
                {creating ? "Create" : "Save Changes"}
              </Button>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* Role Name + Color */}
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="flex-1">
                <label className="text-sm font-medium text-foreground mb-1.5 block">
                  Role Name
                </label>
                <Input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="e.g. Data Scientist"
                  className="max-w-xs"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">
                  Color
                </label>
                <div className="flex gap-2">
                  {COLOR_PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditColor(c)}
                      className={cn(
                        "h-8 w-8 rounded-xl border-2 transition-all duration-150",
                        "hover:scale-110 active:scale-95",
                        editColor === c
                          ? "border-foreground scale-110 shadow-md shadow-black/10"
                          : "border-transparent hover:border-muted-foreground/30"
                      )}
                      style={{ backgroundColor: c }}
                      aria-label={`Color ${c}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Presets */}
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Sparkles className="h-4 w-4 text-amber-500" />
                <span className="text-sm font-medium text-foreground">Quick Presets</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((preset) => {
                  const isActive = activePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset.id)}
                      className={cn(
                        "flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-all duration-150",
                        "border",
                        isActive
                          ? "bg-foreground text-background border-foreground shadow-sm"
                          : "bg-card text-muted-foreground border-border/60 hover:border-foreground/30 hover:text-foreground hover:bg-accent"
                      )}
                    >
                      {isActive && <CheckCheck className="h-3 w-3" />}
                      {preset.label}
                      <span className={cn(
                        "text-[10px] opacity-60",
                        isActive ? "text-background/60" : "text-muted-foreground"
                      )}>
                        {preset.permissions.length}/{totalPermissions}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Search + Progress */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <div className="relative flex-1 max-w-xs">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={permSearch}
                  onChange={(e) => setPermSearch(e.target.value)}
                  placeholder="Search permissions..."
                  className="pl-9 h-9 text-sm"
                />
              </div>
              <div className="flex items-center gap-3 text-sm w-full sm:w-auto">
                <div className="flex-1 sm:w-40">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-muted-foreground">
                      {selectedCount} of {totalPermissions}
                    </span>
                    <span className={cn(
                      "text-xs font-medium",
                      progressPct === 100 ? "text-emerald-500" : "text-foreground"
                    )}>
                      {Math.round(progressPct)}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-500 ease-out-expo",
                        progressPct === 100 ? "bg-emerald-500" : "bg-foreground/70"
                      )}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Permission Groups */}
            <div className="space-y-2.5">
              {permSearch.trim() && filteredGroups.length === 0 && (
                <div className="flex flex-col items-center gap-2 py-8 text-muted-foreground">
                  <Search className="h-6 w-6" />
                  <p className="text-sm">No permissions match "{permSearch}"</p>
                </div>
              )}
              {filteredGroups.map((group) => {
                const Icon = GROUP_ICONS[group.name] || ShieldCheck;
                const allSelected = groupSelected(group.name);
                const partial = groupPartial(group.name);
                const isExpanded = expandedGroups.has(group.name);
                const groupTotal = group.permissions.length;
                const groupSelectedCount = group.permissions.filter((p) => editPermissions.has(p.id)).length;

                return (
                  <Card key={group.name} className="overflow-hidden border-border/50">
                    {/* Group Header */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => toggleGroupExpand(group.name)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleGroupExpand(group.name); }}}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/30 transition-colors cursor-pointer"
                    >
                      <div className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-lg shrink-0",
                        allSelected ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
                      )}>
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="flex-1 min-w-0 pointer-events-none">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-foreground">{group.name}</span>
                          <span className={cn(
                            "text-[11px] px-1.5 py-0.5 rounded-full font-medium",
                            groupSelectedCount === 0
                              ? "bg-muted text-muted-foreground"
                              : groupSelectedCount === groupTotal
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                          )}>
                            {groupSelectedCount}/{groupTotal}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5 leading-tight">
                          {group.description}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} role="presentation">
                          <Checkbox
                            checked={allSelected}
                            data-state={
                              allSelected ? "checked" : partial ? "indeterminate" : "unchecked"
                            }
                            onCheckedChange={(checked: boolean | "indeterminate") => {
                              toggleGroup(group.name, checked === true);
                            }}
                            aria-label={`Toggle all ${group.name} permissions`}
                          />
                        </div>
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>
                    </div>

                    {/* Permission Items */}
                    <div
                      className={cn(
                        "overflow-hidden transition-all duration-200 ease-out-expo",
                        isExpanded ? "max-h-[800px] opacity-100" : "max-h-0 opacity-0"
                      )}
                    >
                      <div className="px-4 pb-3 pt-1 space-y-0.5 border-t border-border/30">
                        {group.permissions.map((perm) => {
                          const PermIcon = getPermIcon(perm.icon);
                          const isSelected = editPermissions.has(perm.id);
                          return (
                            <label
                              key={perm.id}
                              className={cn(
                                "flex items-center gap-3 px-2.5 py-2 rounded-lg cursor-pointer transition-all duration-150",
                                "hover:bg-muted/50",
                                isSelected && "bg-primary/5"
                              )}
                            >
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => togglePermission(perm.id)}
                              />
                              <div className={cn(
                                "flex h-7 w-7 items-center justify-center rounded-lg shrink-0 transition-colors",
                                isSelected ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                              )}>
                                <PermIcon className="h-3.5 w-3.5" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className={cn(
                                  "text-sm transition-colors",
                                  isSelected ? "text-foreground font-medium" : "text-muted-foreground"
                                )}>
                                  {perm.label}
                                </span>
                                <p className="text-[11px] text-muted-foreground/60 leading-tight mt-px">
                                  {perm.description}
                                </p>
                              </div>
                              <div className={cn(
                                "h-2 w-2 rounded-full shrink-0 transition-all duration-300",
                                isSelected ? "bg-emerald-500 scale-100" : "bg-transparent scale-0"
                              )} />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>

            {/* Summary Tags */}
            {editPermissions.size > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {Array.from(editPermissions).map((permId) => {
                  const perm = ALL_PERMISSIONS.find((p) => p.id === permId);
                  if (!perm) return null;
                  return (
                    <Badge
                      key={permId}
                      variant="secondary"
                      className="text-[11px] gap-1 pl-1.5 pr-2 py-1 cursor-pointer hover:bg-destructive/10 hover:text-destructive transition-colors"
                      onClick={() => togglePermission(permId)}
                    >
                      <X className="h-2.5 w-2.5" />
                      {perm.label}
                    </Badge>
                  );
                })}
              </div>
            )}

            {/* Keyboard hints */}
            <div className="flex items-center gap-4 text-[11px] text-muted-foreground/50">
              <span><kbd className="px-1 py-0.5 rounded bg-muted border border-border text-[10px]">Esc</kbd> Cancel</span>
              <span><kbd className="px-1 py-0.5 rounded bg-muted border border-border text-[10px]">⌘S</kbd> Save</span>
            </div>
          </div>
        </div>
      )}

      {/* Role List */}
      <div className="space-y-3">
        {roles?.length === 0 && !isEditing && (
          <div className="flex flex-col items-center gap-3 py-16 text-muted-foreground">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-foreground">No roles yet</p>
            <p className="text-xs text-muted-foreground max-w-xs text-center">
              Create your first custom role to define granular permissions for your team
            </p>
            <Button variant="outline" size="sm" onClick={startCreate} className="mt-2">
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Create Role
            </Button>
          </div>
        )}

        {roles?.map((role) => {
          const isCurrentlyEditing = editingRole === role.id;
          if (isCurrentlyEditing) return null;
          const count = role.permissions.length;
          const pct = totalPermissions > 0 ? (count / totalPermissions) * 100 : 0;

          return (
            <Card key={role.id} className="group hover:shadow-sm transition-all duration-200 border-border/50">
              <CardContent className="p-4 sm:p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-xl shrink-0 mt-0.5"
                      style={{
                        backgroundColor: role.color ? `${role.color}18` : "var(--muted)",
                      }}
                    >
                      <ShieldCheck
                        className="h-5 w-5"
                        style={{ color: role.color || "var(--muted-foreground)" }}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-foreground truncate">{role.name}</span>
                        {role.isSystem && (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-normal">
                            System
                          </Badge>
                        )}
                        <span className="text-xs text-muted-foreground">
                          {permissionSummary(role)}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <div className="flex-1 max-w-[200px]">
                          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full bg-foreground/60 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                        {role.memberCount > 0 && (
                          <span className="text-xs text-muted-foreground inline-flex items-center gap-1 shrink-0">
                            <Users className="h-3 w-3" />
                            {role.memberCount} {role.memberCount === 1 ? "member" : "members"}
                          </span>
                        )}
                      </div>
                      {/* Permission tags */}
                      <div className="flex flex-wrap gap-1 mt-2.5">
                        {PERMISSION_GROUPS.map((g) => {
                          const gc = g.permissions.filter((p) => role.permissions.includes(p.id)).length;
                          const total = g.permissions.length;
                          const allInGroup = gc === total;
                          const noneInGroup = gc === 0;
                          return (
                            <span
                              key={g.name}
                              className={cn(
                                "inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md border",
                                allInGroup
                                  ? "bg-emerald-500/5 text-emerald-600 dark:text-emerald-400 border-emerald-500/15"
                                  : noneInGroup
                                    ? "bg-muted/30 text-muted-foreground/50 border-transparent"
                                    : "bg-amber-500/5 text-amber-600 dark:text-amber-400 border-amber-500/15"
                              )}
                            >
                              {gc}/{total} {g.name}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 mt-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => startEdit(role)}
                      aria-label={`Edit ${role.name}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    {!role.isSystem && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => {
                          if (confirm(`Delete role "${role.name}"? Members with this role will lose custom permissions.`))
                            deleteRole.mutate(role.id);
                        }}
                        aria-label={`Delete ${role.name}`}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
