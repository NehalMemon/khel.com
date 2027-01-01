"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  CheckCircle2,
  Clock,
  LoaderCircle,
  MapPin,
  QrCode,
  Ticket,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorAlert } from "@/components/app/error-alert"
import { LoadingState } from "@/components/app/loading-state"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import {
  fetchCheckInCandidatesForQr,
  selfCheckInBooking,
  type CheckInCandidateBooking,
} from "@/lib/queries/tickets"
import { formatCurrency } from "@/lib/utils"

function formatTimeRange(startIso: string | null, endIso: string | null): string {
  if (!startIso) return "No scheduled time"
  const start = new Date(startIso)
  if (Number.isNaN(start.getTime())) return "Scheduled"
  const datePart = start.toLocaleDateString("en-PK", { month: "short", day: "numeric" })
  const s = start.toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit", hour12: true })
  if (!endIso) return `${datePart} · ${s}`
  const end = new Date(endIso)
  if (Number.isNaN(end.getTime())) return `${datePart} · ${s}`
  const e = end.toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit", hour12: true })
  return `${datePart} · ${s} – ${e}`
}

export function SelfCheckInPage({ qrToken }: { qrToken: string }) {
  const router = useRouter()
  const { user, isLoading: authLoading } = useAuth()
  const [checkingInId, setCheckingInId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const lookupQuery = useQuery({
    queryKey: ["self-check-in", qrToken, user?.id ?? null],
    queryFn: () => fetchCheckInCandidatesForQr(qrToken),
    enabled: Boolean(user && qrToken),
  })

  async function handleSelfCheckIn(booking: CheckInCandidateBooking) {
    if (checkingInId) return
    setActionError(null)
    setNotice(null)
    setCheckingInId(booking.id)
    try {
      const result = await selfCheckInBooking(booking.id, qrToken)
      setNotice(
        result.already_checked_in
          ? `Already checked in for ${result.booking_ref}. Opening ticket...`
          : `Checked in! Opening your live ticket for ${result.booking_ref}...`,
      )
      window.setTimeout(() => {
        router.push(`/bookings/${booking.id}/ticket`)
      }, 650)
    } catch (err) {
      setActionError(
        normalizeError(err, {
          source: "supabase_db",
          operation: "self_check_in_booking",
        }),
      )
    } finally {
      setCheckingInId(null)
    }
  }

  if (authLoading) {
    return (
      <main className="mx-auto max-w-lg px-4 py-12">
        <LoadingState label="Checking your session" />
      </main>
    )
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-lg px-4 py-12">
        <Card className="border-[#a21c78]/30 bg-card text-foreground">
          <CardHeader className="text-center">
            <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#a21c78]/12 text-[#a21c78]">
              <QrCode className="size-6" />
            </span>
            <CardTitle className="mt-3 text-xl font-bold">Sign in to check in</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-center text-sm text-muted-foreground">
            <p>
              Sign in with the account you used to book so we can verify your reservation and start
              your live ticket timer.
            </p>
            <Button asChild className="w-full bg-[#a21c78] text-white hover:bg-[#a21c78]/90">
              <Link href={`/auth/sign-in?next=${encodeURIComponent(`/check-in/${qrToken}`)}`}>
                Sign In to Continue
              </Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    )
  }

  if (lookupQuery.isPending) {
    return (
      <main className="mx-auto max-w-lg px-4 py-12">
        <LoadingState label="Looking up your booking at this venue" />
      </main>
    )
  }

  if (lookupQuery.isError) {
    return (
      <main className="mx-auto max-w-lg space-y-4 px-4 py-12">
        <ErrorAlert
          error={normalizeError(lookupQuery.error, {
            source: "supabase_db",
            operation: "lookup_checkin_qr",
          })}
          operation="lookup_checkin_qr"
          onRetry={() => void lookupQuery.refetch()}
        />
        <Button variant="outline" asChild>
          <Link href="/bookings">Go to My Bookings</Link>
        </Button>
      </main>
    )
  }

  const data = lookupQuery.data
  if (!data.found_venue || !data.venue) {
    return (
      <main className="mx-auto max-w-lg space-y-4 px-4 py-12">
        <ErrorAlert
          error={normalizeError("This check-in QR code is invalid or has been regenerated. Ask the front desk for the updated QR poster.", {
            source: "ui",
            operation: "invalid_checkin_qr",
            httpStatus: 404,
            log: false,
          })}
          operation="invalid_checkin_qr"
        />
        <Button variant="outline" asChild>
          <Link href="/bookings">Open My Bookings</Link>
        </Button>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-lg space-y-5 px-4 py-10">
      <div className="space-y-1 text-center">
        <span className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-[#a21c78] text-white">
          <QrCode className="size-5" />
        </span>
        <h1 className="text-2xl font-black tracking-tight text-foreground">{data.venue.name}</h1>
        <p className="inline-flex items-center justify-center gap-1 text-xs text-muted-foreground">
          <MapPin className="size-3.5 text-[#a21c78]" />
          {data.venue.address}
        </p>
      </div>

      {actionError ? (
        <ErrorAlert
          error={actionError}
          operation={actionError.operation}
          onDismiss={() => setActionError(null)}
        />
      ) : null}
      {notice ? (
        <Notice
          tone="success"
          title="Checked In"
          autoDismissMs={5000}
          onDismiss={() => setNotice(null)}
          className="border-[#a21c78]/35 bg-[#a21c78]/[0.07] text-[#7e155d] dark:border-[#a21c78]/50 dark:bg-[#a21c78]/15 dark:text-[#f5c2e7]"
        >
          {notice}
        </Notice>
      ) : null}

      {data.bookings.length === 0 ? (
        <Card className="border-border bg-card text-foreground">
          <CardContent className="space-y-4 py-8 text-center">
            <Ticket className="mx-auto size-8 text-muted-foreground/60" />
            <div className="space-y-1">
              <p className="text-sm font-semibold">No active booking found here</p>
              <p className="text-xs text-muted-foreground">
                We couldn&apos;t find a confirmed booking for your account at{" "}
                <strong>{data.venue.name}</strong> around this time.
              </p>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/bookings">View My Bookings</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {data.bookings.map((booking) => {
            const eligible = booking.window_state === "eligible"
            const alreadyIn = booking.window_state === "already_checked_in"
            const busy = checkingInId === booking.id

            return (
              <Card
                key={booking.id}
                className="border-border bg-card text-foreground"
              >
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold">
                        {booking.resource_name || "Venue Resource"}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {booking.booking_ref}
                        {booking.check_in_code ? ` · Code ${booking.check_in_code}` : ""}
                      </p>
                    </div>
                    <Badge
                      className={
                        alreadyIn
                          ? "bg-[#a21c78] text-white"
                          : eligible
                            ? "bg-emerald-600 text-white"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      }
                    >
                      {alreadyIn
                        ? "Checked In"
                        : eligible
                          ? "Ready"
                          : booking.window_state === "too_early"
                            ? "Too Early"
                            : booking.window_state === "too_late"
                              ? "Window Closed"
                              : "Check Desk"}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Clock className="size-3.5 text-[#a21c78]" />
                      {formatTimeRange(booking.start_time, booking.end_time)}
                    </span>
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatCurrency(booking.total_charged)}
                    </span>
                  </div>

                  {alreadyIn ? (
                    <Button
                      asChild
                      size="sm"
                      className="w-full bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                    >
                      <Link href={`/bookings/${booking.id}/ticket`}>
                        <Ticket className="size-4" />
                        Open Live Ticket
                      </Link>
                    </Button>
                  ) : eligible ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy || checkingInId !== null}
                      onClick={() => void handleSelfCheckIn(booking)}
                      className="w-full bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                    >
                      {busy ? (
                        <LoaderCircle className="size-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="size-4" />
                      )}
                      {busy ? "Checking in..." : "Confirm Self Check-In"}
                    </Button>
                  ) : (
                    <p className="rounded-lg border border-border bg-background px-3 py-2 text-[11px] text-muted-foreground">
                      {booking.window_state === "too_early"
                        ? "Self-check-in opens 15 minutes before your start time."
                        : booking.window_state === "too_late"
                          ? "The 15-minute check-in window has closed. Please check with the front desk."
                          : "Please check in manually with the front desk using your 6-character code."}
                    </p>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </main>
  )
}
