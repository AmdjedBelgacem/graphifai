import {
  LayoutGrid,
  Database,
  FlaskConical,
  LineChart,
  GitCompareArrows,
  Sigma,
  Users,
  Settings,
  Trophy,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
  /** Match the path exactly (Overview) instead of by prefix. */
  exact?: boolean;
  /** Shown in the phone tab bar; the rest live under More. */
  tab?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export function navGroups(slug: string): NavGroup[] {
  const studio = `/w/${slug}/studio`;
  return [
    {
      label: "Studio",
      items: [
        { key: "overview", label: "Overview", href: studio, icon: LayoutGrid, exact: true, tab: true },
        { key: "data", label: "Data", href: `${studio}/data`, icon: Database, tab: true },
        { key: "models", label: "Models", href: `${studio}/models`, icon: FlaskConical, tab: true },
        { key: "predictions", label: "Predictions", href: `${studio}/predictions`, icon: LineChart, tab: true },
        { key: "competitions", label: "Competitions", href: `${studio}/competitions`, icon: Trophy },
      ],
    },
    {
      label: "Analysis",
      items: [
        { key: "compare", label: "Compare", href: `${studio}/compare`, icon: GitCompareArrows },
        { key: "statistics", label: "Statistics", href: `${studio}/statistics`, icon: Sigma },
      ],
    },
    {
      label: "Workspace",
      items: [
        { key: "team", label: "Team", href: `/w/${slug}/members`, icon: Users },
        { key: "settings", label: "Settings", href: `/w/${slug}/settings`, icon: Settings },
      ],
    },
  ];
}

export function isActive(item: NavItem, pathname: string): boolean {
  const path = pathname.replace(/\/$/, "");
  return item.exact ? path === item.href : path === item.href || path.startsWith(`${item.href}/`);
}
