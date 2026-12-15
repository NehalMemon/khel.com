"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import type { ReactNode } from "react"
import { ClipboardCheck, FileText, ShieldAlert, ShieldCheck, Users } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/components/auth/auth-provider"
import { useMyPlatformAdminContext } from "@/hooks/use-admin-data"
import { cn } from "@/lib/utils"

export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const { isAuthenticated, isLoading: authLoading } = useAuth()
  const ctxQuery = useMyPlatformAdminContext(isAuthenticated)

  if (authLoading || (isAuthenticated && ctxQuery.isPending)) {
    return (
      <div className="mx-auto max-w-7xl space-y-4 px-4 py-8 sm:px-6 lg:px-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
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

  const can = (perm: string) => ctx.permissions.includes(perm as never)

  const nav = [
    {
      href: "/admin",
      label: "Applications",
      icon: ClipboardCheck,
      visible: can("review_applications"),
    },
    {
      href: "/admin/team",
      label: "Admin Team",
      icon: Users,
      visible: can("manage_platform_admins"),
    },
    {
      href: "/admin/logs",
      label: "Audit Logs",
      icon: FileText,
      visible: can("view_platform_logs"),
    },
  ].filter((item) => item.visible)

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="size-5 text-primary" />
          <span className="font-bold">Khel.com Platform Admin</span>
          <Badge variant="secondary">{ctx.role_name}</Badge>
        </div>
        <nav className="flex flex-wrap gap-1.5">
          {nav.map((item) => {
            const Icon = item.icon
            const active =
              item.href === "/admin"
                ? pathname === "/admin"
                : pathname.startsWith(item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                )}
              >
                <Icon className="size-4" />
                {item.label}
              </Link>
            )
          })}
        </nav>
      </div>
      <main>{children}</main>
    </div>
  )
}
