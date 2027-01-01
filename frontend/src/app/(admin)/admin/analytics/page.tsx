"use client"

import { useMemo } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { BarChart3 } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { useAllBookings, useAllVenues, usePlatformApplications } from "@/hooks/use-admin-data"
import { formatCurrency } from "@/lib/utils"

const chartConfig: ChartConfig = {
  count: { label: "Records", color: "var(--primary)" },
}

export default function AdminAnalyticsPage() {
  const venuesQuery = useAllVenues()
  const bookingsQuery = useAllBookings()
  const appsQuery = usePlatformApplications()

  const venues = useMemo(() => venuesQuery.data ?? [], [venuesQuery.data])
  const bookings = useMemo(() => bookingsQuery.data ?? [], [bookingsQuery.data])
  const apps = useMemo(() => appsQuery.data ?? [], [appsQuery.data])

  const totalRevenue = useMemo(
    () =>
      bookings
        .filter(
          (b) =>
            (b.status === "confirmed" || b.status === "checked_in" || b.status === "completed") &&
            (b.payment_status === "paid" || b.booking_source === "walk_in") &&
            !b.needs_refund,
        )
        .reduce((sum, b) => sum + Number(b.total_charged || 0), 0),
    [bookings],
  )

  const breakdownData = useMemo(
    () => [
      { label: "Venues", count: venues.length },
      { label: "Bookings", count: bookings.length },
      { label: "Pending Apps", count: apps.filter((a) => a.status === "pending").length },
      { label: "Approved Apps", count: apps.filter((a) => a.status === "approved").length },
    ],
    [venues.length, bookings.length, apps],
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
          <BarChart3 className="size-5 text-primary" />
          Platform Analytics
        </h1>
        <p className="text-sm text-muted-foreground">
          Live platform-wide metrics from Supabase.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-border bg-card text-foreground">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Confirmed Revenue</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold tabular-nums">
            {formatCurrency(totalRevenue)}
          </CardContent>
        </Card>
        <Card className="border-border bg-card text-foreground">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Published Venues</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold tabular-nums">
            {venues.filter((v) => v.status === "published").length}
          </CardContent>
        </Card>
        <Card className="border-border bg-card text-foreground">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Bookings</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold tabular-nums">{bookings.length}</CardContent>
        </Card>
      </div>

      <Card className="border-border bg-card text-foreground">
        <CardHeader>
          <CardTitle className="text-base">Platform Volume Breakdown</CardTitle>
        </CardHeader>
        <CardContent>
          <ChartContainer config={chartConfig} className="h-64 w-full">
            <BarChart data={breakdownData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} />
              <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="count" fill="var(--primary)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>
    </div>
  )
}
