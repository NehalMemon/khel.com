"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import type { DateRange } from "react-day-picker"
import {
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  Globe,
  Printer,
  ShieldAlert,
  TrendingUp,
  UserRound,
  Wallet,
} from "lucide-react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DateRangePicker } from "@/components/ui/date-range-picker"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { ErrorAlert } from "@/components/app/error-alert"
import { ExportMenu } from "@/components/app/export-menu"
import { LoadingState } from "@/components/app/loading-state"
import { Notice } from "@/components/app/notice"
import { BranchSelector } from "@/components/partner/branch-selector"
import { DualSidebarShell } from "@/components/partner/dual-sidebar-shell"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { useMultiVenueAnalytics, usePartnerPayouts } from "@/hooks/use-partner-data"
import { normalizeError, type AppError } from "@/lib/errors"
import { formatExportTimestamp, type ExportColumn } from "@/lib/export-data"
import {
  getFinanceSecondaryNavConfig,
  isFinanceWorkspaceTab,
  type FinanceWorkspaceTab,
} from "@/lib/partner-nav-config"
import type { PartnerPayoutRow, PayoutStatus } from "@/lib/queries/partner"
import { cn, formatCurrency } from "@/lib/utils"

type RangePreset = "today" | "7d" | "30d" | "month" | "custom"

const PRESETS: ReadonlyArray<{ id: Exclude<RangePreset, "custom">; label: string }> = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7D" },
  { id: "30d", label: "30D" },
  { id: "month", label: "This Month" },
]

const PAYOUT_STATUS_META: Record<PayoutStatus, { label: string; className: string }> = {
  pending: {
    label: "Pending",
    className: "bg-amber-500/15 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300",
  },
  processing: {
    label: "Processing",
    className: "bg-sky-500/15 text-sky-700 hover:bg-sky-500/15 dark:text-sky-300",
  },
  paid: {
    label: "Paid",
    className: "bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400",
  },
  failed: {
    label: "Failed",
    className: "bg-destructive/15 text-destructive hover:bg-destructive/15",
  },
}

function buildPresetRange(preset: Exclude<RangePreset, "custom">): { from: Date; to: Date } {
  const now = new Date()
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
  if (preset === "today") {
    return {
      from: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0),
      to: end,
    }
  }
  if (preset === "month") {
    return {
      from: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0),
      to: end,
    }
  }
  const days = preset === "7d" ? 6 : 29
  return {
    from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 0, 0, 0, 0),
    to: end,
  }
}

function FinanceTabQuerySync({ onSelect }: { onSelect: (tab: FinanceWorkspaceTab) => void }) {
  const searchParams = useSearchParams()
  const raw = searchParams.get("tab")

  useEffect(() => {
    if (isFinanceWorkspaceTab(raw)) {
      onSelect(raw)
    }
  }, [raw, onSelect])

  return null
}

interface BranchBreakdownExportRow {
  branch: string
  grossPkr: number
  feePkr: number
  netPkr: number
  bookings: number
  onlineRevenue: number
  walkInRevenue: number
  completed: number
  noShow: number
  cancelled: number
}

