"use client";

/**
 * Small animated illustrations for the landing page. Every number in them is an
 * example (the page says so); colours come from tokens and the --viz-* chart set.
 * Motion runs once, when the illustration scrolls into view; <MotionConfig
 * reducedMotion="user"> in app/providers.tsx turns the movement off.
 */
import * as React from "react";
import { AnimatePresence, motion, useInView, useScroll, useTransform } from "motion/react";
import { cn } from "@/lib/utils";
import { enterSpring, valueEase } from "@/lib/motion";

/** Rises in when it first scrolls into view. */
export function InView({
  children,
  className,
  delay = 0,
  y = 24,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  y?: number;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ ...enterSpring, delay }}
    >
      {children}
    </motion.div>
  );
}

function useSeen<T extends Element>() {
  const ref = React.useRef<T>(null);
  const seen = useInView(ref, { once: true, margin: "-40px" });
  return [ref, seen] as const;
}

/* ───────────────────────── Hero: the app window ───────────────────────── */

const SHAP = [
  { name: "Contract type", v: 0.62 },
  { name: "Tenure (months)", v: 0.48 },
  { name: "Monthly charges", v: 0.31 },
  { name: "Support calls", v: 0.19 },
];

export function ProductWindow() {
  const ref = React.useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "start 0.25"] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [16, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.92, 1]);
  const [innerRef, seen] = useSeen<HTMLDivElement>();

  return (
    <div ref={ref} style={{ perspective: 1400 }}>
      <motion.div
        style={{ rotateX, scale, transformOrigin: "50% 0%" }}
        className="overflow-hidden rounded-[18px] bg-card ring-1 ring-separator shadow-[var(--shadow-xl)]"
      >
        <div className="flex h-9 items-center gap-1.5 bg-background px-3.5 hairline-b" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-fill-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-fill-strong" />
          <span className="h-2.5 w-2.5 rounded-full bg-fill-strong" />
          <span className="flex-1 pr-10 text-center text-[12px] text-muted-foreground">Customer churn · Random Forest</span>
        </div>
        <div ref={innerRef} className="flex min-h-[380px] text-left md:min-h-[440px]">
          {/* Source list */}
          <div className="hidden w-[184px] shrink-0 flex-col gap-0.5 bg-background/70 p-2.5 text-[13px] lg:flex" aria-hidden="true">
            {["Overview", "Data", "Models", "Predictions", "Compare", "Statistics", "Team"].map((n) => (
              <span
                key={n}
                className={cn(
                  "rounded-[7px] px-2.5 py-1.5",
                  n === "Models" ? "bg-primary/12 font-medium text-primary" : "text-muted-foreground"
                )}
              >
                {n}
              </span>
            ))}
          </div>
          {/* List pane */}
          <div className="hidden w-[228px] shrink-0 flex-col gap-0.5 bg-background p-2 md:flex" aria-hidden="true">
            {[
              { t: "Churn · Random Forest", s: "Live · F1 0.84", on: true },
              { t: "Churn · Logistic", s: "Completed · F1 0.79" },
              { t: "Churn · AutoML", s: "Training", training: true },
            ].map((r, i) => (
              <motion.div
                key={r.t}
                initial={{ opacity: 0, x: -10 }}
                animate={seen ? { opacity: 1, x: 0 } : {}}
                transition={{ ...enterSpring, delay: 0.15 + i * 0.08 }}
                className={cn("rounded-[9px] px-2.5 py-2", r.on && "bg-primary text-primary-foreground")}
              >
                <p className="text-[13px] font-medium">{r.t}</p>
                <p className={cn("text-[12px]", r.on ? "opacity-85" : "text-muted-foreground")}>{r.s}</p>
                {r.training && (
                  <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-fill-strong">
                    <motion.span
                      className="block h-full w-1/3 rounded-full bg-primary"
                      animate={{ x: ["-100%", "300%"] }}
                      transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
                    />
                  </span>
                )}
              </motion.div>
            ))}
          </div>
          {/* Main pane */}
          <div className="flex min-w-0 flex-1 flex-col gap-4 p-4 md:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1 text-[19px] font-bold tracking-[-0.01em] md:text-[22px]">Churn · Random Forest</p>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-success-wash px-2.5 py-0.5 text-[12px] font-medium text-success">
                <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                Live
              </span>
            </div>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[12px] bg-separator ring-1 ring-separator sm:grid-cols-4 [&>*]:bg-card [&>*]:p-3">
              {[
                { l: "F1 (macro)", v: 0.84, tone: "text-foreground" },
                { l: "Baseline", v: 0.42, tone: "text-muted-foreground" },
                { l: "Cross-validated", v: 0.82, tone: "text-foreground" },
                { l: "ROC AUC", v: 0.91, tone: "text-foreground" },
              ].map((m) => (
                <div key={m.l}>
                  <p className="text-[12px] text-muted-foreground">{m.l}</p>
                  <p className={cn("text-[20px] font-semibold tabular-nums", m.tone)}>
                    <CountTo value={m.v} start={seen} />
                  </p>
                </div>
              ))}
            </div>
            <div className="rounded-[12px] p-4 ring-1 ring-separator">
              <p className="mb-3 text-[15px] font-semibold">What drives a prediction</p>
              <div className="space-y-2.5">
                {SHAP.map((s, i) => (
                  <div key={s.name} className="flex items-center gap-3 text-[13px]">
                    <span className="w-[120px] shrink-0 truncate text-muted-foreground">{s.name}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-fill">
                      <motion.span
                        className="block h-full origin-left rounded-full bg-primary"
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: seen ? s.v / 0.62 : 0 }}
                        transition={{ ...valueEase, delay: 0.35 + i * 0.09 }}
                      />
                    </span>
                    <span className="w-9 text-right tabular-nums text-muted-foreground">+{s.v.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function CountTo({ value, start }: { value: number; start: boolean }) {
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    if (!start) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setN(value);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 900);
      setN(value * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [start, value]);
  return <>{n.toFixed(2)}</>;
}

/* ───────────────────────── Feature illustrations ───────────────────────── */

/** Three column profiles, histograms growing in. */
export function ProfileMini() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const cols = [
    { name: "tenure", kind: "Numeric", bars: [0.9, 0.6, 0.45, 0.4, 0.35, 0.3, 0.38, 0.7] },
    { name: "contract", kind: "Category", bars: [0.95, 0.4, 0.3] },
    { name: "signup_date", kind: "Date", bars: [0.3, 0.4, 0.5, 0.45, 0.6, 0.7, 0.8, 0.85] },
  ];
  return (
    <div ref={ref} className="grid grid-cols-3 gap-3" aria-hidden="true">
      {cols.map((c, ci) => (
        <div key={c.name} className="rounded-[12px] bg-background p-3">
          <p className="truncate font-mono text-[12px] text-foreground">{c.name}</p>
          <p className="text-[11px] text-muted-foreground">{c.kind}</p>
          <div className="mt-2 flex h-14 items-end gap-[3px]">
            {c.bars.map((b, i) => (
              <motion.span
                key={i}
                className="flex-1 origin-bottom rounded-t-[3px] bg-[var(--viz-series-1)]"
                style={{ height: `${b * 100}%` }}
                initial={{ scaleY: 0 }}
                animate={{ scaleY: seen ? 1 : 0 }}
                transition={{ ...valueEase, delay: ci * 0.12 + i * 0.04 }}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Scattered points settling into three segments. */
export function ClusterDots() {
  const [ref, seen] = useSeen<SVGSVGElement>();
  const centres = [
    [62, 52],
    [178, 44],
    [122, 112],
  ];
  const pts = Array.from({ length: 42 }, (_, i) => {
    const c = i % 3;
    const a = Math.sin(i * 12.9898) * 43758.5453;
    const b = Math.sin(i * 78.233) * 12345.6789;
    const r1 = a - Math.floor(a);
    const r2 = b - Math.floor(b);
    // Rounded so the server and the browser draw the same numbers.
    const r = (n: number) => Math.round(n * 10) / 10;
    return {
      c,
      x0: r(12 + r1 * 216),
      y0: r(10 + r2 * 130),
      x: r(centres[c][0] + (r1 - 0.5) * 46),
      y: r(centres[c][1] + (r2 - 0.5) * 34),
    };
  });
  return (
    <svg ref={ref} viewBox="0 0 240 150" className="h-auto w-full" aria-hidden="true">
      {pts.map((p, i) => (
        <motion.circle
          key={i}
          r={4}
          fill={`var(--viz-cat-${p.c + 1})`}
          stroke="hsl(var(--card))"
          strokeWidth={1.5}
          initial={{ cx: p.x0, cy: p.y0, opacity: 0.5 }}
          animate={seen ? { cx: p.x, cy: p.y, opacity: 1 } : {}}
          transition={{ type: "spring", stiffness: 60, damping: 14, delay: 0.2 + (i % 14) * 0.03 }}
        />
      ))}
    </svg>
  );
}

const ALGOS = ["LightGBM", "XGBoost", "Random Forest", "Extra Trees", "Logistic regression", "Neural network", "Stacking"];

/** The AutoML search trying algorithms, the best one kept. */
export function AlgoCycler() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [i, setI] = React.useState(0);
  React.useEffect(() => {
    if (!seen) return;
    const id = window.setInterval(() => setI((n) => (n + 1) % ALGOS.length), 1600);
    return () => window.clearInterval(id);
  }, [seen]);
  const scores = [0.84, 0.83, 0.81, 0.8, 0.77, 0.79, 0.84];
  return (
    <div ref={ref} className="rounded-[12px] bg-background p-3.5" aria-hidden="true">
      <p className="text-[12px] text-muted-foreground">Trying</p>
      <div className="relative h-6 overflow-hidden">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.p
            key={i}
            initial={{ y: 18, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -18, opacity: 0 }}
            transition={enterSpring}
            className="absolute text-[15px] font-semibold text-foreground"
          >
            {ALGOS[i]}
          </motion.p>
        </AnimatePresence>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-fill-strong">
          <motion.span
            className="block h-full origin-left rounded-full bg-primary"
            animate={{ scaleX: scores[i] }}
            transition={valueEase}
          />
        </span>
        <span className="w-8 text-right text-[12px] tabular-nums text-muted-foreground">{scores[i].toFixed(2)}</span>
      </div>
    </div>
  );
}

/** Words of a review lighting up as features. */
export function TokenChips() {
  const words = ["delivery", "was", "late", "but", "support", "fixed", "it", "fast"];
  const hot = new Set([0, 2, 4, 5, 7]);
  return (
    <div className="flex flex-wrap gap-1.5" aria-hidden="true">
      {words.map((w, i) => (
        <motion.span
          key={i}
          initial={{ opacity: 0, y: 6 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ ...enterSpring, delay: i * 0.07 }}
          className={cn(
            "rounded-[7px] px-2 py-1 text-[13px]",
            hot.has(i) ? "bg-primary/12 font-medium text-primary" : "bg-background text-muted-foreground"
          )}
        >
          {w}
        </motion.span>
      ))}
    </div>
  );
}

/** History, then a forecast with its 90% range, drawn left to right. */
export function ForecastLine() {
  const [ref, seen] = useSeen<SVGSVGElement>();
  const hist = "M4 92 L24 84 L44 88 L64 70 L84 76 L104 60 L124 66 L144 50";
  const fut = "M144 50 L164 44 L184 47 L204 36 L224 38";
  const band = "M144 50 L164 34 L184 33 L204 20 L224 18 L224 58 L204 52 L184 61 L164 54 L144 50 Z";
  return (
    <svg ref={ref} viewBox="0 0 228 110" className="h-auto w-full" aria-hidden="true">
      <line x1="144" y1="6" x2="144" y2="104" stroke="var(--viz-grid)" strokeWidth={1} strokeDasharray="3 3" />
      <motion.path
        d={band}
        fill="var(--viz-series-1)"
        initial={{ opacity: 0 }}
        animate={{ opacity: seen ? 0.16 : 0 }}
        transition={{ duration: 0.6, delay: 1.1 }}
      />
      <motion.path
        d={hist}
        fill="none"
        stroke="var(--viz-reference)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: seen ? 1 : 0 }}
        transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
      />
      <motion.path
        d={fut}
        fill="none"
        stroke="var(--viz-series-1)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: seen ? 1 : 0 }}
        transition={{ duration: 0.7, delay: 0.95, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}

/** Model vs baseline, with the cross-validation spread. */
export function VersusBaseline() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const rows = [
    { l: "This model", v: 0.84, cls: "bg-[var(--viz-series-1)]" },
    { l: "Baseline", v: 0.42, cls: "bg-[var(--viz-reference)]" },
  ];
  return (
    <div ref={ref} className="space-y-3" aria-hidden="true">
      {rows.map((r, i) => (
        <div key={r.l} className="flex items-center gap-3 text-[13px]">
          <span className="w-20 shrink-0 opacity-70">{r.l}</span>
          <span className="relative h-3 flex-1">
            <motion.span
              className={cn("absolute inset-y-0 left-0 w-full origin-left rounded-full", r.cls)}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: seen ? r.v : 0 }}
              transition={{ ...valueEase, delay: i * 0.15 }}
            />
            {i === 0 && (
              <motion.span
                className="absolute -top-1 h-5 w-px bg-current opacity-60"
                style={{ left: "82%" }}
                initial={{ opacity: 0 }}
                animate={{ opacity: seen ? 0.6 : 0 }}
                transition={{ delay: 0.9 }}
              />
            )}
          </span>
          <span className="w-9 text-right tabular-nums">{r.v.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}

/** A SHAP waterfall: each input pushes the prediction up or down. */
export function ShapWaterfall() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const rows = [
    { n: "Contract: monthly", v: 0.24 },
    { n: "Tenure: 4 months", v: 0.17 },
    { n: "Support calls: 0", v: -0.09 },
    { n: "Charges: 29.90", v: -0.05 },
  ];
  return (
    <div ref={ref} className="space-y-2" aria-hidden="true">
      {rows.map((r, i) => (
        <div key={r.n} className="grid grid-cols-[1fr_1fr] items-center gap-2 text-[12px]">
          <span className="truncate text-muted-foreground">{r.n}</span>
          <span className="relative h-2.5">
            <span className="absolute inset-y-[-3px] left-1/2 w-px bg-separator" />
            <motion.span
              className={cn(
                "absolute inset-y-0 rounded-full",
                r.v > 0 ? "left-1/2 origin-left bg-[var(--viz-div-pos)]" : "right-1/2 origin-right bg-[var(--viz-div-neg)]"
              )}
              style={{ width: `${(Math.abs(r.v) / 0.24) * 50}%` }}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: seen ? 1 : 0 }}
              transition={{ ...valueEase, delay: i * 0.1 }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Notebook cells appearing one after another. */
export function NotebookCells() {
  const cells = ["df = pd.read_csv('churn.csv')", "pipeline.fit(X_train, y_train)", "print(f1_score(y_test, pred))  # 0.84"];
  return (
    <div className="space-y-1.5 font-mono text-[12px]" aria-hidden="true">
      {cells.map((c, i) => (
        <motion.div
          key={c}
          initial={{ opacity: 0, x: -8 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true }}
          transition={{ ...enterSpring, delay: i * 0.15 }}
          className="flex gap-2 rounded-[8px] bg-background px-2.5 py-1.5"
        >
          <span className="text-muted-foreground">[{i + 1}]</span>
          <span className="truncate text-foreground">{c}</span>
        </motion.div>
      ))}
    </div>
  );
}

/** Three ways to predict. */
export function PredictModes() {
  const modes = [
    { t: "One row", d: "Type the inputs" },
    { t: "A file", d: "Batch CSV" },
    { t: "An API", d: "Key per model" },
  ];
  return (
    <div className="grid grid-cols-3 gap-2" aria-hidden="true">
      {modes.map((m, i) => (
        <motion.div
          key={m.t}
          initial={{ opacity: 0, scale: 0.94 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          transition={{ ...enterSpring, delay: i * 0.08 }}
          className="rounded-[10px] bg-background px-2.5 py-2"
        >
          <p className="text-[13px] font-medium text-foreground">{m.t}</p>
          <p className="text-[11px] text-muted-foreground">{m.d}</p>
        </motion.div>
      ))}
    </div>
  );
}

/** Two models compared metric by metric. */
export function CompareBars() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const metrics = [
    { m: "F1", a: 0.84, b: 0.79 },
    { m: "Recall", a: 0.81, b: 0.74 },
    { m: "AUC", a: 0.91, b: 0.88 },
  ];
  return (
    <div ref={ref} className="space-y-2.5" aria-hidden="true">
      {metrics.map((r, i) => (
        <div key={r.m} className="flex items-center gap-3 text-[12px]">
          <span className="w-12 shrink-0 text-muted-foreground">{r.m}</span>
          <span className="flex flex-1 flex-col gap-[3px]">
            <motion.span
              className="block h-1.5 origin-left rounded-full bg-[var(--viz-cat-1)]"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: seen ? r.a : 0 }}
              transition={{ ...valueEase, delay: i * 0.1 }}
            />
            <motion.span
              className="block h-1.5 origin-left rounded-full bg-[var(--viz-cat-2)]"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: seen ? r.b : 0 }}
              transition={{ ...valueEase, delay: i * 0.1 + 0.05 }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Columns checked for drift, rows arriving one by one. */
export function DriftRows() {
  const rows = [
    { c: "Tenure", psi: 0.03, state: "Stable" },
    { c: "Monthly charges", psi: 0.18, state: "Drifted" },
    { c: "Contract type", psi: 0.01, state: "Stable" },
    { c: "Support calls", psi: 0.06, state: "Stable" },
  ];
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <motion.div
          key={r.c}
          initial={{ opacity: 0, x: 16 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, margin: "-40px" }}
          transition={{ ...enterSpring, delay: i * 0.1 }}
          className="flex items-center gap-3 rounded-[12px] bg-card px-4 py-3 ring-1 ring-separator"
        >
          <span
            className={cn(
              "inline-flex w-[84px] shrink-0 items-center gap-1.5 text-[13px] font-medium",
              r.state === "Drifted" ? "text-warning" : "text-success"
            )}
          >
            <span className={cn("h-2 w-2 rounded-full", r.state === "Drifted" ? "bg-warning" : "bg-success")} aria-hidden="true" />
            {r.state}
          </span>
          <span className="min-w-0 flex-1 truncate text-[14px] text-foreground">{r.c}</span>
          <span className="hidden w-24 sm:block">
            <span className="block h-1.5 overflow-hidden rounded-full bg-fill-strong">
              <motion.span
                className={cn("block h-full origin-left rounded-full", r.state === "Drifted" ? "bg-warning" : "bg-success")}
                initial={{ scaleX: 0 }}
                whileInView={{ scaleX: Math.min(1, r.psi / 0.25) }}
                viewport={{ once: true }}
                transition={{ ...valueEase, delay: 0.2 + i * 0.1 }}
              />
            </span>
          </span>
          <span className="w-16 text-right text-[13px] tabular-nums text-muted-foreground">PSI {r.psi.toFixed(2)}</span>
        </motion.div>
      ))}
      <motion.div
        initial={{ opacity: 0, x: 16 }}
        whileInView={{ opacity: 1, x: 0 }}
        viewport={{ once: true, margin: "-40px" }}
        transition={{ ...enterSpring, delay: 0.45 }}
        className="flex items-center gap-3 rounded-[12px] bg-primary/[0.08] px-4 py-3"
      >
        <span className="w-[84px] shrink-0 text-[13px] font-medium text-primary">Scheduled</span>
        <span className="text-[14px] text-foreground">Retrain every Monday at 06:00, deploy if it holds up</span>
      </motion.div>
    </div>
  );
}

/** An infinite strip of the algorithms. */
export function AlgorithmMarquee({ names }: { names: string[] }) {
  const row = [...names, ...names];
  return (
    <div
      className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_10%,black_90%,transparent)]"
      aria-label={`Algorithms: ${names.join(", ")}`}
    >
      <motion.div
        className="flex w-max gap-2.5"
        animate={{ x: ["0%", "-50%"] }}
        transition={{ duration: 40, repeat: Infinity, ease: "linear" }}
        aria-hidden="true"
      >
        {row.map((n, i) => (
          <span key={i} className="whitespace-nowrap rounded-full bg-card px-4 py-2 text-[14px] text-foreground ring-1 ring-separator">
            {n}
          </span>
        ))}
      </motion.div>
    </div>
  );
}
