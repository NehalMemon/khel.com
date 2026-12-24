"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { CheckCircle2, Eye, EyeOff, KeyRound, LoaderCircle, ShieldAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"

type PageStatus = "loading" | "ready" | "invalid" | "success"

function stripUrlAuthParams() {
  if (typeof window === "undefined") return
  if (window.location.hash || window.location.search) {
    window.history.replaceState({}, document.title, window.location.pathname)
  }
}

export default function SetPasswordPage() {
  const router = useRouter()
  const { refreshProfile } = useAuth()

  const handledRef = useRef(false)
  const resolvedRef = useRef(false)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [status, setStatus] = useState<PageStatus>("loading")
  const [linkError, setLinkError] = useState<string | null>(null)
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (handledRef.current) return
    handledRef.current = true

    const supabase = getSupabaseBrowserClient()

    function clearSafetyTimer() {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
    }

    function markReady() {
      if (resolvedRef.current) return
      resolvedRef.current = true
      clearSafetyTimer()
      stripUrlAuthParams()
      setStatus("ready")
    }

    function markInvalid(message?: string) {
      if (resolvedRef.current) return
      resolvedRef.current = true
      clearSafetyTimer()
      stripUrlAuthParams()
      if (message) setLinkError(message)
      setStatus("invalid")
    }

    timeoutRef.current = setTimeout(() => {
      markInvalid(
        "Verification timed out. Please open the invitation link again or request a new invite.",
      )
    }, 5000)

    const { data: subscriptionData } = supabase.auth.onAuthStateChange((event, session) => {
      if (resolvedRef.current) return
      if (
        (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "PASSWORD_RECOVERY") &&
        session
      ) {
        markReady()
      }
    })

    async function verifyInviteSession() {
      try {
        const hashParams = new URLSearchParams(window.location.hash.slice(1))
        if (hashParams.has("error") || hashParams.has("error_description")) {
          const desc = hashParams.get("error_description")
          markInvalid(desc ? desc.replace(/\+/g, " ") : undefined)
          return
        }

        const accessToken = hashParams.get("access_token")
        const refreshToken = hashParams.get("refresh_token")

        if (accessToken && !refreshToken) {
          markInvalid("This invitation link is missing a refresh token or has expired.")
          return
        }

        if (accessToken && refreshToken) {
          const { data, error: sessionErr } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          })
          stripUrlAuthParams()
          if (!sessionErr && data.session) {
            markReady()
          } else {
            markInvalid(sessionErr?.message || undefined)
          }
          return
        }

        const searchParams = new URLSearchParams(window.location.search)
        const pkceCode = searchParams.get("code")

        if (pkceCode) {
          const { data, error: exchangeErr } = await supabase.auth.exchangeCodeForSession(pkceCode)
          stripUrlAuthParams()
          if (!exchangeErr && data.session) {
            markReady()
          } else {
            markInvalid(exchangeErr?.message || undefined)
          }
          return
        }

        const { data: sessionData, error: getSessionErr } = await supabase.auth.getSession()
        if (!getSessionErr && sessionData.session) {
          markReady()
        } else {
          markInvalid()
        }
      } catch {
        markInvalid()
      } finally {
        if (!resolvedRef.current) {
          markInvalid()
        }
      }
    }

    void verifyInviteSession()

    return () => {
      subscriptionData.subscription.unsubscribe()
    }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return

    setError(null)

    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters long.")
      return
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.")
      return
    }

    setIsSubmitting(true)
    try {
      const supabase = getSupabaseBrowserClient()
      const { data: sessionData } = await supabase.auth.getSession()
      if (!sessionData.session) {
        setStatus("invalid")
        return
      }

      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPassword,
      })
      if (updateErr) {
        setError(updateErr.message || "Could not update password. Please try again.")
        return
      }

      const accessToken = sessionData.session.access_token
      await fetch("/api/auth/setup-password", {
        method: "POST",
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      }).catch(() => undefined)

      await refreshProfile().catch(() => undefined)
      setNewPassword("")
      setConfirmPassword("")
      setStatus("success")

      setTimeout(() => {
        router.replace("/partner/dashboard")
      }, 1500)
    } catch {
      setError("Could not update password. Please try again.")
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <Card className="w-full max-w-md border border-border bg-card">
        {status === "loading" ? (
          <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <LoaderCircle className="size-8 animate-spin text-primary" />
            <p className="text-sm font-medium text-foreground">Verifying your invitation link…</p>
            <p className="text-xs text-muted-foreground">Please wait a moment.</p>
          </CardContent>
        ) : status === "invalid" ? (
          <>
            <CardHeader className="text-center">
              <ShieldAlert className="mx-auto size-10 text-[#F97316]" />
              <CardTitle className="mt-2 text-xl">Invitation Link Invalid or Expired</CardTitle>
              <CardDescription className="text-muted-foreground">
                {linkError ??
                  "This password setup link has expired, was already used, or is missing a valid session. Please sign in or contact Khel.com support for a new invite."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <Button
                asChild
                className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
              >
                <Link href="/auth/sign-in">Go to Sign In</Link>
              </Button>
              <Button asChild variant="outline" className="w-full border-border">
                <Link href="/">Return Home</Link>
              </Button>
            </CardContent>
          </>
        ) : status === "success" ? (
          <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <CheckCircle2 className="size-10 text-[#10B981]" />
            <h1 className="text-xl font-semibold text-foreground">Password Saved</h1>
            <p className="text-sm text-muted-foreground">
              Your account is ready. Redirecting you to your Partner Dashboard…
            </p>
            <Button
              asChild
              variant="outline"
              className="mt-2 border-border"
            >
              <Link href="/partner/dashboard">Open Partner Dashboard</Link>
            </Button>
          </CardContent>
        ) : (
          <>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xl">
                <KeyRound className="size-5 text-primary" />
                Set Your Password
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                Welcome to Khel.com. Create a strong password to finish setting up your venue owner
                account.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {error ? (
                  <Notice tone="error" title="Validation Error">
                    {error}
                  </Notice>
                ) : null}

                <div className="space-y-1.5">
                  <Label htmlFor="new-password">New Password</Label>
                  <div className="relative">
                    <Input
                      id="new-password"
                      type={showNewPassword ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={8}
                      required
                      disabled={isSubmitting}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showNewPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="confirm-password">Confirm Password</Label>
                  <div className="relative">
                    <Input
                      id="confirm-password"
                      type={showConfirmPassword ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={8}
                      required
                      disabled={isSubmitting}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={
                        showConfirmPassword ? "Hide confirm password" : "Show confirm password"
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  {isSubmitting ? <LoaderCircle className="size-4 animate-spin" /> : null}
                  {isSubmitting ? "Saving Password…" : "Save Password & Continue"}
                </Button>
              </form>
            </CardContent>
          </>
        )}
      </Card>
    </div>
  )
}
