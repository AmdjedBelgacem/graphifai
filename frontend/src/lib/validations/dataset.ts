import { z } from "zod";

export const datasetSchema = {
  upload: z.object({
    name: z.string().min(1).max(256),
    is_training: z.boolean().default(true),
  }),
};

export type UploadDatasetInput = z.infer<typeof datasetSchema.upload>;
