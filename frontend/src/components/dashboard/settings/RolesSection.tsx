"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronRight, Pencil, Plus, Search, ShieldCheck, Trash2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { MainPane, Section, Group, Field, TextInput, InlineBar, Tag, EmptyState, Notice } from "@/components/workbench";
import { PERMISSION_GROUPS, ALL_PERMISSIONS, PRESETS, type RoleData } from "@/lib/permissions";
import type { Back } from "./GeneralSection";

/*
 * Role colours are stored on the role (the API keeps a colour string), so the
 * palette is data rather than styling: keep these values as they are.
 */
const COLOR_PALETTE = ["#f59e0b", "#8b5cf6", "#0ea5e9", "#14b8a6", "#ef4444", "#f97316", "#84cc16", "#ec4899"];
const ALL_GROUPS = ["Data", "Models", "Predictions", "Members", "Workspace"];

export function RolesSection({ slug, back }: { slug: string; back: Back }) {
  const queryClient = useQueryClient();
  const { canManageRoles } = usePermissions();
  const [editingRole, setEditingRole] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPermissions, setEditPermissions] = useState<Set<string>>(new Set());
  const [editColor, setEditColor] = useState(COLOR_PALETTE[0]);
  const [permSearch, setPermSearch] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set(ALL_GROUPS));
  const editorRef = useRef<HTMLDivElement>(null);

  const { data: roles, isLoading } = useQuery({
    queryKey: ["roles", slug],
    queryFn: () => apiClient.get<RoleData[]>(`/workspaces/${slug}/roles`),
  });

  const createRole = useMutation({
    mutationFn: (body: { name: string; permissions: string[]; color: string }) => apiClient.post(`/workspaces/${slug}/roles`, { body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles", slug] });
      setCreating(false);
      toast.success("Role created");
    },
    onError: (err: Error) => toast.error(err.message || "Failed to create role"),
  });

  const updateRole = useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; permissions?: string[]; color?: string }) =>
      apiClient.patch(`/workspaces/${slug}/roles/${id}`, { body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles", slug] });
      setEditingRole(null);
      toast.success("Role updated");
    },
    onError: (err: Error) => toast.error(err.message || "Failed to update role"),
  });

  const deleteRole = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/workspaces/${slug}/roles/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles", slug] });
      toast.success("Role deleted");
    },
    onError: (err: Error) => toast.error(err.message || "Failed to delete role"),
  });

  const roleList = useMemo(() => (Array.isArray(roles) ? roles : []), [roles]);
  const isEditing = creating || editingRole !== null;
  const selectedCount = editPermissions.size;
  const totalPermissions = ALL_PERMISSIONS.length;

  const editingExisting = useMemo(() => {
    if (!editingRole) return null;
    return roleList.find((r) => r.id === editingRole) || null;
  }, [editingRole, roleList]);

  function startEdit(role: RoleData) {
    setEditingRole(role.id);
    setCreating(false);
    setEditName(role.name);
    setEditPermissions(new Set(role.permissions));
    setEditColor(role.color || COLOR_PALETTE[0]);
    setPermSearch("");
    setExpandedGroups(new Set(ALL_GROUPS));
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  }

  function startCreate() {
    setCreating(true);
    setEditingRole(null);
    setEditName("");
    setEditPermissions(new Set(["view_data", "view_models", "view_predictions", "view_members"]));
    setEditColor(COLOR_PALETTE[0]);
    setPermSearch("");
    setExpandedGroups(new Set(ALL_GROUPS));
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
    if (preset) setEditPermissions(new Set(preset.permissions));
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

  function getActivePreset(): string | null {
    const current = Array.from(editPermissions).sort();
    for (const preset of PRESETS) {
      const presetSorted = [...preset.permissions].sort();
      if (current.length === presetSorted.length && current.every((v, i) => v === presetSorted[i])) return preset.id;
    }
    return null;
  }
  const activePreset = getActivePreset();

  const filteredGroups = useMemo(() => {
    if (!permSearch.trim()) return PERMISSION_GROUPS;
    const q = permSearch.toLowerCase();
    return PERMISSION_GROUPS.map((g) => ({
      ...g,
      permissions: g.permissions.filter((p) => p.label.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)),
    })).filter((g) => g.permissions.length > 0);
  }, [permSearch]);

  // Auto-expand groups that have matches when searching
  useEffect(() => {
    if (permSearch.trim()) setExpandedGroups(new Set(filteredGroups.map((g) => g.name)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permSearch]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") cancelEdit();
    if ((e.metaKey || e.ctrlKey) && e.key === "s") {
      e.preventDefault();
      handleSave();
    }
  }

  const saving = createRole.isPending || updateRole.isPending;

  return (
    <MainPane
      title="Roles"
      meta="Built-in roles plus your own, each a set of permissions"
      back={back}
      actions={
        canManageRoles &&
        (isEditing ? (
          <>
            <Button size="sm" variant="ghost" onClick={cancelEdit} data-tour="settings-role-cancel">
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={handleSave} disabled={saving} data-tour="settings-role-save">
              <Check className="h-3.5 w-3.5" />
              {creating ? "Create role" : "Save role"}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="primary" onClick={startCreate} data-tour="settings-roles-new">
            <Plus className="h-3.5 w-3.5" />
            New role
          </Button>
        ))
      }
    >
      {!canManageRoles && <Notice tone="info">Only admins and the owner can create or change roles.</Notice>}

      {isEditing && canManageRoles && (
        <div ref={editorRef} tabIndex={-1} onKeyDown={handleKeyDown} data-tour="settings-role-editor" className="flex scroll-mt-4 flex-col gap-8 outline-none">
          <Section
            title={creating ? "New role" : `Edit “${editingExisting?.name ?? ""}”`}
            description="Esc cancels, ⌘S saves."
          >
            <div className="flex max-w-2xl flex-wrap items-end gap-x-6 gap-y-4">
              <Field label="Name" htmlFor="role-name" className="min-w-56 flex-1">
                <TextInput id="role-name" value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="e.g. Data scientist" autoFocus />
              </Field>
              <div className="space-y-1.5">
                <p className="text-subhead font-medium text-foreground">Colour</p>
                <div className="flex flex-wrap gap-1.5">
                  {COLOR_PALETTE.map((c, i) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditColor(c)}
                      className={cn(
                        "h-7 w-7 rounded-full ring-offset-2 ring-offset-card transition-shadow",
                        editColor === c ? "ring-2 ring-foreground" : "hover:ring-2 hover:ring-separator"
                      )}
                      style={{ backgroundColor: c }}
                      aria-label={`Colour ${i + 1}`}
                      aria-pressed={editColor === c}
                    />
                  ))}
                </div>
              </div>
            </div>
          </Section>

          <Section title="Start from a preset" tour="settings-role-presets">
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((preset) => {
                const isActive = activePreset === preset.id;
                return (
                  <Button key={preset.id} size="sm" variant={isActive ? "soft" : "secondary"} onClick={() => applyPreset(preset.id)} aria-pressed={isActive}>
                    {isActive && <Check className="h-3.5 w-3.5" />}
                    {preset.label}
                    <span className="tabular-nums text-muted-foreground">
                      {preset.permissions.length}/{totalPermissions}
                    </span>
                  </Button>
                );
              })}
            </div>
          </Section>

          <Section
            tour="settings-role-permissions"
            title="Permissions"
            description={`${selectedCount} of ${totalPermissions} selected`}
            actions={
              <label className="relative block w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <TextInput value={permSearch} onChange={(e) => setPermSearch(e.target.value)} placeholder="Search permissions" aria-label="Search permissions" className="h-8 pl-8" />
              </label>
            }
          >
            <InlineBar value={totalPermissions ? selectedCount / totalPermissions : 0} className="max-w-2xl" />
            <div className="max-w-2xl space-y-3">
              {permSearch.trim() && filteredGroups.length === 0 && (
                <p className="py-6 text-center text-callout text-muted-foreground">No permissions match “{permSearch}”.</p>
              )}
              {filteredGroups.map((group) => {
                const fullGroup = PERMISSION_GROUPS.find((g) => g.name === group.name)?.permissions || [];
                const groupSelectedCount = fullGroup.filter((p) => editPermissions.has(p.id)).length;
                const allSelected = fullGroup.length > 0 && groupSelectedCount === fullGroup.length;
                const partial = groupSelectedCount > 0 && !allSelected;
                const isExpanded = expandedGroups.has(group.name);
                return (
                  <Group key={group.name}>
                    <div className="flex items-center gap-3 px-4 py-2.5">
                      <Checkbox
                        checked={allSelected}
                        data-state={allSelected ? "checked" : partial ? "indeterminate" : "unchecked"}
                        onCheckedChange={(checked: boolean | "indeterminate") => toggleGroup(group.name, checked === true)}
                        aria-label={`All ${group.name} permissions`}
                      />
                      <button
                        type="button"
                        onClick={() => toggleGroupExpand(group.name)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        aria-expanded={isExpanded}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="text-callout font-medium text-foreground">{group.name}</span>
                            <Tag tone={groupSelectedCount === 0 ? "neutral" : allSelected ? "success" : "warning"}>
                              <span className="tabular-nums">
                                {groupSelectedCount}/{fullGroup.length}
                              </span>
                            </Tag>
                          </span>
                          <span className="block truncate text-subhead text-muted-foreground">{group.description}</span>
                        </span>
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {isExpanded && (
                      <div className="divide-y divide-separator hairline-t">
                        {group.permissions.map((perm) => {
                          const isSelected = editPermissions.has(perm.id);
                          return (
                            <label key={perm.id} className="flex cursor-pointer items-center gap-3 py-2 pl-11 pr-4 transition-colors hover:bg-fill">
                              <Checkbox checked={isSelected} onCheckedChange={() => togglePermission(perm.id)} />
                              <span className="min-w-0 flex-1">
                                <span className={cn("block text-callout", isSelected ? "text-foreground" : "text-muted-foreground")}>{perm.label}</span>
                                <span className="block text-subhead text-muted-foreground">{perm.description}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </Group>
                );
              })}
            </div>

            {editPermissions.size > 0 && (
              <div className="flex max-w-2xl flex-wrap gap-1.5 pt-1">
                {Array.from(editPermissions).map((permId) => {
                  const perm = ALL_PERMISSIONS.find((p) => p.id === permId);
                  if (!perm) return null;
                  return (
                    <button
                      key={permId}
                      type="button"
                      onClick={() => togglePermission(permId)}
                      className="inline-flex h-6 items-center gap-1 rounded-full bg-fill px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-destructive-wash hover:text-destructive"
                      aria-label={`Remove ${perm.label}`}
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                      {perm.label}
                    </button>
                  );
                })}
              </div>
            )}
          </Section>
        </div>
      )}

      <Section tour="settings-roles-list" title="All roles" description={roleList.length ? `${roleList.length} ${roleList.length === 1 ? "role" : "roles"}` : undefined}>
        <Group rows>
          {isLoading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-12 rounded-[8px]" />
              <Skeleton className="h-12 rounded-[8px]" />
            </div>
          ) : roleList.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No roles yet"
              description="Create a custom role to give your team exactly the permissions they need."
              action={
                canManageRoles &&
                !isEditing && (
                  <Button size="sm" variant="secondary" onClick={startCreate}>
                    <Plus className="h-3.5 w-3.5" />
                    New role
                  </Button>
                )
              }
            />
          ) : (
            roleList.map((role) => {
              if (editingRole === role.id) return null;
              const count = role.permissions.length;
              return (
                <div key={role.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3">
                  <span
                    className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-muted-foreground/50"
                    style={role.color ? { backgroundColor: role.color } : undefined}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-callout font-medium text-foreground">{role.name}</span>
                      {role.isSystem && <Tag>System</Tag>}
                    </div>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-subhead tabular-nums text-muted-foreground">
                      <span>
                        {count}/{totalPermissions} permissions
                      </span>
                      {role.memberCount > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" aria-hidden="true" />
                          {role.memberCount} {role.memberCount === 1 ? "member" : "members"}
                        </span>
                      )}
                    </p>
                    <div className="mt-2 hidden flex-wrap gap-1 @xl:flex">
                      {PERMISSION_GROUPS.map((g) => {
                        const gc = g.permissions.filter((p) => role.permissions.includes(p.id)).length;
                        const total = g.permissions.length;
                        return (
                          <Tag key={g.name} tone={gc === total ? "success" : gc === 0 ? "neutral" : "warning"}>
                            <span className="tabular-nums">
                              {gc}/{total}
                            </span>{" "}
                            {g.name}
                          </Tag>
                        );
                      })}
                    </div>
                  </div>
                  {canManageRoles && (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button size="sm" variant="ghost" onClick={() => startEdit(role)} aria-label={`Edit ${role.name}`}>
                        <Pencil className="h-3.5 w-3.5" />
                        <span className="hidden @xl:inline">Edit</span>
                      </Button>
                      {!role.isSystem && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => {
                            if (confirm(`Delete role "${role.name}"? Members with this role will lose custom permissions.`)) deleteRole.mutate(role.id);
                          }}
                          aria-label={`Delete ${role.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </Group>
      </Section>
    </MainPane>
  );
}
