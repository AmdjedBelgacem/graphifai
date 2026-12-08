import { AlertTriangle, Bot, Trophy, Settings, Shield, ShieldCheck, User, UserCircle, type LucideIcon } from "lucide-react";

export interface SettingsSectionDef {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  group: "Workspace" | "You" | "";
}

/** The settings list, in order. `id` is the URL segment: /w/:slug/settings/:id. */
export const SETTINGS_SECTIONS: SettingsSectionDef[] = [
  { id: "general", label: "General", description: "Name, description and visibility", icon: Settings, group: "Workspace" },
  { id: "roles", label: "Roles", description: "Custom roles and their permissions", icon: ShieldCheck, group: "Workspace" },
  { id: "profile", label: "Profile", description: "Your name and appearance", icon: UserCircle, group: "You" },
  { id: "account", label: "Account", description: "Photo, username, time zone, notifications", icon: User, group: "You" },
  { id: "security", label: "Security", description: "Password, sessions, sign-in history", icon: Shield, group: "You" },
  { id: "ai-providers", label: "AI providers", description: "API keys for summaries and chat", icon: Bot, group: "You" },
  { id: "kaggle", label: "Kaggle", description: "Your Kaggle account for competitions", icon: Trophy, group: "You" },
  { id: "danger-zone", label: "Danger zone", description: "Export, archive, delete", icon: AlertTriangle, group: "" },
];
