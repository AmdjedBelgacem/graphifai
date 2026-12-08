"use client";

import { useParams } from "next/navigation";
import { Settings } from "lucide-react";
import { MainPane, EmptyState } from "@/components/workbench";
import { GeneralSection } from "@/components/dashboard/settings/GeneralSection";
import { RolesSection } from "@/components/dashboard/settings/RolesSection";
import { ProfileSection } from "@/components/dashboard/settings/ProfileSection";
import { AccountSection } from "@/components/dashboard/settings/AccountSection";
import { SecuritySection } from "@/components/dashboard/settings/SecuritySection";
import { AIProvidersSection } from "@/components/dashboard/settings/AIProvidersSection";
import { KaggleSection } from "@/components/dashboard/settings/KaggleSection";
import { DangerSection } from "@/components/dashboard/settings/DangerSection";

/** One settings section. Each section renders its own MainPane (its save button sits in the header). */
export default function SettingsSectionPage() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const section = params.section as string;
  const back = { href: `/w/${slug}/settings`, label: "Settings" };

  switch (section) {
    case "general":
      return <GeneralSection slug={slug} back={back} />;
    case "roles":
      return <RolesSection slug={slug} back={back} />;
    case "profile":
      return <ProfileSection back={back} />;
    case "account":
      return <AccountSection back={back} />;
    case "security":
      return <SecuritySection back={back} />;
    case "ai-providers":
      return <AIProvidersSection back={back} />;
    case "kaggle":
      return <KaggleSection back={back} />;
    case "danger-zone":
      return <DangerSection slug={slug} back={back} />;
    default:
      return (
        <MainPane title="Settings" back={back}>
          <EmptyState icon={Settings} title="No such section" description="Pick a section from the list." />
        </MainPane>
      );
  }
}
