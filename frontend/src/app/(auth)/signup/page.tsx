"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { authSchema, type SignupInput } from "@/lib/validations/auth";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/workbench";
import { FieldError, PasswordInput, Spinner, linkCls } from "@/components/auth/AuthPanel";
import { AuthFooter, AuthHeading, PasswordStrength, authInputCls } from "@/components/auth/AuthShell";
import { toast } from "sonner";
import { useState } from "react";
import { ArrowRight } from "lucide-react";

export default function SignupPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<SignupInput>({
    resolver: zodResolver(authSchema.signup),
  });
  const password = watch("password") ?? "";

  async function onSubmit(data: SignupInput) {
    try {
      await apiClient.post("/auth/register", {
        body: {
          email: data.email,
          username: data.username,
          password: data.password,
          display_name: data.displayName,
        },
      });
      toast.success("Account created! Check your email to verify.");
      router.push("/login");
    } catch (err: any) {
      toast.error(err.message || "Registration failed");
    }
  }

  return (
    <>
      <AuthHeading title="Create your account" description="Free, and ready in a minute." />
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="displayName">
            <TextInput
              id="displayName"
              placeholder="Jane Doe"
              autoComplete="name"
              className={authInputCls}
              {...register("displayName")}
            />
            <FieldError>{errors.displayName?.message}</FieldError>
          </Field>

          <Field label="Username" htmlFor="username">
            <TextInput
              id="username"
              placeholder="jane_doe"
              autoComplete="username"
              className={authInputCls}
              {...register("username")}
            />
            <FieldError>{errors.username?.message}</FieldError>
          </Field>
        </div>

        <Field label="Email" htmlFor="email">
          <TextInput
            id="email"
            type="email"
            placeholder="name@company.com"
            autoComplete="email"
            className={authInputCls}
            {...register("email")}
          />
          <FieldError>{errors.email?.message}</FieldError>
        </Field>

        <Field label="Password" htmlFor="password">
          <PasswordInput
            id="password"
            shown={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
            placeholder="At least 8 characters"
            autoComplete="new-password"
            className={authInputCls}
            {...register("password")}
          />
          <PasswordStrength value={password} />
          <FieldError>{errors.password?.message}</FieldError>
        </Field>

        <Button type="submit" size="lg" className="mt-2 w-full" disabled={isSubmitting}>
          {isSubmitting ? (
            <Spinner />
          ) : (
            <>
              Create account
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>

        <p className="text-center text-subhead text-muted-foreground">
          By signing up, you agree to our{" "}
          <Link href="#" className={linkCls}>
            Terms
          </Link>{" "}
          and{" "}
          <Link href="#" className={linkCls}>
            Privacy Policy
          </Link>
          .
        </p>
      </form>
      <AuthFooter>
        Already have an account?{" "}
        <Link href="/login" className={linkCls}>
          Sign in
        </Link>
      </AuthFooter>
    </>
  );
}
