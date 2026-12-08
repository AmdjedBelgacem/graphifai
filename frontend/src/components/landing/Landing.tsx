"use client";

import * as React from "react";
import Link from "next/link";
import { motion, useScroll, useTransform } from "motion/react";
import {
  Activity,
  ArrowRight,
  ChevronRight,
  Gauge,
  Lightbulb,
  Rocket,
  ScanSearch,
  Sparkles,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { enterSpring } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { LogoLockup, LogoSymbol, LogoTile } from "@/components/brand/Logo";
import {
  AlgoCycler,
  AlgorithmMarquee,
  ClusterDots,
  CompareBars,
  DriftRows,
  ForecastLine,
  InView,
  NotebookCells,
  PredictModes,
  ProductWindow,
  ProfileMini,
  ShapWaterfall,
  TokenChips,
  VersusBaseline,
} from "./visuals";

const ALGORITHMS = [
  "AutoML (FLAML)",
  "Random Forest",
  "Extra Trees",
  "Gradient Boosting",
  "Histogram Gradient Boosting",
  "XGBoost",
  "LightGBM",
  "Support Vector Machine",
  "k-Nearest Neighbours",
  "Neural Network",
  "Stacking Ensemble",
  "Logistic Regression",
  "Naive Bayes",
  "Linear Regression",
  "Ridge",
  "Lasso",
  "Elastic Net",
];

const NAV = [
  { href: "#features", label: "Features" },
  { href: "#workflow", label: "How it works" },
  { href: "#operations", label: "Operations" },
  { href: "#developers", label: "Developers" },
];

/* ───────────────────────── Nav ───────────────────────── */

function useSignedIn() {
  const token = useAuthStore((s) => s.accessToken);
  const ws = useWorkspaceStore((s) => s.currentWorkspace);
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  if (!mounted || !token) return null;
  return { href: ws?.slug ? `/w/${ws.slug}` : "/onboarding" };
}

function Nav() {
  const signedIn = useSignedIn();
  const { scrollY } = useScroll();
  const ring = useTransform(scrollY, [0, 40], [0, 1]);
  return (
    <header className="sticky top-0 z-40 material-bar">
      <motion.div style={{ opacity: ring }} className="pointer-events-none absolute inset-x-0 bottom-0 h-px hairline-b" />
      <nav className="mx-auto flex h-14 max-w-[1120px] items-center gap-6 px-5" aria-label="Main">
        <Link href="/" className="flex items-center" aria-label="Graphifai home">
          <LogoLockup height={22} title="Graphifai" />
        </Link>
        <div className="hidden flex-1 items-center gap-6 md:flex">
          {NAV.map((n) => (
            <a key={n.href} href={n.href} className="text-[13px] text-muted-foreground transition-colors hover:text-foreground">
              {n.label}
            </a>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1.5 md:ml-0">
          <ThemeToggle />
          {signedIn ? (
            <Button asChild size="sm">
              <Link href={signedIn.href}>
                Open the Studio
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          ) : (
            <>
              <Button asChild size="sm" variant="ghost" className="hidden sm:inline-flex">
                <Link href="/login">Sign in</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/signup">Get started</Link>
              </Button>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}

/* ───────────────────────── Hero ───────────────────────── */

const HEADLINE = "From a spreadsheet to a model you can trust.";

function Hero() {
  const signedIn = useSignedIn();
  return (
    <section id="top" className="mx-auto max-w-[1120px] px-5 pb-10 pt-16 text-center md:pt-24">
      <motion.p
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={enterSpring}
        className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[13px] font-medium text-primary"
      >
        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        Data science, start to finish
      </motion.p>
      <h1 className="mx-auto max-w-[880px] text-[clamp(2.5rem,7vw,4.5rem)] font-bold leading-[1.04] tracking-[-0.035em] text-foreground">
        {HEADLINE.split(" ").map((w, i) => (
          <motion.span
            key={i}
            className="inline-block whitespace-pre"
            initial={{ opacity: 0, y: "0.35em", filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{ ...enterSpring, delay: 0.08 + i * 0.055 }}
          >
            {w}
            {i < HEADLINE.split(" ").length - 1 ? " " : ""}
          </motion.span>
        ))}
      </h1>
      <motion.p
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...enterSpring, delay: 0.55 }}
        className="mx-auto mt-6 max-w-[640px] text-[clamp(1.0625rem,2.2vw,1.3125rem)] leading-[1.5] text-muted-foreground"
      >
        Upload your data, see what is in it, train and compare models, understand every prediction and put the best one to
        work, with honest scores at every step.
      </motion.p>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...enterSpring, delay: 0.68 }}
        className="mt-8 flex flex-wrap items-center justify-center gap-3"
      >
        {signedIn ? (
          <Button asChild size="lg">
            <Link href={signedIn.href}>
              Open the Studio
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        ) : (
          <Button asChild size="lg">
            <Link href="/signup">
              Start for free
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        )}
        <Button asChild size="lg" variant="plain">
          <a href="#workflow">
            See how it works
            <ChevronRight className="h-4 w-4" />
          </a>
        </Button>
      </motion.div>
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...enterSpring, delay: 0.8 }}
        className="mt-14 md:mt-20"
      >
        <ProductWindow />
        <p className="mt-4 text-[12px] text-muted-foreground">Illustration. The scores are an example.</p>
      </motion.div>
    </section>
  );
}

/* ───────────────────────── Workflow ───────────────────────── */

const STEPS = [
  { icon: Upload, t: "Upload", d: "CSV, Excel, Parquet, JSON or a zip of images." },
  { icon: ScanSearch, t: "Understand", d: "Every column profiled, patterns found, leakage flagged." },
  { icon: Sparkles, t: "Train", d: "AutoML or any of 16 algorithms, tuned if you like." },
  { icon: Gauge, t: "Evaluate", d: "Against a baseline, cross-validated, with ranges." },
  { icon: Lightbulb, t: "Explain", d: "SHAP for every row, What-If for every input." },
  { icon: Rocket, t: "Deploy", d: "Realtime, batch files or an API key." },
  { icon: Activity, t: "Monitor", d: "Drift, performance and scheduled retraining." },
];

function Workflow() {
  const ref = React.useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "end 0.6"] });
  const fill = useTransform(scrollYProgress, [0, 1], [0, 1]);
  return (
    <section id="workflow" className="scroll-mt-14 bg-card px-5 py-24 md:py-32">
      <div className="mx-auto max-w-[1120px]">
        <InView className="text-center">
          <h2 className="text-[clamp(2rem,5vw,3rem)] font-bold leading-[1.08] tracking-[-0.03em] text-foreground">
            One place for the whole job.
          </h2>
          <p className="mx-auto mt-4 max-w-[600px] text-[clamp(1.0625rem,2vw,1.1875rem)] leading-[1.5] text-muted-foreground">
            Seven steps in one workspace. Each step hands the next exactly what it needs.
          </p>
        </InView>
        <div ref={ref} className="relative mt-14">
          {/* The line that fills as you scroll (desktop: across, phone: down). */}
          <div className="absolute left-[22px] top-0 h-full w-0.5 rounded-full bg-fill lg:left-0 lg:top-[22px] lg:h-0.5 lg:w-full" aria-hidden="true">
            <motion.div style={{ scaleY: fill }} className="h-full w-full origin-top rounded-full bg-primary lg:hidden" />
            <motion.div style={{ scaleX: fill }} className="hidden h-full w-full origin-left rounded-full bg-primary lg:block" />
          </div>
          <ol className="relative grid gap-8 lg:grid-cols-7 lg:gap-4">
            {STEPS.map((s, i) => (
              <motion.li
                key={s.t}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-60px" }}
                transition={{ ...enterSpring, delay: i * 0.06 }}
                className="flex gap-4 lg:flex-col lg:gap-3"
              >
                <span className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card text-primary ring-1 ring-separator shadow-[var(--shadow-sm)]">
                  <s.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-[12px] font-semibold tabular-nums text-primary">Step {i + 1}</span>
                  <span className="mt-0.5 block text-[17px] font-semibold text-foreground">{s.t}</span>
                  <span className="mt-1 block text-[14px] leading-[1.45] text-muted-foreground">{s.d}</span>
                </span>
              </motion.li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── Features ───────────────────────── */

function Tile({
  label,
  title,
  children,
  visual,
  className,
  inverse,
  delay = 0,
}: {
  label: string;
  title: string;
  children: React.ReactNode;
  visual?: React.ReactNode;
  className?: string;
  inverse?: boolean;
  delay?: number;
}) {
  return (
    <InView delay={delay} className={cn("min-w-0", className)}>
      <article
        className={cn(
          "lift flex h-full flex-col gap-5 rounded-[22px] p-6 md:p-7",
          inverse ? "bg-foreground text-background" : "bg-card ring-1 ring-separator"
        )}
      >
        <div>
          <p className={cn("text-[13px] font-semibold", inverse ? "opacity-70" : "text-primary")}>{label}</p>
          <h3 className="mt-1.5 text-[clamp(1.25rem,2.4vw,1.625rem)] font-bold leading-[1.15] tracking-[-0.02em]">{title}</h3>
          <p className={cn("mt-2.5 text-[15px] leading-[1.5]", inverse ? "opacity-75" : "text-muted-foreground")}>{children}</p>
        </div>
        {visual && <div className="mt-auto">{visual}</div>}
      </article>
    </InView>
  );
}

function Features() {
  return (
    <section id="features" className="scroll-mt-14 px-5 py-24 md:py-32">
      <div className="mx-auto max-w-[1120px]">
        <InView>
          <h2 className="max-w-[720px] text-[clamp(2rem,5vw,3rem)] font-bold leading-[1.08] tracking-[-0.03em] text-foreground">
            Everything a data scientist reaches for.
          </h2>
          <p className="mt-4 max-w-[600px] text-[clamp(1.0625rem,2vw,1.1875rem)] leading-[1.5] text-muted-foreground">
            Built in, wired together and reproducible down to the notebook.
          </p>
        </InView>

        <div className="mt-12 grid gap-4 md:grid-cols-6">
          <Tile
            className="md:col-span-4"
            label="Data"
            title="Know your data before you model it."
            visual={<ProfileMini />}
          >
            Every column profiled by kind. Signed correlations, Cramér&apos;s V and missing-value patterns. Target analysis
            shows what training will do and warns about leakage. Prepare recipes, versions with lineage, and a chat that
            answers from the real rows.
          </Tile>
          <Tile className="md:col-span-2" label="Patterns" title="Segments and unusual rows." visual={<ClusterDots />} delay={0.06}>
            k-means, GMM, hierarchical, HDBSCAN or DBSCAN. Isolation forest with reasons. Save either and score new files.
          </Tile>

          <Tile className="md:col-span-2" label="Training" title="AutoML, or your pick." visual={<AlgoCycler />}>
            A FLAML search or 16 algorithms from logistic regression to stacking, with Optuna tuning and class balancing, in
            one sklearn pipeline.
          </Tile>
          <Tile className="md:col-span-2" label="Text and images" title="Beyond the table." visual={<TokenChips />} delay={0.06}>
            Word features and topics for text, image features for photos, and pretrained ResNet-18 and DistilBERT you can
            fine-tune.
          </Tile>
          <Tile className="md:col-span-2" label="Forecasting" title="See what comes next." visual={<ForecastLine />} delay={0.12}>
            Multi-step forecasts for one series or hundreds, with inputs known ahead and 90% ranges.
          </Tile>

          <Tile className="md:col-span-4" inverse label="Evaluation" title="Honest scores, every time." visual={<VersusBaseline />}>
            Every model is measured against a baseline on the same held-out rows, cross-validated and given 90% ranges. ROC,
            precision-recall, calibration, residuals and fairness by group.
          </Tile>
          <Tile className="md:col-span-2" label="Explain" title="Why, not just what." visual={<ShapWaterfall />} delay={0.06}>
            SHAP waterfall, summary and dependence plots in your own column names. What-If lets you move any input and watch.
          </Tile>

          <Tile className="md:col-span-2" label="Predictions" title="Use it where you work." visual={<PredictModes />}>
            Score one row, a whole file or call the API, each with its explanation and range.
          </Tile>
          <Tile className="md:col-span-2" label="Compare and test" title="Pick with evidence." visual={<CompareBars />} delay={0.06}>
            Compare up to five models side by side. A/B tests, sample sizes and model-against-model statistics.
          </Tile>
          <Tile className="md:col-span-2" label="Reproduce" title="A notebook that matches." visual={<NotebookCells />} delay={0.12}>
            Export any model as a notebook that retrains it and prints the same test scores.
          </Tile>
        </div>

        <InView className="mt-16">
          <p className="mb-4 text-center text-[13px] text-muted-foreground">Every algorithm runs in the same pipeline</p>
          <AlgorithmMarquee names={ALGORITHMS} />
        </InView>
      </div>
    </section>
  );
}

/* ───────────────────────── Operations ───────────────────────── */

function Operations() {
  return (
    <section id="operations" className="scroll-mt-14 bg-card px-5 py-24 md:py-32">
      <div className="mx-auto grid max-w-[1120px] items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <InView>
          <p className="text-[15px] font-semibold text-primary">Operations</p>
          <h2 className="mt-2 text-[clamp(2rem,5vw,3rem)] font-bold leading-[1.08] tracking-[-0.03em] text-foreground">
            It keeps working after launch.
          </h2>
          <p className="mt-4 text-[clamp(1.0625rem,2vw,1.1875rem)] leading-[1.5] text-muted-foreground">
            Every prediction is logged. Drift checks compare new rows with the training data, performance checks use your
            labels, and schedules retrain on their own, deploying only when the new version holds up.
          </p>
          <ul className="mt-7 space-y-3 text-[15px] text-foreground">
            {[
              "Drift by PSI and KS, alerts on the columns that matter",
              "Scheduled retraining, batch scoring and drift checks",
              "Auto-deploy with a safety margin, rollback in one click",
              "Every version kept, every prediction logged",
            ].map((t) => (
              <li key={t} className="flex gap-3">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                {t}
              </li>
            ))}
          </ul>
        </InView>
        <InView delay={0.1} className="min-w-0 rounded-[22px] bg-background p-4 md:p-6">
          <DriftRows />
        </InView>
      </div>
    </section>
  );
}

/* ───────────────────────── Developers ───────────────────────── */

const CODE = [
  { t: "curl -X POST https://your-host/api/v1/models/<id>/serve \\", dim: false },
  { t: '  -H "X-API-Key: gfa_…" \\', dim: false },
  { t: "  -d '{\"rows\": [{\"tenure\": 4, \"contract\": \"Monthly\"}]}'", dim: false },
  { t: "", dim: false },
  { t: '→ {"prediction": "churn", "probability": 0.81, "explanation": {…}}', dim: true },
];

function Developers() {
  return (
    <section id="developers" className="scroll-mt-14 px-5 py-24 md:py-32">
      <div className="mx-auto grid max-w-[1120px] items-center gap-12 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
        <InView className="order-2 min-w-0 lg:order-1">
          <div className="overflow-hidden rounded-[18px] bg-foreground text-background shadow-[var(--shadow-xl)]">
            <div className="flex h-9 items-center gap-1.5 px-4" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-background/25" />
              <span className="h-2.5 w-2.5 rounded-full bg-background/25" />
              <span className="h-2.5 w-2.5 rounded-full bg-background/25" />
            </div>
            <pre className="overflow-x-auto px-5 pb-6 font-mono text-[13px] leading-[1.75]">
              <code>
                {CODE.map((l, i) => (
                  <motion.span
                    key={i}
                    className={cn("block", l.dim && "opacity-60")}
                    initial={{ opacity: 0, x: -6 }}
                    whileInView={{ opacity: l.dim ? 0.6 : 1, x: 0 }}
                    viewport={{ once: true }}
                    transition={{ ...enterSpring, delay: 0.1 + i * (l.dim ? 0.3 : 0.12) }}
                  >
                    {l.t || " "}
                  </motion.span>
                ))}
              </code>
            </pre>
          </div>
        </InView>
        <InView className="order-1 min-w-0 lg:order-2" delay={0.08}>
          <p className="text-[15px] font-semibold text-primary">Developers</p>
          <h2 className="mt-2 text-[clamp(1.875rem,4.4vw,2.75rem)] font-bold leading-[1.1] tracking-[-0.03em] text-foreground">
            An API for every model.
          </h2>
          <p className="mt-4 text-[17px] leading-[1.5] text-muted-foreground">
            Create a key, call the endpoint and get the prediction with its range and explanation. Rate limited, logged and
            monitored like everything else. Each model page shows its schema and a ready-made request.
          </p>
        </InView>
      </div>
    </section>
  );
}

/* ───────────────────────── Team + closing ───────────────────────── */

const ROLES = [
  { r: "Owner", d: "Everything, including deleting the workspace" },
  { r: "Admin", d: "Members, roles and settings" },
  { r: "Modeler", d: "Train, deploy and schedule" },
  { r: "Analyst", d: "Explore data and predict" },
  { r: "Viewer", d: "Read only" },
];

function Closing() {
  const signedIn = useSignedIn();
  return (
    <section className="bg-card px-5 py-24 md:py-32">
      <div className="mx-auto max-w-[1120px]">
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          <InView>
            <p className="text-[15px] font-semibold text-primary">Team</p>
            <h2 className="mt-2 text-[clamp(2rem,5vw,3rem)] font-bold leading-[1.08] tracking-[-0.03em] text-foreground">
              Bring your team. Keep control.
            </h2>
            <p className="mt-4 text-[clamp(1.0625rem,2vw,1.1875rem)] leading-[1.5] text-muted-foreground">
              Five roles decide who can train, deploy and manage members. Invite people in seconds, and switch between light
              and dark whenever you like.
            </p>
          </InView>
          <div className="space-y-2">
            {ROLES.map((r, i) => (
              <motion.div
                key={r.r}
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ ...enterSpring, delay: i * 0.07 }}
                className="flex items-center gap-4 rounded-[14px] bg-background px-4 py-3"
                style={{ marginLeft: `${i * 4}%` }}
              >
                <span className="w-20 shrink-0 text-[15px] font-semibold text-foreground">{r.r}</span>
                <span className="text-[14px] text-muted-foreground">{r.d}</span>
              </motion.div>
            ))}
          </div>
        </div>

        <InView className="mt-24 text-center md:mt-32">
          <LogoTile size={56} className="mx-auto" />
          <h2 className="mx-auto mt-6 max-w-[860px] text-balance text-[clamp(2rem,5.5vw,3.5rem)] font-bold leading-[1.06] tracking-[-0.035em] text-foreground">
            Your next model starts with a file.
          </h2>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button asChild size="lg">
              <Link href={signedIn ? signedIn.href : "/signup"}>
                {signedIn ? "Open the Studio" : "Create your workspace"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            {!signedIn && (
              <Button asChild size="lg" variant="plain">
                <Link href="/login">
                  Sign in
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </Button>
            )}
          </div>
        </InView>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="px-5 py-8 hairline-t">
      <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-4 text-[12px] text-muted-foreground">
        <span className="flex items-center gap-2">
          <LogoSymbol size={16} className="text-primary" />
          Graphifai, the open-source data science workspace.
        </span>
        <span className="flex gap-5">
          {NAV.map((n) => (
            <a key={n.href} href={n.href} className="hover:text-foreground">
              {n.label}
            </a>
          ))}
          <Link href="/login" className="hover:text-foreground">
            Sign in
          </Link>
        </span>
      </div>
    </footer>
  );
}

export function Landing() {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <Nav />
      <main>
        <Hero />
        <Workflow />
        <Features />
        <Operations />
        <Developers />
        <Closing />
      </main>
      <Footer />
    </div>
  );
}
