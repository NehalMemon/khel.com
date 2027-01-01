"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { format, startOfDay, endOfDay, subDays } from "date-fns"
import type { DateRange } from "react-day-picker"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts"
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  Circle,
  Clock,
  DollarSign,
  ShieldAlert,
  TrendingUp,
  X,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { DateRangePicker } from "@/components/ui/date-range-picker"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CardErrorBoundary } from "@/components/app/card-error-boundary"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { BranchSelector } from "@/components/partner/branch-selector"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { useVenueAnalytics } from "@/hooks/use-partner-data"
import {
  getRemainingMinutes,
  makeOccupancyKey,
  useOccupancyStore,
} from "@/lib/partner-occupancy"
import { formatCurrency } from "@/lib/utils"

type PresetRange = "today" | "7d" | "30d" | "90d" | "custom"

const PIE_COLORS = [
  "var(--primary)",
  "#10B981",
  "#F97316",
  "#6366F1",
  "#06B6D4",
  "#64748B",
]

const emptySubscribe = () => () => {}

function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )
}

const trendChartConfig: ChartConfig = {
  earnings_pkr: { label: "Earnings (PKR)", color: "#10B981" },
  bookings_count: { label: "Bookings", color: "#10B981" },
}

const hoursChartConfig: ChartConfig = {
  bookings_count: { label: "Bookings", color: "#10B981" },
}

const categoryChartConfig: ChartConfig = {
  earnings_pkr: { label: "Earnings (PKR)", color: "#10B981" },
}

function getPresetBounds(preset: Exclude<PresetRange, "custom">): { from: Date; to: Date } {
  const now = new Date()
  const to = endOfDay(now)
  if (preset === "today") return { from: startOfDay(now), to }
  if (preset === "7d") return { from: startOfDay(subDays(now, 6)), to }
  if (preset === "30d") return { from: startOfDay(subDays(now, 29)), to }
  return { from: startOfDay(subDays(now, 89)), to }
}

