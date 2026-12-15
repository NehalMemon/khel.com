"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState, type ReactNode } from "react"
import {
  BarChart3,
  Building2,
  FileText,
  Layers,
  Menu,
  Settings,
  ShieldAlert,
  Users,
} from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/components/auth/auth-provider"
import {
  VenuePermissionsProvider,
  useVenuePermissions,
} from "@/components/partner/venue-permissions-provider"
import type { PartnerPermission } from "@/lib/partner-permissions"
import { cn } from "@/lib/utils"

type NavItem = {
  href: string
  label: string
  icon: typeof BarChart3
  requiredAny: PartnerPermission[]
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/partner/dashboard",
    label: "Overview & Analytics",
    icon: BarChart3,
    requiredAny: ["view_analytics"],
  },
  {
    href: "/partner?tab=resources",
    label: "Zones & Inventory",
    icon: Layers,
    requiredAny: ["manage_zones", "toggle_maintenance"],
  },
  {
    href: "/partner/dashboard/team",
    label: "Team & RAM Roles",
    icon: Users,
    requiredAny: ["manage_team"],
  },
  {
    href: "/partner/dashboard/logs",
    label: "Audit Logs",
    icon: FileText,
    requiredAny: ["view_logs"],
  },
  {
    href: "/partner?tab=venue",
    label: "Venue Profile & Settings",
    icon: Settings,
    requiredAny: ["edit_venue_profile"],
  },
]

function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const { isAuthenticated, isLoading: authLoading } = useAuth()
  const { venues, activeVenue, setActiveVenueId, isLoading, roleName, can } =
    useVenuePermissions()
  const [mobileOpen, setMobileOpen] = useState(false)

  if (authLoading || isLoading) {
    return (
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <Skeleton className="h-12 w-72" />
        <div className="grid gap-4 md:grid-cols-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
        <Skeleton className="h-80" />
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

  const visibleNav = NAV_ITEMS.filter((item) => item.requiredAny.some((p) => can(p)))

  const navList = (
    <nav className="flex flex-col gap-1">
      {visibleNav.map((item) => {
        const Icon = item.icon
        const active =
          item.href === "/partner/dashboard"
            ? pathname === "/partner/dashboard"
            : pathname.startsWith(item.href.split("?")[0]) && item.href.startsWith("/partner/dashboard")
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
            )}
          >
            <Icon className="size-4 shrink-0" />
            <span>{item.label}</span>
          </Link>
        )
      })}
    </nav>
  )

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:px-8">
      <aside className="hidden w-64 shrink-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 lg:flex">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Active Branch
          </p>
          {venues.length > 0 ? (
            <Select
              value={activeVenue?.id ?? ""}
              onValueChange={(value) => setActiveVenueId(value)}
            >
              <SelectTrigger className="h-auto min-h-11 w-full py-2">
                <SelectValue placeholder="Select branch" />
              </SelectTrigger>
              <SelectContent>
                {venues.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    <div className="flex items-center gap-2">
                      <Avatar className="size-5">
                        <AvatarImage src={v.avatar_url ?? undefined} />
                        <AvatarFallback className="text-[10px]">
                          <Building2 className="size-3" />
                        </AvatarFallback>
                      </Avatar>
                      <span className="max-w-[120px] truncate">{v.name}</span>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {v.status}
                      </Badge>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p className="text-xs text-muted-foreground">No venues found.</p>
          )}
          {activeVenue ? (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Role</span>
              <Badge variant="secondary" className="text-[10px]">
                {roleName}
              </Badge>
            </div>
          ) : null}
        </div>

        <Separator />
        {navList}
      </aside>

      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar className="size-8">
            <AvatarImage src={activeVenue?.avatar_url ?? undefined} />
            <AvatarFallback>
              <Building2 className="size-4" />
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">
              {activeVenue?.name ?? "Partner Dashboard"}
            </p>
            <p className="text-xs text-muted-foreground">{roleName}</p>
          </div>
        </div>

        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" size="icon-sm" aria-label="Open dashboard menu">
              <Menu className="size-4" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72">
            <SheetHeader>
              <SheetTitle>Partner Menu</SheetTitle>
            </SheetHeader>
            <div className="mt-4 space-y-4">
              {venues.length > 0 ? (
                <Select
                  value={activeVenue?.id ?? ""}
                  onValueChange={(value) => setActiveVenueId(value)}
                >
                  <SelectTrigger className="w-full">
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
              ) : null}
              <Separator />
              {navList}
            </div>
          </SheetContent>
        </Sheet>
      </div>

      <main className="min-w-0 flex-1">{children}</main>
    </div>
  )
}

export default function PartnerDashboardLayout({ children }: { children: ReactNode }) {
  return (
    <VenuePermissionsProvider>
      <DashboardShell>{children}</DashboardShell>
    </VenuePermissionsProvider>
  )
}
