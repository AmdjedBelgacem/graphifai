"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAuthStore } from "@/stores/authStore";
import { apiClient } from "@/lib/api-client";
import {
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Lock,
  Monitor,
  Smartphone,
  Globe,
  Fingerprint,
  AlertCircle,
  CheckCircle2,
  LogOut,
  History,
} from "lucide-react";
import { toast } from "sonner";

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
  if (seconds < 60) return seconds + "s ago";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + "m ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + "h ago";
  const days = Math.floor(hours / 24);
  return days + "d ago";
}

function deviceIcon(name: string | null) {
  if (!name) return Monitor;
  const lower = name.toLowerCase();
  if (lower.includes("iphone") || lower.includes("android")) return Smartphone;
  if (lower.includes("ipad")) return Monitor;
  if (lower.includes("macos") || lower.includes("mac")) return Monitor;
  if (lower.includes("windows")) return Monitor;
  if (lower.includes("linux")) return Monitor;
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

export function SettingsSecurityTab() {
  const user = useAuthStore((s) => s.user);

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

  const strengthLabel = ["", "Weak", "Fair", "Good", "Strong", "Excellent"][passwordStrength];
  const strengthColor = ["", "bg-destructive", "bg-orange-500", "bg-amber-500", "bg-emerald-500", "bg-emerald-500"][passwordStrength];

  const fetchSessions = useCallback(async () => {
    try {
      const data = await apiClient.get<Session[]>("/auth/me/sessions");
      setSessions(data);
    } catch {}
    setLoadingSessions(false);
  }, []);

  const fetchLoginHistory = useCallback(async () => {
    try {
      const data = await apiClient.get<LoginHistoryItem[]>("/auth/me/login-history");
      setLoginHistory(data);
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
    <div className="space-y-5">
      {/* Password */}
      <Card className="border-border/50 overflow-hidden">
        <div className="px-6 py-4 border-b border-border/50 bg-muted/20">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-muted-foreground" />
            <h3 className="text-sm font-medium text-foreground">Password</h3>
          </div>
        </div>
        <CardContent className="p-6">
          <div className="flex items-start justify-between">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">Account Password</p>
              <p className="text-xs text-muted-foreground">
                Use a strong, unique password with at least 8 characters.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowPasswordModal(true)}
            >
              Change Password
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Active Sessions */}
      <Card className="border-border/50 overflow-hidden">
        <div className="px-6 py-4 border-b border-border/50 bg-muted/20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Monitor className="h-4 w-4 text-muted-foreground" />
              <h3 className="text-sm font-medium text-foreground">Active Sessions</h3>
              {activeSessions.length > 0 && (
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  {activeSessions.length}
                </Badge>
              )}
            </div>
            {activeSessions.length > 1 && (
              <Button
                variant="ghost"
                size="sm"
                className="text-xs h-7 text-muted-foreground"
                onClick={handleRevokeAll}
                disabled={revokingAll}
              >
                {revokingAll ? (
                  <Loader2 className="h-3 w-3 animate-spin mr-1" />
                ) : (
                  <LogOut className="h-3 w-3 mr-1" />
                )}
                Revoke others
              </Button>
            )}
          </div>
        </div>
        <CardContent className="p-6 space-y-3">
          {loadingSessions ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : sessions.length > 0 ? (
            sessions.map((s) => {
              const DeviceIcon = deviceIcon(s.device_name);
              const isActive = s.is_active;
              return (
                <div
                  key={s.id}
                  className={`rounded-xl border p-3.5 flex items-center justify-between transition-all ${
                    isActive ? "border-border/50" : "border-border/20 opacity-50"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      isActive ? "bg-emerald-500/10" : "bg-muted"
                    }`}>
                      <DeviceIcon className={`h-4 w-4 ${isActive ? "text-emerald-500 dark:text-emerald-400" : "text-muted-foreground"}`} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-foreground truncate">
                          {s.device_name || formatUA(s.user_agent)}
                        </p>
                        {isActive && (
                          <Badge variant="success" className="text-[10px] px-1.5 py-0">Active</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground truncate">
                        {s.ip_address || "Unknown IP"} &middot; {formatUA(s.user_agent)}
                        {s.created_at && ` \u2022 ${timeAgo(s.created_at)}`}
                      </p>
                    </div>
                  </div>
                  {isActive && (
                    <button
                      onClick={() => setRevokeId(s.id)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-smooth"
                      title="Revoke session"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })
          ) : (
            <p className="text-sm text-muted-foreground text-center py-4">No sessions found</p>
          )}
        </CardContent>
      </Card>

      {/* Login History */}
      <Card className="border-border/50 overflow-hidden">
        <div className="px-6 py-4 border-b border-border/50 bg-muted/20">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-muted-foreground" />
            <h3 className="text-sm font-medium text-foreground">Login History</h3>
          </div>
        </div>
        <CardContent className="p-6">
          {loadingHistory ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : loginHistory.length > 0 ? (
            <div className="space-y-3">
              {loginHistory.map((item, idx) => (
                <div key={item.id} className="flex items-start gap-3">
                  <div className="flex flex-col items-center">
                    <div className={`flex h-8 w-8 items-center justify-center rounded-full ${
                      idx === 0 ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                    }`}>
                      <Globe className="h-3.5 w-3.5" />
                    </div>
                    {idx < loginHistory.length - 1 && (
                      <div className="w-px flex-1 bg-border/50 my-1" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 pb-3">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-foreground">
                        {formatUA(item.user_agent)}
                      </p>
                      {idx === 0 && (
                        <Badge variant="default" className="text-[10px] px-1.5 py-0">Current</Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {item.ip_address || "Unknown IP"} &middot; {timeAgo(item.created_at)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground text-center py-4">No login history yet</p>
          )}
        </CardContent>
      </Card>

      {/* 2FA */}
      <Card className="border-border/50 overflow-hidden">
        <div className="px-6 py-4 border-b border-border/50 bg-muted/20">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-muted-foreground" />
            <h3 className="text-sm font-medium text-foreground">Two-Factor Authentication</h3>
          </div>
        </div>
        <CardContent className="p-6">
          <div className="flex items-start justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium text-foreground">Authenticator App</p>
                <Badge variant="outline" className="text-[10px]">Coming Soon</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Add an extra layer of security with TOTP-based 2FA via authenticator app.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled
              onClick={() => toast.info("Coming soon — 2FA setup not yet available")}
            >
              <Fingerprint className="h-3.5 w-3.5 mr-1.5" />
              Enable
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Revoke Session Dialog */}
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

      {/* Change Password Modal */}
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
          <div className="space-y-2">
            <label className="text-xs font-medium text-foreground">Current Password</label>
            <div className="relative">
              <Input
                type={showOld ? "text" : "password"}
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                placeholder="Enter current password"
                className="h-9 text-sm pr-9"
              />
              <button
                type="button"
                onClick={() => setShowOld(!showOld)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-smooth"
              >
                {showOld ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-medium text-foreground">New Password</label>
            <div className="relative">
              <Input
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min. 8 characters"
                className="h-9 text-sm pr-9"
              />
              <button
                type="button"
                onClick={() => setShowNew(!showNew)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-smooth"
              >
                {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {newPassword && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className="flex-1 flex gap-1">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div
                        key={i}
                        className={`h-1 flex-1 rounded-full transition-smooth ${
                          i <= passwordStrength ? strengthColor : "bg-muted"
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] text-muted-foreground">{strengthLabel}</span>
                </div>
              </div>
            )}
          </div>
          <div className="space-y-2">
            <label className="text-xs font-medium text-foreground">Confirm New Password</label>
            <Input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              className="h-9 text-sm"
            />
            {confirmPassword && !passwordsMatch && (
              <p className="text-xs text-destructive flex items-center gap-1">
                <AlertCircle className="h-3 w-3" />
                Passwords do not match
              </p>
            )}
            {confirmPassword && passwordsMatch && newPasswordValid && (
              <p className="text-xs text-emerald-500 dark:text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" />
                Passwords match
              </p>
            )}
          </div>
        </div>
      </ConfirmDialog>
    </div>
  );
}
