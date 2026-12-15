"use client"

import { useState, type FormEvent } from "react"
import {
  LoaderCircle,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import {
  useAddVenueMemberMutation,
  useDeleteVenueCustomRoleMutation,
  useRemoveVenueMemberMutation,
  useSaveVenueCustomRoleMutation,
  useUpdateVenueMemberMutation,
  useVenueMembers,
  useVenueRoles,
} from "@/hooks/use-partner-data"
import { PARTNER_PERMISSIONS, type PartnerPermission } from "@/lib/partner-permissions"
import { getErrorMessage } from "@/lib/utils"

const PERMISSION_LABELS: Record<PartnerPermission, string> = {
  view_analytics: "View Analytics",
  manage_zones: "Manage Zones & Units",
  toggle_maintenance: "Toggle Maintenance",
  manage_bookings: "Manage Bookings",
  apply_manual_discount: "Apply Manual Discounts",
  manage_team: "Manage Team & Roles",
  view_logs: "View Audit Logs",
  edit_venue_profile: "Edit Venue Profile",
}

export default function PartnerTeamPage() {
  const { user } = useAuth()
  const { activeVenue, can } = useVenuePermissions()
  const venueId = activeVenue?.id ?? null

  const membersQuery = useVenueMembers(venueId)
  const rolesQuery = useVenueRoles(venueId)
  const addMemberMutation = useAddVenueMemberMutation()
  const updateMemberMutation = useUpdateVenueMemberMutation()
  const removeMemberMutation = useRemoveVenueMemberMutation()
  const saveRoleMutation = useSaveVenueCustomRoleMutation()
  const deleteRoleMutation = useDeleteVenueCustomRoleMutation()

  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState("")
  const [inviteRoleId, setInviteRoleId] = useState("")

  const [roleOpen, setRoleOpen] = useState(false)
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null)
  const [roleName, setRoleName] = useState("")
  const [rolePerms, setRolePerms] = useState<PartnerPermission[]>([])

  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (!can("manage_team")) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <ShieldAlert className="size-5 text-destructive" />
          You do not have permission to manage team members for this branch.
        </CardContent>
      </Card>
    )
  }

  if (!activeVenue || !venueId) {
    return null
  }

  const roles = rolesQuery.data ?? []
  const members = membersQuery.data ?? []

  async function handleInviteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!venueId || !user?.id) return
    setError(null)
    setNotice(null)
    if (!inviteEmail.trim() || !inviteRoleId) {
      setError("Enter a user email and select a role.")
      return
    }
    try {
      await addMemberMutation.mutateAsync({
        venueId,
        email: inviteEmail.trim(),
        roleId: inviteRoleId,
        invitedBy: user.id,
      })
      setNotice(`Added ${inviteEmail.trim()} to ${activeVenue?.name}.`)
      setInviteEmail("")
      setInviteRoleId("")
      setInviteOpen(false)
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  async function handleRoleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!venueId) return
    setError(null)
    setNotice(null)
    if (!roleName.trim()) {
      setError("Enter a role name.")
      return
    }
    try {
      await saveRoleMutation.mutateAsync({
        id: editingRoleId ?? undefined,
        venueId,
        name: roleName.trim(),
        permissions: rolePerms,
      })
      setNotice(editingRoleId ? `Updated role "${roleName.trim()}".` : `Created role "${roleName.trim()}".`)
      setRoleOpen(false)
      setEditingRoleId(null)
      setRoleName("")
      setRolePerms([])
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  function togglePerm(perm: PartnerPermission) {
    setRolePerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm],
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Users className="size-5 text-primary" />
            Team & RAM Roles
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage staff access and custom roles for {activeVenue.name}.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Dialog open={roleOpen} onOpenChange={setRoleOpen}>
            <DialogTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingRoleId(null)
                  setRoleName("")
                  setRolePerms(["manage_bookings"])
                }}
              >
                <ShieldCheck className="size-4" />
                New Custom Role
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editingRoleId ? "Edit Custom Role" : "Create Custom Role"}</DialogTitle>
                <DialogDescription>
                  Select the exact permissions granted to staff assigned to this role.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleRoleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="role-name">Role Name</Label>
                  <Input
                    id="role-name"
                    placeholder="e.g. Evening Supervisor"
                    value={roleName}
                    onChange={(e) => setRoleName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Permissions</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {PARTNER_PERMISSIONS.map((perm) => (
                      <label
                        key={perm}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-border p-2.5 text-xs"
                      >
                        <Checkbox
                          checked={rolePerms.includes(perm)}
                          onCheckedChange={() => togglePerm(perm)}
                        />
                        <span>{PERMISSION_LABELS[perm]}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setRoleOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={saveRoleMutation.isPending}>
                    {saveRoleMutation.isPending ? (
                      <LoaderCircle className="size-4 animate-spin" />
                    ) : null}
                    Save Role
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <UserPlus className="size-4" />
                Add Staff
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add Staff Member</DialogTitle>
                <DialogDescription>
                  Assign an existing Khel.com user to {activeVenue.name}.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleInviteSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="staff-email">User Email</Label>
                  <Input
                    id="staff-email"
                    type="email"
                    placeholder="staff@khel.pk"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Role</Label>
                  <Select value={inviteRoleId} onValueChange={setInviteRoleId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a role" />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name} ({r.is_system_preset ? "Preset" : "Custom"})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={addMemberMutation.isPending}>
                    {addMemberMutation.isPending ? (
                      <LoaderCircle className="size-4 animate-spin" />
                    ) : (
                      <Plus className="size-4" />
                    )}
                    Assign Member
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {error ? <Notice tone="error" title="Action failed">{error}</Notice> : null}
      {notice ? <Notice tone="success" title="Updated">{notice}</Notice> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Staff Roster</CardTitle>
        </CardHeader>
        <CardContent>
          {members.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No staff members assigned to this branch yet. Click <strong>Add Staff</strong> above.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Avatar className="size-8">
                          <AvatarImage src={m.user_avatar ?? undefined} />
                          <AvatarFallback className="text-xs">
                            {(m.user_name ?? m.user_email ?? "U").slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <p className="font-medium">{m.user_name ?? "Khel User"}</p>
                          <p className="text-xs text-muted-foreground">{m.user_email}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Select
                          value={m.role_id}
                          onValueChange={(nextRoleId) =>
                            void updateMemberMutation.mutateAsync({
                              memberId: m.id,
                              roleId: nextRoleId,
                            })
                          }
                        >
                          <SelectTrigger className="h-8 w-44">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {roles.map((r) => (
                              <SelectItem key={r.id} value={r.id}>
                                {r.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Badge variant="outline" className="text-[10px]">
                          {m.is_system_preset ? "Preset" : "Custom"}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={m.is_active ? "default" : "secondary"}>
                        {m.is_active ? "Active" : "Suspended"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() =>
                            void updateMemberMutation.mutateAsync({
                              memberId: m.id,
                              isActive: !m.is_active,
                            })
                          }
                        >
                          {m.is_active ? "Suspend" : "Activate"}
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => void removeMemberMutation.mutateAsync(m.id)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Available Roles ({roles.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {roles.map((role) => (
              <div
                key={role.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border p-3.5"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{role.name}</span>
                    <Badge variant={role.is_system_preset ? "secondary" : "outline"}>
                      {role.is_system_preset ? "Preset" : "Custom"}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {role.permissions.map((perm) => (
                      <Badge key={perm} variant="outline" className="text-[10px]">
                        {PERMISSION_LABELS[perm] ?? perm}
                      </Badge>
                    ))}
                  </div>
                </div>
                {!role.is_system_preset ? (
                  <div className="flex justify-end gap-1.5 border-t border-border pt-2">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        setEditingRoleId(role.id)
                        setRoleName(role.name)
                        setRolePerms(role.permissions)
                        setRoleOpen(true)
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => void deleteRoleMutation.mutateAsync(role.id)}
                    >
                      Delete
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
