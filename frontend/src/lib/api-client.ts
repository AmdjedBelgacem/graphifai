const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1";

interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  params?: Record<string, string | number | boolean | undefined>;
}

export class ApiClient {
  private baseUrl: string;
  private authToken: string | null = null;
  private isRefreshing = false;
  private refreshQueue: Array<{
    resolve: (token: string) => void;
    reject: (err: unknown) => void;
  }> = [];

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  setAuthToken(token: string | null) {
    this.authToken = token;
  }

  /**
   * The token to send. Until AuthSync hands one over (its effect runs after the
   * first children's effects), fall back to the persisted auth store, so the
   * first requests of a page load are not sent without a token and 401.
   */
  private currentToken(): string | null {
    if (this.authToken) return this.authToken;
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(window.localStorage.getItem("graphifai-auth") || "null")?.state?.accessToken ?? null;
    } catch {
      return null;
    }
  }

  private async refreshAccessToken(): Promise<string> {
    const { refreshToken, setTokens, logout } = await import("@/stores/authStore").then(
      (m) => m.useAuthStore.getState(),
    );
    if (!refreshToken) throw new Error("No refresh token");

    const response = await fetch(`${this.baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    if (!response.ok) {
      this.setAuthToken(null);
      logout();
      if (typeof window !== "undefined") {
        window.location.href = "/login";
      }
      throw new Error("Session expired. Please log in again.");
    }

    const data = await response.json();
    setTokens(data.access_token, data.refresh_token);
    this.setAuthToken(data.access_token);
    return data.access_token;
  }

  private async handleRefresh(): Promise<string> {
    if (this.isRefreshing) {
      return new Promise<string>((resolve, reject) => {
        this.refreshQueue.push({ resolve, reject });
      });
    }

    this.isRefreshing = true;
    try {
      const token = await this.refreshAccessToken();
      this.refreshQueue.forEach((q) => q.resolve(token));
      this.refreshQueue = [];
      return token;
    } catch (err) {
      this.refreshQueue.forEach((q) => q.reject(err));
      this.refreshQueue = [];
      throw err;
    } finally {
      this.isRefreshing = false;
    }
  }

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const { method = "GET", body, headers = {}, params } = options;

    let url = `${this.baseUrl}${path}`;
    if (params) {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          searchParams.set(key, String(value));
        }
      });
      const qs = searchParams.toString();
      if (qs) url += `?${qs}`;
    }

    const configHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      ...headers,
    };

    const sentToken = this.currentToken();
    if (sentToken) {
      configHeaders["Authorization"] = `Bearer ${sentToken}`;
    }

    const config: RequestInit = {
      method,
      headers: configHeaders,
      credentials: "include",
    };

    if (body && method !== "GET") {
      config.body = JSON.stringify(body);
    }

    let response = await fetch(url, config);

    if (response.status === 401 && sentToken) {
      try {
        const newToken = await this.handleRefresh();
        configHeaders["Authorization"] = `Bearer ${newToken}`;
        response = await fetch(url, { ...config, headers: configHeaders });
      } catch {
        throw new ApiError(401, "Session expired. Please log in again.");
      }
    }

    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: "Unknown error" }));
      throw new ApiError(response.status, error.detail || error.message || "Request failed");
    }

    if (response.status === 204) return undefined as T;
    return response.json();
  }

  get<T>(path: string, options?: RequestOptions) {
    return this.request<T>(path, { ...options, method: "GET" });
  }

  post<T>(path: string, options?: RequestOptions) {
    return this.request<T>(path, { ...options, method: "POST" });
  }

  put<T>(path: string, options?: RequestOptions) {
    return this.request<T>(path, { ...options, method: "PUT" });
  }

  patch<T>(path: string, options?: RequestOptions) {
    return this.request<T>(path, { ...options, method: "PATCH" });
  }

  delete<T>(path: string, options?: RequestOptions) {
    return this.request<T>(path, { ...options, method: "DELETE" });
  }

  async upload<T>(path: string, formData: FormData): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {};
    const sentToken = this.currentToken();
    if (sentToken) {
      headers["Authorization"] = `Bearer ${sentToken}`;
    }

    let response = await fetch(url, {
      method: "POST",
      body: formData,
      headers,
      credentials: "include",
    });

    if (response.status === 401 && sentToken) {
      try {
        const newToken = await this.handleRefresh();
        headers["Authorization"] = `Bearer ${newToken}`;
        response = await fetch(url, {
          method: "POST",
          body: formData,
          headers,
          credentials: "include",
        });
      } catch {
        throw new ApiError(401, "Session expired. Please log in again.");
      }
    }

    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: "Upload failed" }));
      throw new ApiError(response.status, error.detail || "Upload failed");
    }
    return response.json();
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const apiClient = new ApiClient(API_BASE);
