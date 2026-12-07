import type { GraphaiElementContext } from "@/contexts/GraphaiContext";

interface ContextSuggestion {
  label: string;
  message: string;
}

export function getGraphaiSuggestions(ctx: GraphaiElementContext | null): ContextSuggestion[] {
  if (!ctx) return [];

  switch (ctx.type) {
    case "model_card": {
      const d = ctx.data;
      return [
        { label: "Compare models", message: `How does the ${d.algorithm || "this model"} compare to other algorithms for ${d.task || "this task"}?` },
        { label: "Key features", message: `What are the most important features for this ${d.algorithm || "model"}?` },
        { label: "Improve model", message: `How could I improve the performance of this ${d.algorithm || "model"}?` },
      ];
    }
    case "dataset_card": {
      const d = ctx.data;
      return [
        { label: "Data quality", message: `What data quality issues should I look for in the "${d.name || "this"}" dataset?` },
        { label: "Model suggestion", message: `What model would you recommend for the "${d.name || "this"}" dataset with ${d.row_count ?? "?"} rows and ${d.column_count ?? "?"} columns?` },
        { label: "Visualizations", message: `What visualizations would be most insightful for the "${d.name || "this"}" dataset?` },
      ];
    }
    case "prediction_batch": {
      const d = ctx.data;
      return [
        { label: "Batch accuracy", message: `Analyze the accuracy of this prediction batch "${d.name || "batch"}" with ${d.row_count ?? "?"} predictions.` },
        { label: "Error distribution", message: `What does the error distribution look like for this prediction batch?` },
        { label: "Worst predictions", message: `Which inputs in this batch performed worst and why?` },
      ];
    }
    default:
      return [];
  }
}
