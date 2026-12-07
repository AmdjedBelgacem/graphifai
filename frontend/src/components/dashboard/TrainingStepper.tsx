"use client";

import { cn } from "@/lib/utils";
import { Check } from "lucide-react";
import { memo } from "react";

interface Step {
  label: string;
  number: number;
}

interface TrainingStepperProps {
  steps: Step[];
  currentStep: number;
  onStepClick?: (step: number) => void;
  className?: string;
}

export const TrainingStepper = memo(function TrainingStepper({
  steps,
  currentStep,
  onStepClick,
  className,
}: TrainingStepperProps) {
  return (
    <nav
      className={cn("flex items-center gap-0", className)}
      aria-label="Training progress"
    >
      {steps.map((step, i) => {
        const isCompleted = step.number < currentStep;
        const isActive = step.number === currentStep;
        const isLast = i === steps.length - 1;

        return (
          <div key={step.number} className="flex items-center">
            <button
              onClick={() => onStepClick?.(step.number)}
              disabled={!isCompleted && !isActive}
              className="flex items-center gap-2 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
            >
              <div
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded-full text-[12px] font-bold transition-colors",
                  isCompleted && "bg-emerald-500 text-white",
                  isActive && "bg-primary text-white",
                  !isCompleted && !isActive && "bg-muted text-muted-foreground",
                )}
                aria-current={isActive ? "step" : undefined}
              >
                {isCompleted ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  step.number
                )}
              </div>
              <span
                className={cn(
                  "text-[13px] font-medium",
                  isActive ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {step.label}
              </span>
            </button>
            {!isLast && (
              <div
                className={cn(
                  "mx-3 h-px w-8",
                  isCompleted ? "bg-emerald-500" : "bg-border",
                )}
                aria-hidden="true"
              />
            )}
          </div>
        );
      })}
    </nav>
  );
});
