"use client";

import { apiClient } from "@/lib/api-client";
import { getPlatform } from "@/lib/platform";

/**
 * Put a file on an upload form. Locally the file goes in the form itself. On the hosted
 * deployment a request may carry at most 4.5 MB, so the file is sent straight to storage with a
 * signed URL from the API, and the form carries only the key it returned (`fields.key`).
 */
export async function attachFile(
  form: FormData,
  slug: string,
  file: File,
  fields: { file: string; key: string; filename?: string }
): Promise<void> {
  const platform = await getPlatform().catch(() => null);
  if (!platform?.features.direct_upload) {
    form.append(fields.file, file);
    return;
  }
  const maxMb = platform.limits.upload_mb_max;
  if (file.size > maxMb * 1024 * 1024) {
    throw new Error(`${file.name} is ${(file.size / 1024 / 1024).toFixed(0)} MB; files can be at most ${maxMb} MB here.`);
  }
  const signed = await apiClient.post<{ upload_url: string; upload_key: string }>(
    `/workspaces/${slug}/datasets/upload-url`,
    { body: { filename: file.name } }
  );
  const put = await fetch(signed.upload_url, {
    method: "PUT",
    body: file,
    headers: { "content-type": file.type || "application/octet-stream", "x-upsert": "true" },
  });
  if (!put.ok) {
    const detail = await put.json().catch(() => null);
    throw new Error(`Upload of ${file.name} failed${detail?.message ? `: ${detail.message}` : ""}.`);
  }
  form.append(fields.key, signed.upload_key);
  if (fields.filename) form.append(fields.filename, file.name);
}
