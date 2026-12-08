"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { useAuthStore } from "@/stores/authStore";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { Button } from "@/components/ui/button";
import { MainPane, Section, Group, Field, TextInput } from "@/components/workbench";
import { MemberAvatar } from "@/components/dashboard/MemberCard";
import type { Back } from "./GeneralSection";

/** What used to be /profile: your name, email and appearance. */
export function ProfileSection({ back }: { back: Back }) {
  const slug = useParams().workspaceSlug as string;
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [savingName, setSavingName] = useState(false);
  useEffect(() => setDisplayName(user?.displayName ?? ""), [user?.displayName]);

  const saveProfile = async () => {
    const name = displayName.trim();
    if (!user || name.length < 2 || name === user.displayName) return;
    setSavingName(true);
    try {
      await apiClient.patch("/auth/me", { body: { display_name: name } });
      setUser({ ...user, displayName: name });
      toast.success("Profile saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSavingName(false);
    }
  };

  const unchanged = displayName.trim().length < 2 || displayName.trim() === user?.displayName;

  return (
    <MainPane
      title="Profile"
      meta={user?.email}
      back={back}
      actions={
        <Button size="sm" variant="primary" onClick={saveProfile} disabled={savingName || unchanged}>
          {savingName && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Save changes
        </Button>
      }
    >
      <Section title="You" tour="settings-profile-you">
        <form
          className="grid max-w-xl gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            saveProfile();
          }}
        >
          <div className="flex items-center gap-3">
            <MemberAvatar name={user?.displayName || user?.email || "?"} url={user?.avatarUrl} size={48} />
            <p className="text-subhead text-muted-foreground">
              Change your photo, username and time zone in{" "}
              <Link href={`/w/${slug}/settings/account`} className="text-link hover:underline">
                Account
              </Link>
              .
            </p>
          </div>
          <Field label="Display name" htmlFor="profile-name" hint="At least two characters. Shown to your team.">
            <TextInput id="profile-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" />
          </Field>
          <Field label="Email" htmlFor="profile-email" hint="Your sign-in address; it can't be changed here.">
            <TextInput id="profile-email" defaultValue={user?.email || ""} disabled />
          </Field>
        </form>
      </Section>

      <Section title="Appearance" tour="settings-profile-appearance">
        <Group className="flex max-w-xl items-center gap-3 px-4 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-callout text-foreground">Light or dark</p>
            <p className="text-subhead text-muted-foreground">Switch between light and dark mode.</p>
          </div>
          <ThemeToggle />
        </Group>
      </Section>

      <Section title="AI providers" tour="settings-profile-ai">
        <Group className="max-w-xl">
          <Link href={`/w/${slug}/settings/ai-providers`} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-fill">
            <span className="min-w-0 flex-1">
              <span className="block text-callout text-foreground">Your API keys</span>
              <span className="block text-subhead text-muted-foreground">Add, remove or choose the default provider.</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        </Group>
      </Section>
    </MainPane>
  );
}
