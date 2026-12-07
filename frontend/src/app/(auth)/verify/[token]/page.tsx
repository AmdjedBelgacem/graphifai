"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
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

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-[360px] space-y-8 text-center">
        <div className="flex flex-col items-center space-y-4">
          {state.status === "pending" && (
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-foreground border-t-transparent" />
          )}
          {state.status === "ok" && <CheckCircle2 className="h-12 w-12 text-emerald-500" />}
          {state.status === "error" && <XCircle className="h-12 w-12 text-destructive" />}

          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {state.status === "pending" && "Verifying your email…"}
            {state.status === "ok" && "Email verified"}
            {state.status === "error" && "Verification failed"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {state.status === "pending" && "This only takes a moment."}
            {state.status === "ok" && "Your email address is confirmed. You can sign in now."}
            {state.status === "error" && state.message}
          </p>
        </div>

        {state.status !== "pending" && (
          <Button asChild className="w-full" size="lg">
            <Link href="/login">Go to sign in</Link>
          </Button>
        )}
      </div>
    </div>
  );
}
