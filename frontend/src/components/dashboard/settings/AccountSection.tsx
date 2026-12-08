"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { AlertCircle, AtSign, Camera, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { TimezonePicker } from "@/components/ui/timezone-picker";
import { useAuthStore } from "@/stores/authStore";
import { apiClient } from "@/lib/api-client";
import { MainPane, Section, Group, Field, TextInput, TextArea, InlineBar } from "@/components/workbench";
import type { Back } from "./GeneralSection";

interface UserSettings {
  id: string;
  email: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  preferences: {
    timezone?: string;
    notifications?: {
      training_complete?: boolean;
      prediction_ready?: boolean;
      dataset_processed?: boolean;
      member_joined?: boolean;
      email_digest?: boolean;
    };
  };
}

const NOTIFICATION_ITEMS = [
  { key: "training_complete", label: "Training complete", desc: "When a model finishes training" },
  { key: "prediction_ready", label: "Prediction ready", desc: "When a batch prediction completes" },
  { key: "dataset_processed", label: "Dataset processed", desc: "When a dataset analysis finishes" },
  { key: "member_joined", label: "Member joined", desc: "When someone joins your workspace" },
  { key: "email_digest", label: "Weekly digest", desc: "Summary of workspace activity every Monday" },
];

function completeness(settings: UserSettings) {
  const items = [
    { label: "Display name set", done: !!settings.display_name && settings.display_name.length > 0, weight: 20 },
    { label: "Username set", done: !!settings.username && settings.username.length > 0, weight: 15 },
    { label: "Bio written", done: !!settings.bio, weight: 15 },
    { label: "Avatar uploaded", done: !!settings.avatar_url, weight: 20 },
    { label: "AI provider configured", done: settings.preferences?.notifications !== undefined, weight: 15 },
    { label: "Timezone set", done: !!settings.preferences?.timezone, weight: 5 },
    { label: "Notifications configured", done: !!settings.preferences?.notifications, weight: 10 },
  ];
  const pct = Math.round(items.reduce((sum, i) => sum + (i.done ? i.weight : 0), 0));
  return { items, pct };
}

