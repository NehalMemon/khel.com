"use client"

import Link from "next/link"
import { useState, type FormEvent } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { getSession, signIn, signOut } from "@/lib/auth"
import { AppError, normalizeError } from "@/lib/errors"
import { fetchProfile } from "@/lib/queries/profile"
import { isSupabaseConfigured } from "@/lib/supabase-browser"

export function PartnerSignInForm({
  nextPath = "/partner/dashboard",
  initialError = null,
}: {
  nextPath?: string
  initialError?: string | null
}) {
  const queryClient = useQueryClient()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isRedirecting, setIsRedirecting] = useState(false)
  const [error, setError] = useState<AppError | null>(() =>
    initialError
      ? new AppError({
          code: "FORBIDDEN_RLS",
          source: "supabase_auth",
          operation: "partner_route_guard",
          httpStatus: 403,
          userMessage: initialError,
          retryable: false,
        })
      : null,
  )

  const isBusy = isSubmitting || isRedirecting

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isBusy) return
    setError(null)

    const trimmedEmail = email.trim()
    if (!trimmedEmail || !password) {
      setError(
        new AppError({
          code: "VALIDATION_ERROR",
          source: "ui",
          operation: "partner_sign_in",
          httpStatus: 400,
          userMessage: "Enter your partner email and password.",
          retryable: false,
        }),
      )
      return
    }

    setIsSubmitting(true)
    try {
      await signIn({ email: trimmedEmail, password })
      const session = await getSession()
      if (!session?.user) {
        throw new AppError({
          code: "AUTH_SESSION_EXPIRED",
          source: "supabase_auth",
          operation: "partner_sign_in_verify",
          httpStatus: 401,
          userMessage: "Your session could not be verified. Please try signing in again.",
          retryable: true,
        })
      }

      const profile = await fetchProfile(session.user.id)
      if (profile?.role !== "venue_owner") {
        await signOut().catch(() => undefined)
        queryClient.clear()
        setError(
          new AppError({
            code: "FORBIDDEN_RLS",
            source: "supabase_auth",
            operation: "partner_sign_in_role_check",
            httpStatus: 403,
            userMessage:
              "This account does not have partner venue access. Sign in with an approved venue owner account.",
            retryable: false,
          }),
        )
        return
      }

      await queryClient.invalidateQueries({ queryKey: ["auth"] })

      const mustChangePassword = Boolean(
        (profile as { must_change_password?: boolean }).must_change_password,
      )
      const targetPath = mustChangePassword ? "/auth/setup-password" : nextPath

      setIsRedirecting(true)
      // Full document navigation guarantees the newly written @supabase/ssr
      // cookies hit proxy.ts and Server Layouts without a cached redirect loop.
      window.location.assign(targetPath)
    } catch (caught) {
      setIsRedirecting(false)
      setError(normalizeError(caught, { source: "supabase_auth", operation: "partner_sign_in" }))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!isSupabaseConfigured()) {
    return (
      <Notice tone="warning" title="Supabase connection required">
        Add the public Supabase URL and anon key to .env.local to enable sign-in.
      </Notice>
    )
  }

  return (
    <form className="grid gap-5" onSubmit={(event) => void handleSubmit(event)}>
      {error ? (
        <ErrorAlert
          error={error}
          title="Could not sign in"
          operation={error.operation}
          onDismiss={() => setError(null)}
        />
      ) : null}
      <div className="grid gap-2">
        <Label htmlFor="email">Email address</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          disabled={isBusy}
          onChange={(event) => setEmail(event.target.value)}
          required
          className="h-11 border border-border bg-primary-soft text-foreground"
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="password">Password</Label>
        <div className="relative">
          <Input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Your password"
            value={password}
            disabled={isBusy}
            onChange={(event) => setPassword(event.target.value)}
            required
            className="h-11 border border-border bg-primary-soft pr-11 text-foreground"
          />
          <button
            type="button"
            disabled={isBusy}
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword((value) => !value)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      </div>
      <Button
        type="submit"
        size="lg"
        disabled={isBusy}
        className="mt-1 w-full bg-primary text-primary-foreground hover:bg-primary/90"
      >
        {isBusy ? (
          <>
            <LoaderCircle className="size-4 animate-spin" />
            {isRedirecting ? "Opening portal…" : "Signing in…"}
          </>
        ) : (
          <>
            Sign in
            <ArrowRight />
          </>
        )}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        New partner?{" "}
        <Link href="/partner/apply" className="font-semibold text-primary hover:underline">
          Apply to list your venue
        </Link>
      </p>
    </form>
  )
}
