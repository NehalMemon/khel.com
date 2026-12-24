"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, type ReactNode } from "react"
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  ShieldAlert,
  Users,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/components/auth/auth-provider"
import { WorkspaceShell, type WorkspaceNavGroup } from "@/components/layout/workspace-shell"
import { useMyPlatformAdminContext, usePlatformApplications } from "@/hooks/use-admin-data"

export default function AdminLayout({ children }: { children: ReactNode }) {
  const router = useRouter()
  const { user, profile, isAuthenticated, isLoading: authLoading, signOut } = useAuth()
  const ctxQuery = useMyPlatformAdminContext(isAuthenticated)
  const appsQuery = usePlatformApplications()

  const mustChangePassword = Boolean(
    (profile as { must_change_password?: boolean } | null)?.must_change_password,
  )

  useEffect(() => {
    if (!authLoading && isAuthenticated && mustChangePassword) {
      router.replace("/auth/setup-password")
    }
  }, [authLoading, isAuthenticated, mustChangePassword, router])

  if (authLoading || (isAuthenticated && ctxQuery.isPending) || mustChangePassword) {
    return (
      <div className="min-h-screen bg-background p-6">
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
        ...(can("view_analytics")
          ? [{ href: "/admin/analytics", label: "Analytics", icon: BarChart3 }]
          : []),
        ...(can("view_venues") || can("manage_venues")
          ? [{ href: "/admin/venues", label: "Venues", icon: Building2 }]
          : []),
        ...(can("manage_applications") || can("review_applications")
          ? [
              {
                href: "/admin/applications",
                label: "Applications",
                icon: ClipboardCheck,
                badge: pendingCount > 0 ? pendingCount : undefined,
              },
            ]
          : []),
      ],
    },
    {
      title: "MANAGEMENT",
      items: [
        ...(can("view_audit_logs") || can("view_platform_logs")
          ? [{ href: "/admin/logs", label: "Audit Logs", icon: FileText }]
          : []),
      ],
    },
    {
      title: "SETTINGS",
      items: [
        ...(can("manage_roles") || can("manage_platform_admins")
          ? [{ href: "/admin/roles", label: "Admin Roles", icon: Users }]
          : []),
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
