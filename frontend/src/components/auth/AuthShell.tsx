"use client";

/**
 * The frame for the sign-in screens (login, signup, forgot / reset password, verify).
 * ≥ 1024 px: a showcase pane on the left (the product, animated: evaluate → explain →
 * monitor) and the form on the right. Below that: the form alone, the mark on top.
 * It is the (auth) route-group layout, so the showcase keeps playing while you move
 * between sign in and create account; only the form column re-enters.
 */
import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import type { LucideIcon } from "lucide-react";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { enterSpring, valueEase } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { LogoLockup } from "@/components/brand/Logo";

export function AuthShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <AuthShowcase />
      <div className="flex min-h-dvh flex-col">
        <div className="flex h-14 items-center justify-between px-5">
          <Link href="/" className="flex items-center lg:invisible" aria-label="Graphifai home">
            <LogoLockup height={22} />
          </Link>
          <ThemeToggle />
        </div>
        <main className="flex flex-1 items-center justify-center px-5 pb-16 pt-4">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={enterSpring}
            className="w-full max-w-[380px]"
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
}

/** Title block of an auth form: optional icon tile, 32 px title, muted line. */
export function AuthHeading({
  title,
  description,
  icon: Icon,
  tone = "primary",
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: LucideIcon;
  tone?: "primary" | "success" | "warning" | "destructive";
}) {
  const toneCls = {
    primary: "bg-primary/10 text-primary",
    success: "bg-success-wash text-success",
    warning: "bg-warning-wash text-warning",
    destructive: "bg-destructive-wash text-destructive",
  }[tone];
  return (
    <div className="mb-7">
      {Icon && (
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 400, damping: 18, delay: 0.05 }}
          className={cn("mb-5 flex h-12 w-12 items-center justify-center rounded-[14px]", toneCls)}
        >
          <Icon className="h-6 w-6" aria-hidden="true" />
        </motion.span>
      )}
      <h1 className="text-balance text-[32px] font-bold leading-[1.15] tracking-[-0.025em] text-foreground">{title}</h1>
      {description && <p className="mt-2 text-[15px] leading-[1.45] text-muted-foreground">{description}</p>}
    </div>
  );
}

/** The line under a form ("New here? Create an account"). */
export function AuthFooter({ children }: { children: React.ReactNode }) {
  return <p className="mt-7 text-center text-[14px] text-muted-foreground">{children}</p>;
}

/** Larger, white inputs for the auth forms (merged over the workbench TextInput). */
export const authInputCls =
  "h-11 rounded-[10px] bg-card px-3.5 text-[15px] ring-1 ring-separator focus-visible:ring-[3px] focus-visible:ring-ring/40";

/** How strong a new password is against the signup rules (length, cases, digit). */
export function PasswordStrength({ value }: { value: string }) {
  const checks = [value.length >= 8, /[A-Z]/.test(value), /[a-z]/.test(value), /[0-9]/.test(value)];
  const score = checks.filter(Boolean).length;
  if (!value) return null;
  const label = score <= 1 ? "Weak" : score <= 3 ? "Almost there" : "Strong";
  const bar = score <= 1 ? "bg-destructive" : score <= 3 ? "bg-warning" : "bg-success";
  const text = score <= 1 ? "text-destructive" : score <= 3 ? "text-warning" : "text-success";
  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-fill-strong">
            <motion.span
              className={cn("block h-full origin-left rounded-full", bar)}
              initial={false}
              animate={{ scaleX: i < score ? 1 : 0 }}
              transition={valueEase}
            />
          </span>
        ))}
      </div>
      <p className="text-[12px] text-muted-foreground">
        <span className={cn("font-medium", text)}>{label}</span>
        {score < 4 && " · 8+ characters, upper and lower case, a number"}
      </p>
    </div>
  );
}

/* ───────────────────────── Showcase ───────────────────────── */

const SCENES = ["Evaluate", "Explain", "Monitor"] as const;

