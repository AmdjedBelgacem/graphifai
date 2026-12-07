"use client";

import { useAuthStore } from "@/stores/authStore";
import { apiClient } from "@/lib/api-client";
import { useRouter } from "next/navigation";
import { useCallback } from "react";

export function useAuth() {
  const { user, accessToken, isAuthenticated, setUser, logout, setTokens } = useAuthStore();
  const router = useRouter();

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
    };
  }

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiClient.post<{
        access_token: string;
        refresh_token: string;
      }>("/auth/login", { body: { email, password } });
      setTokens(res.access_token, res.refresh_token);
      apiClient.setAuthToken(res.access_token);
      const me = await apiClient.get<any>("/auth/me");
      setUser(mapUser(me));
      router.push("/onboarding");
    },
    [router, setTokens, setUser],
  );

  const logoutUser = useCallback(async () => {
    try {
      await apiClient.post("/auth/logout");
    } catch {}
    apiClient.setAuthToken(null);
    logout();
    router.push("/login");
  }, [router, logout]);

  return { user, accessToken, isAuthenticated, login, logout: logoutUser };
}
