"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { authSchema, type LoginInput } from "@/lib/validations/auth";
import { apiClient } from "@/lib/api-client";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/workbench";
import { FieldError, PasswordInput, Spinner, linkCls } from "@/components/auth/AuthPanel";
import { AuthFooter, AuthHeading, authInputCls } from "@/components/auth/AuthShell";
import { toast } from "sonner";
import { useState } from "react";
import { ArrowRight } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const setTokens = useAuthStore((s) => s.setTokens);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(authSchema.login),
  });

  async function onSubmit(data: LoginInput) {
    try {
      const res = await apiClient.post<{
        access_token: string;
        refresh_token: string;
      }>("/auth/login", { body: data });
      setTokens(res.access_token, res.refresh_token);

      try {
        const workspaces = await apiClient.get<{ data: any[] }>("/workspaces");
        if (workspaces.data && workspaces.data.length > 0) {
          const ws = workspaces.data[0];
          useWorkspaceStore.getState().setWorkspaces(workspaces.data);
          useWorkspaceStore.getState().setCurrentWorkspace(ws);
          toast.success("Welcome back!");
          router.push(`/w/${ws.slug}`);
          return;
        }
      } catch {}

      toast.success("Welcome back!");
      router.push("/onboarding");
    } catch {
      toast.error("Invalid email or password");
    }
  }

  return (
    <>
      <AuthHeading title="Sign in" description="Welcome back to your workspace." />
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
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

        <Field
          label={
            <span className="flex items-center justify-between">
              Password
              <Link href="/forgot-password" className={`text-subhead font-normal ${linkCls}`}>
                Forgot password?
              </Link>
            </span>
          }
          htmlFor="password"
        >
          <PasswordInput
            id="password"
            shown={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
            placeholder="Your password"
            autoComplete="current-password"
            className={authInputCls}
            {...register("password")}
          />
          <FieldError>{errors.password?.message}</FieldError>
        </Field>

        <Button type="submit" size="lg" className="mt-2 w-full" disabled={isSubmitting}>
          {isSubmitting ? (
            <Spinner />
          ) : (
            <>
              Sign in
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>
      </form>
      <AuthFooter>
        New to Graphifai?{" "}
        <Link href="/signup" className={linkCls}>
          Create an account
        </Link>
      </AuthFooter>
    </>
  );
}
