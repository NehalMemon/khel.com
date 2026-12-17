"use client"

import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LogOut,
  Menu,
  Search,
  type LucideIcon,
} from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"
import { cn } from "@/lib/utils"

type NotificationItem = {
  id: string
  title: string
  body: string
  href: string | null
  category: string
  is_read: boolean
  created_at: string
}

export type WorkspaceNavItem = {
  href: string
  label: string
  icon: LucideIcon
  badge?: string | number
}

export type WorkspaceNavGroup = {
  title: string
  items: WorkspaceNavItem[]
}

export function WorkspaceShell({
  workspaceTitle,
  userName,
  userEmail,
  userAvatar,
  roleLabel,
  contextSlot,
  navGroups,
  searchPlaceholder = "Search venue, application or user...",
  searchValue = "",
  onSearchChange,
  onSignOut,
  children,
}: {
  workspaceTitle: string
  userName?: string | null
  userEmail?: string | null
  userAvatar?: string | null
  roleLabel: string
  contextSlot?: ReactNode
  navGroups: WorkspaceNavGroup[]
  searchPlaceholder?: string
  searchValue?: string
  onSearchChange?: (value: string) => void
  onSignOut?: () => void
  children: ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [unreadCount, setUnreadCount] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function fetchInitial() {
      try {
        const { data: sessionData } = await getSupabaseBrowserClient().auth.getSession()
        const token = sessionData.session?.access_token
        if (!token || cancelled) return
        const res = await fetch("/api/notifications", {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok || cancelled) return
        const data = (await res.json()) as {
          notifications?: NotificationItem[]
          unreadCount?: number
        }
        if (!cancelled) {
          setNotifications(data.notifications ?? [])
          setUnreadCount(data.unreadCount ?? 0)
        }
      } catch {
        // Ignore transient fetch errors
      }
    }
    void fetchInitial()
    return () => {
      cancelled = true
    }
  }, [])

  async function markOneRead(item: NotificationItem) {
    if (!item.is_read) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)),
      )
      setUnreadCount((c) => Math.max(0, c - 1))
      const { data: sessionData } = await getSupabaseBrowserClient().auth.getSession()
      const token = sessionData.session?.access_token
      if (token) {
        void fetch(`/api/notifications/${item.id}/read`, {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {})
      }
    }
    setNotifOpen(false)
    if (item.href) router.push(item.href)
  }

  async function markAllRead() {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
    setUnreadCount(0)
    const { data: sessionData } = await getSupabaseBrowserClient().auth.getSession()
    const token = sessionData.session?.access_token
    if (token) {
      void fetch("/api/notifications/read-all", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {})
    }
  }

  const currentSearch = searchParams.toString()
  const activeHref = useMemo(() => {
    const allItems = navGroups.flatMap((g) => g.items)
    // Match exact path including query params (for tabs)
    const currentFull = currentSearch ? `${pathname}?${currentSearch}` : pathname
    const exactFull = allItems.find((item) => item.href === currentFull)
    if (exactFull) return exactFull.href
    // Match exact pathname (for root routes)
    const exactPath = allItems.find((item) => item.href === pathname)
    if (exactPath) return exactPath.href
    // Match prefix for nested routes (excluding known dead links)
    const skippedDeadLinks = "/admin" !== pathname && "/partner/dashboard" !== pathname
    const prefixMatch = allItems.find(
      (item) =>
        !item.href.includes("?") &&
        skippedDeadLinks &&
        item.href !== "/admin" &&
        item.href !== "/partner/dashboard" &&
        pathname.startsWith(item.href),
    )
    return prefixMatch?.href ?? null
  }, [navGroups, pathname, currentSearch])

  const initials = (userName || userEmail || "KH").slice(0, 2).toUpperCase()

  function renderNav(isCollapsed: boolean) {
    return (
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            {!isCollapsed ? (
              <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                {group.title}
              </p>
            ) : null}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon
                const active = item.href === activeHref
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    title={isCollapsed ? item.label : undefined}
                    className={cn(
                      "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-[#B0228C]/10 text-[#B0228C]"
                        : "text-slate-600 hover:bg-slate-100 hover:text-[#121420]",
                      isCollapsed && "justify-center px-2",
                    )}
                  >
                    {active ? (
                      <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-[#B0228C]" />
                    ) : null}
                    <Icon className="size-4 shrink-0" />
                    {!isCollapsed ? (
                      <>
                        <span className="flex-1 truncate">{item.label}</span>
                        {item.badge !== undefined ? (
                          <Badge className="bg-[#F75C03] text-[10px] tabular-nums text-white hover:bg-[#F75C03]">
                            {item.badge}
                          </Badge>
                        ) : null}
                      </>
                    ) : null}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-[#121420]">
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r border-slate-200 bg-white transition-all duration-200 lg:flex",
          collapsed ? "w-16" : "w-64",
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
          {!collapsed ? (
            <div className="min-w-0">
              <div className="text-lg font-extrabold tracking-tight text-[#121420]">
                Khel<span className="text-[#B0228C]">.com</span>
              </div>
              <p className="truncate text-[11px] font-medium text-slate-500">
                {workspaceTitle}
              </p>
            </div>
          ) : (
            <span className="mx-auto text-base font-extrabold text-[#B0228C]">K</span>
          )}
        </div>

        {!collapsed ? (
          <div className="border-b border-slate-200 p-3 space-y-2.5">
            <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 p-2">
              <Avatar className="size-8 border border-slate-200">
                <AvatarImage src={userAvatar ?? undefined} />
                <AvatarFallback className="bg-[#121420] text-xs text-white">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[#121420]">
                  {userName || userEmail || "Workspace User"}
                </p>
                <p className="truncate text-[11px] text-slate-500">{roleLabel}</p>
              </div>
            </div>
            {contextSlot}
          </div>
        ) : null}

        {renderNav(collapsed)}

        <div className="border-t border-slate-200 p-3 space-y-1">
          <Link
            href="/"
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-[#121420]",
              collapsed && "justify-center",
            )}
          >
            <ExternalLink className="size-4 shrink-0" />
            {!collapsed ? <span>Player Site</span> : null}
          </Link>
          {onSignOut ? (
            <button
              type="button"
              onClick={onSignOut}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-red-50 hover:text-red-600",
                collapsed && "justify-center",
              )}
            >
              <LogOut className="size-4 shrink-0" />
              {!collapsed ? <span>Sign Out</span> : null}
            </button>
          ) : null}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="hidden text-slate-600 lg:inline-flex"
              onClick={() => setCollapsed((c) => !c)}
              aria-label="Toggle sidebar"
            >
              {collapsed ? (
                <ChevronRight className="size-4" />
              ) : (
                <ChevronLeft className="size-4" />
              )}
            </Button>

            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-slate-600 lg:hidden"
                  aria-label="Open menu"
                >
                  <Menu className="size-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 bg-white p-0 text-[#121420]">
                <SheetHeader className="border-b border-slate-200 px-4 py-3 text-left">
                  <SheetTitle className="text-base font-extrabold">
                    Khel<span className="text-[#B0228C]">.com</span> · {workspaceTitle}
                  </SheetTitle>
                </SheetHeader>
                {contextSlot ? (
                  <div className="border-b border-slate-200 p-3">{contextSlot}</div>
                ) : null}
                {renderNav(false)}
              </SheetContent>
            </Sheet>

            <div className="relative hidden w-64 sm:block md:w-80">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={searchValue}
                onChange={(e) => onSearchChange?.(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-9 border-slate-200 bg-slate-50 pl-9 pr-14 text-xs text-[#121420] placeholder:text-slate-400"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                Ctrl+K
              </kbd>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Popover
              open={notifOpen}
              onOpenChange={(open) => {
                setNotifOpen(open)
                if (open) void loadNotifications()
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="relative text-slate-600"
                  aria-label="Notifications"
                >
                  <Bell className="size-4" />
                  {unreadCount > 0 ? (
                    <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-[#F75C03] text-[10px] font-bold tabular-nums text-white">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  ) : null}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 border-slate-200 bg-white p-0 text-[#121420]">
                <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Notifications
                  </span>
                  {unreadCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => void markAllRead()}
                      className="text-xs font-medium text-[#B0228C] hover:underline"
                    >
                      Mark all as read
                    </button>
                  ) : null}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      No notifications yet
                    </p>
                  ) : (
                    notifications.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void markOneRead(item)}
                        className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left hover:bg-slate-50"
                      >
                        <span
                          className={cn(
                            "mt-1.5 size-2 shrink-0 rounded-full",
                            item.is_read ? "bg-slate-200" : "bg-[#B0228C]",
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold">{item.title}</p>
                          <p className="line-clamp-2 text-[11px] text-slate-500">{item.body}</p>
                          <p className="mt-1 text-[10px] tabular-nums text-slate-400">
                            {new Date(item.created_at).toLocaleString("en-PK")}
                          </p>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </PopoverContent>
            </Popover>
            <Avatar className="size-8 border border-slate-200">
              <AvatarImage src={userAvatar ?? undefined} />
              <AvatarFallback className="bg-[#121420] text-xs text-white">
                {initials}
              </AvatarFallback>
            </Avatar>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  )
}
