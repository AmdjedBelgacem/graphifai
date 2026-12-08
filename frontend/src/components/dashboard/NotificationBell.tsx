"use client";

import type React from "react";

import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Bell, BellDot, CheckCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { Notification } from "@/types";

/** The API sends snake_case (`is_read`, `created_at`); older code expected camelCase. */
type ApiNotification = Notification & { is_read?: boolean; created_at?: string };
const isReadOf = (n: ApiNotification) => n.is_read ?? n.isRead ?? false;
const createdOf = (n: ApiNotification) => n.created_at ?? n.createdAt;

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<React.CSSProperties | null>(null);
  const btnRef = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["notifications"],
    queryFn: () =>
      apiClient.get<{ data: Notification[]; unread_count: number }>("/notifications"),
    refetchInterval: 30_000,
  });

  const markRead = useMutation({
    mutationFn: (id: string) =>
      apiClient.patch(`/notifications/${id}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const markAllRead = useMutation({
    mutationFn: () => apiClient.post("/notifications/read-all"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      toast.success("All notifications marked read");
    },
  });

  const notifications = data?.data ?? [];
  const unreadCount = data?.unread_count ?? 0;

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (btnRef.current && !btnRef.current.contains(e.target as Node)) setOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const handleToggle = () => {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      // In the sidebar (left half) the menu opens to the right of the bell; near the
      // bottom of the screen (the phone's More sheet) above it; otherwise below it.
      if (rect.left < window.innerWidth / 2) {
        setMenuPos({ left: rect.right + 8, bottom: Math.max(8, window.innerHeight - rect.bottom) });
      } else {
        // Keep the whole menu on screen: it is min(340 px, viewport − 16 px) wide.
        const width = Math.min(340, window.innerWidth - 16);
        const right = Math.max(8, Math.min(window.innerWidth - rect.right, window.innerWidth - 8 - width));
        setMenuPos(
          rect.bottom > window.innerHeight / 2
            ? { bottom: window.innerHeight - rect.top + 8, right }
            : { top: rect.bottom + 4, right }
        );
      }
    }
    setOpen(!open);
  };

  return (
    <>
      <div ref={btnRef}>
        <button
          onClick={handleToggle}
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
          aria-expanded={open}
          className="relative flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-fill hover:text-foreground"
        >
          {unreadCount > 0 ? (
            <>
              <BellDot className="h-4 w-4" />
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[14px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold leading-none text-primary-foreground">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            </>
          ) : (
            <Bell className="h-4 w-4" />
          )}
        </button>
      </div>

      {open && menuPos && createPortal(
        <div
          className="fixed z-[9999] w-[min(340px,calc(100vw-16px))] bg-popover overflow-hidden rounded-[14px] shadow-xl ring-1 ring-separator"
          style={menuPos}
          onMouseDown={(e) => e.stopPropagation()}
          role="dialog"
          aria-label="Notifications"
        >
          <div className="flex items-center justify-between px-4 py-2.5 hairline-b">
            <span className="text-section">Notifications</span>
            {unreadCount > 0 && (
              <button
                onClick={() => markAllRead.mutate()}
                className="flex items-center gap-1 text-subhead text-link hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-[min(60dvh,400px)] overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-10 text-center text-callout text-muted-foreground">No notifications yet</div>
            ) : (
              notifications.map((n) => (
                <div key={n.id} className="flex items-start gap-2.5 px-4 py-2.5 transition-colors hairline-b last:shadow-none hover:bg-fill">
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${!isReadOf(n) ? "bg-primary" : "bg-transparent"}`}
                    aria-label={!isReadOf(n) ? "Unread" : undefined}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-callout font-medium text-foreground">{n.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-subhead text-muted-foreground">{n.body}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {new Date(createdOf(n) ?? "").toLocaleDateString("en-US", {
                        month: "short", day: "numeric",
                        hour: "2-digit", minute: "2-digit",
                      })}
                    </p>
                  </div>
                  {!isReadOf(n) && (
                    <button
                      onClick={() => markRead.mutate(n.id)}
                      className="shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-fill-strong hover:text-foreground"
                      aria-label="Mark as read"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
