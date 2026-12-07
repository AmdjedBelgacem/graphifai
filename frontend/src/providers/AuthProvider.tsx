"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { useAuthStore } from "@/stores/authStore";
import { apiClient } from "@/lib/api-client";

function mapUser(raw: any) {
  return {
    id: raw.id,
    email: raw.email,
    username: raw.username,
    displayName: raw.display_name,
    avatarUrl: raw.avatar_url,
    isActive: raw.is_active,
    isVerified: raw.is_verified,
    llmBaseUrl: raw.llm_base_url,
    llmModel: raw.llm_model,
    llmApiKeySet: raw.llm_api_key_set,
    // preferences carries the user's timezone and notification settings;
    // dropping it here would reset them on every /auth/me refresh.
    preferences: raw.preferences ?? undefined,
  };
}

function AuthSync({ children }: { children: ReactNode }) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const setUser = useAuthStore((s) => s.setUser);
  const fetched = useRef(false);

  useEffect(() => {
    apiClient.setAuthToken(accessToken);
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken || fetched.current) return;
    fetched.current = true;
    apiClient.get<any>("/auth/me").then((me) => {
      setUser(mapUser(me));
    }).catch(() => {
      fetched.current = false;
    });
  }, [accessToken, setUser]);

  return <>{children}</>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  return <AuthSync>{children}</AuthSync>;
}
