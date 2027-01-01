"use client"

import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  Bell,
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
import { ThemeToggle } from "@/components/app/theme-toggle"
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
  title?: string
  items: WorkspaceNavItem[]
}

function WorkspaceSearchParamSync({
  onChange,
}: {
  onChange: (value: string) => void
}) {
  const searchParams = useSearchParams()
  const serialized = searchParams.toString()
  useEffect(() => {
    onChange(serialized)
  }, [serialized, onChange])
  return null
}

export function WorkspaceShell({
  workspaceTitle,
  userName,
  userEmail,
  userAvatar,
  avatarAlt = "Brand avatar",
  avatarInitials,
  roleLabel,
  contextSlot,
  navGroups,
  searchPlaceholder = "Search venue, application or user...",
  searchValue = "",
  onSearchChange,
  onSignOut,
  flushMain = false,
  children,
}: {
  workspaceTitle: string
  userName?: string | null
  userEmail?: string | null
  userAvatar?: string | null
  avatarAlt?: string
  avatarInitials?: string
  roleLabel: string
  contextSlot?: ReactNode
  navGroups: WorkspaceNavGroup[]
  searchPlaceholder?: string
  searchValue?: string
  onSearchChange?: (value: string) => void
  onSignOut?: () => void
  flushMain?: boolean
  children: ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const [currentSearch, setCurrentSearch] = useState("")
  const [hovered, setHovered] = useState(false)
  const hoverCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [unreadCount, setUnreadCount] = useState(0)

  const collapsed = !hovered

  useEffect(() => {
    return () => {
      if (hoverCloseTimer.current) clearTimeout(hoverCloseTimer.current)
    }
  }, [])

  function handleRailEnter() {
    if (hoverCloseTimer.current) {
      clearTimeout(hoverCloseTimer.current)
      hoverCloseTimer.current = null
    }
    setHovered(true)
  }

  function handleRailLeave() {
    if (hoverCloseTimer.current) clearTimeout(hoverCloseTimer.current)
    // Safe hover-intent delay so moving diagonally into the secondary sidebar never flickers.
    hoverCloseTimer.current = setTimeout(() => {
      setHovered(false)
      hoverCloseTimer.current = null
    }, 220)
  }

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

  const activeHref = useMemo(() => {
    const allItems = navGroups.flatMap((g) => g.items)
    const currentFull = currentSearch ? `${pathname}?${currentSearch}` : pathname
    const exactFull = allItems.find((item) => item.href === currentFull)
    if (exactFull) return exactFull.href
    const exactPath = allItems.find((item) => item.href === pathname)
    if (exactPath) return exactPath.href
    const isRootOverview = pathname === "/admin" || pathname === "/partner/dashboard"
    if (isRootOverview) return null
    const prefixMatch = allItems.find(
      (item) =>
        !item.href.includes("?") &&
        item.href !== "/admin" &&
        item.href !== "/partner/dashboard" &&
        (pathname === item.href || pathname.startsWith(`${item.href}/`)),
    )
    return prefixMatch?.href ?? null
  }, [navGroups, pathname, currentSearch])

  const normalizedAvatar = userAvatar?.trim() || undefined

  const initials =
    avatarInitials?.trim().toUpperCase() ||
    (() => {
      const words = (userName || userEmail || "Khel")
        .replace(/[^a-zA-Z0-9\s]/g, " ")
        .split(/\s+/)
        .filter(Boolean)
      const filtered = words.length > 1 ? words.filter((w) => w.toLowerCase() !== "the") : words
      const list = filtered.length > 0 ? filtered : words
      if (list.length >= 2) return `${list[0][0]}${list[1][0]}`.toUpperCase()
      return (list[0] || "KH").slice(0, 2).toUpperCase()
    })()

  function renderNav(isCollapsed: boolean) {
    const hasAnyTitles = navGroups.some((g) => Boolean(g.title?.trim()))

    if (!hasAnyTitles) {
      const flatItems = navGroups.flatMap((g) => g.items)
      return (
        <nav aria-label="Workspace navigation" className="flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-3">
          {flatItems.map((item) => {
            const Icon = item.icon
            const active = item.href === activeHref
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                title={isCollapsed ? item.label : undefined}
                aria-label={isCollapsed ? item.label : undefined}
                className={cn(
                  "group relative flex h-10 shrink-0 items-center gap-2.5 overflow-hidden rounded-lg px-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-[#a21c78]/12 text-[#a21c78] dark:bg-[#a21c78]/22 dark:text-[#F0ABDC]"
                    : "text-sidebar-foreground/75 hover:bg-sidebar-foreground/[0.07] hover:text-sidebar-foreground",
                )}
              >
                {active ? (
                  <span className="pointer-events-none absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#a21c78]" />
                ) : null}
                <Icon className="size-4 shrink-0" />
                <span
                  className={cn(
                    "flex-1 truncate whitespace-nowrap transition-opacity duration-150",
                    isCollapsed ? "w-0 opacity-0 pointer-events-none" : "opacity-100",
                  )}
                >
                  {item.label}
                </span>
                {!isCollapsed && item.badge !== undefined ? (
                  <Badge className="shrink-0 bg-[#a21c78] text-[10px] tabular-nums text-white hover:bg-[#a21c78]">
                    {item.badge}
                  </Badge>
                ) : null}
              </Link>
            )
          })}
        </nav>
      )
    }

    return (
      <nav aria-label="Workspace navigation" className="flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-3">
        {navGroups.map((group, groupIndex) => {
          const groupTitle = group.title?.trim() ?? ""
          return (
            <div key={groupTitle || `group-${groupIndex}`} className="flex flex-col gap-1">
              {groupTitle ? (
                <div className="flex h-5 shrink-0 items-center overflow-hidden px-2.5">
                  <p
                    aria-hidden={isCollapsed}
                    className={cn(
                      "whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50 transition-opacity duration-150",
                      isCollapsed ? "opacity-0 pointer-events-none" : "opacity-100",
                    )}
                  >
                    {groupTitle}
                  </p>
                </div>
              ) : null}
              {group.items.map((item) => {
                const Icon = item.icon
                const active = item.href === activeHref
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    title={isCollapsed ? item.label : undefined}
                    aria-label={isCollapsed ? item.label : undefined}
                    className={cn(
                      "group relative flex h-10 shrink-0 items-center gap-2.5 overflow-hidden rounded-lg px-2.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-[#a21c78]/12 text-[#a21c78] dark:bg-[#a21c78]/22 dark:text-[#F0ABDC]"
                        : "text-sidebar-foreground/75 hover:bg-sidebar-foreground/[0.07] hover:text-sidebar-foreground",
                    )}
                  >
                    {active ? (
                      <span className="pointer-events-none absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#a21c78]" />
                    ) : null}
                    <Icon className="size-4 shrink-0" />
                    <span
                      className={cn(
                        "flex-1 truncate whitespace-nowrap transition-opacity duration-150",
                        isCollapsed ? "w-0 opacity-0 pointer-events-none" : "opacity-100",
                      )}
                    >
                      {item.label}
                    </span>
                    {!isCollapsed && item.badge !== undefined ? (
                      <Badge className="shrink-0 bg-[#a21c78] text-[10px] tabular-nums text-white hover:bg-[#a21c78]">
                        {item.badge}
                      </Badge>
                    ) : null}
                  </Link>
                )
              })}
            </div>
          )
        })}
      </nav>
    )
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <Suspense fallback={null}>
        <WorkspaceSearchParamSync onChange={setCurrentSearch} />
      </Suspense>

      <div className="relative hidden w-14 shrink-0 lg:block">
        <aside
          onMouseEnter={handleRailEnter}
          onMouseLeave={handleRailLeave}
          className={cn(
            "fixed inset-y-0 left-0 z-40 flex flex-col overflow-hidden border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width,box-shadow] duration-200",
            collapsed ? "w-14" : "w-64 shadow-xl",
          )}
        >
          <div className="flex h-16 shrink-0 items-center overflow-hidden border-b border-sidebar-border px-3">
            <span
              title={workspaceTitle}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#a21c78] text-sm font-extrabold text-white"
            >
              K
            </span>
            <div
              className={cn(
                "ml-2.5 min-w-0 overflow-hidden transition-opacity duration-150",
                collapsed ? "w-0 opacity-0 pointer-events-none" : "opacity-100",
              )}
            >
              <div className="whitespace-nowrap text-base font-extrabold leading-tight tracking-tight text-sidebar-foreground">
                Khel<span className="text-[#a21c78]">.com</span>
              </div>
              <p className="truncate whitespace-nowrap text-[10px] font-medium text-sidebar-foreground/60">
                {workspaceTitle}
              </p>
            </div>
          </div>

          <div className="flex h-14 shrink-0 items-center overflow-hidden border-b border-sidebar-border px-3">
            <Avatar
              className="size-8 shrink-0 border border-sidebar-border"
              title={userName || userEmail || "Workspace User"}
            >
              {normalizedAvatar ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={normalizedAvatar}
                  alt={avatarAlt}
                  className="h-full w-full rounded-full object-cover"
                />
              ) : (
                <>
                  <AvatarImage src={undefined} />
                  <AvatarFallback className="bg-[#a21c78] text-xs font-semibold text-white">
                    {initials}
                  </AvatarFallback>
                </>
              )}
            </Avatar>
            <div
              className={cn(
                "ml-2.5 min-w-0 flex-1 overflow-hidden transition-opacity duration-150",
                collapsed ? "w-0 opacity-0 pointer-events-none" : "opacity-100",
              )}
            >
              <p className="truncate whitespace-nowrap text-xs font-semibold text-sidebar-foreground">
                {userName || userEmail || "Workspace User"}
              </p>
              <p className="truncate whitespace-nowrap text-[11px] text-sidebar-foreground/65">
                {roleLabel}
              </p>
            </div>
          </div>

          {renderNav(collapsed)}

          <div className="shrink-0 space-y-1 border-t border-sidebar-border p-2">
            <Link
              href="/"
              title={collapsed ? "Player Site" : undefined}
              aria-label={collapsed ? "Player Site" : undefined}
              className="flex h-9 items-center gap-2.5 overflow-hidden rounded-lg px-2.5 text-xs font-medium text-sidebar-foreground/75 hover:bg-sidebar-foreground/[0.07] hover:text-sidebar-foreground"
            >
              <ExternalLink className="size-4 shrink-0" />
              <span
                className={cn(
                  "whitespace-nowrap transition-opacity duration-150",
                  collapsed ? "w-0 opacity-0 pointer-events-none" : "opacity-100",
                )}
              >
                Player Site
              </span>
            </Link>
            {onSignOut ? (
              <button
                type="button"
                onClick={onSignOut}
                title={collapsed ? "Sign Out" : undefined}
                aria-label={collapsed ? "Sign Out" : undefined}
                className="flex h-9 w-full items-center gap-2.5 overflow-hidden rounded-lg px-2.5 text-xs font-medium text-sidebar-foreground/75 hover:bg-destructive/10 hover:text-destructive"
              >
                <LogOut className="size-4 shrink-0" />
                <span
                  className={cn(
                    "whitespace-nowrap transition-opacity duration-150",
                    collapsed ? "w-0 opacity-0 pointer-events-none" : "opacity-100",
                  )}
                >
                  Sign Out
                </span>
              </button>
            ) : null}
          </div>
        </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border bg-card/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-2.5">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground lg:hidden"
                  aria-label="Open menu"
                >
                  <Menu className="size-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
                <SheetHeader className="border-b border-sidebar-border px-4 py-3 text-left">
                  <SheetTitle className="text-base font-extrabold text-sidebar-foreground">
                    Khel<span className="text-sidebar-accent-foreground">.com</span> ·{" "}
                    {workspaceTitle}
                  </SheetTitle>
                </SheetHeader>
                {contextSlot ? (
                  <div className="border-b border-sidebar-border p-3">{contextSlot}</div>
                ) : null}
                {renderNav(false)}
              </SheetContent>
            </Sheet>

            <div className="relative hidden w-64 sm:block md:w-80">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/80" />
              <Input
                value={searchValue}
                onChange={(e) => onSearchChange?.(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-9 border-border bg-muted/50 pl-9 pr-14 text-xs text-foreground placeholder:text-muted-foreground/80"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground/80">
                Ctrl+K
              </kbd>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Popover
              open={notifOpen}
              onOpenChange={(open) => {
                setNotifOpen(open)
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="relative text-muted-foreground"
                  aria-label="Notifications"
                >
                  <Bell className="size-4" />
                  {unreadCount > 0 ? (
                    <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold tabular-nums text-primary-foreground">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  ) : null}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 border-border bg-card p-0 text-foreground">
                <div className="flex items-center justify-between border-b border-border/70 px-3.5 py-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Notifications
                  </span>
                  {unreadCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => void markAllRead()}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Mark all as read
                    </button>
                  ) : null}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-border/70">
                  {notifications.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      No notifications yet
                    </p>
                  ) : (
                    notifications.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void markOneRead(item)}
                        className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left hover:bg-muted/50"
                      >
                        <span
                          className={cn(
                            "mt-1.5 size-2 shrink-0 rounded-full",
                            item.is_read ? "bg-slate-200" : "bg-primary",
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold">{item.title}</p>
                          <p className="line-clamp-2 text-[11px] text-muted-foreground">{item.body}</p>
                          <p className="mt-1 text-[10px] tabular-nums text-muted-foreground/80">
                            {new Date(item.created_at).toLocaleString("en-PK")}
                          </p>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </PopoverContent>
            </Popover>
            <Avatar className="size-8 border border-border">
              {normalizedAvatar ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={normalizedAvatar}
                  alt={avatarAlt}
                  className="h-full w-full rounded-full object-cover"
                />
              ) : (
                <>
                  <AvatarImage src={undefined} />
                  <AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">
                    {initials}
                  </AvatarFallback>
                </>
              )}
            </Avatar>
          </div>
        </header>

        <main className={cn("min-w-0 flex-1", flushMain ? "" : "p-4 sm:p-6")}>{children}</main>
      </div>
    </div>
  )
}
