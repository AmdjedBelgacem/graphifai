import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/* Apple buttons: pills, one blue for the main action, a translucent fill for the rest.
   36 px on desktop, 44 px under a coarse pointer (touch). Press = scale .97 in 150 ms. */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-sm font-medium select-none " +
    "transition-[background-color,color,box-shadow,transform,opacity] duration-150 ease-out active:scale-[0.97] " +
    "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 " +
    "disabled:pointer-events-none disabled:opacity-40 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        primary: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive: "bg-destructive-wash text-destructive hover:bg-destructive hover:text-destructive-foreground",
        "destructive-solid": "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "bg-transparent text-foreground shadow-[inset_0_0_0_1px_var(--separator)] hover:bg-fill",
        secondary: "bg-fill text-foreground hover:bg-fill-strong",
        ghost: "text-foreground hover:bg-fill",
        link: "rounded-md text-link underline-offset-4 hover:underline active:scale-100",
        soft: "bg-primary/10 text-primary hover:bg-primary/15",
        plain: "text-primary hover:bg-primary/10",
      },
      size: {
        default: "h-9 px-4 pointer-coarse:h-11",
        sm: "h-7 px-3 text-subhead pointer-coarse:h-9",
        lg: "h-11 px-6 text-[15px]",
        xl: "h-12 px-8 text-base",
        icon: "h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11",
        "icon-sm": "h-7 w-7 pointer-coarse:h-9 pointer-coarse:w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

interface SlotProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
}

function Slot({ children, ...props }: SlotProps) {
  if (React.isValidElement(children)) {
    return React.cloneElement(children, {
      ...props,
      // @ts-expect-error - merge className with child's className
      className: cn(props.className, children.props.className),
    });
  }
  return <>{children}</>;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    if (asChild) {
      // data-* / aria-* / title reach the child (e.g. the tutorial's data-tour on a link styled as a button).
      const passed = Object.fromEntries(
        Object.entries(props).filter(([k]) => k.startsWith("data-") || k.startsWith("aria-") || k === "title")
      );
      return (
        <Slot {...passed} className={cn(buttonVariants({ variant, size, className }))}>
          {props.children as React.ReactElement}
        </Slot>
      );
    }
    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
