"use client"

import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"
import { KeyRound, LoaderCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Notice } from "@/components/app/notice"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"
import { useAuth } from "@/components/auth/auth-provider"

export default function SetupPasswordPage() {
  const router = useRouter()
  const { refreshProfile } = useAuth()
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (password.length < 8) {
      setError("Password must be at least 8 characters.")
      return
    }
    if (password !== confirm) {
      setError("Passwords do not match.")
      return
    }

    setSaving(true)
    try {
      const supabase = getSupabaseBrowserClient()
      const { error: updateErr } = await supabase.auth.updateUser({ password })
      if (updateErr) throw new Error(updateErr.message)

      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      const res = await fetch("/api/auth/setup-password", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      })
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(payload.error || "Could not finalize password setup.")
      }

      await refreshProfile()
      router.replace("/partner/dashboard")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <Card className="w-full max-w-md border border-border bg-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <KeyRound className="size-5 text-primary" />
            Set Your Password
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Create a personal password before accessing your Partner Dashboard.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? <Notice tone="error" title="Error">{error}</Notice> : null}
            <div className="space-y-1.5">
              <Label htmlFor="new-password">New Password</Label>
              <Input
                id="new-password"
                type="password"
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">Confirm Password</Label>
              <Input
                id="confirm-password"
                type="password"
                minLength={8}
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Re-enter password"
              />
            </div>
            <Button
              type="submit"
              disabled={saving}
              className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {saving ? <LoaderCircle className="size-4 animate-spin" /> : null}
              Save Password & Continue
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
