"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, CheckCircle2, Download, Loader2, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAuthStore } from "@/stores/authStore";
import { apiClient } from "@/lib/api-client";
import { MainPane, Section, Group, Notice } from "@/components/workbench";
import type { Back } from "./GeneralSection";

/** One action row: icon, what it does, the button. */
function ActionRow({
  icon: Icon,
  title,
  body,
  danger,
  children,
}: {
  icon: typeof Archive;
  title: string;
  body: string;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
      <Icon className={danger ? "h-4 w-4 shrink-0 text-destructive" : "h-4 w-4 shrink-0 text-muted-foreground"} aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-callout font-medium text-foreground">{title}</p>
        <p className="mt-0.5 text-subhead text-muted-foreground">{body}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function DangerSection({ slug, back }: { slug: string; back: Back }) {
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
      await apiClient.get<{ download_url: string }>("/auth/me/export");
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
    <MainPane title="Danger zone" meta="Export your data, archive this workspace or delete your account" back={back}>
      <Notice tone="warning" title="Archiving and deleting can’t be undone from here">
        Read what each action does before you confirm it.
      </Notice>

      <Section title="Your data" tour="settings-danger-export">
        <Group>
          <ActionRow
            icon={Download}
            title="Export all data"
            body="A JSON archive of your profile, workspaces, datasets and models: everything you have access to."
          >
            <Button size="sm" variant="secondary" onClick={handleExport} disabled={exporting}>
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : exportDone ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {exporting ? "Exporting…" : exportDone ? "Exported" : "Export data"}
            </Button>
          </ActionRow>
        </Group>
      </Section>

      <Section title="This workspace" tour="settings-danger-archive">
        <Group>
          <ActionRow
            icon={Archive}
            danger
            title="Archive workspace"
            body="Hides the workspace and removes team access. Datasets and models are kept; contact support within 30 days to restore it."
          >
            <Button size="sm" variant="destructive" onClick={() => setShowArchive(true)}>
              Archive…
            </Button>
          </ActionRow>
        </Group>
      </Section>

      <Section title="Your account" tour="settings-danger-account">
        <Group>
          <ActionRow
            icon={UserX}
            danger
            title="Delete account"
            body="Removes your access to every workspace and anonymises your profile. Workspace data stays. This can't be undone."
          >
            <Button size="sm" variant="destructive" onClick={() => setShowDeleteAccount(true)}>
              Delete…
            </Button>
          </ActionRow>
        </Group>
      </Section>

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
    </MainPane>
  );
}