export function PartnerFinancePage() {
  const router = useRouter()
  const pathname = usePathname()
  const {
    venues,
    activeVenue,
    isCombinedView,
    isLocalBranch,
    isLoading: venuesLoading,
    can,
  } = useVenuePermissions()

  const canViewFinance = can("finance.view") || can("view_analytics")
  const canExport = can("exports.run") || can("view_analytics")

  const [activeTab, setActiveTab] = useState<FinanceWorkspaceTab>("overview")
  const [preset, setPreset] = useState<RangePreset>("30d")
  const [customRange, setCustomRange] = useState<DateRange | undefined>(() => {
    const r = buildPresetRange("30d")
    return { from: r.from, to: r.to }
  })
  const [actionError, setActionError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const navConfig = useMemo(() => getFinanceSecondaryNavConfig(), [])

  function handleTabChange(nextTab: FinanceWorkspaceTab) {
    setActiveTab(nextTab)
    router.replace(nextTab === "overview" ? pathname : `${pathname}?tab=${nextTab}`, {
      scroll: false,
    })
  }

  const effectiveRange = useMemo(() => {
    if (preset !== "custom") return buildPresetRange(preset)
    const fallback = buildPresetRange("30d")
    const from = customRange?.from
      ? new Date(
          customRange.from.getFullYear(),
          customRange.from.getMonth(),
          customRange.from.getDate(),
          0,
          0,
          0,
          0,
        )
      : fallback.from
    const toDate = customRange?.to ?? customRange?.from ?? fallback.to
    const to = new Date(
      toDate.getFullYear(),
      toDate.getMonth(),
      toDate.getDate(),
      23,
      59,
      59,
      999,
    )
    return { from, to }
  }, [preset, customRange])

  const scopedVenueIds = useMemo(() => {
    const list = isCombinedView || !activeVenue ? venues : [activeVenue]
    return list.filter((v) => !isLocalBranch(v.id)).map((v) => v.id)
  }, [venues, activeVenue, isCombinedView, isLocalBranch])

  const venueNameMap = useMemo(() => new Map(venues.map((v) => [v.id, v.name])), [venues])

  const analyticsQuery = useMultiVenueAnalytics({
    venueIds: canViewFinance ? scopedVenueIds : [],
    startTs: effectiveRange.from.toISOString(),
    endTs: effectiveRange.to.toISOString(),
  })

  const payoutsQuery = usePartnerPayouts(canViewFinance ? scopedVenueIds : [])

  const aggregated = useMemo(() => {
    const entries = analyticsQuery.data ?? []
    let gross = 0
    let extras = 0
    let totalBookings = 0
    let completed = 0
    let cancelled = 0
    let noShow = 0
    let onlineCount = 0
    let onlineRevenue = 0
    let walkInCount = 0
    let walkInRevenue = 0
    let platformFee = 0
    let netPayout = 0
    let settledPayout = 0
    let feeRate = 0

    const trendMap = new Map<string, { date: string; earnings_pkr: number; bookings_count: number }>()
    const branchRows: BranchBreakdownExportRow[] = []

    for (const entry of entries) {
      const s = entry.analytics.summary
      const g = Number(s.total_earnings_pkr ?? 0)
      const f = Number(s.platform_fee_pkr ?? 0)
      const n = Number(s.net_payout_pkr ?? g - f)
      const oRev = Number(s.online_revenue_pkr ?? 0)
      const wRev = Number(s.walk_in_revenue_pkr ?? 0)
      const comp = Number(s.completed_bookings ?? 0)
      const canc = Number(s.cancelled_bookings ?? 0)
      const ns = Number(s.no_show_bookings ?? 0)

      gross += g
      extras += Number(s.extras_earnings_pkr ?? 0)
      totalBookings += Number(s.total_bookings ?? 0)
      completed += comp
      cancelled += canc
      noShow += ns
      onlineCount += Number(s.online_bookings_count ?? 0)
      onlineRevenue += oRev
      walkInCount += Number(s.walk_in_bookings_count ?? 0)
      walkInRevenue += wRev
      platformFee += f
      netPayout += n
      settledPayout += Number(s.settled_payout_pkr ?? 0)
      if (Number(s.platform_fee_rate ?? 0) > 0) feeRate = Number(s.platform_fee_rate)

      for (const point of entry.analytics.daily_trend ?? []) {
        const cur = trendMap.get(point.date) ?? {
          date: point.date,
          earnings_pkr: 0,
          bookings_count: 0,
        }
        cur.earnings_pkr += Number(point.earnings_pkr ?? 0)
        cur.bookings_count += Number(point.bookings_count ?? 0)
        trendMap.set(point.date, cur)
      }

      branchRows.push({
        branch: venueNameMap.get(entry.venueId) ?? "Venue",
        grossPkr: g,
        feePkr: f,
        netPkr: n,
        bookings: Number(s.total_bookings ?? 0),
        onlineRevenue: oRev,
        walkInRevenue: wRev,
        completed: comp,
        noShow: ns,
        cancelled: canc,
      })
    }

    const dailyTrend = Array.from(trendMap.values()).sort((a, b) => a.date.localeCompare(b.date))
    return {
      gross,
      extras,
      totalBookings,
      completed,
      cancelled,
      noShow,
      onlineCount,
      onlineRevenue,
      walkInCount,
      walkInRevenue,
      platformFee,
      netPayout,
      settledPayout,
      feeRate,
      dailyTrend,
      branchRows: branchRows.sort((a, b) => b.grossPkr - a.grossPkr),
    }
  }, [analyticsQuery.data, venueNameMap])

  const payouts = payoutsQuery.data ?? []

  const branchExportColumns = useMemo<ExportColumn<BranchBreakdownExportRow>[]>(
    () => [
      { header: "Branch", value: (r) => r.branch },
      { header: "Gross Revenue (PKR)", value: (r) => r.grossPkr },
      { header: "Platform Fee (PKR)", value: (r) => r.feePkr },
      { header: "Net Payout (PKR)", value: (r) => r.netPkr },
      { header: "Revenue Bookings", value: (r) => r.bookings },
      { header: "Online Revenue (PKR)", value: (r) => r.onlineRevenue },
      { header: "Walk-In Revenue (PKR)", value: (r) => r.walkInRevenue },
      { header: "Completed", value: (r) => r.completed },
      { header: "No-Show", value: (r) => r.noShow },
      { header: "Cancelled", value: (r) => r.cancelled },
    ],
    [],
  )

  const payoutExportColumns = useMemo<ExportColumn<PartnerPayoutRow>[]>(
    () => [
      { header: "Branch", value: (r) => venueNameMap.get(r.venue_id) ?? "Venue" },
      { header: "Period Start", value: (r) => r.period_start, asText: true },
      { header: "Period End", value: (r) => r.period_end, asText: true },
      { header: "Gross (PKR)", value: (r) => r.gross_amount },
      { header: "Platform Fee (PKR)", value: (r) => r.platform_fee },
      { header: "Net Payout (PKR)", value: (r) => r.net_amount },
      { header: "Currency", value: (r) => r.currency },
      { header: "Status", value: (r) => r.status },
      { header: "Method", value: (r) => r.payout_method ?? "" },
      { header: "Reference Code", value: (r) => r.reference_code ?? "", asText: true },
      { header: "Paid At", value: (r) => formatExportTimestamp(r.paid_at), asText: true },
    ],
    [venueNameMap],
  )

  const onlinePct =
    aggregated.gross > 0 ? Math.round((aggregated.onlineRevenue / aggregated.gross) * 100) : 0
  const walkInPct = aggregated.gross > 0 ? Math.max(0, 100 - onlinePct) : 0

  if (venuesLoading) {
    return (
      <div className="p-6">
        <LoadingState label="Loading finance workspace" />
      </div>
    )
  }

  if (!canViewFinance) {
    return (
      <div className="p-6">
        <ErrorAlert
          error={normalizeError(
            "You need the finance.view permission to access Revenue, Reports & Payouts.",
            {
              source: "ui",
              operation: "finance_access_guard",
              httpStatus: 403,
              log: false,
            },
          )}
          title="Finance access restricted"
          operation="finance_access_guard"
        />
      </div>
    )
  }

  const displayError =
    actionError ??
    (analyticsQuery.isError
      ? normalizeError(analyticsQuery.error, {
          source: "supabase_db",
          operation: "fetch_finance_analytics",
        })
      : payoutsQuery.isError
        ? normalizeError(payoutsQuery.error, {
            source: "supabase_db",
            operation: "fetch_partner_payouts",
          })
        : null)

  return (
    <>
      <Suspense fallback={null}>
        <FinanceTabQuerySync onSelect={setActiveTab} />
      </Suspense>

      <DualSidebarShell
        config={navConfig}
        activeId={activeTab}
        mobileContextLabel={isCombinedView ? "All Branches" : (activeVenue?.name ?? "Finance")}
        onSelect={(id) => {
          if (isFinanceWorkspaceTab(id)) {
            handleTabChange(id)
          }
        }}
      >
        {/* Header */}
        <div className="flex flex-col gap-3 border-b border-border pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-foreground">
              <Wallet className="size-5 text-[#a21c78]" />
              <span>Revenue, Reports &amp; Payouts</span>
            </h1>
            <p className="text-xs text-muted-foreground">
              {isCombinedView
                ? `Consolidated financial metrics across ${scopedVenueIds.length} synced branch(es).`
                : `Financial summary and settlements for ${activeVenue?.name ?? "your venue"}.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <BranchSelector />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              className="border-border bg-card hover:border-[#a21c78] hover:text-[#a21c78]"
            >
              <Printer className="size-3.5" />
              Print Summary
            </Button>
            {canExport ? (
              <ExportMenu
                filename={
                  activeTab === "payouts"
                    ? "khel-payouts-ledger"
                    : `khel-finance-${preset}`
                }
                sheetName={activeTab === "payouts" ? "Payouts" : "Finance"}
                columns={
                  (activeTab === "payouts"
                    ? payoutExportColumns
                    : branchExportColumns) as ReadonlyArray<ExportColumn<unknown>>
                }
                rows={(activeTab === "payouts" ? payouts : aggregated.branchRows) as readonly unknown[]}
                onExported={(format, count) =>
                  setNotice(`Exported ${count} row(s) as ${format.toUpperCase()}.`)
                }
                onError={(err) => setActionError(err)}
              />
            ) : null}
          </div>
        </div>

        {/* Date Range Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 print:hidden">
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESETS.map((p) => {
              const active = preset === p.id
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setPreset(p.id)
                    const next = buildPresetRange(p.id)
                    setCustomRange({ from: next.from, to: next.to })
                  }}
                  className={cn(
                    "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    active
                      ? "border-[#a21c78] bg-[#a21c78] text-white"
                      : "border-border bg-background text-muted-foreground hover:border-[#a21c78]/40 hover:text-foreground",
                  )}
                >
                  {p.label}
                </button>
              )
            })}
          </div>
          <DateRangePicker
            value={customRange}
            isActive={preset === "custom"}
            onApply={(next) => {
              setCustomRange(next)
              setPreset("custom")
            }}
            onReset={() => {
              setPreset("30d")
              const next = buildPresetRange("30d")
              setCustomRange({ from: next.from, to: next.to })
            }}
          />
        </div>

        {displayError ? (
          <ErrorAlert
            error={displayError}
            operation={displayError.operation}
            onDismiss={actionError ? () => setActionError(null) : undefined}
          />
        ) : null}
        {notice ? (
          <Notice
            tone="success"
            title="Exported"
            autoDismissMs={5000}
            onDismiss={() => setNotice(null)}
            className="border-[#a21c78]/35 bg-[#a21c78]/[0.07] text-[#7e155d] dark:border-[#a21c78]/50 dark:bg-[#a21c78]/15 dark:text-[#f5c2e7]"
          >
            {notice}
          </Notice>
        ) : null}

        {/* Top 4 KPI Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="border-border bg-card text-foreground">
            <CardContent className="p-4">
              <p className="text-[11px] font-medium text-muted-foreground">Gross Revenue (PKR)</p>
              <p className="mt-1 text-xl font-bold tabular-nums sm:text-2xl">
                {formatCurrency(aggregated.gross)}
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                {aggregated.totalBookings} revenue bookings
              </p>
            </CardContent>
          </Card>

          <Card className="border-border bg-card text-foreground">
            <CardContent className="p-4">
              <p className="text-[11px] font-medium text-muted-foreground">Net Payout (PKR)</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-[#a21c78] sm:text-2xl dark:text-[#F0ABDC]">
                {formatCurrency(aggregated.netPayout)}
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                Fee {Math.round(aggregated.feeRate * 100)}% ({formatCurrency(aggregated.platformFee)})
              </p>
            </CardContent>
          </Card>

          <Card className="border-border bg-card text-foreground">
            <CardContent className="p-4">
              <p className="text-[11px] font-medium text-muted-foreground">Online vs. Walk-In</p>
              <p className="mt-1 text-xl font-bold tabular-nums sm:text-2xl">
                {onlinePct}% / {walkInPct}%
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                {aggregated.onlineCount} online · {aggregated.walkInCount} walk-in
              </p>
            </CardContent>
          </Card>

          <Card className="border-border bg-card text-foreground">
            <CardContent className="p-4">
              <p className="text-[11px] font-medium text-muted-foreground">Completed Sessions</p>
              <p className="mt-1 text-xl font-bold tabular-nums sm:text-2xl">
                {aggregated.completed}
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                {aggregated.noShow} no-show · {aggregated.cancelled} cancelled
              </p>
            </CardContent>
          </Card>
        </div>

        {scopedVenueIds.length === 0 ? (
          <Notice tone="info" title="Sync a branch to see live financials" autoDismissMs={false}>
            Financial reports and payouts are calculated from synced Supabase branches.
          </Notice>
        ) : analyticsQuery.isPending ? (
          <LoadingState label="Calculating financial reports" />
        ) : activeTab === "overview" ? (
          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="border-border bg-card text-foreground lg:col-span-8">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <TrendingUp className="size-4 text-[#a21c78]" />
                  Gross Revenue Trend
                </CardTitle>
              </CardHeader>
              <CardContent className="h-[280px] pt-2">
                {aggregated.dailyTrend.length === 0 ? (
                  <p className="py-20 text-center text-xs text-muted-foreground">
                    No revenue data in the selected range.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={aggregated.dailyTrend}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(value) => formatCurrency(Number(value ?? 0))}
                        contentStyle={{
                          borderRadius: 10,
                          borderColor: "var(--border)",
                          backgroundColor: "var(--card)",
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="earnings_pkr" name="Gross Revenue" fill="#a21c78" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card className="border-border bg-card text-foreground lg:col-span-4">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">Settlement Snapshot</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex items-center justify-between rounded-lg border border-border bg-background p-3">
                  <span className="text-muted-foreground">Gross Revenue</span>
                  <span className="font-bold tabular-nums">{formatCurrency(aggregated.gross)}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border bg-background p-3">
                  <span className="text-muted-foreground">Add-On Extras</span>
                  <span className="font-semibold tabular-nums">{formatCurrency(aggregated.extras)}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border bg-background p-3">
                  <span className="text-muted-foreground">
                    Platform Fee ({Math.round(aggregated.feeRate * 100)}%)
                  </span>
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    -{formatCurrency(aggregated.platformFee)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-[#a21c78]/30 bg-[#a21c78]/[0.06] p-3">
                  <span className="font-semibold text-[#a21c78] dark:text-[#F0ABDC]">
                    Estimated Net Payout
                  </span>
                  <span className="font-bold tabular-nums text-[#a21c78] dark:text-[#F0ABDC]">
                    {formatCurrency(aggregated.netPayout)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border bg-background p-3">
                  <span className="text-muted-foreground">Settled (Paid Ledger)</span>
                  <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(aggregated.settledPayout)}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : activeTab === "branches" ? (
          <Card className="border-border bg-card text-foreground">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border/70 pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Building2 className="size-4 text-[#a21c78]" />
                Branch Revenue Breakdown
              </CardTitle>
              {canExport ? (
                <ExportMenu
                  size="xs"
                  filename="khel-branch-revenue"
                  sheetName="Branches"
                  columns={branchExportColumns}
                  rows={aggregated.branchRows}
                  onExported={(format, count) =>
                    setNotice(`Exported ${count} branch row(s) as ${format.toUpperCase()}.`)
                  }
                  onError={(err) => setActionError(err)}
                />
              ) : null}
            </CardHeader>
            <CardContent className="overflow-x-auto pt-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Branch</TableHead>
                    <TableHead className="text-right">Gross</TableHead>
                    <TableHead className="text-right">Fee</TableHead>
                    <TableHead className="text-right">Net Payout</TableHead>
                    <TableHead className="text-right">Online</TableHead>
                    <TableHead className="text-right">Walk-In</TableHead>
                    <TableHead className="text-right">Completed</TableHead>
                    <TableHead className="text-right">No-Show</TableHead>
                    <TableHead className="text-right">Cancelled</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {aggregated.branchRows.map((row) => (
                    <TableRow key={row.branch}>
                      <TableCell className="font-semibold">{row.branch}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(row.grossPkr)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {formatCurrency(row.feePkr)}
                      </TableCell>
                      <TableCell className="text-right font-bold tabular-nums text-[#a21c78] dark:text-[#F0ABDC]">
                        {formatCurrency(row.netPkr)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(row.onlineRevenue)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(row.walkInRevenue)}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.completed}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.noShow}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.cancelled}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        ) : activeTab === "sources" ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="border-border bg-card text-foreground">
              <CardContent className="space-y-3 p-5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-bold">
                    <Globe className="size-4 text-[#a21c78]" />
                    Online Bookings
                  </span>
                  <Badge className="bg-[#a21c78] text-white tabular-nums">{onlinePct}%</Badge>
                </div>
                <p className="text-3xl font-black tabular-nums">
                  {formatCurrency(aggregated.onlineRevenue)}
                </p>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-[#a21c78]" style={{ width: `${onlinePct}%` }} />
                </div>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {aggregated.onlineCount} confirmed, checked-in, or completed online bookings
                </p>
              </CardContent>
            </Card>

            <Card className="border-border bg-card text-foreground">
              <CardContent className="space-y-3 p-5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-bold">
                    <UserRound className="size-4 text-foreground" />
                    Walk-In Sessions
                  </span>
                  <Badge variant="outline" className="tabular-nums">
                    {walkInPct}%
                  </Badge>
                </div>
                <p className="text-3xl font-black tabular-nums">
                  {formatCurrency(aggregated.walkInRevenue)}
                </p>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-foreground/75" style={{ width: `${walkInPct}%` }} />
                </div>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {aggregated.walkInCount} recorded walk-in bookings in Postgres ledger
                </p>
              </CardContent>
            </Card>

            <Card className="border-border bg-card text-foreground md:col-span-2">
              <CardContent className="flex flex-wrap items-center gap-4 p-4 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <ArrowLeftRight className="size-3.5 text-[#a21c78]" />
                  Included statuses:
                </span>
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="size-3.5 text-emerald-600" />
                  Confirmed, Checked-In, Completed
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3.5 text-amber-600" />
                  Excluded: Cancelled ({aggregated.cancelled}) &amp; No-Show ({aggregated.noShow})
                </span>
              </CardContent>
            </Card>
          </div>
        ) : activeTab === "payouts" ? (
          <Card className="border-border bg-card text-foreground">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border/70 pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Wallet className="size-4 text-[#a21c78]" />
                Payouts Ledger ({payouts.length})
              </CardTitle>
              <div className="flex items-center gap-2 print:hidden">
                {canExport ? (
                  <ExportMenu
                    size="xs"
                    filename="khel-payouts-ledger"
                    sheetName="Payouts"
                    columns={payoutExportColumns}
                    rows={payouts}
                    onExported={(format, count) =>
                      setNotice(`Exported ${count} payout(s) as ${format.toUpperCase()}.`)
                    }
                    onError={(err) => setActionError(err)}
                  />
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              {payoutsQuery.isPending ? (
                <LoadingState label="Loading payout settlements" />
              ) : payouts.length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">
                  No settlement entries have been recorded yet. Estimated net payout for the
                  selected range is{" "}
                  <strong className="text-foreground">{formatCurrency(aggregated.netPayout)}</strong>.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Branch</TableHead>
                        <TableHead>Period</TableHead>
                        <TableHead className="text-right">Gross</TableHead>
                        <TableHead className="text-right">Fee</TableHead>
                        <TableHead className="text-right">Net</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Reference</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {payouts.map((row) => {
                        const meta = PAYOUT_STATUS_META[row.status]
                        return (
                          <TableRow key={row.id}>
                            <TableCell className="font-semibold">
                              {venueNameMap.get(row.venue_id) ?? "Venue"}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                              {row.period_start} → {row.period_end}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatCurrency(row.gross_amount)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums text-muted-foreground">
                              {formatCurrency(row.platform_fee)}
                            </TableCell>
                            <TableCell className="text-right font-bold tabular-nums text-[#a21c78] dark:text-[#F0ABDC]">
                              {formatCurrency(row.net_amount)}
                            </TableCell>
                            <TableCell>
                              <Badge className={cn("text-[10px] font-semibold", meta.className)}>
                                {meta.label}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-xs text-muted-foreground">
                              {row.reference_code || "—"}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {!canExport ? (
              <Notice tone="warning" title="Exports restricted" autoDismissMs={false}>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlert className="size-3.5" />
                  Your role needs the <strong>exports.run</strong> permission to download CSV or
                  Excel reports.
                </span>
              </Notice>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <Card className="border-border bg-card text-foreground">
                  <CardContent className="space-y-3 p-5">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      <Download className="size-4 text-[#a21c78]" />
                      Branch Revenue Breakdown
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Gross revenue, platform fee, net payout, online/walk-in split, completed,
                      no-show, and cancelled counts per branch.
                    </p>
                    <ExportMenu
                      filename={`khel-branch-revenue-${preset}`}
                      sheetName="Branch Breakdown"
                      columns={branchExportColumns}
                      rows={aggregated.branchRows}
                      onExported={(format, count) =>
                        setNotice(`Exported ${count} branch row(s) as ${format.toUpperCase()}.`)
                      }
                      onError={(err) => setActionError(err)}
                    />
                  </CardContent>
                </Card>

                <Card className="border-border bg-card text-foreground">
                  <CardContent className="space-y-3 p-5">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      <Wallet className="size-4 text-[#a21c78]" />
                      Payouts Settlement Ledger
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Historical and pending settlement rows with period dates, platform fee, net
                      payout, method, and reference code.
                    </p>
                    <ExportMenu
                      filename="khel-payouts-ledger"
                      sheetName="Payouts"
                      columns={payoutExportColumns}
                      rows={payouts}
                      onExported={(format, count) =>
                        setNotice(`Exported ${count} payout(s) as ${format.toUpperCase()}.`)
                      }
                      onError={(err) => setActionError(err)}
                    />
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        )}
      </DualSidebarShell>
    </>
  )
}
