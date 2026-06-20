import { z } from "zod";

export const workspaceSchema = {
  create: z.object({
    name: z.string().min(1, "Name is required").max(256),
    slug: z
      .string()
      .min(3)
      .max(128)
      .regex(/^[a-z0-9-]+$/, "Only lowercase letters, numbers, and hyphens"),
    type: z.enum(["public", "private"]),
    description: z.string().max(2000).optional(),
  }),
  update: z.object({
    name: z.string().min(1).max(256).optional(),
    description: z.string().max(2000).optional(),
    type: z.enum(["public", "private"]).optional(),
  }),
};

export type CreateWorkspaceInput = z.infer<typeof workspaceSchema.create>;
export type UpdateWorkspaceInput = z.infer<typeof workspaceSchema.update>;
