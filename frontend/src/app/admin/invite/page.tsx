"use client"

import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { CheckCircle2, LoaderCircle, ShieldCheck } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Notice } from "@/components/app/notice"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"
import { getErrorMessage } from "@/lib/utils"

function AdminInviteContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = searchParams.get("token")?.trim() ?? ""

  const [loading, setLoading] = useState(true)
  const [inviteInfo, setInviteInfo] = useState<{
    email: string
    roleName: string
    expiresAt: string
  } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [fullName, setFullName] = useState("")
  const [password, setPassword] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function verifyToken() {
      if (!token) {
        setLoadError("Missing invitation token.")
        setLoading(false)
        return
      }
      try {
        const res = await fetch(`/api/admin/invites/accept?token=${encodeURIComponent(token)}`)
        const data = (await res.json()) as {
          email?: string
          roleName?: string
          expiresAt?: string
          error?: string
        }
        if (!res.ok || !data.email) {
          throw new Error(data.error || "Invalid or expired invitation.")
        }
        if (!cancelled) {
          setInviteInfo({
            email: data.email,
            roleName: data.roleName ?? "Platform Admin",
            expiresAt: data.expiresAt ?? "",
          })
        }
      } catch (err) {
        if (!cancelled) setLoadError(getErrorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void verifyToken()
    return () => {
      cancelled = true
    }
  }, [token])

  async function handleAccept(e: React.FormEvent) {
    e.preventDefault()
    if (!inviteInfo) return
    setSubmitError(null)
    setSubmitting(true)
    try {
      const res = await fetch("/api/admin/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          fullName: fullName.trim(),
          password,
        }),
      })
      const data = (await res.json()) as { ok?: boolean; email?: string; error?: string }
      if (!res.ok) {
        throw new Error(data.error || "Unable to accept invitation.")
      }

      const supabase = getSupabaseBrowserClient()
      await supabase.auth.signInWithPassword({
        email: inviteInfo.email,
        password,
      })

      router.replace("/admin")
    } catch (err) {
      setSubmitError(getErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="w-full max-w-md border-border bg-card text-foreground">
        <CardHeader className="space-y-1">
          <div className="flex items-center gap-2 text-primary">
            <ShieldCheck className="size-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">Khel.com Admin</span>
          </div>
          <CardTitle className="text-xl">Accept Platform Admin Invite</CardTitle>
          <CardDescription>
            Create your account credentials to activate your administrative access.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
              <LoaderCircle className="mr-2 size-4 animate-spin" />
              Verifying invitation...
            </div>
          ) : loadError || !inviteInfo ? (
            <Notice tone="error" title="Invitation Unavailable">
              {loadError ?? "This invitation is invalid or has expired."}
            </Notice>
          ) : (
            <form onSubmit={(e) => void handleAccept(e)} className="space-y-4">
              <div className="rounded-lg border border-border bg-background p-3 text-sm space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Email</span>
                  <span className="font-medium">{inviteInfo.email}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Assigned Role</span>
                  <Badge className="bg-primary/10 text-primary hover:bg-primary/10">
                    {inviteInfo.roleName}
                  </Badge>
                </div>
              </div>

              {submitError ? (
                <Notice tone="error" title="Could not complete setup">
                  {submitError}
                </Notice>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="invite-name">Full Name</Label>
                <Input
                  id="invite-name"
                  required
                  placeholder="Ayesha Khan"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="invite-password">Password (min 8 characters)</Label>
                <Input
                  id="invite-password"
                  type="password"
                  required
                  minLength={8}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>

              <Button
                type="submit"
                className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
                disabled={submitting}
              >
                {submitting ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                Activate Admin Account
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default function AdminInvitePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background flex items-center justify-center p-4 text-sm text-muted-foreground">
          Loading invitation...
        </div>
      }
    >
      <AdminInviteContent />
    </Suspense>
  )
}
