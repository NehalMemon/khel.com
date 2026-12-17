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
  count: { label: "Records", color: "#B0228C" },
}

export default function AdminAnalyticsPage() {
  const venues = useAllVenues().data ?? []
  const bookings = useAllBookings().data ?? []
  const apps = usePlatformApplications().data ?? []

  const totalRevenue = useMemo(
    () =>
      bookings
        .filter((b) => b.status === "confirmed")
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
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#121420]">
          <BarChart3 className="size-5 text-[#B0228C]" />
          Platform Analytics
        </h1>
        <p className="text-sm text-slate-500">
          Live platform-wide metrics from Supabase.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-slate-200 bg-white text-[#121420]">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Confirmed Revenue</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold tabular-nums">
            {formatCurrency(totalRevenue)}
          </CardContent>
        </Card>
        <Card className="border-slate-200 bg-white text-[#121420]">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Published Venues</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold tabular-nums">
            {venues.filter((v) => v.status === "published").length}
          </CardContent>
        </Card>
        <Card className="border-slate-200 bg-white text-[#121420]">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Total Bookings</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold tabular-nums">{bookings.length}</CardContent>
        </Card>
      </div>

      <Card className="border-slate-200 bg-white text-[#121420]">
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
              <Bar dataKey="count" fill="#B0228C" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartContainer>
        </CardContent>
      </Card>
    </div>
  )
}
