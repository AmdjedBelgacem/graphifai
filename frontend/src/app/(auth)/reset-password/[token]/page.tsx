"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, ChevronLeft, Clock, LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { authSchema, type ResetPasswordInput } from "@/lib/validations/auth";
import { apiClient, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/workbench";
import { FieldError, PasswordInput, Spinner, linkCls } from "@/components/auth/AuthPanel";
import { AuthFooter, AuthHeading, PasswordStrength, authInputCls } from "@/components/auth/AuthShell";

export default function ResetPasswordPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [linkInvalid, setLinkInvalid] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(authSchema.resetPassword),
  });
  const newPassword = watch("newPassword") ?? "";

  async function onSubmit(data: ResetPasswordInput) {
    try {
      await apiClient.post("/auth/reset-password", {
        body: { token, new_password: data.newPassword },
      });
      toast.success("Password updated. Sign in with your new password.");
      router.push("/login");
    } catch (err) {
      if (err instanceof ApiError && (err.status === 400 || err.status === 404)) {
        setLinkInvalid(true);
      } else {
        toast.error("Couldn't reset your password. Please try again.");
      }
    }
  }

  if (linkInvalid) {
    return (
      <>
        <AuthHeading
          icon={Clock}
          tone="warning"
          title="This link has expired"
          description="This reset link is invalid or has expired. Reset links are valid for one hour."
        />
        <Button asChild size="lg" className="w-full">
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      </>
    );
  }

  return (
    <>
      <AuthHeading icon={LockKeyhole} title="Choose a new password" description="You'll sign in with it from now on." />
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Field label="New password" htmlFor="newPassword">
          <PasswordInput
            id="newPassword"
            shown={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
            autoComplete="new-password"
            className={authInputCls}
            {...register("newPassword")}
          />
          <PasswordStrength value={newPassword} />
          <FieldError>{errors.newPassword?.message}</FieldError>
        </Field>

        <Field label="Confirm password" htmlFor="confirmPassword">
          <PasswordInput
            id="confirmPassword"
            shown={showPassword}
            autoComplete="new-password"
            className={authInputCls}
            {...register("confirmPassword")}
          />
          <FieldError>{errors.confirmPassword?.message}</FieldError>
        </Field>

        <Button type="submit" size="lg" className="mt-2 w-full" disabled={isSubmitting}>
          {isSubmitting ? (
            <Spinner />
          ) : (
            <>
              Update password
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>
      </form>
      <AuthFooter>
        <Link href="/login" className={`inline-flex items-center gap-0.5 ${linkCls}`}>
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Back to sign in
        </Link>
      </AuthFooter>
    </>
  );
}
