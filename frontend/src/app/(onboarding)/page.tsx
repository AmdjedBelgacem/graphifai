import Link from "next/link";

export default function OnboardingPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8">
      <h1 className="text-3xl font-bold">Welcome to Graphifai</h1>
      <p className="text-muted-foreground">Create a workspace or join an existing one</p>
      <div className="flex gap-4">
        <Link
          href="/onboarding/create"
          className="rounded-md bg-primary px-6 py-3 text-primary-foreground hover:bg-primary/90"
        >
          Create Workspace
        </Link>
        <Link
          href="/onboarding/join"
          className="rounded-md border border-input bg-background px-6 py-3 hover:bg-accent"
        >
          Join Workspace
        </Link>
      </div>
    </div>
  );
}
