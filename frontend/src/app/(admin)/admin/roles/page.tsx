"use client"

import { useMemo, useState } from "react"
import { Check, Copy, LoaderCircle, Plus, Shield, ShieldAlert, UserPlus } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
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
  usePlatformAdminsList,
  usePlatformRolesList,
} from "@/hooks/use-platform-admin-team"
import { getErrorMessage } from "@/lib/utils"

export default function AdminRolesPage() {
  const queryClient = useQueryClient()
  const ctxQuery = useMyPlatformAdminContext()
  const canManageRoles =
    Boolean(ctxQuery.data?.permissions.includes("manage_roles" as never)) ||
    Boolean(ctxQuery.data?.permissions.includes("manage_platform_admins" as never))

  const rolesQuery = usePlatformRolesList()
  const adminsQuery = usePlatformAdminsList()

  const [open, setOpen] = useState(false)
  const [modalStep, setModalStep] = useState<"form" | "confirmInvite" | "inviteResult">("form")
  const [email, setEmail] = useState("")
  const [fullName, setFullName] = useState("")
  const [roleId, setRoleId] = useState("")
  const [pendingConfirm, setPendingConfirm] = useState<{
    email: string
    fullName: string
    roleName: string
    roleId: string
  } | null>(null)
  const [inviteResultUrl, setInviteResultUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  function resetModalState() {
    setModalStep("form")
    setPendingConfirm(null)
    setInviteResultUrl(null)
    setCopied(false)
    setError(null)
  }

  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data])
  const admins = useMemo(() => adminsQuery.data ?? [], [adminsQuery.data])

  const countByRole = useMemo(() => {
    const map = new Map<string, number>()
    for (const a of admins) {
      if (a.is_active) {
        map.set(a.role_id, (map.get(a.role_id) ?? 0) + 1)
      }
    }
    return map
  }, [admins])

  if (!canManageRoles) {
    return (
      <Card className="border-border bg-card text-foreground">
        <CardContent className="py-12 text-center">
          <ShieldAlert className="mx-auto size-8 text-[#F97316]" />
          <p className="mt-3 text-sm font-medium">
            You do not have permission (`manage_roles`) to manage Platform Admin roles.
          </p>
        </CardContent>
      </Card>
    )
  }

  async function submitAssign(confirmInvite: boolean) {
    setError(null)
    setNotice(null)
    const targetEmail = (confirmInvite && pendingConfirm ? pendingConfirm.email : email).trim()
    const targetRoleId = confirmInvite && pendingConfirm ? pendingConfirm.roleId : roleId
    if (!targetEmail || !targetRoleId) {
      setError("Email and role are required.")
      return
    }
    setIsSubmitting(true)
    try {
      const token = await getAdminAccessToken()
      const res = await fetch("/api/admin/roles/assign", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          email: targetEmail,
          roleId: targetRoleId,
          confirmInvite,
        }),
      })
      const payload = (await res.json()) as {
        ok?: boolean
        code?: string
        requiresInviteConfirmation?: boolean
        mode?: "assigned" | "invited"
        email?: string
        roleName?: string
        inviteUrl?: string
        referenceId?: string
        error?: string
      }

      if (!res.ok) {
        const refText = payload.referenceId ? ` (Ref: ${payload.referenceId})` : ""
        throw new Error(`${payload.error || "Failed to assign role"}${refText}`)
      }

      if (payload.ok === false && payload.code === "USER_NOT_FOUND_INVITE_REQUIRED") {
        setPendingConfirm({
          email: payload.email ?? targetEmail,
          fullName: fullName.trim(),
          roleName: payload.roleName ?? (roles.find((r) => r.id === targetRoleId)?.name ?? "Admin"),
          roleId: targetRoleId,
        })
        setModalStep("confirmInvite")
        return
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "platform-admins"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "platform-invites"] }),
      ])

      if (payload.mode === "invited") {
        setNotice(`Invitation sent to ${payload.email}.`)
        if (payload.inviteUrl) {
          setInviteResultUrl(payload.inviteUrl)
          setModalStep("inviteResult")
          return
        }
      } else {
        setNotice(`Assigned ${payload.roleName ?? "role"} to ${payload.email}.`)
      }

      setEmail("")
      setFullName("")
      setRoleId("")
      resetModalState()
      setOpen(false)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  function handleAssign(e: React.FormEvent) {
    e.preventDefault()
    void submitAssign(false)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Admin Roles & RAM</h1>
          <p className="text-sm text-muted-foreground">
            Manage platform administrator roles and assign access with automatic account provisioning.
          </p>
        </div>

        <Dialog
          open={open}
          onOpenChange={(nextOpen) => {
            setOpen(nextOpen)
            if (!nextOpen) resetModalState()
          }}
        >
          <DialogTrigger asChild>
            <Button className="bg-primary text-primary-foreground hover:bg-primary/90">
              <UserPlus className="size-4" />
              Assign Admin Role
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-card text-foreground border-border">
            <DialogHeader>
              <DialogTitle>Assign Admin Role</DialogTitle>
              <DialogDescription className="text-muted-foreground">
                Assign a role to an existing Khel.com user, or send an email invitation to a new admin.
              </DialogDescription>
            </DialogHeader>

            {modalStep === "confirmInvite" && pendingConfirm ? (
              <div className="space-y-4">
                {error ? <Notice tone="error" title="Error">{error}</Notice> : null}
                <div className="rounded-lg border border-border bg-background p-4 text-sm text-foreground">
                  No Khel.com account found for <strong>{pendingConfirm.email}</strong>. Send an
                  invitation email for <strong>{pendingConfirm.roleName}</strong>?
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1 border-border"
                    disabled={isSubmitting}
                    onClick={() => {
                      setError(null)
                      setModalStep("form")
                    }}
                  >
                    Back / Edit
                  </Button>
                  <Button
                    type="button"
                    className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90"
                    disabled={isSubmitting}
                    onClick={() => void submitAssign(true)}
                  >
                    {isSubmitting ? <LoaderCircle className="size-4 animate-spin" /> : null}
                    Send Invitation
                  </Button>
                </div>
              </div>
            ) : modalStep === "inviteResult" && inviteResultUrl ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 p-3 text-xs text-foreground">
                  Invitation created! Copy the dev invite link below to test onboarding:
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-border bg-background p-2.5">
                  <code className="flex-1 truncate text-xs text-foreground">{inviteResultUrl}</code>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(inviteResultUrl)
                      setCopied(true)
                    }}
                  >
                    {copied ? <Check className="size-3.5 text-[#10B981]" /> : <Copy className="size-3.5" />}
                    {copied ? "Copied" : "Copy link"}
                  </Button>
                </div>
                <Button
                  type="button"
                  className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
                  onClick={() => {
                    setEmail("")
                    setFullName("")
                    setRoleId("")
                    resetModalState()
                    setOpen(false)
                  }}
                >
                  Done
                </Button>
              </div>
            ) : (
              <form onSubmit={handleAssign} className="space-y-4">
                {error ? <Notice tone="error" title="Error">{error}</Notice> : null}
                <div className="space-y-1.5">
                  <Label htmlFor="admin-email">Email</Label>
                  <Input
                    id="admin-email"
                    type="email"
                    required
                    placeholder="analyst@khel.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="admin-name">Full Name (optional)</Label>
                  <Input
                    id="admin-name"
                    placeholder="Ayesha Khan"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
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
                <Button
                  type="submit"
                  className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}
                  Assign Role
                </Button>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>

      {notice ? <Notice tone="success" title="Role Assigned">{notice}</Notice> : null}

      <div className="grid gap-4 md:grid-cols-2">
        {roles.map((role) => (
          <Card key={role.id} className="border-border bg-card text-foreground">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <div className="flex items-center gap-2">
                <Shield className="size-4 text-primary" />
                <CardTitle className="text-base">{role.name}</CardTitle>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={role.is_system_preset ? "secondary" : "outline"}>
                  {role.is_system_preset ? "System" : "Custom"}
                </Badge>
                <Badge className="bg-[#10B981]/15 text-[#10B981] tabular-nums hover:bg-[#10B981]/15">
                  {countByRole.get(role.id) ?? 0} admins
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              <p className="mb-2 text-xs text-muted-foreground font-mono">{role.slug}</p>
              <div className="flex flex-wrap gap-1.5">
                {(role.permissions ?? []).map((perm) => (
                  <Badge key={perm} variant="outline" className="text-[11px] font-normal">
                    {perm}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="border-border bg-card text-foreground">
        <CardHeader>
          <CardTitle className="text-base tabular-nums">Assigned Platform Admins ({admins.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {admins.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No platform admins assigned yet.</p>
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
                      <Badge
                        className={
                          admin.is_active
                            ? "bg-[#10B981]/15 text-[#10B981] hover:bg-[#10B981]/15"
                            : "bg-[#F97316]/15 text-[#F97316] hover:bg-[#F97316]/15"
                        }
                      >
                        {admin.is_active ? "Active" : "Inactive"}
                      </Badge>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
