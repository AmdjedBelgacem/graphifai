"use client";

/*
 * Replaces the root layout when it fails, so there are no providers and no theme
 * script: it imports the stylesheet itself, uses token classes only and renders light.
 */
import { LogoTile } from "@/components/brand/Logo";
import "./globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <div className="flex min-h-dvh flex-col bg-background px-4 py-10">
          <div className="m-auto w-full max-w-[400px] rounded-[18px] bg-card px-6 py-8 text-center ring-1 ring-separator">
            <LogoTile size={44} className="mx-auto" />
            <h1 className="mt-4 text-pane-title text-foreground">Something went wrong</h1>
            <p className="mt-1 text-callout text-muted-foreground">
              {error?.message || "An unexpected error occurred."}
            </p>
            <button
              type="button"
              onClick={reset}
              className="mt-6 inline-flex h-9 w-full items-center justify-center rounded-full bg-primary px-4 text-callout font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              Try again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
