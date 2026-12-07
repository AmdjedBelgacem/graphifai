"use client";

import { useCallback } from "react";
import { useGraphai } from "@/contexts/GraphaiContext";
import type { GraphaiElementContext } from "@/contexts/GraphaiContext";

export function useGraphaiContext() {
  const { setContext } = useGraphai();

  const createModelContext = useCallback(
    (model: Record<string, any>, slug: string) => {
      const ctx: GraphaiElementContext = {
        type: "model_card",
        label: model.name || "Model",
        data: model,
        page: "models",
        slug,
      };
      setContext(ctx);
    },
    [setContext],
  );

  const createContext = useCallback(
    (ctx: GraphaiElementContext) => setContext(ctx),
    [setContext],
  );

  return { createContext, createModelContext };
}
