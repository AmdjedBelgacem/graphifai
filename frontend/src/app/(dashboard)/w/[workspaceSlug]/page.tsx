import { redirect } from "next/navigation";

/** The workspace root has no page of its own: it opens the Studio Overview. */
export default async function Page({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = await params;
  redirect(`/w/${workspaceSlug}/studio`);
}
