"use client"

import { useMemo, useState } from "react"
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import {
  useAllBookings,
  useAllVenues,
  usePlatformApplications,
} from "@/hooks/use-admin-data"
import { formatCurrency } from "@/lib/utils"

type VelocityTimeframe = "Yearly" | "Monthly" | "Weekly" | "Daily"

const velocityChartConfig: ChartConfig = {
  applications: { label: "Applications", color: "var(--primary)" },
  bookings: { label: "Bookings", color: "#10B981" },
}

export default function AdminOverviewPage() {
  const appsQuery = usePlatformApplications()
  const venuesQuery = useAllVenues()
  const bookingsQuery = useAllBookings()

  const [timeframe, setTimeframe] = useState<VelocityTimeframe>("Monthly")
  const [nowMs] = useState(() => Date.now())

  const allApps = useMemo(() => appsQuery.data ?? [], [appsQuery.data])
  const allVenues = useMemo(() => venuesQuery.data ?? [], [venuesQuery.data])
  const allBookings = useMemo(() => bookingsQuery.data ?? [], [bookingsQuery.data])

  const todaySubmittedCount = useMemo(() => {
    const todayStr = new Date(nowMs).toISOString().slice(0, 10)
    return allApps.filter((a) => a.created_at.slice(0, 10) === todayStr).length
  }, [allApps, nowMs])

  const confirmedBookings = useMemo(
    () =>
      allBookings.filter(
        (b) =>
          (b.status === "confirmed" || b.status === "checked_in" || b.status === "completed") &&
          (b.payment_status === "paid" || b.booking_source === "walk_in") &&
          !b.needs_refund,
      ),
    [allBookings],
  )
  const totalRevenuePkr = useMemo(
    () => confirmedBookings.reduce((sum, b) => sum + Number(b.total_charged || 0), 0),
    [confirmedBookings],
  )

  const velocityData = useMemo(() => {
    const bucketCount = timeframe === "Yearly" ? 12 : timeframe === "Monthly" ? 6 : 7
    const buckets: Array<{ label: string; applications: number; bookings: number }> = []
    for (let i = bucketCount - 1; i >= 0; i--) {
      const d = new Date(nowMs)
      if (timeframe === "Yearly" || timeframe === "Monthly") {
        d.setMonth(d.getMonth() - i)
        const key = d.toISOString().slice(0, 7)
        buckets.push({
          label: key,
          applications: allApps.filter((a) => a.created_at.slice(0, 7) === key).length,
          bookings: allBookings.filter((b) => b.created_at.slice(0, 7) === key).length,
        })
      } else {
        d.setDate(d.getDate() - i)
        const key = d.toISOString().slice(0, 10)
        buckets.push({
          label: key.slice(5),
          applications: allApps.filter((a) => a.created_at.slice(0, 10) === key).length,
          bookings: allBookings.filter((b) => b.created_at.slice(0, 10) === key).length,
        })
      }
    }
    return buckets
  }, [allApps, allBookings, timeframe, nowMs])

  const pendingCount = useMemo(() => {
    const all = appsQuery.data ?? []
    return all.filter((a) => a.status === "pending").length
  }, [appsQuery.data])

  const approvedCount = useMemo(() => {
    const all = appsQuery.data ?? []
    return all.filter((a) => a.status === "approved").length
  }, [appsQuery.data])

  const rejectedCount = useMemo(() => {
    const all = appsQuery.data ?? []
    return all.filter((a) => a.status === "rejected").length
  }, [appsQuery.data])

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="rounded-2xl bg-[var(--khel-surface)] p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              Platform Overview
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Monitor venue applications, approvals, and platform health.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" className="bg-primary-soft text-foreground border border-border hover:bg-muted">
              View Reports
            </Button>
            <Button className="bg-[#F97316] text-white hover:bg-[#F97316]/90">
              Manage Queue
            </Button>
          </div>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border border-border">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Total Venues</p>
              <div className="size-8 rounded-full bg-primary/10 flex items-center justify-center">
                <span className="text-primary text-sm font-bold">V</span>
              </div>
            </div>
            <p className="text-2xl font-bold tabular-nums text-foreground mt-2">
              {allVenues.length}
            </p>
            <p className="text-xs text-muted-foreground mt-1 tabular-nums">
              {allVenues.length === 0 ? "No venues onboarded yet" : `${allVenues.filter((v) => v.status === "published").length} published`}
            </p>
          </CardContent>
        </Card>

        <Card className="border border-border">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Pending Review</p>
              <div className="size-8 rounded-full bg-[#F97316]/10 flex items-center justify-center">
                <span className="text-[#F97316] text-sm font-bold">P</span>
              </div>
            </div>
            <p className="text-2xl font-bold tabular-nums text-foreground mt-2">
              {pendingCount}
            </p>
            <p className="text-xs text-muted-foreground mt-1 tabular-nums">
              <span className="font-medium text-[#F97316]">+{todaySubmittedCount}</span> submitted today
            </p>
          </CardContent>
        </Card>

        <Card className="border border-border">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Active Bookings</p>
              <div className="size-8 rounded-full bg-[#10B981]/20 flex items-center justify-center">
                <span className="text-foreground text-sm font-bold">B</span>
              </div>
            </div>
            <p className="text-2xl font-bold tabular-nums text-foreground mt-2">
              {confirmedBookings.length}
            </p>
            <p className="text-xs text-muted-foreground mt-1 tabular-nums">
              {allBookings.length} total booking records
            </p>
          </CardContent>
        </Card>

        <Card className="border border-border">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">Total Revenue</p>
              <div className="size-8 rounded-full bg-primary/10 flex items-center justify-center">
                <span className="text-primary text-sm font-bold">R</span>
              </div>
            </div>
            <p className="text-2xl font-bold tabular-nums text-foreground mt-2">
              {formatCurrency(totalRevenuePkr)}
            </p>
            <p className="text-xs text-muted-foreground mt-1 tabular-nums">
              Confirmed bookings total
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Two-Column Data Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Panel - Trend Chart */}
        <Card className="lg:col-span-7 border-border bg-card text-foreground">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Application & Booking Velocity</CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  Live database activity over time
                </p>
              </div>
              <div className="flex gap-1">
                {(["Yearly", "Monthly", "Weekly", "Daily"] as const).map((tf) => (
                  <Button
                    key={tf}
                    size="xs"
                    variant={timeframe === tf ? "default" : "outline"}
                    className={
                      timeframe === tf
                        ? "bg-primary text-primary-foreground hover:bg-primary/90"
                        : "border-border text-muted-foreground"
                    }
                    onClick={() => setTimeframe(tf)}
                  >
                    {tf}
                  </Button>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <ChartContainer config={velocityChartConfig} className="h-64 w-full">
              <AreaChart data={velocityData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} width={32} allowDecimals={false} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Area
                  type="monotone"
                  dataKey="applications"
                  stroke="var(--primary)"
                  fill="var(--primary)"
                  fillOpacity={0.18}
                />
                <Area
                  type="monotone"
                  dataKey="bookings"
                  stroke="#10B981"
                  fill="#10B981"
                  fillOpacity={0.22}
                />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Right Panel - Activity & Status */}
        <Card className="lg:col-span-5 border-border bg-card text-foreground">
          <CardHeader>
            <CardTitle className="text-base">Activity & Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="size-2.5 rounded-full bg-primary" />
              <div className="flex-1">
                <p className="text-sm font-medium">Pending Applications</p>
                <p className="text-xs text-muted-foreground">Awaiting review</p>
              </div>
              <Badge variant="secondary" className="tabular-nums">{pendingCount}</Badge>
            </div>
            <div className="flex items-center gap-3">
              <div className="size-2.5 rounded-full bg-primary" />
              <div className="flex-1">
                <p className="text-sm font-medium">Approved Venues</p>
                <p className="text-xs text-muted-foreground">Ready for setup</p>
              </div>
              <Badge variant="secondary" className="tabular-nums">{approvedCount}</Badge>
            </div>
            <div className="flex items-center gap-3">
              <div className="size-2.5 rounded-full bg-success" />
              <div className="flex-1">
                <p className="text-sm font-medium">Rejected Queue</p>
                <p className="text-xs text-muted-foreground">Needs attention</p>
              </div>
              <Badge variant="secondary" className="tabular-nums">{rejectedCount}</Badge>
            </div>

            <div className="pt-3 border-t border-border">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Onboarding Progress
              </p>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span>Application Submitted</span>
                  <span className="tabular-nums text-muted-foreground">{approvedCount + pendingCount}</span>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div className="h-full bg-primary rounded-full" style={{ width: "60%" }} />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}