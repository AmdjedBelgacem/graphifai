"use client";

/**
 * Small motion building blocks. Plain HTML components (Button, Card) keep
 * CSS press/hover (`.press`, `.lift`); these add the springs where they matter.
 */
import * as React from "react";
import { motion, AnimatePresence, useInView, animate, useMotionValue, useTransform, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import {
  enterVariants,
  staggerVariants,
  switchVariants,
  hoverSpring,
  pressTransition,
  valueEase,
} from "@/lib/motion";

type DivProps = React.ComponentProps<typeof motion.div>;

/** One element entering on first view. */
export function Reveal({ className, delay = 0, ...props }: DivProps & { delay?: number }) {
  return (
    <motion.div
      initial="hidden"
      animate="show"
      variants={enterVariants}
      transition={{ delay }}
      className={className}
      {...props}
    />
  );
}

/** A group whose direct <StaggerItem> children enter 60 ms apart. */
export function Stagger({ className, ...props }: DivProps) {
  return <motion.div initial="hidden" animate="show" variants={staggerVariants} className={className} {...props} />;
}

export function StaggerItem({ className, ...props }: DivProps) {
  return <motion.div variants={enterVariants} className={className} {...props} />;
}

/** The whole page entering (enter only: App Router exit animations are brittle). */
export function PageTransition({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 260, damping: 30 }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** A clickable card: rises 3px on hover, gives way on press. */
export function HoverLift({ className, ...props }: DivProps) {
  return (
    <motion.div
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.98, transition: pressTransition }}
      transition={hoverSpring}
      className={cn("will-change-transform", className)}
      {...props}
    />
  );
}

/** Content that swaps (tab panels, steps): old leaves, new rises in. */
export function SwitchView({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={id} variants={switchVariants} initial="hidden" animate="show" exit="exit" className={className}>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** A horizontal bar growing to `value` (0..1) once it is in view. */
export function AnimatedBar({
  value,
  className,
  barClassName,
  color,
  height = 6,
  label,
}: {
  value: number;
  className?: string;
  barClassName?: string;
  color?: string;
  height?: number;
  label?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-20px" });
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div
      ref={ref}
      className={cn("w-full overflow-hidden rounded-full bg-fill", className)}
      style={{ height }}
      role={label ? "meter" : undefined}
      aria-label={label}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? 100 : undefined}
      aria-valuenow={label ? Math.round(v * 100) : undefined}
    >
      <motion.div
        className={cn("h-full origin-left rounded-full bg-primary", barClassName)}
        style={color ? { background: color } : undefined}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: inView ? v : 0 }}
        transition={valueEase}
      />
    </div>
  );
}

/** A ring filling to `value` (0..1), with optional centre content. */
export function AnimatedRing({
  value,
  size = 96,
  stroke = 8,
  color = "hsl(var(--primary))",
  children,
  className,
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: React.ReactNode;
  className?: string;
  label?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div
      className={cn("relative inline-flex items-center justify-center", className)}
      style={{ width: size, height: size }}
      role={label ? "meter" : undefined}
      aria-label={label}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? 100 : undefined}
      aria-valuenow={label ? Math.round(v * 100) : undefined}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fill-strong)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - v) }}
          transition={valueEase}
        />
      </svg>
      {children != null && <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>}
    </div>
  );
}

/** A number counting up to its value once. */
export function AnimatedNumber({
  value,
  format,
  className,
}: {
  value: number;
  format?: (n: number) => string;
  className?: string;
}) {
  const fmt = format ?? (Number.isInteger(value) ? (n: number) => Math.round(n).toLocaleString() : (n: number) => n.toFixed(2));
  const reduce = useReducedMotion();
  const mv = useMotionValue(reduce ? value : 0);
  const text = useTransform(mv, (n) => fmt(n));
  React.useEffect(() => {
    if (!Number.isFinite(value)) return;
    if (reduce) {
      mv.set(value);
      return;
    }
    const controls = animate(mv, value, valueEase);
    return () => controls.stop();
  }, [value, mv, reduce]);
  if (!Number.isFinite(value)) return <span className={className}>—</span>;
  return <motion.span className={cn("tabular-nums", className)}>{text}</motion.span>;
}

/**
 * A segmented control (iOS / macOS): the white thumb slides to the choice.
 * `layoutId` is unique per instance, so several on a page never swap thumbs.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
  size = "md",
  ariaLabel,
}: {
  options: { value: T; label: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
  size?: "sm" | "md";
  ariaLabel?: string;
}) {
  const id = React.useId();
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center rounded-[9px] bg-fill p-0.5",
        size === "sm" ? "h-7" : "h-8",
        className
      )}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative h-full rounded-[7px] px-3 font-medium transition-colors",
              size === "sm" ? "text-[12px]" : "text-[13px]",
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 rounded-[7px] bg-card shadow-[0_1px_3px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.04)] dark:bg-[#636366]"
                transition={{ type: "spring", stiffness: 500, damping: 35 }}
              />
            )}
            <span className="relative z-10 whitespace-nowrap">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export { motion, AnimatePresence };