export default function PartnerDashboardOverviewPage() {
  const {
    venues,
    branchesById,
    activeVenue,
    isCombinedView,
    isMultiBranch,
    isLocalBranch,
    setSelectedBranchId,
    can,
  } = useVenuePermissions()
  const isHydrated = useIsHydrated()
  const occupancy = useOccupancyStore()
  const [promptDismissedMap, setPromptDismissedMap] = useState<Record<string, boolean>>({})
  const [checklistDismissedMap, setChecklistDismissedMap] = useState<Record<string, boolean>>({})
  const [checklistNotice, setChecklistNotice] = useState<string | null>(null)
  const autoDismissedVenuesRef = useRef<Set<string>>(new Set())
  const [preset, setPreset] = useState<PresetRange>("30d")
  const [customRange, setCustomRange] = useState<DateRange | undefined>(() => {
    const { from, to } = getPresetBounds("30d")
    return { from, to }
  })

  const activeChecklistComplete = useMemo(() => {
    if (!activeVenue) return false
    const typed = activeVenue as typeof activeVenue & { banner_url?: string | null }
    const hasPhoto =
      Boolean(typed.banner_url) ||
      Boolean(
        activeVenue.amenities &&
          typeof activeVenue.amenities === "object" &&
          !Array.isArray(activeVenue.amenities) &&
          Array.isArray((activeVenue.amenities as Record<string, unknown>).images) &&
          ((activeVenue.amenities as Record<string, unknown>).images as unknown[]).length > 0,
      )
    const hasHours = Boolean(
      activeVenue.operating_hours &&
        typeof activeVenue.operating_hours === "object" &&
        !Array.isArray(activeVenue.operating_hours) &&
        Object.values(activeVenue.operating_hours as Record<string, unknown>).some(Boolean),
    )
    const hasLayout =
      (activeVenue.resources ?? []).some((r) => r.is_zone) &&
      (activeVenue.resources ?? []).some((r) => !r.is_zone)
    return hasPhoto && hasHours && hasLayout
  }, [activeVenue])

  useEffect(() => {
    if (!isHydrated || !activeVenue || isCombinedView || !activeChecklistComplete) return
    const key = `khel:setup-checklist-dismissed:${activeVenue.id}`
    if (autoDismissedVenuesRef.current.has(activeVenue.id)) return
    let alreadyDismissed = false
    try {
      alreadyDismissed = window.localStorage.getItem(key) === "1"
    } catch {
      alreadyDismissed = false
    }
    if (alreadyDismissed) return

    autoDismissedVenuesRef.current.add(activeVenue.id)
    try {
      window.localStorage.setItem(key, "1")
    } catch {
      // Ignore storage errors.
    }
    const timer = window.setTimeout(() => {
      setChecklistDismissedMap((prev) => ({ ...prev, [activeVenue.id]: true }))
      setChecklistNotice("Quick-Start Checklist complete.")
    }, 0)
    return () => window.clearTimeout(timer)
  }, [isHydrated, activeVenue, isCombinedView, activeChecklistComplete])

  const { startTs, endTs, rangeLabel } = useMemo(() => {
    if (preset === "custom" && customRange?.from) {
      const from = startOfDay(customRange.from)
      const to = endOfDay(customRange.to ?? customRange.from)
      return {
        startTs: from.toISOString(),
        endTs: to.toISOString(),
        rangeLabel: `${format(from, "MMM d")} – ${format(to, "MMM d, yyyy")}`,
      }
    }
    const { from, to } = getPresetBounds(preset === "custom" ? "30d" : preset)
    return {
      startTs: from.toISOString(),
      endTs: to.toISOString(),
      rangeLabel: `${format(from, "MMM d")} – ${format(to, "MMM d, yyyy")}`,
    }
  }, [preset, customRange])

  const analyticsQuery = useVenueAnalytics({
    venueId:
      !isCombinedView && activeVenue && !isLocalBranch(activeVenue.id)
        ? activeVenue.id
        : null,
    startTs,
    endTs,
  })

  if (!can("view_analytics")) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <ShieldAlert className="size-5 text-[#EF4444]" />
          You do not have permission to view analytics for this branch.
        </CardContent>
      </Card>
    )
  }

  if (!activeVenue) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Create or select a venue branch to view analytics.
        </CardContent>
      </Card>
    )
  }

  const data = analyticsQuery.data
  const summary = data?.summary
  const peakHour = (data?.peak_hours ?? []).reduce(
    (best, cur) => (cur.bookings_count > best.bookings_count ? cur : best),
    { hour: 0, bookings_count: 0, earnings_pkr: 0 },
  )

  const peakWindowLabel =
    peakHour.bookings_count > 0
      ? `${String(peakHour.hour).padStart(2, "0")}:00 – ${String((peakHour.hour + 1) % 24).padStart(2, "0")}:00`
      : "No bookings yet"

  const scopedOccupancyVenues = isCombinedView ? venues : [activeVenue]
  const liveOccupancyStats = scopedOccupancyVenues.reduce(
    (acc, venue) => {
      for (const res of venue.resources ?? []) {
        if (res.is_zone || res.operational_status === "maintenance") continue
        acc.totalOperational += 1
        const session = occupancy.sessions[makeOccupancyKey(venue.id, res.id)]
        if (session && session.status === "occupied") {
          const rem = getRemainingMinutes(session, occupancy.nowMs)
          if (rem.isExpired) continue
          acc.occupied += 1
          if (rem.isInGrace || rem.isOverdue) {
            acc.inGrace += 1
          } else if (rem.minutesLeft <= 10) {
            acc.endingSoon += 1
          }
        }
      }
      return acc
    },
    { totalOperational: 0, occupied: 0, endingSoon: 0, inGrace: 0 },
  )

  const liveOccupancyBanner = (
    <Card className="border-border bg-card text-foreground">
      <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-[#a21c78]/10 text-[#a21c78]">
              <Activity className="size-4" />
            </span>
            <div>
              <p className="text-[11px] font-medium text-muted-foreground">Occupied Units</p>
              <p className="text-lg font-bold leading-tight tabular-nums text-foreground">
                {liveOccupancyStats.occupied} / {liveOccupancyStats.totalOperational}
              </p>
            </div>
          </div>

          {liveOccupancyStats.endingSoon > 0 ? (
            <>
              <div aria-hidden="true" className="hidden h-8 w-px bg-border sm:block" />
              <Link
                href="/partner/dashboard/bookings?filter=ending-soon#active-walk-ins"
                aria-label={`View ${liveOccupancyStats.endingSoon} ending soon ${liveOccupancyStats.endingSoon === 1 ? "unit" : "units"} (10 min left)`}
                className="group -m-1.5 flex cursor-pointer items-center gap-2.5 rounded-xl p-1.5 transition-colors hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/40"
              >
                <span className="flex size-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 transition-colors group-hover:bg-amber-500/20 dark:text-amber-400">
                  <Clock className="size-4" />
                </span>
                <div>
                  <p className="text-[11px] font-medium text-muted-foreground transition-colors group-hover:text-amber-700 dark:group-hover:text-amber-300">
                    Ending Soon
                  </p>
                  <p className="text-lg font-bold leading-tight tabular-nums text-foreground">
                    {liveOccupancyStats.endingSoon}
                    <span className="ml-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                      ≤10m left
                    </span>
                  </p>
                </div>
                <ArrowRight className="ml-0.5 size-3.5 text-amber-600/70 transition-transform group-hover:translate-x-0.5 group-hover:text-amber-700 dark:text-amber-400/80 dark:group-hover:text-amber-300" />
              </Link>
            </>
          ) : null}

          {liveOccupancyStats.inGrace > 0 ? (
            <>
              <div aria-hidden="true" className="hidden h-8 w-px bg-border sm:block" />
              <Link
                href="/partner/dashboard/bookings?filter=ending-soon#active-walk-ins"
                aria-label={`View ${liveOccupancyStats.inGrace} grace or overdue ${liveOccupancyStats.inGrace === 1 ? "unit" : "units"}`}
                className="group -m-1.5 flex cursor-pointer items-center gap-2.5 rounded-xl p-1.5 transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/40"
              >
                <span className="flex size-9 items-center justify-center rounded-xl bg-destructive/15 text-destructive transition-colors group-hover:bg-destructive/20">
                  <AlertTriangle className="size-4" />
                </span>
                <div>
                  <p className="text-[11px] font-medium text-muted-foreground transition-colors group-hover:text-destructive">
                    Grace / Overdue
                  </p>
                  <p className="text-lg font-bold leading-tight tabular-nums text-foreground">
                    {liveOccupancyStats.inGrace}
                    <span className="ml-1.5 text-xs font-medium text-destructive">
                      10m grace
                    </span>
                  </p>
                </div>
                <ArrowRight className="ml-0.5 size-3.5 text-destructive/70 transition-transform group-hover:translate-x-0.5 group-hover:text-destructive" />
              </Link>
            </>
          ) : null}
        </div>

        <Button
          asChild
          size="sm"
          variant="outline"
          className="w-fit border-border bg-background hover:border-[#a21c78] hover:text-[#a21c78]"
        >
          <Link href="/partner/dashboard/bookings#active-walk-ins">
            Active Walk-Ins
            <ArrowRight className="size-3.5" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  )

  if (isCombinedView) {
    const totalRooms = venues.reduce(
      (sum, v) => sum + (v.resources ?? []).filter((r) => r.is_zone).length,
      0,
    )
    const totalUnits = venues.reduce(
      (sum, v) => sum + (v.resources ?? []).filter((r) => !r.is_zone).length,
      0,
    )
    const publishedCount = venues.filter((v) => v.status === "published").length

    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Consolidated View</h1>
            <p className="text-sm text-muted-foreground">
              Cross-branch summary across {venues.length} accessible branches ·{" "}
              <span className="tabular-nums">{rangeLabel}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <BranchSelector align="end" />
            <DateRangePicker
              value={customRange}
              isActive={preset === "custom"}
              onApply={(range) => {
                setCustomRange(range)
                setPreset("custom")
              }}
              onReset={() => {
                setPreset("30d")
                setCustomRange(getPresetBounds("30d"))
              }}
            />
          </div>
        </div>

        {liveOccupancyBanner}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Total Branches
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{venues.length}</div>
              <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                {publishedCount} published · {venues.length - publishedCount} draft
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Total Rooms
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{totalRooms}</div>
              <p className="mt-1 text-xs text-muted-foreground">Across all accessible branches</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Total Bookable Units
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{totalUnits}</div>
              <p className="mt-1 text-xs text-muted-foreground">PCs, consoles, courts &amp; turfs</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Quick Action
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Button asChild size="sm" className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90">
                <Link href="/partner/dashboard/venues">Manage Branches</Link>
              </Button>
            </CardContent>
          </Card>
        </div>

        <Card className="border-border bg-card">
          <CardHeader>
            <CardTitle className="text-base">Branches Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Branch</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Rooms</TableHead>
                  <TableHead className="text-right">Units</TableHead>
                  <TableHead className="text-right">Open</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {venues.map((v) => {
                  const summary = branchesById[v.id]
                  const rooms = (v.resources ?? []).filter((r) => r.is_zone).length
                  const units = (v.resources ?? []).filter((r) => !r.is_zone).length
                  return (
                    <TableRow key={v.id}>
                      <TableCell className="font-semibold">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{v.name}</span>
                          {summary?.areaLabel ? (
                            <Badge
                              variant="outline"
                              className="border-[#a21c78]/30 bg-[#a21c78]/[0.06] text-[10px] font-medium text-[#a21c78] dark:text-[#F0ABDC]"
                            >
                              {summary.areaLabel}
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          className={
                            v.status === "published"
                              ? "bg-emerald-500/15 text-emerald-700 capitalize dark:text-emerald-400"
                              : "bg-amber-500/15 text-amber-700 capitalize dark:text-amber-400"
                          }
                        >
                          {v.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{rooms}</TableCell>
                      <TableCell className="text-right tabular-nums">{units}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setSelectedBranchId(v.id)}
                        >
                          View Branch
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    )
  }

  const activeSummary = branchesById[activeVenue.id]
  const venueKey = activeVenue.id
  const promptStorageKey = `khel:setup-multi-prompt-dismissed:${venueKey}`
  const checklistStorageKey = `khel:setup-checklist-dismissed:${venueKey}`
  const isPromptDismissed =
    promptDismissedMap[venueKey] ??
    (isHydrated && typeof window !== "undefined"
      ? window.localStorage.getItem(promptStorageKey) === "1"
      : false)
  const isChecklistDismissed =
    checklistDismissedMap[venueKey] ??
    (isHydrated && typeof window !== "undefined"
      ? window.localStorage.getItem(checklistStorageKey) === "1"
      : false)

  function dismissMultiPrompt() {
    setPromptDismissedMap((prev) => ({ ...prev, [venueKey]: true }))
    try {
      window.localStorage.setItem(promptStorageKey, "1")
    } catch {
      // Ignore storage errors.
    }
  }

  function dismissChecklist() {
    setChecklistDismissedMap((prev) => ({ ...prev, [venueKey]: true }))
    try {
      window.localStorage.setItem(checklistStorageKey, "1")
    } catch {
      // Ignore storage errors.
    }
  }

  const typedActiveVenue = activeVenue as typeof activeVenue & { banner_url?: string | null }
  const hasPhotoOrBanner =
    Boolean(typedActiveVenue.banner_url) ||
    Boolean(
      activeVenue.amenities &&
        typeof activeVenue.amenities === "object" &&
        !Array.isArray(activeVenue.amenities) &&
        Array.isArray((activeVenue.amenities as Record<string, unknown>).images) &&
        ((activeVenue.amenities as Record<string, unknown>).images as unknown[]).length > 0,
    )
  const hasHoursConfigured = Boolean(
    activeVenue.operating_hours &&
      typeof activeVenue.operating_hours === "object" &&
      !Array.isArray(activeVenue.operating_hours) &&
      Object.values(activeVenue.operating_hours as Record<string, unknown>).some(Boolean),
  )
  const hasRoomAndUnits =
    (activeVenue.resources ?? []).some((r) => r.is_zone) &&
    (activeVenue.resources ?? []).some((r) => !r.is_zone)
  const checklistItems = [
    {
      id: "photo",
      label: "Add a photo / banner",
      hint: "Upload a cover banner or gallery photo",
      href: "/partner/dashboard/venues",
      done: hasPhotoOrBanner,
    },
    {
      id: "hours",
      label: "Confirm your hours",
      hint: "Pre-filled — review or tweak your schedule",
      href: "/partner/dashboard/venues?tab=hours",
      done: hasHoursConfigured,
    },
    {
      id: "layout",
      label: "Add your first room & units",
      hint: "Set up rooms, bays, or courts for booking",
      href: "/partner/dashboard/venues?tab=layout",
      done: hasRoomAndUnits,
    },
  ]
  const completedChecklistCount = checklistItems.filter((item) => item.done).length
  const showMultiPrompt = !isMultiBranch && !isPromptDismissed
  const showChecklist = !isChecklistDismissed && completedChecklistCount < checklistItems.length

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-2xl font-bold tracking-tight">{activeVenue.name}</h1>
            {isMultiBranch && activeSummary?.areaLabel ? (
              <Badge
                variant="outline"
                className="border-[#a21c78]/30 bg-[#a21c78]/[0.06] text-xs font-medium text-[#a21c78] dark:text-[#F0ABDC]"
              >
                {activeSummary.areaLabel}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            {isMultiBranch ? "Branch analytics" : "Venue analytics"} ·{" "}
            <span className="tabular-nums">{rangeLabel}</span>
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          <BranchSelector align="start" className="sm:w-auto sm:min-w-[220px]" />

          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              value={preset === "custom" ? "" : preset}
              onValueChange={(value) => {
                if (value) setPreset(value as PresetRange)
              }}
            >
              <TabsList className="h-8">
                <TabsTrigger value="today" className="h-7 px-2.5 text-xs">Today</TabsTrigger>
                <TabsTrigger value="7d" className="h-7 px-2.5 text-xs">7D</TabsTrigger>
                <TabsTrigger value="30d" className="h-7 px-2.5 text-xs">30D</TabsTrigger>
                <TabsTrigger value="90d" className="h-7 px-2.5 text-xs">90D</TabsTrigger>
              </TabsList>
            </Tabs>

            <DateRangePicker
              value={customRange}
              isActive={preset === "custom"}
              onApply={(range) => {
                setCustomRange(range)
                setPreset("custom")
              }}
              onReset={() => {
                setPreset("30d")
                setCustomRange(getPresetBounds("30d"))
              }}
            />
          </div>
        </div>
      </div>

      {checklistNotice ? (
        <Notice
          tone="success"
          title="All set"
          autoDismissMs={5000}
          onDismiss={() => setChecklistNotice(null)}
        >
          {checklistNotice}
        </Notice>
      ) : null}

      {liveOccupancyBanner}

      {showChecklist || showMultiPrompt ? (
        <div
          className={
            showChecklist && showMultiPrompt
              ? "grid grid-cols-1 items-start gap-4 lg:grid-cols-12"
              : "grid grid-cols-1 items-start gap-4"
          }
        >
          {showChecklist ? (
            <Card
              className={
                showMultiPrompt
                  ? "flex flex-col border-border bg-card text-foreground lg:col-span-7"
                  : "flex max-w-3xl flex-col border-border bg-card text-foreground"
              }
            >
              <CardHeader className="flex flex-row items-start justify-between gap-3 border-b border-border/70 pb-3.5">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-sm font-semibold">Quick-Start Checklist</CardTitle>
                    <Badge
                      variant="outline"
                      className="border-border bg-background text-[11px] font-medium tabular-nums text-muted-foreground"
                    >
                      {completedChecklistCount} of 3 completed
                    </Badge>
                  </div>
                  <div className="h-1.5 w-full max-w-[200px] overflow-hidden rounded-full bg-muted">
                    <div
                      className={
                        completedChecklistCount === 3
                          ? "h-full rounded-full bg-emerald-500 transition-all duration-300"
                          : "h-full rounded-full bg-[#a21c78] transition-all duration-300"
                      }
                      style={{ width: `${Math.round((completedChecklistCount / 3) * 100)}%` }}
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={dismissChecklist}
                  className="shrink-0 text-xs text-muted-foreground hover:text-foreground"
                >
                  {completedChecklistCount === 3 ? "Done · Dismiss" : "Dismiss"}
                </Button>
              </CardHeader>
              <CardContent className="divide-y divide-border p-0">
                {checklistItems.map((item) => (
                  <Link
                    key={item.id}
                    href={item.href}
                    className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/40"
                  >
                    {item.done ? (
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
                        <Check className="size-3 stroke-[3]" />
                      </span>
                    ) : (
                      <Circle className="size-5 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-[#a21c78]" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span
                        className={
                          item.done
                            ? "block text-sm font-medium text-muted-foreground transition-colors group-hover:text-foreground"
                            : "block text-sm font-semibold text-foreground transition-colors group-hover:text-[#a21c78]"
                        }
                      >
                        {item.label}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {item.hint}
                      </span>
                    </span>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground/50 transition-all group-hover:translate-x-0.5 group-hover:text-[#a21c78]" />
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {showMultiPrompt ? (
            <Card
              className={
                showChecklist
                  ? "self-start border-[#a21c78]/25 bg-[#a21c78]/[0.04] text-foreground dark:bg-[#a21c78]/[0.09] lg:col-span-5"
                  : "max-w-md self-start border-[#a21c78]/25 bg-[#a21c78]/[0.04] text-foreground dark:bg-[#a21c78]/[0.09]"
              }
            >
              <CardContent className="flex flex-col gap-3.5 p-5">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#a21c78]/12 text-[#a21c78] dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]">
                        <Building2 className="size-4" />
                      </span>
                      <p className="text-sm font-semibold leading-snug text-foreground">
                        Do you operate multiple branches?
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Dismiss multi-branch prompt"
                      onClick={dismissMultiPrompt}
                      className="shrink-0 text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </Button>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    You can create new branches anytime later from{" "}
                    <strong className="font-medium text-foreground">
                      Settings &rarr; Locations &rarr; New Branch
                    </strong>
                    .
                  </p>
                </div>

                <Button
                  asChild
                  size="sm"
                  className="w-full bg-[#a21c78] text-white hover:bg-[#a21c78]/90 sm:w-fit"
                >
                  <Link href="/partner/dashboard/venues?create=1">
                    Yes, add another branch
                    <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {analyticsQuery.isError ? (
        <ErrorAlert
          error={analyticsQuery.error}
          title="Could not load analytics"
          operation="load_venue_analytics"
          onRetry={() => void analyticsQuery.refetch()}
        />
      ) : null}

      {analyticsQuery.isPending ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Skeleton className="h-72" />
            <Skeleton className="h-72" />
          </div>
          <Skeleton className="h-64" />
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Total Earnings (PKR)
                </CardTitle>
                <DollarSign className="size-4 text-primary" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums">
                  {formatCurrency(summary?.total_earnings_pkr ?? 0)}
                </div>
                <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                  Includes {formatCurrency(summary?.extras_earnings_pkr ?? 0)} add-on extras
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Confirmed Bookings
                </CardTitle>
                <TrendingUp className="size-4 text-primary" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums">
                  {summary?.total_bookings ?? 0}
                </div>
                <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                  Avg {formatCurrency(summary?.avg_booking_value_pkr ?? 0)} ·{" "}
                  {summary?.cancelled_bookings ?? 0} cancelled
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Peak Booking Window
                </CardTitle>
                <Clock className="size-4 text-primary" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums">{peakWindowLabel}</div>
                <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                  {peakHour.bookings_count} confirmed booking
                  {peakHour.bookings_count === 1 ? "" : "s"} in peak hour
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Active Inventory
                </CardTitle>
                <Activity className="size-4 text-primary" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold tabular-nums">
                  {summary?.active_units_count ?? 0} operational
                </div>
                <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                  {summary?.maintenance_units_count ?? 0} under maintenance
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <CardErrorBoundary title="Earnings & Bookings Trend unavailable">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Earnings & Bookings Trend</CardTitle>
                </CardHeader>
                <CardContent>
                  {!isHydrated ? (
                    <Skeleton className="h-64 w-full" />
                  ) : (
                    <ChartContainer config={trendChartConfig} className="h-64 w-full">
                      <AreaChart data={data?.daily_trend ?? []}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          dataKey="date"
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v: string) => v.slice(5)}
                        />
                        <YAxis tickLine={false} axisLine={false} width={56} />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <Area
                          type="monotone"
                          dataKey="earnings_pkr"
                          stroke="var(--primary)"
                          fill="var(--primary)"
                          fillOpacity={0.18}
                        />
                      </AreaChart>
                    </ChartContainer>
                  )}
                </CardContent>
              </Card>
            </CardErrorBoundary>

            <CardErrorBoundary title="Peak Booking Hours unavailable">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Peak Booking Hours (00:00–23:00)</CardTitle>
                </CardHeader>
                <CardContent>
                  {!isHydrated ? (
                    <Skeleton className="h-64 w-full" />
                  ) : (
                    <ChartContainer config={hoursChartConfig} className="h-64 w-full">
                      <BarChart data={data?.peak_hours ?? []}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          dataKey="hour"
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(h: number) => `${String(h).padStart(2, "0")}`}
                        />
                        <YAxis tickLine={false} axisLine={false} width={32} allowDecimals={false} />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <Bar dataKey="bookings_count" fill="#10B981" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ChartContainer>
                  )}
                </CardContent>
              </Card>
            </CardErrorBoundary>
          </div>

          <div className="grid gap-6 lg:grid-cols-[0.42fr_0.58fr]">
            <CardErrorBoundary title="Category Revenue Share unavailable">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Category Revenue Share</CardTitle>
                </CardHeader>
                <CardContent>
                  {(data?.category_breakdown ?? []).length === 0 ? (
                    <p className="py-12 text-center text-sm text-muted-foreground">
                      No confirmed revenue in this date range.
                    </p>
                  ) : !isHydrated ? (
                    <Skeleton className="h-64 w-full" />
                  ) : (
                    <ChartContainer config={categoryChartConfig} className="h-64 w-full">
                      <PieChart>
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <Pie
                          data={data?.category_breakdown ?? []}
                          dataKey="earnings_pkr"
                          nameKey="category"
                          innerRadius={52}
                          outerRadius={84}
                          paddingAngle={2}
                        >
                          {(data?.category_breakdown ?? []).map((entry, idx) => (
                            <Cell
                              key={entry.category}
                              fill={PIE_COLORS[idx % PIE_COLORS.length]}
                            />
                          ))}
                        </Pie>
                      </PieChart>
                    </ChartContainer>
                  )}
                </CardContent>
              </Card>
            </CardErrorBoundary>

            <CardErrorBoundary title="Top Performing Resources unavailable">
              <Card>
              <CardHeader>
                <CardTitle className="text-base">Top Performing Resources</CardTitle>
              </CardHeader>
              <CardContent>
                {(data?.top_resources ?? []).length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    No resource bookings recorded in this period.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Resource</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead className="text-right">Bookings</TableHead>
                        <TableHead className="text-right">Hours</TableHead>
                        <TableHead className="text-right">Earnings</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(data?.top_resources ?? []).map((row) => (
                        <TableRow key={row.resource_id}>
                          <TableCell className="font-medium">{row.name}</TableCell>
                          <TableCell>{row.category}</TableCell>
                          <TableCell>
                            <Badge variant={row.is_zone ? "default" : "secondary"}>
                              {row.is_zone ? "Zone" : "Unit"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {row.bookings_count}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {Number(row.booked_hours).toFixed(1)}h
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {formatCurrency(row.earnings_pkr)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            </CardErrorBoundary>
          </div>
        </>
      )}
    </div>
  )
}
