"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, ChevronLeft, KeyRound, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { authSchema, type ForgotPasswordInput } from "@/lib/validations/auth";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/workbench";
import { FieldError, Spinner, linkCls } from "@/components/auth/AuthPanel";
import { AuthFooter, AuthHeading, authInputCls } from "@/components/auth/AuthShell";

export default function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(authSchema.forgotPassword),
  });

  async function onSubmit(data: ForgotPasswordInput) {
    try {
      // The API answers the same way whether or not the email exists.
      await apiClient.post("/auth/forgot-password", { body: data });
      setSentTo(data.email);
    } catch {
      toast.error("Something went wrong. Please try again.");
    }
  }

  if (sentTo) {
    return (
      <>
        <AuthHeading
          icon={MailCheck}
          tone="success"
          title="Check your email"
          description={
            <>
              If an account exists for <span className="font-medium text-foreground">{sentTo}</span>, we&apos;ve sent a
              link to reset your password. It&apos;s valid for one hour.
            </>
          }
        />
        <Button asChild size="lg" variant="secondary" className="w-full">
          <Link href="/login">Back to sign in</Link>
        </Button>
      </>
    );
  }

  return (
    <>
      <AuthHeading
        icon={KeyRound}
        title="Reset your password"
        description="Enter your email and we'll send you a link to choose a new one."
      />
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

        <Button type="submit" size="lg" className="mt-2 w-full" disabled={isSubmitting}>
          {isSubmitting ? (
            <Spinner />
          ) : (
            <>
              Send reset link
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
