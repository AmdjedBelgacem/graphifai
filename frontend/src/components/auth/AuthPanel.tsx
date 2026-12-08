"use client";

import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { TextInput } from "@/components/workbench";
import { cn } from "@/lib/utils";
import { LogoTile } from "@/components/brand/Logo";

/**
 * The one frame for auth, onboarding and app-level messages: a centred white panel
 * (18 px radius, hairline ring, ≤ 400 px) on the window background, with the
 * Graphifai app icon over a pane title and a muted callout line.
 * `m-auto` inside a min-height flex column keeps tall forms scrollable on phones.
 */
export function AuthPanel({
  title,
  description,
  children,
  footer,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  /** Secondary links under the panel. */
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-background px-4 py-10">
      <div className={cn("m-auto w-full max-w-[400px]", className)}>
        <div className="rounded-[18px] bg-card px-6 py-8 ring-1 ring-separator">
          <AuthMark />
          <div className="mt-4 text-center">
            <h1 className="text-pane-title text-foreground">{title}</h1>
            {description && <p className="mt-1 text-callout text-muted-foreground">{description}</p>}
          </div>
          {children && <div className="mt-6">{children}</div>}
        </div>
        {footer && <div className="mt-5 text-center text-callout text-muted-foreground">{footer}</div>}
      </div>
    </div>
  );
}

/** The Graphifai app icon, one size up from the sidebar. */
export function AuthMark() {
  return <LogoTile size={44} className="mx-auto" />;
}

/** One validation message under a field. */
export function FieldError({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return <p className="text-subhead text-destructive">{children}</p>;
}

/** A link in the secondary-link style. */
export const linkCls = "font-medium text-link underline-offset-4 hover:underline";

/** A small spinner for buttons and pending states (inherits the text colour). */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent", className)}
      aria-hidden="true"
    />
  );
}

/** TextInput with a show / hide toggle. `shown` and `onToggle` let two fields share one toggle. */
export const PasswordInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { shown: boolean; onToggle?: () => void }
>(function PasswordInput({ shown, onToggle, className, ...props }, ref) {
  return (
    <div className="relative">
      <TextInput ref={ref} type={shown ? "text" : "password"} className={cn(onToggle && "pr-9", className)} {...props} />
      {onToggle && (
        <button
          type="button"
          onClick={onToggle}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
          tabIndex={-1}
          aria-label={shown ? "Hide password" : "Show password"}
        >
          {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
});
