"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, MailWarning } from "lucide-react";
import { Spinner } from "@/components/auth/AuthPanel";
import { AuthHeading } from "@/components/auth/AuthShell";
import { apiClient, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

type State = { status: "pending" } | { status: "ok" } | { status: "error"; message: string };

export default function VerifyEmailPage() {
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<State>({ status: "pending" });
  const started = useRef(false);

  useEffect(() => {
    // Strict mode mounts effects twice in dev; verify only once.
    if (started.current || !token) return;
    started.current = true;

    apiClient
      .get(`/auth/verify/${encodeURIComponent(token)}`)
      .then(() => setState({ status: "ok" }))
      .catch((err) =>
        setState({
          status: "error",
          message:
            err instanceof ApiError && err.status === 400
              ? "This verification link is invalid or has expired."
              : "We couldn't verify your email. Please try again later.",
        }),
      );
  }, [token]);

  if (state.status === "pending") {
    return (
      <div className="flex flex-col items-start gap-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-primary/10 text-primary">
          <Spinner className="h-5 w-5" />
        </span>
        <AuthHeading title="Verifying your email…" description="This only takes a moment." />
      </div>
    );
  }

  return (
    <div key={state.status}>
      {state.status === "ok" ? (
        <AuthHeading
          icon={CheckCircle2}
          tone="success"
          title="Email verified"
          description="Your email address is confirmed. Sign in to create or join a workspace."
        />
      ) : (
        <AuthHeading icon={MailWarning} tone="destructive" title="Verification failed" description={state.message} />
      )}
      <Button asChild size="lg" className="w-full">
        <Link href="/login">Continue to sign in</Link>
      </Button>
    </div>
  );
}