function AuthShowcase() {
  const [i, setI] = React.useState(0);
  const [paused, setPaused] = React.useState(false);
  React.useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => setI((n) => (n + 1) % SCENES.length), 4500);
    return () => window.clearInterval(id);
  }, [paused]);

  return (
    <aside className="relative hidden flex-col bg-card px-12 py-8 shadow-[inset_-0.5px_0_0_var(--separator)] lg:flex xl:px-16">
      <Link href="/" className="flex w-fit items-center" aria-label="Graphifai home">
        <LogoLockup height={22} />
      </Link>
      <div className="flex flex-1 flex-col justify-center py-10">
        <div className="max-w-[500px]">
          <motion.h2
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={enterSpring}
            className="text-balance text-[clamp(2rem,3.2vw,2.75rem)] font-bold leading-[1.08] tracking-[-0.03em] text-foreground"
          >
            Models you can explain, scores you can trust.
          </motion.h2>

          <div
            className="mt-10 rounded-[20px] bg-background p-5 ring-1 ring-separator"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
          >
            <div className="flex items-center gap-2">
              <span className="flex-1 text-[15px] font-semibold text-foreground">Churn · Random Forest</span>
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-success">
                <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                Live
              </span>
            </div>
            <div className="mt-4 h-[148px]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={SCENES[i]}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8, transition: { duration: 0.15 } }}
                  transition={enterSpring}
                >
                  {i === 0 && <EvaluateScene />}
                  {i === 1 && <ExplainScene />}
                  {i === 2 && <MonitorScene />}
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="mt-3 flex items-center gap-1" role="tablist" aria-label="Showcase">
              {SCENES.map((s, n) => (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={n === i}
                  onClick={() => setI(n)}
                  className={cn(
                    "relative rounded-full px-3 py-1 text-[12px] font-medium transition-colors",
                    n === i ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {n === i && (
                    <motion.span
                      layoutId="auth-showcase-thumb"
                      className="absolute inset-0 rounded-full bg-fill-strong"
                      transition={{ type: "spring", stiffness: 500, damping: 35 }}
                    />
                  )}
                  <span className="relative">{s}</span>
                </button>
              ))}
            </div>
          </div>

          <ul className="mt-8 space-y-3">
            {[
              "AutoML or 16 algorithms in one pipeline",
              "Scored against a baseline, with 90% ranges",
              "SHAP explanations for every prediction",
              "Drift checks and scheduled retraining",
            ].map((t, n) => (
              <motion.li
                key={t}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ ...enterSpring, delay: 0.25 + n * 0.07 }}
                className="flex items-center gap-3 text-[15px] text-foreground"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden="true">
                  <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3.5 8.5l3 3 6-7" />
                  </svg>
                </span>
                {t}
              </motion.li>
            ))}
          </ul>
        </div>
      </div>
      <p className="text-[12px] text-muted-foreground">Example model. Your scores come from your data.</p>
    </aside>
  );
}

function Bar({ value, cls, delay = 0 }: { value: number; cls: string; delay?: number }) {
  return (
    <span className="block h-2.5 flex-1 overflow-hidden rounded-full bg-fill">
      <motion.span
        className={cn("block h-full origin-left rounded-full", cls)}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: value }}
        transition={{ ...valueEase, delay }}
      />
    </span>
  );
}

function EvaluateScene() {
  return (
    <div className="space-y-3 text-[13px]">
      <p className="text-subhead text-muted-foreground">F1 on the held-out rows</p>
      <div className="flex items-center gap-3">
        <span className="w-20 text-foreground">This model</span>
        <Bar value={0.84} cls="bg-[var(--viz-series-1)]" />
        <span className="w-9 text-right tabular-nums text-foreground">0.84</span>
      </div>
      <div className="flex items-center gap-3">
        <span className="w-20 text-muted-foreground">Baseline</span>
        <Bar value={0.42} cls="bg-[var(--viz-reference)]" delay={0.12} />
        <span className="w-9 text-right tabular-nums text-muted-foreground">0.42</span>
      </div>
      <p className="pt-1 text-subhead text-muted-foreground">Cross-validated 0.82 ± 0.02</p>
    </div>
  );
}

function ExplainScene() {
  const rows = [
    { n: "Contract: monthly", v: 0.24 },
    { n: "Tenure: 4 months", v: 0.17 },
    { n: "Support calls: 0", v: -0.09 },
    { n: "Charges: 29.90", v: -0.05 },
  ];
  return (
    <div className="space-y-2.5 text-[13px]">
      <p className="text-subhead text-muted-foreground">Why this customer is likely to leave</p>
      {rows.map((r, n) => (
        <div key={r.n} className="grid grid-cols-[9rem_1fr_2.5rem] items-center gap-3">
          <span className="truncate text-foreground">{r.n}</span>
          <span className="relative h-2.5">
            <span className="absolute inset-y-[-3px] left-1/2 w-px bg-separator" aria-hidden="true" />
            <motion.span
              className={cn(
                "absolute inset-y-0 rounded-full",
                r.v > 0 ? "left-1/2 origin-left bg-[var(--viz-div-pos)]" : "right-1/2 origin-right bg-[var(--viz-div-neg)]"
              )}
              style={{ width: `${(Math.abs(r.v) / 0.24) * 50}%` }}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ ...valueEase, delay: n * 0.08 }}
            />
          </span>
          <span className="text-right tabular-nums text-muted-foreground">
            {r.v > 0 ? "+" : "−"}
            {Math.abs(r.v).toFixed(2)}
          </span>
        </div>
      ))}
    </div>
  );
}

function MonitorScene() {
  const rows = [
    { c: "Tenure", psi: 0.03, drift: false },
    { c: "Monthly charges", psi: 0.18, drift: true },
    { c: "Contract type", psi: 0.01, drift: false },
  ];
  return (
    <div className="space-y-2 text-[13px]">
      <p className="text-subhead text-muted-foreground">New rows compared with the training data</p>
      {rows.map((r, n) => (
        <motion.div
          key={r.c}
          initial={{ opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ ...enterSpring, delay: n * 0.08 }}
          className="flex items-center gap-3 rounded-[10px] bg-card px-3 py-2 ring-1 ring-separator"
        >
          <span className={cn("inline-flex w-[72px] items-center gap-1.5 font-medium", r.drift ? "text-warning" : "text-success")}>
            <span className={cn("h-1.5 w-1.5 rounded-full", r.drift ? "bg-warning" : "bg-success")} aria-hidden="true" />
            {r.drift ? "Drifted" : "Stable"}
          </span>
          <span className="flex-1 truncate text-foreground">{r.c}</span>
          <span className="tabular-nums text-muted-foreground">PSI {r.psi.toFixed(2)}</span>
        </motion.div>
      ))}
    </div>
  );
}
