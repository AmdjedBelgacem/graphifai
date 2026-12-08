/**
 * The motion language (see the design canvas, "Design system and motion").
 * Every animation in the app maps to one of these. Reduced motion is handled
 * once by <MotionConfig reducedMotion="user"> in app/providers.tsx.
 */
import type { Transition, Variants } from "motion/react";

/** Cards and sections on first view. */
export const enterSpring: Transition = { type: "spring", stiffness: 260, damping: 30 };
/** Segmented controls and tabs sliding to the choice. */
export const indicatorSpring: Transition = { type: "spring", stiffness: 500, damping: 35 };
/** Clickable cards rising under the pointer. */
export const hoverSpring: Transition = { type: "spring", stiffness: 400, damping: 22 };
/** Bars, rings and numbers growing to their value, once. */
export const valueEase: Transition = { duration: 0.9, ease: [0.22, 1, 0.36, 1] };
/** Buttons and cards giving way. */
export const pressTransition: Transition = { duration: 0.15 };

export const STAGGER = 0.06;

export const enterVariants: Variants = {
  hidden: { opacity: 0, y: 14, scale: 0.985 },
  show: { opacity: 1, y: 0, scale: 1, transition: enterSpring },
};

export const staggerVariants: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: STAGGER } },
};

/** Tab content: rises in, leaves first (AnimatePresence mode="wait"). */
export const switchVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { ...enterSpring } },
  exit: { opacity: 0, y: -6, transition: { duration: 0.12 } },
};
