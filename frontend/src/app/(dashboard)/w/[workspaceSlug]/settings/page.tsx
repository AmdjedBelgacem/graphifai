"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { SettingsGeneralTab } from "@/components/dashboard/settings/SettingsGeneralTab";
import { SettingsAITab } from "@/components/dashboard/settings/SettingsAITab";
import { SettingsAccountTab } from "@/components/dashboard/settings/SettingsAccountTab";
import { SettingsSecurityTab } from "@/components/dashboard/settings/SettingsSecurityTab";
import { SettingsDangerTab } from "@/components/dashboard/settings/SettingsDangerTab";
import { SettingsRolesTab } from "@/components/dashboard/settings/SettingsRolesTab";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import {
  Settings,
  Bot,
  User,
  Shield,
  ShieldCheck,
  AlertTriangle,
  ChevronRight,
  LogOut,
} from "lucide-react";

const TABS = [
  { id: "general", label: "General", icon: Settings, color: "text-foreground" },
  { id: "ai", label: "AI Providers", icon: Bot, color: "text-violet-500 dark:text-violet-400" },
  { id: "account", label: "Account", icon: User, color: "text-blue-500 dark:text-blue-400" },
  { id: "security", label: "Security", icon: Shield, color: "text-emerald-500 dark:text-emerald-400" },
  { id: "roles", label: "Roles", icon: ShieldCheck, color: "text-indigo-500 dark:text-indigo-400" },
  { id: "advanced", label: "Danger Zone", icon: AlertTriangle, color: "text-rose-500 dark:text-rose-400" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function SettingsPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.workspaceSlug as string;
  const [activeTab, setActiveTab] = useState<TabId>("general");
  const { logout } = useAuth();

  return (
    <div className="min-h-full max-w-5xl mx-auto">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">
        <button
          onClick={() => router.push(`/w/${slug}`)}
          className="hover:text-foreground transition-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded px-1 -ml-1"
        >
          {slug}
        </button>
        <ChevronRight className="h-3 w-3 shrink-0" />
        <span className="text-foreground font-medium">Settings</span>
      </div>

      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-1">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-foreground/5">
            <Settings className="h-5 w-5 text-foreground" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Workspace Settings
            </h1>
            <p className="text-xs text-muted-foreground">
              Configure your workspace, integrations, and account preferences.
            </p>
          </div>
        </div>
      </div>

      {/* Tabs Layout */}
      <div className="flex flex-col md:flex-row gap-6 md:gap-8">
        {/* Tab Navigation */}
        <nav className="md:w-[220px] shrink-0" aria-label="Settings tabs">
          {/* Desktop: vertical */}
          <div className="hidden md:flex flex-col gap-0.5 p-1 rounded-2xl bg-muted/40">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all duration-200 text-left",
                    isActive
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground hover:bg-background/50"
                  )}
                >
                  <tab.icon className={cn("h-4 w-4 shrink-0", isActive ? tab.color : "")} />
                  <span>{tab.label}</span>
                  {tab.id === "advanced" && (
                    <span className="ml-auto text-[10px] text-muted-foreground/60">IRREVERSIBLE</span>
                  )}
                </button>
              );
            })}
            <div className="border-t border-border/20 my-1" />
            <button
              onClick={logout}
              className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all duration-200 text-left text-muted-foreground hover:text-foreground hover:bg-background/50"
            >
              <LogOut className="h-4 w-4 shrink-0 text-rose-500" />
              <span>Log out</span>
            </button>
          </div>

          {/* Mobile: horizontal scroll */}
          <div className="flex md:hidden overflow-x-auto gap-1.5 pb-1 scrollbar-none -mx-1 px-1">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-medium transition-all duration-200 whitespace-nowrap shrink-0",
                    isActive
                      ? "bg-foreground text-background shadow-sm"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent"
                  )}
                >
                  <tab.icon className={cn("h-4 w-4", isActive ? tab.color : "")} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
            <button
              onClick={logout}
              className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-medium transition-all duration-200 whitespace-nowrap shrink-0 text-muted-foreground hover:text-foreground hover:bg-accent"
            >
              <LogOut className="h-4 w-4 text-rose-500" />
              <span>Log out</span>
            </button>
          </div>
        </nav>

        {/* Tab Content */}
        <div className="flex-1 min-w-0 max-w-2xl pb-12">
          {activeTab === "general" && <SettingsGeneralTab slug={slug} />}
          {activeTab === "ai" && <SettingsAITab />}
          {activeTab === "account" && <SettingsAccountTab />}
          {activeTab === "security" && <SettingsSecurityTab />}
          {activeTab === "roles" && <SettingsRolesTab slug={slug} />}
          {activeTab === "advanced" && <SettingsDangerTab slug={slug} />}
        </div>
      </div>
    </div>
  );
}
