"use client"

import { useState } from "react"
import { CalendarCheck2, CircleDollarSign, Search, UserX } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { ErrorAlert } from "@/components/app/error-alert"
import { EmptyState, LoadingState } from "@/components/app/loading-state"
import { Notice } from "@/components/app/notice"
import { StatusBadge } from "@/components/app/status-badge"
import { useAuth } from "@/components/auth/auth-provider"
import { BranchSelector } from "@/components/partner/branch-selector"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import {
  useMarkPartnerBookingNoShowMutation,
  usePartnerBookings,
} from "@/hooks/use-partner-data"
import { normalizeError, type AppError } from "@/lib/errors"
import { formatCurrency, formatDateTime } from "@/lib/utils"

export function PartnerBookingsPage() {
  const { profile } = useAuth()
  const { venues, activeVenue, isCombinedView, isLocalBranch, isLoading: venuesLoading } =
    useVenuePermissions()
  const bookingsQuery = usePartnerBookings(profile?.id ?? null)
  const noShowMutation = useMarkPartnerBookingNoShowMutation()
  const [search, setSearch] = useState("")
  const [actionError, setActionError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const accessibleVenueIds = new Set(venues.map((venue) => venue.id))
  const venueNames = new Map(venues.map((venue) => [venue.id, venue.name]))
  const allBookings = (bookingsQuery.data ?? []).filter((booking) =>
    accessibleVenueIds.has(booking.venue_id),
  )
  const bookings =
    !isCombinedView && activeVenue
      ? isLocalBranch(activeVenue.id)
        ? []
        : allBookings.filter((booking) => booking.venue_id === activeVenue.id)
      : allBookings
  const searchValue = search.trim().toLowerCase()
  const filteredBookings = searchValue
    ? bookings.filter((booking) => {
        const venueName = venueNames.get(booking.venue_id)?.toLowerCase() ?? ""
        return (
          booking.booking_ref.toLowerCase().includes(searchValue) ||
          venueName.includes(searchValue)
        )
      })
    : bookings

  const paidPayout = bookings
    .filter((booking) => booking.payment_status === "paid")
    .reduce((total, booking) => total + Number(booking.venue_payout_amount), 0)
  const pendingActions = bookings.filter((booking) => booking.status === "confirmed").length

  async function markNoShow(bookingId: string, bookingRef: string) {
    setActionError(null)
    setNotice(null)
    try {
      await noShowMutation.mutateAsync(bookingId)
      setNotice(`Marked booking ${bookingRef} as no-show.`)
    } catch (error) {
      setActionError(
        normalizeError(error, {
          source: "supabase_db",
          operation: "mark_booking_no_show",
        }),
      )
    }
  }

  if (venuesLoading || bookingsQuery.isPending) {
    return <LoadingState label="Loading partner bookings" />
  }
  if (bookingsQuery.isError) {
    return (
      <ErrorAlert
        error={bookingsQuery.error}
        title="Could not load bookings"
        operation="load_partner_bookings"
        onRetry={() => void bookingsQuery.refetch()}
      />
    )
  }

  return (
    <div className="w-full max-w-none space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <CalendarCheck2 className="size-5 text-primary" />
            <span>Bookings</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            {isCombinedView
              ? `Consolidated reservations across ${venues.length} accessible branches.`
              : `Reservations, payment outcomes, and payouts for ${activeVenue?.name ?? "selected branch"}.`}
          </p>
        </div>
        <BranchSelector />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-border bg-card text-foreground">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total bookings</CardTitle>
            <Search className="size-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums">{bookings.length}</div>
            <p className="mt-1 text-xs text-muted-foreground">Across owned venues</p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card text-foreground">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Needs attention</CardTitle>
            <UserX className="size-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums">{pendingActions}</div>
            <p className="mt-1 text-xs text-muted-foreground">Confirmed reservations</p>
          </CardContent>
        </Card>

        <Card className="border-border bg-card text-foreground">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Paid payout</CardTitle>
            <CircleDollarSign className="size-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums">{formatCurrency(paidPayout)}</div>
            <p className="mt-1 text-xs text-muted-foreground">Backend ledger snapshot</p>
          </CardContent>
        </Card>
      </div>

      {actionError ? (
        <ErrorAlert
          error={actionError}
          title="Could not update booking"
          operation={actionError.operation}
          onDismiss={() => setActionError(null)}
        />
      ) : null}
      {notice ? (
        <Notice
          tone="success"
          title="Updated"
          autoDismissMs={5000}
          onDismiss={() => setNotice(null)}
        >
          {notice}
        </Notice>
      ) : null}

      <Card className="border-border bg-card text-foreground">
        <CardHeader className="border-b border-border/70">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <CardTitle className="text-base">Reservation ledger</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Booking and payment states are tracked independently.
              </p>
            </div>
            <div className="relative sm:w-72">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search reference or venue"
                className="border-border bg-card pl-10"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-5">
          {filteredBookings.length === 0 ? (
            <EmptyState
              title="No bookings found"
              description={
                bookings.length === 0
                  ? "Reservations for your published venues will appear here."
                  : "Try a different reference or venue name."
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Reference</TableHead>
                    <TableHead>Venue</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead>Booking status</TableHead>
                    <TableHead>Payment</TableHead>
                    <TableHead className="text-right">Your payout</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredBookings.map((booking) => (
                    <TableRow key={booking.id}>
                      <TableCell className="font-mono font-semibold">
                        {booking.booking_ref}
                      </TableCell>
                      <TableCell>{venueNames.get(booking.venue_id) ?? "Venue"}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatDateTime(booking.created_at)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={booking.status} />
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={booking.payment_status} />
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCurrency(booking.venue_payout_amount)}
                      </TableCell>
                      <TableCell className="text-right">
                        {booking.status === "confirmed" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="border-border bg-card"
                            disabled={noShowMutation.isPending}
                            onClick={() => void markNoShow(booking.id, booking.booking_ref)}
                          >
                            <UserX className="size-3.5" />
                            No-show
                          </Button>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
