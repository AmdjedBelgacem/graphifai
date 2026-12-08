"use client";

import { useParams } from "next/navigation";
import { LogOut } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { SplitView, ListPane, ListRow, ListHeading } from "@/components/workbench";
import { SETTINGS_SECTIONS } from "@/components/dashboard/settings/sections";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const slug = useParams().workspaceSlug as string;
  const { logout } = useAuth();
  const base = `/w/${slug}/settings`;
  const groups = ["Workspace", "You", ""] as const;

  const list = (
    <ListPane
      title="Settings"
      footer={
        <button
          type="button"
          data-tour="settings-logout"
          onClick={logout}
          className="flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-callout text-destructive transition-colors hover:bg-fill"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Log out
        </button>
      }
    >
      {groups.map((g) => (
        <div key={g || "other"}>
          {g ? <ListHeading>{g}</ListHeading> : <div className="h-4" />}
          <div className="space-y-px">
            {SETTINGS_SECTIONS.filter((s) => s.group === g).map((s) => (
              <ListRow
                key={s.id}
                href={`${base}/${s.id}`}
                leading={<s.icon className={s.id === "danger-zone" ? "h-4 w-4 text-destructive group-data-[selected=true]:text-primary-foreground" : "h-4 w-4"} />}
                title={s.label}
                subtitle={s.description}
              />
            ))}
          </div>
        </div>
      ))}
    </ListPane>
  );

  return <SplitView list={list}>{children}</SplitView>;
}
