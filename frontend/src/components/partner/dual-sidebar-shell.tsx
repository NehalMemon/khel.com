"use client"

import Link from "next/link"
import { useState, type ReactNode } from "react"
import { ArrowLeft, Menu } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import type { SecondarySidebarConfig } from "@/lib/partner-nav-config"
import { cn } from "@/lib/utils"

export interface DualSidebarShellProps {
  config: SecondarySidebarConfig
  activeId: string
  onSelect: (id: string) => void
  isLocalBranch?: boolean
  mobileContextLabel?: string
  mobileStatusSlot?: ReactNode
  children: ReactNode
}

export function DualSidebarShell({
  config,
  activeId,
  onSelect,
  isLocalBranch = false,
  mobileContextLabel,
  mobileStatusSlot,
  children,
}: DualSidebarShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false)

  const allItems = config.groups.flatMap((group) => group.items)
  const activeItem = allItems.find((item) => item.id === activeId) ?? allItems[0]

  function renderSidebarBody(closeDrawerOnSelect = false) {
    return (
      <div className="flex h-full flex-col">
        {/* Clean section heading matching active primary rail label (no Draft pill or collapse button) */}
        <div className="flex h-14 shrink-0 items-center border-b border-border px-4">
          <h2 className="truncate text-sm font-semibold tracking-tight text-foreground">
            {config.heading}
          </h2>
        </div>

        <nav
          aria-label={`${config.heading} navigation`}
          className="flex-1 space-y-5 overflow-y-auto px-2.5 py-3"
        >
          {config.backLink ? (
            <Link
              href={config.backLink.href}
              title={config.backLink.label}
              onClick={() => {
                if (closeDrawerOnSelect) setMobileOpen(false)
              }}
              className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-[#a21c78]"
            >
              <ArrowLeft className="size-3.5 shrink-0" />
              <span className="truncate">{config.backLink.label}</span>
            </Link>
          ) : null}

          {config.groups.map((group) => (
            <div key={group.title} className="space-y-1">
              <p className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                {group.title}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon
                  const isActive = item.id === activeId
                  const uuidLocked = Boolean(item.requiresDb && isLocalBranch)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={uuidLocked ? `${item.label} (sync branch first)` : item.label}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => {
                        onSelect(item.id)
                        if (closeDrawerOnSelect) setMobileOpen(false)
                      }}
                      className={cn(
                        "flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]",
                        isActive
                          ? "border-[#a21c78]/25 bg-[#a21c78]/12 font-semibold text-[#a21c78] dark:border-[#a21c78]/40 dark:bg-[#a21c78]/22 dark:text-[#F0ABDC]"
                          : "border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                        uuidLocked && !isActive ? "opacity-65" : "",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className="size-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {uuidLocked ? (
                        <Badge
                          variant="outline"
                          className="shrink-0 border-border px-1 py-0 text-[9px] font-medium text-muted-foreground"
                        >
                          Sync
                        </Badge>
                      ) : item.badge !== undefined ? (
                        <Badge className="shrink-0 bg-[#a21c78] px-1.5 py-0 text-[10px] tabular-nums text-white hover:bg-[#a21c78]">
                          {item.badge}
                        </Badge>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>
    )
  }

  return (
    <div className="flex min-h-[calc(100vh-4rem)] w-full flex-col lg:flex-row">
      {/* Permanently expanded, flush, sticky secondary sidebar (Desktop lg+) */}
      <aside
        aria-label={`${config.heading} workspace navigation`}
        className="hidden w-[228px] shrink-0 border-r border-border bg-card lg:block"
      >
        <div className="sticky top-16 flex h-[calc(100vh-4rem)] flex-col overflow-hidden">
          {renderSidebarBody()}
        </div>
      </aside>

      {/* Responsive drawer bar below lg */}
      <div className="sticky top-16 z-10 flex items-center justify-between gap-2 border-b border-border bg-card/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-border bg-background hover:border-[#a21c78] hover:text-[#a21c78]"
              >
                <Menu className="size-4" />
                <span className="truncate">{activeItem?.label ?? config.heading}</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[260px] border-border bg-card p-0">
              <SheetHeader className="sr-only">
                <SheetTitle>{config.heading} navigation</SheetTitle>
              </SheetHeader>
              {renderSidebarBody(true)}
            </SheetContent>
          </Sheet>
          {mobileContextLabel ? (
            <span className="truncate text-xs font-semibold text-foreground">
              {mobileContextLabel}
            </span>
          ) : null}
        </div>
        {mobileStatusSlot ?? null}
      </div>

      {/* Main workspace content */}
      <div className="min-w-0 flex-1 space-y-6 p-4 sm:p-6">{children}</div>
    </div>
  )
}
