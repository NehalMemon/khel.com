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
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { BranchSelector } from "@/components/partner/branch-selector"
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
import { AppError, normalizeError } from "@/lib/errors"
import {
  getScopeBadgeLabel,
  type BranchAccessScope,
} from "@/lib/partner-branches"
import { PARTNER_PERMISSIONS, type PartnerPermission } from "@/lib/partner-permissions"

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
  const {
    venues,
    allBranches,
    activeVenue,
    isCombinedView,
    isMultiBranch,
    isOwner,
    isLocalBranch,
    setSelectedBranchId,
    staffAssignments,
    saveStaffAssignment,
    removeStaffAssignment,
    activeStaffScope,
    can,
  } = useVenuePermissions()
  const venueId =
    !isCombinedView && activeVenue && !isLocalBranch(activeVenue.id)
      ? activeVenue.id
      : null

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
  const [inviteScope, setInviteScope] = useState<BranchAccessScope>("single")
  const [inviteBranchIds, setInviteBranchIds] = useState<string[]>([])

  const [roleOpen, setRoleOpen] = useState(false)
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null)
  const [roleName, setRoleName] = useState("")
  const [rolePerms, setRolePerms] = useState<PartnerPermission[]>([])

  const [scopeDialogMember, setScopeDialogMember] = useState<{
    memberId: string
    label: string
    scope: BranchAccessScope
    branchIds: string[]
  } | null>(null)

  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const isRestrictedSingleBranch = !isOwner && activeStaffScope.accessScope === "single"

  if (!can("manage_team")) {
    return (
      <ErrorAlert
        error={
          new AppError({
            code: "FORBIDDEN_RLS",
            source: "ui",
            operation: "view_team_page",
            httpStatus: 403,
            userMessage:
              "You do not have permission to manage team members or branch access for this branch.",
            retryable: false,
          })
        }
        title="Access Restricted"
      />
    )
  }

  if (isCombinedView) {
    return (
      <div className="w-full max-w-none space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              <Users className="size-5 text-primary" />
              Team &amp; RAM Roles
            </h1>
            <p className="text-sm text-muted-foreground">
              Viewing {venues.length} branches. Select a single branch to manage its roster and custom roles.
            </p>
          </div>
          <BranchSelector />
        </div>

        <Card className="border-border bg-card text-foreground">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="text-base">Staff Access Scope Summary</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            {venues.map((branch) => {
              const assignedCount = Object.values(staffAssignments).filter(
                (assignment) =>
                  assignment.accessScope === "all" ||
                  assignment.branchIds.includes(branch.id),
              ).length
              return (
                <div
                  key={branch.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-semibold text-foreground">{branch.name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {isLocalBranch(branch.id)
                        ? "Frontend-created branch · ready for backend sync"
                        : `${assignedCount} scoped staff override(s)`}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-fit border-border bg-card hover:border-[#a21c78] hover:text-[#a21c78]"
                    onClick={() => setSelectedBranchId(branch.id)}
                  >
                    Manage Team
                  </Button>
                </div>
              )
            })}
          </CardContent>
        </Card>
      </div>
    )
  }

  if (!activeVenue) {
    return null
  }

  if (isLocalBranch(activeVenue.id)) {
    return (
      <div className="w-full max-w-none space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              <Users className="size-5 text-primary" />
              Team &amp; RAM Roles
            </h1>
            <p className="text-sm text-muted-foreground">
              Staff &amp; branch access for <strong>{activeVenue.name}</strong>.
            </p>
          </div>
          <BranchSelector />
        </div>
        <Card className="border-border bg-card text-foreground">
          <CardContent className="space-y-2 py-10 text-center text-sm text-muted-foreground">
            <ShieldAlert className="mx-auto size-8 text-[#a21c78]" />
            <p className="font-medium text-foreground">
              This branch is stored locally pending backend sync
            </p>
            <p className="mx-auto max-w-md text-xs">
              Existing team members can already be granted access to{" "}
              <strong>{activeVenue.name}</strong> by editing their Branch Access Scope on a
              synced branch.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  const roles = rolesQuery.data ?? []
  const members = membersQuery.data ?? []

  function toggleInviteBranch(branchId: string) {
    setInviteBranchIds((prev) =>
      prev.includes(branchId) ? prev.filter((id) => id !== branchId) : [...prev, branchId],
    )
  }

  async function handleInviteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!venueId || !user?.id || !activeVenue) return
    setError(null)
    setNotice(null)
    if (!inviteEmail.trim() || !inviteRoleId) {
      setError(
        normalizeError("Enter a user email and select a role.", {
          source: "ui",
          operation: "validate_staff_invite",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (isRestrictedSingleBranch && inviteScope !== "single") {
      setError(
        new AppError({
          code: "FORBIDDEN_RLS",
          source: "ui",
          operation: "assign_staff_scope",
          httpStatus: 403,
          userMessage:
            "Single-branch staff cannot assign multi-branch or all-branch access.",
          retryable: false,
        }),
      )
      return
    }
    const targetBranchIds =
      inviteScope === "all"
        ? allBranches.map((b) => b.id)
        : inviteScope === "multi"
          ? inviteBranchIds.length > 0
            ? inviteBranchIds
            : [venueId]
          : [venueId]

    try {
      await addMemberMutation.mutateAsync({
        venueId,
        email: inviteEmail.trim(),
        roleId: inviteRoleId,
        invitedBy: user.id,
      })
      saveStaffAssignment({
        memberId: inviteEmail.trim().toLowerCase(),
        accessScope: inviteScope,
        branchIds: targetBranchIds,
      })
      setNotice(
        `Added ${inviteEmail.trim()} to ${activeVenue.name} (${getScopeBadgeLabel(
          {
            memberId: inviteEmail.trim().toLowerCase(),
            accessScope: inviteScope,
            branchIds: targetBranchIds,
          },
          allBranches,
        )}).`,
      )
      setInviteEmail("")
      setInviteRoleId("")
      setInviteScope("single")
      setInviteBranchIds([venueId])
      setInviteOpen(false)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "add_staff_member" }))
    }
  }

  async function handleRoleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!venueId) return
    setError(null)
    setNotice(null)
    if (!roleName.trim()) {
      setError(
        normalizeError("Enter a role name.", {
          source: "ui",
          operation: "validate_custom_role",
          httpStatus: 400,
          log: false,
        }),
      )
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
      setError(normalizeError(err, { source: "supabase_db", operation: "save_custom_role" }))
    }
  }

  function resolveMemberScope(memberId: string, email: string | null | undefined) {
    const byId = staffAssignments[memberId]
    if (byId) return byId
    if (email) {
      const byEmail = staffAssignments[email.toLowerCase()]
      if (byEmail) return byEmail
    }
    return {
      memberId,
      accessScope: "single" as BranchAccessScope,
      branchIds: venueId ? [venueId] : [],
    }
  }

  function handleSaveScope() {
    if (!scopeDialogMember || !venueId) return
    if (isRestrictedSingleBranch) {
      setError(
        new AppError({
          code: "FORBIDDEN_RLS",
          source: "ui",
          operation: "update_staff_scope",
          httpStatus: 403,
          userMessage: "You do not have permission to change branch access scope.",
          retryable: false,
        }),
      )
      setScopeDialogMember(null)
      return
    }
    const nextBranchIds =
      scopeDialogMember.scope === "all"
        ? allBranches.map((b) => b.id)
        : scopeDialogMember.branchIds.length > 0
          ? scopeDialogMember.branchIds
          : [venueId]
    saveStaffAssignment({
      memberId: scopeDialogMember.memberId,
      accessScope: scopeDialogMember.scope,
      branchIds: nextBranchIds,
    })
    setNotice(
      `Updated branch access for ${scopeDialogMember.label}: ${getScopeBadgeLabel(
        {
          memberId: scopeDialogMember.memberId,
          accessScope: scopeDialogMember.scope,
          branchIds: nextBranchIds,
        },
        allBranches,
      )}.`,
    )
    setScopeDialogMember(null)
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

        <div className="flex flex-wrap items-center gap-2">
          <BranchSelector />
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
                {isMultiBranch ? (
                  <div className="space-y-1.5">
                    <Label>Branch Access Scope</Label>
                    <Select
                      value={inviteScope}
                      onValueChange={(value) => {
                        const nextScope = value as BranchAccessScope
                        setInviteScope(nextScope)
                        if (nextScope === "single" && venueId) {
                          setInviteBranchIds([venueId])
                        } else if (nextScope === "multi" && inviteBranchIds.length === 0 && venueId) {
                          setInviteBranchIds([venueId])
                        }
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="single">Single Branch ({activeVenue.name})</SelectItem>
                        {!isRestrictedSingleBranch ? (
                          <>
                            <SelectItem value="multi">Multiple Branches</SelectItem>
                            <SelectItem value="all">All Branches (Admin / Manager)</SelectItem>
                          </>
                        ) : null}
                      </SelectContent>
                    </Select>
                    {inviteScope === "multi" ? (
                      <div className="mt-2 grid gap-1.5 rounded-lg border border-border p-2.5">
                        {allBranches.map((branch) => (
                          <label
                            key={branch.id}
                            className="flex cursor-pointer items-center gap-2 text-xs"
                          >
                            <Checkbox
                              checked={inviteBranchIds.includes(branch.id)}
                              onCheckedChange={() => toggleInviteBranch(branch.id)}
                            />
                            <span>{branch.name}</span>
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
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
                {isMultiBranch ? (
                  <div className="space-y-1.5">
                    <Label>Branch Access Scope</Label>
                    <Select
                      value={inviteScope}
                      onValueChange={(value) => {
                        const nextScope = value as BranchAccessScope
                        setInviteScope(nextScope)
                        if (nextScope === "single" && venueId) {
                          setInviteBranchIds([venueId])
                        } else if (nextScope === "multi" && inviteBranchIds.length === 0 && venueId) {
                          setInviteBranchIds([venueId])
                        }
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="single">Single Branch ({activeVenue.name})</SelectItem>
                        {!isRestrictedSingleBranch ? (
                          <>
                            <SelectItem value="multi">Multiple Branches</SelectItem>
                            <SelectItem value="all">All Branches (Admin / Manager)</SelectItem>
                          </>
                        ) : null}
                      </SelectContent>
                    </Select>
                    {inviteScope === "multi" ? (
                      <div className="mt-2 grid gap-1.5 rounded-lg border border-border p-2.5">
                        {allBranches.map((branch) => (
                          <label
                            key={branch.id}
                            className="flex cursor-pointer items-center gap-2 text-xs"
                          >
                            <Checkbox
                              checked={inviteBranchIds.includes(branch.id)}
                              onCheckedChange={() => toggleInviteBranch(branch.id)}
                            />
                            <span>{branch.name}</span>
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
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

      {error ? (
        <ErrorAlert
          error={error}
          operation={error.operation}
          onDismiss={() => setError(null)}
        />
      ) : null}
      {notice ? (
        <Notice
          tone="success"
          title="Updated"
          autoDismissMs={5000}
          onDismiss={() => setNotice(null)}
        >
          {notice}
        </Notice>
      ) : null}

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
                  <TableHead>Branch Access</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((m) => {
                  const scopeInfo = resolveMemberScope(m.id, m.user_email)
                  return (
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
                      <button
                        type="button"
                        disabled={isRestrictedSingleBranch}
                        onClick={() =>
                          setScopeDialogMember({
                            memberId: m.id,
                            label: m.user_name ?? m.user_email ?? "Staff Member",
                            scope: scopeInfo.accessScope,
                            branchIds:
                              scopeInfo.branchIds.length > 0
                                ? scopeInfo.branchIds
                                : venueId
                                  ? [venueId]
                                  : [],
                          })
                        }
                        className="rounded-full border border-[#a21c78]/30 bg-[#a21c78]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#a21c78] transition-colors hover:bg-[#a21c78]/20 disabled:cursor-not-allowed disabled:opacity-60 dark:text-[#F0ABDC]"
                      >
                        {getScopeBadgeLabel(scopeInfo, allBranches)}
                      </button>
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
                          onClick={() => {
                            removeStaffAssignment(m.id)
                            void removeMemberMutation.mutateAsync(m.id)
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                  )
                })}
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

      <Dialog
        open={scopeDialogMember !== null}
        onOpenChange={(open) => {
          if (!open) setScopeDialogMember(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Branch Access</DialogTitle>
            <DialogDescription>
              Configure which branches <strong>{scopeDialogMember?.label}</strong> can access.
            </DialogDescription>
          </DialogHeader>
          {scopeDialogMember ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label>Access Scope</Label>
                <Select
                  value={scopeDialogMember.scope}
                  onValueChange={(value) => {
                    const nextScope = value as BranchAccessScope
                    setScopeDialogMember((prev) =>
                      prev
                        ? {
                            ...prev,
                            scope: nextScope,
                            branchIds:
                              nextScope === "single"
                                ? [prev.branchIds[0] ?? venueId ?? ""].filter(Boolean)
                                : prev.branchIds,
                          }
                        : null,
                    )
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="single">Single Branch</SelectItem>
                    <SelectItem value="multi">Multiple Branches</SelectItem>
                    <SelectItem value="all">All Branches (Admin / Manager)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {scopeDialogMember.scope === "single" ? (
                <div className="space-y-1.5">
                  <Label>Assigned Branch</Label>
                  <Select
                    value={scopeDialogMember.branchIds[0] ?? venueId ?? ""}
                    onValueChange={(nextBranchId) =>
                      setScopeDialogMember((prev) =>
                        prev ? { ...prev, branchIds: [nextBranchId] } : null,
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select branch" />
                    </SelectTrigger>
                    <SelectContent>
                      {allBranches.map((branch) => (
                        <SelectItem key={branch.id} value={branch.id}>
                          {branch.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : scopeDialogMember.scope === "multi" ? (
                <div className="space-y-1.5">
                  <Label>Assigned Branches</Label>
                  <div className="grid gap-1.5 rounded-lg border border-border p-3">
                    {allBranches.map((branch) => (
                      <label
                        key={branch.id}
                        className="flex cursor-pointer items-center gap-2 text-xs"
                      >
                        <Checkbox
                          checked={scopeDialogMember.branchIds.includes(branch.id)}
                          onCheckedChange={() =>
                            setScopeDialogMember((prev) => {
                              if (!prev) return null
                              const has = prev.branchIds.includes(branch.id)
                              const nextIds = has
                                ? prev.branchIds.filter((id) => id !== branch.id)
                                : [...prev.branchIds, branch.id]
                              return { ...prev, branchIds: nextIds }
                            })
                          }
                        />
                        <span>{branch.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                  This staff member can view and switch across all current and future branches, including the Consolidated View.
                </p>
              )}
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setScopeDialogMember(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              onClick={handleSaveScope}
            >
              Save Access Scope
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
