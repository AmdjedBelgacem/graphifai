"use client";

import { useState, useEffect, useCallback } from "react";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Globe, Loader2, LogOut, Monitor, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { MainPane, Section, Group, Field, TextInput, Tag, RowDot } from "@/components/workbench";
import type { Back } from "./GeneralSection";

interface Session {
  id: string;
  ip_address: string | null;
  user_agent: string | null;
  device_name: string | null;
  is_active: boolean;
  created_at: string;
  last_used_at: string | null;
}

interface LoginHistoryItem {
  id: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

function timeAgo(date: string): string {
  const parsed = new Date(date);
  if (isNaN(parsed.getTime())) return "just now";
  const seconds = Math.floor((Date.now() - parsed.getTime()) / 1000);
  if (seconds < 60) return seconds + " s ago";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + " min ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + " h ago";
  const days = Math.floor(hours / 24);
  return days + " d ago";
}

function deviceIcon(name: string | null) {
  if (!name) return Monitor;
  const lower = name.toLowerCase();
  if (lower.includes("iphone") || lower.includes("android")) return Smartphone;
  return Monitor;
}

function formatUA(ua: string | null): string {
  if (!ua) return "Unknown device";
  if (ua.includes("Chrome/")) return "Chrome";
  if (ua.includes("Firefox/")) return "Firefox";
  if (ua.includes("Safari/") && !ua.includes("Chrome")) return "Safari";
  if (ua.includes("Edg/")) return "Edge";
  return "Browser";
}

const STRENGTH_LABEL = ["", "Weak", "Fair", "Good", "Strong", "Excellent"];
const STRENGTH_COLOR = ["", "bg-destructive", "bg-warning", "bg-warning", "bg-success", "bg-success"];

export function SecuritySection({ back }: { back: Back }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [revokingAll, setRevokingAll] = useState(false);

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showOld, setShowOld] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);

  const passwordsMatch = newPassword === confirmPassword;
  const newPasswordValid = newPassword.length >= 8;
  const canChangePassword = oldPassword && newPasswordValid && passwordsMatch && !changingPassword;

  const passwordStrength = (() => {
    if (!newPassword) return 0;
    let score = 0;
    if (newPassword.length >= 8) score++;
    if (newPassword.length >= 12) score++;
    if (/[A-Z]/.test(newPassword)) score++;
    if (/[0-9]/.test(newPassword)) score++;
    if (/[^A-Za-z0-9]/.test(newPassword)) score++;
    return score;
  })();

  const fetchSessions = useCallback(async () => {
    try {
      const data = await apiClient.get<Session[]>("/auth/me/sessions");
      setSessions(Array.isArray(data) ? data : []);
    } catch {}
    setLoadingSessions(false);
  }, []);

  const fetchLoginHistory = useCallback(async () => {
    try {
      const data = await apiClient.get<LoginHistoryItem[]>("/auth/me/login-history");
      setLoginHistory(Array.isArray(data) ? data : []);
    } catch {}
    setLoadingHistory(false);
  }, []);

  useEffect(() => {
    fetchSessions();
    fetchLoginHistory();
  }, [fetchSessions, fetchLoginHistory]);

  const handleChangePassword = async () => {
    if (!canChangePassword) return;
    setChangingPassword(true);
    try {
      await apiClient.post("/auth/change-password", {
        body: { old_password: oldPassword, new_password: newPassword },
      });
      setShowPasswordModal(false);
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password changed successfully");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to change password";
      toast.error(msg);
    } finally {
      setChangingPassword(false);
    }
  };

  const handleRevokeSession = async () => {
    if (!revokeId) return;
    setRevoking(true);
    try {
      await apiClient.delete(`/auth/me/sessions/${revokeId}`);
      setSessions(sessions.map((s) => (s.id === revokeId ? { ...s, is_active: false } : s)));
      setRevokeId(null);
      toast.success("Session revoked");
    } catch {
      toast.error("Failed to revoke session");
    } finally {
      setRevoking(false);
    }
  };

  const handleRevokeAll = async () => {
    setRevokingAll(true);
    try {
      await apiClient.delete("/auth/me/sessions");
      setSessions(sessions.map((s) => ({ ...s, is_active: false })));
      toast.success("Other sessions revoked");
    } catch {
      toast.error("Failed to revoke sessions");
    } finally {
      setRevokingAll(false);
    }
  };

  const activeSessions = sessions.filter((s) => s.is_active);

  return (
    <MainPane title="Security" meta="Your password, where you are signed in, and recent sign-ins" back={back}>
      <Section title="Password" tour="settings-password">
        <Group className="flex max-w-2xl flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-callout text-foreground">Account password</p>
            <p className="text-subhead text-muted-foreground">Use a strong, unique password with at least 8 characters.</p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setShowPasswordModal(true)}>
            Change password…
          </Button>
        </Group>
      </Section>

      <Section
        tour="settings-sessions"
        title="Active sessions"
        description={activeSessions.length > 0 ? `${activeSessions.length} active` : undefined}
        actions={
          activeSessions.length > 1 && (
            <Button size="sm" variant="ghost" onClick={handleRevokeAll} disabled={revokingAll}>
              {revokingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
              Revoke others
            </Button>
          )
        }
      >
        <Group rows className="max-w-2xl">
          {loadingSessions ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-10 rounded-[8px]" />
              <Skeleton className="h-10 rounded-[8px]" />
            </div>
          ) : sessions.length > 0 ? (
            sessions.map((s) => {
              const DeviceIcon = deviceIcon(s.device_name);
              const isActive = s.is_active;
              return (
                <div key={s.id} className={cn("flex items-center gap-3 px-4 py-2.5", !isActive && "opacity-60")}>
                  <DeviceIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-callout text-foreground">{s.device_name || formatUA(s.user_agent)}</span>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-subhead text-muted-foreground">
                        <RowDot tone={isActive ? "success" : "muted"} />
                        {isActive ? "Active" : "Signed out"}
                      </span>
                    </div>
                    <p className="truncate text-subhead tabular-nums text-muted-foreground">
                      {s.ip_address || "Unknown IP"} · {formatUA(s.user_agent)}
                      {s.created_at && ` · ${timeAgo(s.created_at)}`}
                    </p>
                  </div>
                  {isActive && (
                    <Button size="sm" variant="ghost" onClick={() => setRevokeId(s.id)} aria-label="Revoke session">
                      <LogOut className="h-3.5 w-3.5" />
                      <span className="hidden @xl:inline">Revoke</span>
                    </Button>
                  )}
                </div>
              );
            })
          ) : (
            <p className="px-4 py-8 text-center text-callout text-muted-foreground">No sessions found.</p>
          )}
        </Group>
      </Section>

      <Section title="Sign-in history" tour="settings-signins">
        <Group rows className="max-w-2xl">
          {loadingHistory ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-10 rounded-[8px]" />
              <Skeleton className="h-10 rounded-[8px]" />
            </div>
          ) : loginHistory.length > 0 ? (
            loginHistory.map((item, idx) => (
              <div key={item.id} className="flex items-center gap-3 px-4 py-2.5">
                <Globe className={cn("h-4 w-4 shrink-0", idx === 0 ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-callout text-foreground">{formatUA(item.user_agent)}</span>
                    {idx === 0 && <Tag tone="primary">Latest</Tag>}
                  </div>
                  <p className="truncate text-subhead tabular-nums text-muted-foreground">{item.ip_address || "Unknown IP"}</p>
                </div>
                <span className="shrink-0 text-subhead tabular-nums text-muted-foreground">{timeAgo(item.created_at)}</span>
              </div>
            ))
          ) : (
            <p className="px-4 py-8 text-center text-callout text-muted-foreground">No sign-ins recorded yet.</p>
          )}
        </Group>
      </Section>

      <ConfirmDialog
        open={!!revokeId}
        onOpenChange={(open) => !open && setRevokeId(null)}
        title="Revoke Session"
        description="This will log the device out. They will need to sign in again."
        confirmLabel="Revoke"
        confirmVariant="destructive"
        onConfirm={handleRevokeSession}
        loading={revoking}
      />

      <ConfirmDialog
        open={showPasswordModal}
        onOpenChange={(open) => {
          setShowPasswordModal(open);
          if (!open) {
            setOldPassword("");
            setNewPassword("");
            setConfirmPassword("");
          }
        }}
        title="Change Password"
        description="Enter your current password and choose a new one."
        confirmLabel="Change Password"
        confirmVariant="default"
        onConfirm={handleChangePassword}
        loading={changingPassword}
      >
        <div className="space-y-4 pt-3">
          <Field label="Current password" htmlFor="pw-old">
            <div className="relative">
              <TextInput
                id="pw-old"
                type={showOld ? "text" : "password"}
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                placeholder="Enter current password"
                autoComplete="current-password"
                className="pr-9"
              />
              <button
                type="button"
                onClick={() => setShowOld(!showOld)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={showOld ? "Hide password" : "Show password"}
              >
                {showOld ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>
          <Field label="New password" htmlFor="pw-new">
            <div className="relative">
              <TextInput
                id="pw-new"
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                className="pr-9"
              />
              <button
                type="button"
                onClick={() => setShowNew(!showNew)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={showNew ? "Hide password" : "Show password"}
              >
                {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {newPassword && (
              <div className="flex items-center gap-2 pt-1">
                <div className="flex flex-1 gap-1">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className={cn("h-1 flex-1 rounded-full", i <= passwordStrength ? STRENGTH_COLOR[passwordStrength] : "bg-fill-strong")} />
                  ))}
                </div>
                <span className="text-subhead text-muted-foreground">{STRENGTH_LABEL[passwordStrength]}</span>
              </div>
            )}
          </Field>
          <Field label="Confirm new password" htmlFor="pw-confirm">
            <TextInput
              id="pw-confirm"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              autoComplete="new-password"
            />
            {confirmPassword && !passwordsMatch && (
              <p className="flex items-center gap-1 text-subhead text-destructive">
                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Passwords do not match
              </p>
            )}
            {confirmPassword && passwordsMatch && newPasswordValid && (
              <p className="flex items-center gap-1 text-subhead text-success">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Passwords match
              </p>
            )}
          </Field>
        </div>
      </ConfirmDialog>
    </MainPane>
  );
}
