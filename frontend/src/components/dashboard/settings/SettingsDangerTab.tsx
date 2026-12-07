"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAuthStore } from "@/stores/authStore";
import { apiClient } from "@/lib/api-client";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Download,
  UserX,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";

interface Props {
  slug: string;
}

export function SettingsDangerTab({ slug }: Props) {
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const [showArchive, setShowArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportDone, setExportDone] = useState(false);

  const handleArchive = async () => {
    setArchiving(true);
    try {
      await apiClient.delete(`/workspaces/${slug}`);
      toast.success("Workspace archived");
      router.push("/onboarding");
    } catch {
      toast.error("Failed to archive workspace");
      setArchiving(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setExportDone(false);
    try {
      const result = await apiClient.get<{ download_url: string }>("/auth/me/export");
      setExportDone(true);
      toast.success("Export generated");
      setTimeout(() => setExportDone(false), 5000);
    } catch {
      toast.error("Failed to export data");
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    try {
      await apiClient.delete("/auth/me");
      logout();
      toast.success("Account deleted");
      router.push("/");
    } catch {
      toast.error("Failed to delete account");
      setDeletingAccount(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Warning Banner */}
      <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-500/10">
            <AlertTriangle className="h-4 w-4 text-rose-500 dark:text-rose-400" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">Caution: Destructive Actions</p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              The actions in this section are irreversible. Please make sure you understand
              the consequences before proceeding.
            </p>
          </div>
        </div>
      </div>

      {/* Export Data */}
      <Card className="border-border/50 overflow-hidden">
        <CardContent className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10">
                <Download className="h-5 w-5 text-emerald-500 dark:text-emerald-400" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Export All Data</p>
                <p className="text-xs text-muted-foreground leading-relaxed max-w-md">
                  Download a JSON archive of your profile, workspaces, datasets, and models.
                  This includes all data you have access to.
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExport}
              disabled={exporting}
              className="shrink-0"
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
              ) : exportDone ? (
                <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
              ) : (
                <Download className="h-3.5 w-3.5 mr-1" />
              )}
              {exporting ? "Exporting..." : exportDone ? "Exported" : "Export Data"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Archive Workspace */}
      <Card className="border-rose-500/20 overflow-hidden">
        <CardContent className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/10">
                <Archive className="h-5 w-5 text-rose-500 dark:text-rose-400" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Archive Workspace</p>
                <p className="text-xs text-muted-foreground leading-relaxed max-w-md">
                  Soft-deletes this workspace and all its resources. The workspace will be hidden
                  from your workspace list. Contact support to restore within 30 days.
                </p>
                <div className="flex items-center gap-2 mt-2 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted/60">
                    Datasets preserved
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted/60">
                    Models preserved
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted/60">
                    Team access removed
                  </span>
                </div>
              </div>
            </div>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setShowArchive(true)}
              className="shrink-0"
            >
              Archive
              <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Delete Account */}
      <Card className="border-rose-500/20 overflow-hidden">
        <CardContent className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/10">
                <UserX className="h-5 w-5 text-rose-500 dark:text-rose-400" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Delete Account</p>
                <p className="text-xs text-muted-foreground leading-relaxed max-w-md">
                  Permanently deletes your account and removes access to all workspaces.
                  Your data will be anonymized and unrecoverable.
                </p>
                <div className="flex items-center gap-2 mt-2 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-500">
                    Workspace data preserved
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-500">
                    Cannot be undone
                  </span>
                </div>
              </div>
            </div>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setShowDeleteAccount(true)}
              className="shrink-0"
            >
              Delete
              <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={showArchive}
        onOpenChange={setShowArchive}
        title="Archive Workspace"
        description={`This will archive "${slug}" and remove all team access. Data is preserved for 30 days before permanent deletion.`}
        confirmLabel="Archive Workspace"
        confirmVariant="destructive"
        onConfirm={handleArchive}
        loading={archiving}
        requireInput={slug}
        inputPlaceholder={`Type "${slug}" to confirm`}
      />

      <ConfirmDialog
        open={showDeleteAccount}
        onOpenChange={setShowDeleteAccount}
        title="Delete Account"
        description="This will permanently delete your account. You will lose access to all workspaces. Your data will be anonymized. This action cannot be undone."
        confirmLabel="Delete My Account"
        confirmVariant="destructive"
        onConfirm={handleDeleteAccount}
        loading={deletingAccount}
        requireInput="delete"
        inputPlaceholder='Type "delete" to confirm'
      />
    </div>
  );
}
