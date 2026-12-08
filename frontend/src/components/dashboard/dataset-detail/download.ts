/** Download an authenticated API file (CSV, notebook…) through the browser. */
export async function downloadFromApi(path: string, filename: string, body?: unknown): Promise<void> {
  const token = (await import("@/stores/authStore")).useAuthStore.getState().accessToken;
  const baseUrl = process.env.NEXT_PUBLIC_API_URL || "/api/v1";
  const res = await fetch(`${baseUrl}${path}`, body === undefined
    ? { headers: { Authorization: `Bearer ${token}` } }
    : { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Download failed" }));
    throw new Error(err.detail || "Download failed");
  }
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
