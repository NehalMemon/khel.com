"use client"

import { useState, type FormEvent } from "react"
import { LoaderCircle, Plus, ShieldAlert, Trash2, Users } from "lucide-react"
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
import {
  useAddPlatformAdminMutation,
  useMyPlatformAdminContext,
  usePlatformAdminRoles,
  usePlatformAdmins,
  useRemovePlatformAdminMutation,
} from "@/hooks/use-admin-data"
import { getErrorMessage } from "@/lib/utils"

export default function AdminTeamPage() {
  const { user } = useAuth()
  const ctxQuery = useMyPlatformAdminContext()
  const adminsQuery = usePlatformAdmins()
  const rolesQuery = usePlatformAdminRoles()
  const addMutation = useAddPlatformAdminMutation()
  const removeMutation = useRemovePlatformAdminMutation()

  const [email, setEmail] = useState("")
  const [roleId, setRoleId] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (!ctxQuery.data?.permissions.includes("manage_platform_admins")) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <ShieldAlert className="size-5 text-destructive" />
          You do not have permission to manage platform admins.
        </CardContent>
      </Card>
    )
  }

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!user?.id || !email.trim() || !roleId) return
    setError(null)
    setNotice(null)
    try {
      await addMutation.mutateAsync({
        email: email.trim(),
        roleId,
        assignedBy: user.id,
      })
      setNotice(`Assigned ${email.trim()} as platform admin.`)
      setEmail("")
      setRoleId("")
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
        <Users className="size-5 text-primary" />
        Platform Admin Team
      </h1>

      {error ? <Notice tone="error" title="Error">{error}</Notice> : null}
      {notice ? <Notice tone="success" title="Saved">{notice}</Notice> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Assign Platform Admin</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1 space-y-1.5">
              <Label htmlFor="admin-email">User Email</Label>
              <Input
                id="admin-email"
                type="email"
                placeholder="reviewer@khel.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="w-56 space-y-1.5">
              <Label>Role</Label>
              <Select value={roleId} onValueChange={setRoleId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {(rolesQuery.data ?? []).map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" disabled={addMutation.isPending}>
              {addMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              Assign
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Active Platform Admins</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="text-right">Remove</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(adminsQuery.data ?? []).map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <div className="font-medium">{a.user_name ?? "Admin"}</div>
                    <div className="text-xs text-muted-foreground">{a.user_email}</div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">{a.role_name}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => void removeMutation.mutateAsync(a.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
