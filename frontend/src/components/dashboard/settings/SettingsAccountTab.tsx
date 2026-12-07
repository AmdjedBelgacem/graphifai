"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { useAuthStore } from "@/stores/authStore";
import { apiClient } from "@/lib/api-client";
import { TimezonePicker } from "@/components/ui/timezone-picker";
import {
  Check,
  CheckCircle2,
  Loader2,
  Camera,
  Mail,
  Bell,
  Palette,
  User as UserIcon,
  Save,
  AtSign,
  Globe,
  Clock,
  Sparkles,
  Gauge,
  Target,
  BarChart3,
  Users,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";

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
  { key: "training_complete", label: "Training Complete", desc: "When a model finishes training", icon: Gauge },
  { key: "prediction_ready", label: "Prediction Ready", desc: "When a batch prediction completes", icon: Target },
  { key: "dataset_processed", label: "Dataset Processed", desc: "When a dataset analysis finishes", icon: BarChart3 },
  { key: "member_joined", label: "Member Joined", desc: "When someone joins your workspace", icon: Users },
  { key: "email_digest", label: "Weekly Digest", desc: "Summary of workspace activity every Monday", icon: Clock },
];

function ProfileCompletenessCard({ settings }: { settings: UserSettings }) {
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

  return (
    <Card className="border-border/50 overflow-hidden">
      <CardContent className="p-6">
        <div className="flex items-center gap-4">
          <div className="relative h-16 w-16 shrink-0">
            <svg className="h-16 w-16 -rotate-90" viewBox="0 0 36 36">
              <circle cx="18" cy="18" r="15.5" fill="none" stroke="hsl(var(--muted))" strokeWidth="3" />
              <circle
                cx="18" cy="18" r="15.5"
                fill="none"
                stroke="hsl(var(--primary))"
                strokeWidth="3"
                strokeDasharray={`${pct * 0.97} 100`}
                strokeLinecap="round"
                className="transition-all duration-700"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">
              {pct}%
            </span>
          </div>
          <div className="flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-500" />
              <p className="text-sm font-medium text-foreground">Profile Completeness</p>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {items.map((i) => (
                <span key={i.label} className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  {i.done ? (
                    <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <AlertCircle className="h-3 w-3 text-muted-foreground/50" />
                  )}
                  {i.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function SettingsAccountTab() {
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
      setNotifications(data.preferences?.notifications || {
        training_complete: true,
        prediction_ready: true,
        dataset_processed: true,
        member_joined: true,
        email_digest: false,
      });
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

  if (loading) {
    return (
      <Card>
        <CardContent className="p-10 flex items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  const avatarDisplay = avatarPreview || settings?.avatar_url || null;

  return (
    <div className="space-y-5">
      {/* Profile Completeness */}
      {settings && <ProfileCompletenessCard settings={settings} />}

      {/* Profile Card */}
      <Card className="border-border/50 overflow-hidden">
        <div className="px-6 py-4 border-b border-border/50 bg-muted/20">
          <div className="flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-muted-foreground" />
            <h3 className="text-sm font-medium text-foreground">Profile</h3>
          </div>
        </div>
        <CardContent className="p-6 space-y-6">
          {/* Avatar Section */}
          <div className="flex items-center gap-5">
            <button
              onClick={handleAvatarClick}
              className="relative group h-20 w-20 rounded-2xl bg-muted flex items-center justify-center overflow-hidden shrink-0 transition-all duration-200 hover:ring-2 hover:ring-primary/30 hover:ring-offset-2 hover:ring-offset-background"
            >
              {avatarDisplay ? (
                <img
                  src={avatarDisplay}
                  alt="Avatar"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-2xl font-bold text-muted-foreground">
                  {user?.displayName?.charAt(0)?.toUpperCase() || user?.email?.charAt(0)?.toUpperCase() || "U"}
                </span>
              )}
              <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-smooth flex items-center justify-center rounded-2xl">
                {uploadingAvatar ? (
                  <Loader2 className="h-5 w-5 text-white animate-spin" />
                ) : (
                  <Camera className="h-5 w-5 text-white" />
                )}
              </div>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              className="hidden"
              onChange={handleAvatarChange}
            />
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">Profile Photo</p>
              <p className="text-xs text-muted-foreground">PNG, JPG, GIF or WebP. Max 5MB.</p>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs mt-1"
                onClick={handleAvatarClick}
                disabled={uploadingAvatar}
              >
                {uploadingAvatar ? (
                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                ) : (
                  <Camera className="h-3 w-3 mr-1" />
                )}
                {avatarDisplay ? "Change" : "Upload"}
              </Button>
            </div>
          </div>

          {/* Form Fields */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Display Name</label>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your name"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Username</label>
                <div className="relative">
                  <AtSign className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/50" />
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="username"
                    className="pl-10"
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Letters, numbers, underscores and hyphens only
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">Email</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/50" />
                <Input
                  value={settings?.email || ""}
                  disabled
                  className="pl-10 bg-muted/30"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">
                Bio
                <span className="text-xs text-muted-foreground ml-1.5 tabular-nums">{bio.length}/500</span>
              </label>
              <Textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Tell us about yourself..."
                rows={3}
                maxLength={500}
                className="resize-none"
              />
            </div>

            {/* Timezone */}
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">Timezone</label>
              <TimezonePicker value={timezone} onChange={setTimezone} />
            </div>
          </div>

          {/* Appearance */}
          <div className="flex items-center justify-between py-3 px-4 rounded-xl bg-muted/30 border border-border/30">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted">
                <Palette className="h-4 w-4 text-muted-foreground" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Appearance</p>
                <p className="text-xs text-muted-foreground">Switch between light and dark mode</p>
              </div>
            </div>
            <ThemeToggle />
          </div>

          {/* Save */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {saved && (
                <span className="flex items-center gap-1 text-emerald-500 dark:text-emerald-400 animate-in fade-in-0 slide-in-from-left-1">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Changes saved
                </span>
              )}
            </div>
            <Button onClick={handleSave} disabled={saving} size="sm">
              {saving ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="mr-1.5 h-3.5 w-3.5" />
              )}
              {saved ? "Saved" : "Save Changes"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Notification Preferences */}
      <Card className="border-border/50 overflow-hidden">
        <div className="px-6 py-4 border-b border-border/50 bg-muted/20">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-muted-foreground" />
            <h3 className="text-sm font-medium text-foreground">Notifications</h3>
          </div>
        </div>
        <CardContent className="p-6 space-y-1">
          {NOTIFICATION_ITEMS.map((item) => (
            <div key={item.key}>
              <div className="flex items-center justify-between py-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <item.icon className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-foreground">{item.label}</p>
                    <p className="text-xs text-muted-foreground">{item.desc}</p>
                  </div>
                </div>
                <Switch
                  checked={!!notifications[item.key]}
                  onCheckedChange={(checked) => setNotifications((prev) => ({ ...prev, [item.key]: checked }))}
                />
              </div>
              <div className="h-px bg-border/50 last:hidden" />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
