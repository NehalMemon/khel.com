"use client"

import Link from "next/link"
import { useMemo, useState, useSyncExternalStore } from "react"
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
  Clock,
  DollarSign,
  ShieldAlert,
  TrendingUp,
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
import { BranchSelector } from "@/components/partner/branch-selector"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { useVenueAnalytics } from "@/hooks/use-partner-data"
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
    activeVenue,
    isCombinedView,
    isLocalBranch,
    setSelectedBranchId,
    can,
  } = useVenuePermissions()
  const isHydrated = useIsHydrated()
  const [preset, setPreset] = useState<PresetRange>("30d")
  const [customRange, setCustomRange] = useState<DateRange | undefined>(() => {
    const { from, to } = getPresetBounds("30d")
    return { from, to }
  })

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
                  const rooms = (v.resources ?? []).filter((r) => r.is_zone).length
                  const units = (v.resources ?? []).filter((r) => !r.is_zone).length
                  return (
                    <TableRow key={v.id}>
                      <TableCell className="font-semibold">{v.name}</TableCell>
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold tracking-tight">{activeVenue.name}</h1>
          <p className="text-sm text-muted-foreground">
            Branch analytics · <span className="tabular-nums">{rangeLabel}</span>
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

      <Card className="border-border bg-card text-foreground">
        <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-foreground">Venue Setup</p>
            <p className="text-xs text-muted-foreground">
              Configure venue details, weekly timings, and rooms/courts in their dedicated tabs.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline" className="border-border bg-card">
              <Link href="/partner/dashboard/venues">Venues</Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="border-border bg-card">
              <Link href="/partner/dashboard/hours">Operating Timings</Link>
            </Button>
            <Button asChild size="sm" className="bg-primary text-primary-foreground hover:bg-primary/90">
              <Link href="/partner/dashboard/resources">Venue Layout</Link>
            </Button>
          </div>
        </CardContent>
      </Card>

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
