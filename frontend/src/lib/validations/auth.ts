import { z } from "zod";

export const authSchema = {
  login: z.object({
    email: z.string().email("Invalid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
  }),
  signup: z.object({
    email: z.string().email("Invalid email address"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .regex(/[A-Z]/, "Must contain an uppercase letter")
      .regex(/[a-z]/, "Must contain a lowercase letter")
      .regex(/[0-9]/, "Must contain a number"),
    displayName: z
      .string()
      .min(2, "Name must be at least 2 characters")
      .max(128),
  }),
};

export type LoginInput = z.infer<typeof authSchema.login>;
export type SignupInput = z.infer<typeof authSchema.signup>;
