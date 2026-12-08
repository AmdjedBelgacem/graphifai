import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/* Capsule labels. Status badges pair colour with their word (never colour alone). */
const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors",
  {
    variants: {
      variant: {
        default: "bg-primary/10 text-primary",
        secondary: "bg-chip text-chip-foreground",
        destructive: "bg-destructive-wash text-destructive",
        outline: "text-foreground shadow-[inset_0_0_0_1px_var(--separator)]",
        success: "bg-success-wash text-success",
        warning: "bg-warning-wash text-warning",
        info: "bg-primary/10 text-primary",
        solid: "bg-primary text-primary-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