export function AccountSection({ back }: { back: Back }) {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);

  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [notifications, setNotifications] = useState<Record<string, boolean>>({
    training_complete: true,
    prediction_ready: true,
    dataset_processed: true,
    member_joined: true,
    email_digest: false,
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchSettings = useCallback(async () => {
    try {
      const data = await apiClient.get<UserSettings>("/auth/me");
      setSettings(data);
      setDisplayName(data.display_name);
      setUsername(data.username);
      setBio(data.bio || "");
      setTimezone(data.preferences?.timezone || "UTC");
      setNotifications(
        data.preferences?.notifications || {
          training_complete: true,
          prediction_ready: true,
          dataset_processed: true,
          member_joined: true,
          email_digest: false,
        }
      );
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const handleAvatarClick = () => {
    fileInputRef.current?.click();
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error("Avatar must be under 5MB");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => setAvatarPreview(reader.result as string);
    reader.readAsDataURL(file);

    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const result = await apiClient.upload<{ avatar_url: string }>("/auth/me/avatar", formData);
      if (user) {
        setUser({ ...user, avatarUrl: result.avatar_url });
      }
      toast.success("Avatar updated");
    } catch {
      toast.error("Failed to upload avatar");
      setAvatarPreview(null);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    try {
      await apiClient.patch("/auth/me", {
        body: {
          display_name: displayName.trim() || undefined,
          username: username.trim() || undefined,
          bio: bio.trim() || null,
          preferences: {
            timezone,
            notifications,
          },
        },
      });
      if (user) {
        setUser({ ...user, displayName: displayName.trim() || user.displayName });
      }
      setSaved(true);
      toast.success("Profile saved");
      setTimeout(() => setSaved(false), 2000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save profile";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const avatarDisplay = avatarPreview || settings?.avatar_url || null;
  const done = settings ? completeness(settings) : null;

  return (
    <MainPane
      title="Account"
      meta={settings?.email ?? user?.email}
      back={back}
      actions={
        <Button size="sm" variant="primary" onClick={handleSave} disabled={saving || loading}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : saved ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
          {saved ? "Saved" : "Save changes"}
        </Button>
      }
    >
      {loading ? (
        <>
          <Skeleton className="h-20 rounded-[12px]" />
          <Skeleton className="h-64 rounded-[12px]" />
        </>
      ) : (
        <>
          {done && (
            <Section tour="settings-account-completeness" title="Profile completeness" description={`${done.pct}% complete`}>
              <div className="max-w-xl space-y-3">
                <InlineBar value={done.pct / 100} />
                <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {done.items.map((i) => (
                    <li key={i.label} className="flex items-center gap-1.5 text-subhead text-muted-foreground">
                      {i.done ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 text-muted-foreground/60" aria-hidden="true" />
                      )}
                      {i.label}
                      <span className="sr-only">{i.done ? "(done)" : "(to do)"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Section>
          )}

          <Section title="Photo" tour="settings-account-photo">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={handleAvatarClick}
                className="group relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-fill-strong"
                aria-label="Change photo"
              >
                {avatarDisplay ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarDisplay} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-[22px] font-semibold text-muted-foreground">
                    {user?.displayName?.charAt(0)?.toUpperCase() || user?.email?.charAt(0)?.toUpperCase() || "U"}
                  </span>
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                  {uploadingAvatar ? (
                    <Loader2 className="h-5 w-5 animate-spin text-primary-foreground" />
                  ) : (
                    <Camera className="h-5 w-5 text-primary-foreground" />
                  )}
                </span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="hidden"
                onChange={handleAvatarChange}
              />
              <div className="space-y-1.5">
                <p className="text-subhead text-muted-foreground">PNG, JPG, GIF or WebP, up to 5 MB.</p>
                <Button size="sm" variant="secondary" onClick={handleAvatarClick} disabled={uploadingAvatar}>
                  {uploadingAvatar ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                  {avatarDisplay ? "Change" : "Upload"}
                </Button>
              </div>
            </div>
          </Section>

          <Section title="About you" tour="settings-account-about">
            <div className="grid max-w-xl gap-5 @xl:grid-cols-2">
              <Field label="Display name" htmlFor="acct-name">
                <TextInput id="acct-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your name" />
              </Field>
              <Field label="Username" htmlFor="acct-username" hint="Letters, numbers, underscores and hyphens">
                <div className="relative">
                  <AtSign className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <TextInput id="acct-username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" className="pl-8" />
                </div>
              </Field>
              <Field label="Email" htmlFor="acct-email" className="@xl:col-span-2">
                <TextInput id="acct-email" value={settings?.email || ""} disabled />
              </Field>
              <Field
                label="Bio"
                htmlFor="acct-bio"
                className="@xl:col-span-2"
                hint={<span className="tabular-nums">{bio.length}/500</span>}
              >
                <TextArea
                  id="acct-bio"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Tell us about yourself…"
                  rows={3}
                  maxLength={500}
                  className="resize-none"
                />
              </Field>
              <Field label="Time zone" className="@xl:col-span-2">
                <TimezonePicker value={timezone} onChange={setTimezone} />
              </Field>
            </div>
          </Section>

          <Section title="Appearance">
            <Group className="flex max-w-xl items-center gap-3 px-4 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-callout text-foreground">Light or dark</p>
                <p className="text-subhead text-muted-foreground">Switch between light and dark mode.</p>
              </div>
              <ThemeToggle />
            </Group>
          </Section>

          <Section tour="settings-account-notifications" title="Notifications" description="Saved with the button at the top.">
            <Group rows className="max-w-xl">
              {NOTIFICATION_ITEMS.map((item) => (
                <label key={item.key} className="flex cursor-pointer items-center gap-3 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-callout text-foreground">{item.label}</span>
                    <span className="block text-subhead text-muted-foreground">{item.desc}</span>
                  </span>
                  <Switch
                    checked={!!notifications[item.key]}
                    onCheckedChange={(checked) => setNotifications((prev) => ({ ...prev, [item.key]: checked }))}
                    aria-label={item.label}
                  />
                </label>
              ))}
            </Group>
          </Section>
        </>
      )}
    </MainPane>
  );
}
