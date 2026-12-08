"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaceStore } from "@/stores/workspaceStore";

/** The profile now lives in the workspace settings: /w/:slug/settings/profile. */
export default function ProfileRedirect() {
  const router = useRouter();
  const slug = useWorkspaceStore((s) => s.currentWorkspace?.slug);

  useEffect(() => {
    // Wait for the persisted store to load from localStorage before choosing.
    const go = () => {
      const current = useWorkspaceStore.getState().currentWorkspace?.slug;
      router.replace(current ? `/w/${current}/settings/profile` : "/onboarding");
    };
    if (useWorkspaceStore.persist.hasHydrated()) go();
    else return useWorkspaceStore.persist.onFinishHydration(go);
  }, [router, slug]);

  return null;
}
