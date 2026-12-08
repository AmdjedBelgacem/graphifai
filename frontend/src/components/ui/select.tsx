"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { ChevronDown, Check } from "lucide-react";
import { motion } from "motion/react";

interface SelectContextValue {
  value: string;
  onValueChange: (value: string) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
}

const SelectContext = React.createContext<SelectContextValue | null>(null);

function useSelectContext() {
  const ctx = React.useContext(SelectContext);
  if (!ctx) throw new Error("Select components must be used within Select");
  return ctx;
}

interface SelectProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  children: React.ReactNode;
}

function Select({
  value: controlledValue,
  defaultValue,
  onValueChange,
  children,
}: SelectProps) {
  const [uncontrolledValue, setUncontrolledValue] = React.useState(
    defaultValue || ""
  );
  const [open, setOpen] = React.useState(false);

  const isControlled = controlledValue !== undefined;
  const value = isControlled ? controlledValue : uncontrolledValue;
  const setValue = React.useCallback(
    (v: string) => {
      if (!isControlled) setUncontrolledValue(v);
      onValueChange?.(v);
      setOpen(false);
    },
    [isControlled, onValueChange]
  );

  return (
    <SelectContext.Provider value={{ value, onValueChange: setValue, open, setOpen }}>
      {children}
    </SelectContext.Provider>
  );
}

function SelectValue({
  className,
  placeholder,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { placeholder?: string }) {
  const { value } = useSelectContext();
  return (
    <span className={cn("block truncate", !value && "text-muted-foreground", className)} {...props}>
      {value || placeholder || "Select..."}
    </span>
  );
}

const SelectTrigger = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement>
>(({ className, children, ...props }, ref) => {
  const { open, setOpen } = useSelectContext();
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => setOpen(!open)}
      className={cn(
        "flex h-9 w-full items-center justify-between gap-2 rounded-[9px] border border-input bg-card px-3 py-2 text-sm text-foreground transition-[border-color,box-shadow] duration-150 pointer-coarse:h-11",
        "focus:outline-none focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/40",
        "disabled:cursor-not-allowed disabled:opacity-40",
        className
      )}
      {...props}
    >
      {children}
      <ChevronDown
        className={cn(
          "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
          open && "rotate-180"
        )}
      />
    </button>
  );
});
SelectTrigger.displayName = "SelectTrigger";

function SelectContent({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  const { open, setOpen } = useSelectContext();
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <div className="relative z-50" ref={ref}>
      <motion.div
        role="listbox"
        initial={{ opacity: 0, scale: 0.96, y: -4 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 500, damping: 35 }}
        style={{ transformOrigin: "top" }}
        className={cn(
          "absolute top-full mt-1.5 max-h-64 w-full min-w-[8rem] overflow-auto rounded-xl bg-popover p-1 text-popover-foreground shadow-xl ring-1 ring-black/[0.06] dark:ring-white/10",
          className
        )}
        {...(props as React.ComponentProps<typeof motion.div>)}
      >
        {children}
      </motion.div>
    </div>
  );
}

interface SelectItemProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  value: string;
}

const SelectItem = React.forwardRef<HTMLButtonElement, SelectItemProps>(
  ({ className, children, value: itemValue, ...props }, ref) => {
    const { value, onValueChange } = useSelectContext();
    const selected = value === itemValue;
    return (
      <button
        ref={ref}
        type="button"
        role="option"
        aria-selected={selected}
        onClick={() => onValueChange(itemValue)}
        className={cn(
          "relative flex w-full cursor-default select-none items-center rounded-[7px] py-1.5 pl-8 pr-2 text-left text-sm outline-none pointer-coarse:py-2.5",
          "hover:bg-primary hover:text-primary-foreground",
          "focus-visible:bg-primary focus-visible:text-primary-foreground",
          "data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
          className
        )}
        {...props}
      >
        {selected && (
          <span className="absolute left-2 flex h-4 w-4 items-center justify-center">
            <Check className="h-3 w-3" />
          </span>
        )}
        {children}
      </button>
    );
  }
);
SelectItem.displayName = "SelectItem";

const SelectGroup = React.Fragment;

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectItem,
};
