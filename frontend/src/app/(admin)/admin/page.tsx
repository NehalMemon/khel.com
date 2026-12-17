"use client"

import { useMemo, useState } from "react"
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { CheckCircle2, Eye, LoaderCircle, XCircle } from "lucide-react"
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Notice } from "@/components/app/notice"
import { VenueMapPicker } from "@/components/partner/venue-map-picker"
import {
  useAllBookings,
  useAllVenues,
  useApproveApplicationMutation,
  useMyPlatformAdminContext,
  usePlatformApplications,
  useRejectApplicationMutation,
} from "@/hooks/use-admin-data"
import type { VenueApplicationRow } from "@/lib/database.types"
import { formatCurrency, getErrorMessage } from "@/lib/utils"

type StatusFilter = "pending" | "approved" | "rejected" | "all"
type VelocityTimeframe = "Yearly" | "Monthly" | "Weekly" | "Daily"

const velocityChartConfig: ChartConfig = {
  applications: { label: "Applications", color: "#B0228C" },
  bookings: { label: "Bookings", color: "#75E4B3" },
}

export default function AdminApplicationsPage() {
  const ctxQuery = useMyPlatformAdminContext()
  const appsQuery = usePlatformApplications()
  const venuesQuery = useAllVenues()
  const bookingsQuery = useAllBookings()
  const approveMutation = useApproveApplicationMutation()
  const rejectMutation = useRejectApplicationMutation()

  const [filter, setFilter] = useState<StatusFilter>("pending")
  const [timeframe, setTimeframe] = useState<VelocityTimeframe>("Monthly")
  const [nowMs] = useState(() => Date.now())
  const [selected, setSelected] = useState<VenueApplicationRow | null>(null)
  const [notes, setNotes] = useState("")
  const [rejectReason, setRejectReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const canReview = Boolean(ctxQuery.data?.permissions.includes("review_applications"))

  const filtered = useMemo(() => {
    const all = appsQuery.data ?? []
    if (filter === "all") return all
    return all.filter((a) => a.status === filter)
  }, [appsQuery.data, filter])

  const allApps = useMemo(() => appsQuery.data ?? [], [appsQuery.data])
  const allVenues = useMemo(() => venuesQuery.data ?? [], [venuesQuery.data])
  const allBookings = useMemo(() => bookingsQuery.data ?? [], [bookingsQuery.data])

  const todaySubmittedCount = useMemo(() => {
    const todayStr = new Date(nowMs).toISOString().slice(0, 10)
    return allApps.filter((a) => a.created_at.slice(0, 10) === todayStr).length
  }, [allApps, nowMs])

  const confirmedBookings = useMemo(
    () => allBookings.filter((b) => b.status === "confirmed"),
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

  async function handleApprove() {
    if (!selected) return
    setError(null)
    setNotice(null)
    try {
      const { getSupabaseBrowserClient } = await import("@/lib/supabase-browser")
      const { data: sessionData } = await getSupabaseBrowserClient().auth.getSession()
      const token = sessionData.session?.access_token
      const res = await fetch(`/api/admin/applications/${selected.id}/approve`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ notes: notes.trim() || undefined }),
      })
      const payload = (await res.json()) as {
        venueId?: string
        email?: string
        temporaryPassword?: string
        error?: string
      }
      if (!res.ok) {
        throw new Error(payload.error || "Approval failed.")
      }
      void appsQuery.refetch()
      setNotice(
        payload.temporaryPassword
          ? `Approved "${selected.venue_name}". Dev temp password for ${payload.email}: ${payload.temporaryPassword}`
          : `Approved "${selected.venue_name}" and created draft venue.`,
      )
      setSelected(null)
      setNotes("")
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  async function handleReject() {
    if (!selected) return
    setError(null)
    setNotice(null)
    if (!rejectReason.trim()) {
      setError("Enter a rejection reason before rejecting.")
      return
    }
    try {
      await rejectMutation.mutateAsync({
        applicationId: selected.id,
        reason: rejectReason.trim(),
      })
      void fetch("/api/admin/applications/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: selected.id,
          status: "rejected",
          reason: rejectReason.trim(),
        }),
      }).catch(() => {})
      setNotice(`Rejected "${selected.venue_name}".`)
      setSelected(null)
      setRejectReason("")
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-[#121420] to-[#B0228C] p-6 sm:p-8 text-white">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Platform Overview
            </h1>
            <p className="mt-1 text-sm text-white/80">
              Monitor venue applications, approvals, and platform health.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" className="bg-white/10 border-white/20 text-white hover:bg-white/20">
              View Reports
            </Button>
            <Button className="bg-[#F75C03] text-white hover:bg-[#F75C03]/90">
              Manage Queue
            </Button>
          </div>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200 bg-white text-[#121420]">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">Total Venues</p>
              <div className="size-8 rounded-full bg-[#B0228C]/10 flex items-center justify-center">
                <span className="text-[#B0228C] text-sm font-bold">V</span>
              </div>
            </div>
            <p className="text-2xl font-bold tabular-nums text-[#121420] mt-2">
              {allVenues.length}
            </p>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {allVenues.length === 0 ? "No venues onboarded yet" : `${allVenues.filter((v) => v.status === "published").length} published`}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white text-[#121420]">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">Pending Review</p>
              <div className="size-8 rounded-full bg-[#F75C03]/10 flex items-center justify-center">
                <span className="text-[#F75C03] text-sm font-bold">P</span>
              </div>
            </div>
            <p className="text-2xl font-bold tabular-nums text-[#121420] mt-2">
              {pendingCount}
            </p>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              <span className="font-medium text-[#F75C03]">+{todaySubmittedCount}</span> submitted today
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white text-[#121420]">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">Active Bookings</p>
              <div className="size-8 rounded-full bg-[#75E4B3]/20 flex items-center justify-center">
                <span className="text-[#121420] text-sm font-bold">B</span>
              </div>
            </div>
            <p className="text-2xl font-bold tabular-nums text-[#121420] mt-2">
              {confirmedBookings.length}
            </p>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {allBookings.length} total booking records
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white text-[#121420]">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">Total Revenue</p>
              <div className="size-8 rounded-full bg-[#B0228C]/10 flex items-center justify-center">
                <span className="text-[#B0228C] text-sm font-bold">R</span>
              </div>
            </div>
            <p className="text-2xl font-bold tabular-nums text-[#121420] mt-2">
              {formatCurrency(totalRevenuePkr)}
            </p>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              Confirmed bookings total
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Two-Column Data Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Panel - Trend Chart */}
        <Card className="lg:col-span-7 border-slate-200 bg-white text-[#121420]">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Application & Booking Velocity</CardTitle>
                <p className="text-sm text-slate-500 mt-1">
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
                        ? "bg-[#B0228C] text-white hover:bg-[#B0228C]/90"
                        : "border-slate-200 text-slate-600"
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
                  stroke="#B0228C"
                  fill="#B0228C"
                  fillOpacity={0.18}
                />
                <Area
                  type="monotone"
                  dataKey="bookings"
                  stroke="#75E4B3"
                  fill="#75E4B3"
                  fillOpacity={0.22}
                />
              </AreaChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* Right Panel - Activity & Status */}
        <Card className="lg:col-span-5 border-slate-200 bg-white text-[#121420]">
          <CardHeader>
            <CardTitle className="text-base">Activity & Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="size-2.5 rounded-full bg-[#B0228C]" />
              <div className="flex-1">
                <p className="text-sm font-medium">Pending Applications</p>
                <p className="text-xs text-muted-foreground">Awaiting review</p>
              </div>
              <Badge variant="secondary" className="tabular-nums">{pendingCount}</Badge>
            </div>
            <div className="flex items-center gap-3">
              <div className="size-2.5 rounded-full bg-[#F75C03]" />
              <div className="flex-1">
                <p className="text-sm font-medium">Approved Venues</p>
                <p className="text-xs text-muted-foreground">Ready for setup</p>
              </div>
              <Badge variant="secondary" className="tabular-nums">{approvedCount}</Badge>
            </div>
            <div className="flex items-center gap-3">
              <div className="size-2.5 rounded-full bg-[#75E4B3]" />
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
                  <div className="h-full bg-[#B0228C] rounded-full" style={{ width: "60%" }} />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Applications Table */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Venue Applications</h1>
          <p className="text-sm text-muted-foreground">
            Verify business contact details, map coordinates, and venue photos.
          </p>
        </div>

        <Tabs value={filter} onValueChange={(v) => setFilter(v as StatusFilter)}>
          <TabsList>
            <TabsTrigger value="pending">Pending</TabsTrigger>
            <TabsTrigger value="approved">Approved</TabsTrigger>
            <TabsTrigger value="rejected">Rejected</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {error ? <Notice tone="error" title="Action failed">{error}</Notice> : null}
      {notice ? <Notice tone="success" title="Done">{notice}</Notice> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Queue ({filtered.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No applications in this view.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Venue</TableHead>
                  <TableHead>Business Contact</TableHead>
                  <TableHead>City</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Inspect</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((app) => (
                  <TableRow key={app.id}>
                    <TableCell className="font-medium">
                      <div>{app.venue_name}</div>
                      <div className="text-xs text-muted-foreground">
                        {app.primary_category ?? "General"}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div>{app.email}</div>
                      <div className="text-muted-foreground">{app.phone}</div>
                    </TableCell>
                    <TableCell className="text-xs">{app.city ?? "—"}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          app.status === "approved"
                            ? "default"
                            : app.status === "rejected"
                              ? "destructive"
                              : "secondary"
                        }
                        className="capitalize"
                      >
                        {app.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setError(null)
                          setNotes("")
                          setRejectReason("")
                          setSelected(app)
                        }}
                      >
                        <Eye className="size-3.5" />
                        Review
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          {selected ? (
            <>
              <SheetHeader>
                <SheetTitle>{selected.venue_name}</SheetTitle>
                <SheetDescription>
                  Submitted {new Date(selected.created_at).toLocaleString("en-PK")}
                </SheetDescription>
              </SheetHeader>

              <div className="mt-4 space-y-4 pb-6 text-sm">
                <div className="grid gap-1.5 rounded-xl border border-border p-3.5 text-xs">
                  <div><strong>Email:</strong> {selected.email}</div>
                  <div><strong>Phone:</strong> {selected.phone}</div>
                  {selected.business_whatsapp ? (
                    <div><strong>WhatsApp:</strong> {selected.business_whatsapp}</div>
                  ) : null}
                  <div>
                    <strong>Address:</strong> {selected.venue_address}
                    {selected.city ? `, ${selected.city}` : ""}
                  </div>
                  {selected.description ? (
                    <div className="pt-1 text-muted-foreground">{selected.description}</div>
                  ) : null}
                </div>

                {selected.latitude !== null && selected.longitude !== null ? (
                  <VenueMapPicker
                    readOnly
                    latitude={selected.latitude}
                    longitude={selected.longitude}
                  />
                ) : null}

                {selected.verification_images.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Venue Photos ({selected.verification_images.length})
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {selected.verification_images.map((url, idx) => (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          key={url}
                          src={url}
                          alt={`Verification ${idx + 1}`}
                          className="aspect-[4/3] w-full rounded-lg border border-border object-cover"
                        />
                      ))}
                    </div>
                  </div>
                ) : null}

                {selected.status === "pending" && canReview ? (
                  <div className="space-y-3 border-t border-border pt-4">
                    <Textarea
                      placeholder="Optional approval notes..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={2}
                    />
                    <Button
                      className="w-full"
                      disabled={approveMutation.isPending || rejectMutation.isPending}
                      onClick={() => void handleApprove()}
                    >
                      {approveMutation.isPending ? (
                        <LoaderCircle className="size-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="size-4" />
                      )}
                      Approve & Create Venue
                    </Button>

                    <div className="space-y-2 pt-2">
                      <Textarea
                        placeholder="Rejection reason (required to reject)..."
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        rows={2}
                      />
                      <Button
                        variant="destructive"
                        className="w-full"
                        disabled={approveMutation.isPending || rejectMutation.isPending}
                        onClick={() => void handleReject()}
                      >
                        {rejectMutation.isPending ? (
                          <LoaderCircle className="size-4 animate-spin" />
                        ) : (
                          <XCircle className="size-4" />
                        )}
                        Reject with Reason
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}