"use client"

import { useMemo, useState } from "react"
import { LoaderCircle, Mail, Plus, RefreshCw, ShieldAlert, Trash2, XCircle } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Notice } from "@/components/app/notice"
import { useMyPlatformAdminContext } from "@/hooks/use-admin-data"
import {
  getAdminAccessToken,
  usePendingPlatformInvites,
  usePlatformAdminsList,
  usePlatformRolesList,
} from "@/hooks/use-platform-admin-team"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"
import { getErrorMessage } from "@/lib/utils"

export default function AdminTeamPage() {
  const queryClient = useQueryClient()
  const ctxQuery = useMyPlatformAdminContext()
  const canManageRoles =
    Boolean(ctxQuery.data?.permissions.includes("manage_roles" as never)) ||
    Boolean(ctxQuery.data?.permissions.includes("manage_platform_admins" as never))

  const rolesQuery = usePlatformRolesList()
  const adminsQuery = usePlatformAdminsList()
  const invitesQuery = usePendingPlatformInvites()

  const [email, setEmail] = useState("")
  const [roleId, setRoleId] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data])
  const admins = useMemo(() => adminsQuery.data ?? [], [adminsQuery.data])
  const invites = useMemo(() => invitesQuery.data ?? [], [invitesQuery.data])

  if (!canManageRoles) {
    return (
      <Card className="border-border bg-card text-foreground">
        <CardContent className="py-12 text-center">
          <ShieldAlert className="mx-auto size-8 text-[#F97316]" />
          <p className="mt-3 text-sm font-medium">
            You do not have permission (`manage_roles`) to manage Platform Admins.
          </p>
        </CardContent>
      </Card>
    )
  }

  const getToken = getAdminAccessToken

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    if (!email.trim() || !roleId) {
      setError("Email and role are required.")
      return
    }
    setSubmitting(true)
    try {
      const token = await getToken()
      const res = await fetch("/api/admin/roles/assign", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ email: email.trim(), roleId }),
      })
      const payload = (await res.json()) as {
        mode?: "assigned" | "invited"
        email?: string
        roleName?: string
        inviteUrl?: string
        error?: string
      }
      if (!res.ok) throw new Error(payload.error || "Failed to assign role")

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "platform-admins"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "platform-invites"] }),
      ])

      if (payload.mode === "assigned") {
        setNotice(`Assigned ${payload.roleName} to ${payload.email}.`)
      } else {
        setNotice(
          payload.inviteUrl
            ? `Invitation sent to ${payload.email}. Dev invite link: ${payload.inviteUrl}`
            : `Invitation sent to ${payload.email}.`,
        )
      }
      setEmail("")
      setRoleId("")
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRemoveAdmin(adminId: string) {
    setError(null)
    setNotice(null)
    setBusyId(adminId)
    try {
      const supabase = getSupabaseBrowserClient()
      const { error: delErr } = await supabase.from("platform_admins").delete().eq("id", adminId)
      if (delErr) throw delErr
      await queryClient.invalidateQueries({ queryKey: ["admin", "platform-admins"] })
      setNotice("Removed platform admin.")
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleResendInvite(inviteId: string) {
    setError(null)
    setNotice(null)
    setBusyId(inviteId)
    try {
      const token = await getToken()
      const res = await fetch(`/api/admin/invites/${inviteId}/resend`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      const payload = (await res.json()) as { email?: string; inviteUrl?: string; error?: string }
      if (!res.ok) throw new Error(payload.error || "Failed to resend invite")
      await queryClient.invalidateQueries({ queryKey: ["admin", "platform-invites"] })
      setNotice(
        payload.inviteUrl
          ? `Resent invitation to ${payload.email}. Dev invite link: ${payload.inviteUrl}`
          : `Resent invitation to ${payload.email}.`,
      )
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    setError(null)
    setNotice(null)
    setBusyId(inviteId)
    try {
      const token = await getToken()
      const res = await fetch(`/api/admin/invites/${inviteId}/revoke`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      const payload = (await res.json()) as { error?: string }
      if (!res.ok) throw new Error(payload.error || "Failed to revoke invite")
      await queryClient.invalidateQueries({ queryKey: ["admin", "platform-invites"] })
      setNotice("Invitation revoked.")
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Platform Admin Team</h1>
        <p className="text-sm text-muted-foreground">
          Assign roles to existing users or invite new administrators via email.
        </p>
      </div>

      {error ? <Notice tone="error" title="Action failed">{error}</Notice> : null}
      {notice ? <Notice tone="success" title="Done">{notice}</Notice> : null}

      <Card className="border-border bg-card text-foreground">
        <CardHeader>
          <CardTitle className="text-base">Assign Platform Admin</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleAssign(e)} className="grid gap-4 sm:grid-cols-12 items-end">
            <div className="sm:col-span-5 space-y-1.5">
              <Label htmlFor="team-email">User Email</Label>
              <Input
                id="team-email"
                type="email"
                required
                placeholder="operator@khel.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="sm:col-span-5 space-y-1.5">
              <Label>Role</Label>
              <Select value={roleId} onValueChange={setRoleId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a role" />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Button
                type="submit"
                className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
                disabled={submitting}
              >
                {submitting ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}
                Assign
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="border-border bg-card text-foreground">
        <CardHeader>
          <CardTitle className="text-base tabular-nums">Active Platform Admins ({admins.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {admins.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No active platform admins.</p>
          ) : (
            <div className="divide-y divide-border">
              {admins.map((admin) => {
                const role = roles.find((r) => r.id === admin.role_id)
                return (
                  <div key={admin.id} className="flex items-center justify-between py-3 text-sm">
                    <div>
                      <p className="font-medium">{admin.profiles?.name ?? admin.profiles?.email ?? admin.user_id}</p>
                      <p className="text-xs text-muted-foreground">{admin.profiles?.email ?? ""}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">{role?.name ?? "Unknown Role"}</Badge>
                      <Button
                        size="xs"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={busyId === admin.id}
                        onClick={() => void handleRemoveAdmin(admin.id)}
                      >
                        <Trash2 className="size-3.5" />
                        Remove
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-border bg-card text-foreground">
        <CardHeader>
          <CardTitle className="text-base tabular-nums">Pending Invitations ({invites.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {invites.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No pending invitations.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {invites.map((inv) => (
                <div key={inv.id} className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2.5">
                    <Mail className="size-4 text-primary" />
                    <div>
                      <p className="font-medium">{inv.email}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Expires {new Date(inv.expires_at).toLocaleDateString("en-PK")}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{inv.platform_admin_roles?.name ?? "Admin"}</Badge>
                    <Badge className="bg-[#F97316]/15 text-[#F97316] hover:bg-[#F97316]/15 capitalize">
                      {inv.status}
                    </Badge>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busyId === inv.id}
                      onClick={() => void handleResendInvite(inv.id)}
                    >
                      <RefreshCw className="size-3.5" />
                      Resend
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      disabled={busyId === inv.id}
                      onClick={() => void handleRevokeInvite(inv.id)}
                    >
                      <XCircle className="size-3.5" />
                      Revoke
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
