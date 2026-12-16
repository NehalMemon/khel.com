"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import {
  BarChart3,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  KeyRound,
  LayoutDashboard,
  MessageSquare,
  Bell,
  Settings,
  ShieldAlert,
  Ticket,
  Users,
  XCircle,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/components/auth/auth-provider"
import { WorkspaceShell, type WorkspaceNavGroup } from "@/components/layout/workspace-shell"
import { useMyPlatformAdminContext, usePlatformApplications } from "@/hooks/use-admin-data"

export default function AdminLayout({ children }: { children: ReactNode }) {
  const { user, profile, isAuthenticated, isLoading: authLoading, signOut } = useAuth()
  const ctxQuery = useMyPlatformAdminContext(isAuthenticated)
  const appsQuery = usePlatformApplications()

  if (authLoading || (isAuthenticated && ctxQuery.isPending)) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] p-6">
        <div className="mx-auto max-w-7xl space-y-4">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    )
  }

  const ctx = ctxQuery.data
  if (!isAuthenticated || !ctx?.is_admin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <ShieldAlert className="mx-auto size-10 text-destructive" />
        <h1 className="mt-4 text-xl font-bold">Platform Admin Access Required</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You do not have platform administrator permissions to access this area.
        </p>
        <Button asChild className="mt-6" variant="outline">
          <Link href="/">Return Home</Link>
        </Button>
      </div>
    )
  }

  const pendingCount = (appsQuery.data ?? []).filter((a) => a.status === "pending").length
  const can = (perm: string) => ctx.permissions.includes(perm as never)

  const navGroups: WorkspaceNavGroup[] = [
    {
      title: "DASHBOARD",
      items: [
        { href: "/admin", label: "Overview", icon: LayoutDashboard },
        { href: "/admin?view=analytics", label: "Analytics", icon: BarChart3 },
        { href: "/admin?view=venues", label: "Venues", icon: Building2 },
        ...(can("review_applications")
          ? [{ href: "/admin?status=all", label: "Applications", icon: ClipboardCheck }]
          : []),
      ],
    },
    {
      title: "MANAGEMENT",
      items: [
        ...(can("review_applications")
          ? [
              {
                href: "/admin?status=pending",
                label: "Pending Review",
                icon: ClipboardCheck,
                badge: pendingCount > 0 ? pendingCount : undefined,
              },
              { href: "/admin?status=approved", label: "Approved Venues", icon: CheckCircle2 },
              { href: "/admin?status=rejected", label: "Rejected Queue", icon: XCircle },
            ]
          : []),
        ...(can("view_platform_logs")
          ? [{ href: "/admin/logs", label: "Audit Logs", icon: FileText }]
          : []),
      ],
    },
    {
      title: "COMMUNICATION",
      items: [
        { href: "/admin/logs?tab=notifications", label: "Notifications", icon: Bell },
        { href: "/admin/logs?tab=messages", label: "User Messages", icon: MessageSquare },
        { href: "/admin/logs?tab=tickets", label: "Support Tickets", icon: Ticket },
      ],
    },
    {
      title: "SETTINGS",
      items: [
        { href: "/admin/team?tab=config", label: "System Config", icon: Settings },
        ...(can("manage_platform_admins")
          ? [{ href: "/admin/team", label: "Admin Roles", icon: Users }]
          : []),
        { href: "/admin/team?tab=keys", label: "Access Keys", icon: KeyRound },
      ],
    },
  ].filter((group) => group.items.length > 0)

  return (
    <WorkspaceShell
      workspaceTitle="Platform Admin"
      userName={profile?.name ?? user?.email}
      userEmail={user?.email}
      userAvatar={profile?.avatar_url}
      roleLabel={ctx.role_name}
      navGroups={navGroups}
      onSignOut={() => void signOut()}
    >
      {children}
    </WorkspaceShell>
  )
}
