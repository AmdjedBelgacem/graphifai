import { z } from "zod";

export const workspaceSchema = {
  create: z.object({
    name: z.string().min(1, "Name is required").max(256),
    slug: z
      .string()
      .min(3, "Slug must be at least 3 characters")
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

  invite: z.object({
    email: z.string().email("Invalid email"),
    role: z.enum(["admin", "modeler", "analyst", "viewer"]),
    message: z.string().max(500).optional(),
  }),
};

export type CreateWorkspaceInput = z.infer<typeof workspaceSchema.create>;
export type InviteMemberInput = z.infer<typeof workspaceSchema.invite>;
