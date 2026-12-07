import { z } from "zod";

export const datasetSchema = {
  update: z.object({
    name: z.string().min(1).max(256).optional(),
    isTraining: z.boolean().optional(),
  }),
};

export const modelSchema = {
  train: z.object({
    name: z.string().min(1, "Model name is required").max(256),
    trainingDatasetId: z.string().uuid("Invalid dataset"),
    targetColumn: z.string().min(1, "Target column is required"),
    featureColumns: z.array(z.string()).optional(),
    task: z.enum(["regression", "classification"]),
    algorithm: z.string(),
    useAutoml: z.boolean(),
    timeBudget: z.number().min(60).max(86400),
    testSplit: z.number().min(0.05).max(0.5),
    crossValidationFolds: z.number().min(2).max(20),
  }),
};

export type TrainModelInput = z.infer<typeof modelSchema.train>;
