"use client";

import { MotionConfig } from "motion/react";
import { Toaster } from "sonner";
import { QueryProvider } from "@/providers/QueryProvider";
import { ThemeProvider, useTheme } from "@/providers/ThemeProvider";
import { AuthProvider } from "@/providers/AuthProvider";
import { type ReactNode } from "react";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <QueryProvider>
        <ThemeProvider>
          {/* "user": with reduced motion on, transforms are dropped and only opacity animates. */}
          <MotionConfig reducedMotion="user">{children}</MotionConfig>
        </ThemeProvider>
      </QueryProvider>
    </AuthProvider>
  );
}

/** Toasts follow the app theme (light / dark) and sit above the phone tab bar. */
export function ThemedToaster() {
  const { theme } = useTheme();
  return (
    <Toaster
      theme={theme}
      richColors
      position="top-center"
      toastOptions={{
        className: "text-sm !rounded-2xl !shadow-lg",
      }}
    />
  );
}
