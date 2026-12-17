"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, type ReactNode } from "react"
import {
  BarChart3,
  Building2,
  CalendarCheck2,
  FileText,
  Layers,
  LayoutDashboard,
  Settings,
  ShieldAlert,
  Tag,
  Users,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/components/auth/auth-provider"
import { WorkspaceShell, type WorkspaceNavGroup } from "@/components/layout/workspace-shell"
import { VenueMapPicker } from "@/components/partner/venue-map-picker"
import {
  VenuePermissionsProvider,
  useVenuePermissions,
} from "@/components/partner/venue-permissions-provider"
import { useMyLatestApplication } from "@/hooks/use-admin-data"

function DashboardShell({ children }: { children: ReactNode }) {
  const router = useRouter()
  const { user, profile, isAuthenticated, isLoading: authLoading, signOut } = useAuth()
  const { venues, activeVenue, setActiveVenueId, isLoading, isOwner, roleName, can } =
    useVenuePermissions()

  const mustChangePassword = Boolean(
    (profile as { must_change_password?: boolean } | null)?.must_change_password,
  )

  useEffect(() => {
    if (!authLoading && isAuthenticated && mustChangePassword) {
      router.replace("/auth/setup-password")
    }
  }, [authLoading, isAuthenticated, mustChangePassword, router])

  const latestAppQuery = useMyLatestApplication(
    !isLoading && isAuthenticated && venues.length === 0 ? (user?.email ?? null) : null,
  )

  if (authLoading || isLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <Skeleton className="h-12 w-72" />
          <div className="grid gap-4 md:grid-cols-4">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
          <Skeleton className="h-80" />
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <ShieldAlert className="mx-auto size-10 text-muted-foreground" />
        <h1 className="mt-4 text-xl font-bold">Partner sign-in required</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Sign in with your venue partner account to access analytics and branch controls.
        </p>
        <Button asChild className="mt-6">
          <Link href="/partner/sign-in">Sign in to Partner Portal</Link>
        </Button>
      </div>
    )
  }

  if (venues.length === 0) {
    const app = latestAppQuery.data
    if (latestAppQuery.isPending) {
      return (
        <div className="mx-auto max-w-2xl px-4 py-12">
          <Skeleton className="h-48 w-full" />
        </div>
      )
    }
    if (app?.status === "pending") {
      return (
        <div className="mx-auto max-w-2xl px-4 py-12">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Application Under Review</CardTitle>
                <Badge className="bg-[#F75C03] text-white">Pending</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <p className="text-muted-foreground">
                Your venue application for <strong>{app.venue_name}</strong> is being verified by our team. Dashboard access unlocks once approved.
              </p>
              <div className="grid gap-2 rounded-lg border border-border p-3 text-xs tabular-nums">
                <div>Business Email: {app.email}</div>
                <div>Business Phone: {app.phone}</div>
                <div>Submitted: {new Date(app.created_at).toLocaleString("en-PK")}</div>
              </div>
              {app.latitude !== null && app.longitude !== null ? (
                <VenueMapPicker readOnly latitude={app.latitude} longitude={app.longitude} />
              ) : null}
            </CardContent>
          </Card>
        </div>
      )
    }
    if (app?.status === "rejected") {
      return (
        <div className="mx-auto max-w-xl px-4 py-12">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Application Rejected</CardTitle>
                <Badge variant="destructive">Rejected</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <p className="text-muted-foreground">
                <strong>Reason:</strong>{" "}
                {app.rejection_reason ??
                  app.admin_notes ??
                  "Please update your venue details and resubmit."}
              </p>
              <Button asChild className="bg-[#B0228C] text-white hover:bg-[#B0228C]/90">
                <Link href="/partner/apply">Update & Resubmit Application</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      )
    }
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <Building2 className="mx-auto size-10 text-muted-foreground" />
        <h1 className="mt-4 text-xl font-bold">No approved venue yet</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Submit a venue application to unlock the Partner Admin Dashboard.
        </p>
        <Button asChild className="mt-6 bg-[#B0228C] text-white hover:bg-[#B0228C]/90">
          <Link href="/partner/apply">Apply to List Your Venue</Link>
        </Button>
      </div>
    )
  }

  const navGroups: WorkspaceNavGroup[] = [
    {
      title: "DASHBOARD",
      items: [
        { href: "/partner/dashboard", label: "Overview", icon: LayoutDashboard },
        ...(can("view_analytics")
          ? [{ href: "/partner/dashboard?tab=analytics", label: "Analytics", icon: BarChart3 }]
          : []),
        ...(can("manage_bookings")
          ? [{ href: "/partner?tab=bookings", label: "Bookings", icon: CalendarCheck2 }]
          : []),
      ],
    },
    {
      title: "OPERATIONS",
      items: [
        ...(can("manage_zones") || can("toggle_maintenance")
          ? [{ href: "/partner/dashboard/resources", label: "Resources & Courts", icon: Layers }]
          : []),
        ...(can("apply_manual_discount") || can("manage_zones")
          ? [{ href: "/partner/dashboard/pricing", label: "Pricing & Add-ons", icon: Tag }]
          : []),
      ],
    },
    {
      title: "MANAGEMENT",
      items: [
        ...(can("manage_team")
          ? [{ href: "/partner/dashboard/team", label: "Staff & Roles", icon: Users }]
          : []),
        ...(can("view_logs")
          ? [{ href: "/partner/dashboard/logs", label: "Audit Logs", icon: FileText }]
          : []),
        ...(can("edit_venue_profile")
          ? [{ href: "/partner?tab=venue", label: "Venue Settings", icon: Settings }]
          : []),
      ],
    },
  ].filter((group) => group.items.length > 0)

  const branchSwitcher = (
    <Select value={activeVenue?.id ?? ""} onValueChange={setActiveVenueId}>
      <SelectTrigger className="h-9 w-full border-slate-200 bg-white text-xs text-[#121420]">
        <SelectValue placeholder="Select branch" />
      </SelectTrigger>
      <SelectContent>
        {venues.map((v) => (
          <SelectItem key={v.id} value={v.id}>
            {v.name} ({v.status})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <WorkspaceShell
      workspaceTitle={isOwner ? "Partner Owner" : `Venue Staff — ${roleName}`}
      userName={profile?.name ?? user?.email}
      userEmail={user?.email}
      userAvatar={profile?.avatar_url}
      roleLabel={roleName}
      contextSlot={branchSwitcher}
      navGroups={navGroups}
      onSignOut={() => void signOut()}
    >
      {children}
    </WorkspaceShell>
  )
}

export default function PartnerDashboardLayout({ children }: { children: ReactNode }) {
  return (
    <VenuePermissionsProvider>
      <DashboardShell>{children}</DashboardShell>
    </VenuePermissionsProvider>
  )
}
