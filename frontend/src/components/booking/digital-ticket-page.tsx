"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Clock,
  KeyRound,
  MapPin,
  PackagePlus,
  QrCode,
  Ticket,
  User,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { ErrorAlert } from "@/components/app/error-alert"
import { LoadingState } from "@/components/app/loading-state"
import { Notice } from "@/components/app/notice"
import { QrCodeSvg } from "@/components/app/qr-code-svg"
import { StatusBadge } from "@/components/app/status-badge"
import { normalizeError } from "@/lib/errors"
import { fetchBookingTicket } from "@/lib/queries/tickets"
import { formatCurrency, formatDateTimePKT, formatSlotWindowPKT } from "@/lib/utils"

function getHeaderStatusPill(status: string): { label: string; className: string } {
  switch (status) {
    case "checked_in":
      return { label: "Checked In", className: "bg-white/95 text-[#6f1353] shadow-sm" }
    case "confirmed":
      return { label: "Confirmed", className: "bg-white/95 text-[#6f1353] shadow-sm" }
    case "completed":
      return { label: "Completed", className: "bg-white/95 text-emerald-800 shadow-sm" }
    case "no_show":
      return { label: "No Show", className: "bg-white/95 text-amber-800 shadow-sm" }
    default:
      return {
        label: status.replaceAll("_", " ").replace(/\b\w/g, (char) => char.toUpperCase()),
        className: "bg-white/95 text-foreground shadow-sm",
      }
  }
}

function formatTimer(targetIso: string | null, nowMs: number): { label: string; tone: string } | null {
  if (!targetIso) return null
  const endMs = Date.parse(targetIso)
  if (!Number.isFinite(endMs)) return null
  const diffMin = Math.ceil((endMs - nowMs) / 60_000)
  if (diffMin > 10) {
    const hrs = Math.floor(diffMin / 60)
    const mins = diffMin % 60
    return {
      label: hrs > 0 ? `${hrs}h ${mins}m remaining` : `${diffMin}m remaining`,
      tone: "text-[#a21c78] dark:text-[#F0ABDC]",
    }
  }
  if (diffMin > 0) {
    return {
      label: `${diffMin}m remaining — wrapping up soon`,
      tone: "text-amber-600 dark:text-amber-400",
    }
  }
  return {
    label: `Session ended ${Math.abs(diffMin)}m ago`,
    tone: "text-destructive",
  }
}

export function DigitalTicketPage({ bookingId }: { bookingId: string }) {
  const [nowMs, setNowMs] = useState(() => Date.now())
  const ticketQuery = useQuery({
    queryKey: ["customer", "ticket", bookingId],
    queryFn: () => fetchBookingTicket(bookingId),
    enabled: Boolean(bookingId),
  })

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  if (ticketQuery.isPending) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <LoadingState label="Loading your digital ticket" />
      </main>
    )
  }

  if (ticketQuery.isError) {
    return (
      <main className="mx-auto max-w-2xl space-y-4 px-4 py-10">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/bookings">
            <ArrowLeft className="size-4" />
            Back to My Bookings
          </Link>
        </Button>
        <ErrorAlert
          error={normalizeError(ticketQuery.error, {
            source: "supabase_db",
            operation: "load_digital_ticket",
          })}
          operation="load_digital_ticket"
          onRetry={() => void ticketQuery.refetch()}
        />
      </main>
    )
  }

  const ticket = ticketQuery.data
  const isUnpaidOnline =
    ticket.bookingSource === "online" && ticket.paymentStatus !== "paid"
  const isRefundRequired = ticket.needsRefund
  const isExpiredOrCancelled =
    ticket.status === "expired" ||
    ticket.status === "cancelled_by_customer" ||
    ticket.status === "cancelled_by_venue"

  if (isUnpaidOnline || isRefundRequired || isExpiredOrCancelled) {
    const title = isRefundRequired
      ? "Booking flagged for refund"
      : isUnpaidOnline
        ? "Payment required before ticket is issued"
        : "Ticket unavailable"
    const detail = isRefundRequired
      ? "This payment arrived after the slot was taken by another booking. Do not travel to the venue — our team will process your refund."
      : isUnpaidOnline
        ? "Complete payment first. Your check-in QR code and 6-character code appear automatically once payment is confirmed."
        : "This booking is no longer active, so its check-in ticket is disabled."

    return (
      <main className="mx-auto max-w-xl space-y-5 px-4 py-10">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
            <Link href="/bookings">
              <ArrowLeft className="size-4" />
              My Bookings
            </Link>
          </Button>
          <span className="font-mono text-xs font-semibold text-muted-foreground">
            {ticket.bookingRef}
          </span>
        </div>
        <Notice tone={isRefundRequired ? "error" : "warning"} title={title} autoDismissMs={false}>
          <div className="space-y-3">
            <p>{detail}</p>
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={ticket.status} />
              <StatusBadge status={ticket.paymentStatus} />
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/bookings/confirmation/${ticket.bookingRef}`}>View booking details</Link>
            </Button>
          </div>
        </Notice>
      </main>
    )
  }

  const isCheckedIn = ticket.status === "checked_in" || Boolean(ticket.checkedInAt)
  const headerStatus = getHeaderStatusPill(
    isCheckedIn && ticket.status === "confirmed" ? "checked_in" : ticket.status,
  )
  const checkInCode = ticket.checkInCode?.trim().toUpperCase() || null
  const liveTimer = isCheckedIn ? formatTimer(ticket.endTime, nowMs) : null
  const startMs = ticket.startTime ? Date.parse(ticket.startTime) : NaN
  const inSelfCheckInWindow =
    ticket.status === "confirmed" &&
    !ticket.checkedInAt &&
    Number.isFinite(startMs) &&
    nowMs >= startMs - 15 * 60_000 &&
    nowMs <= startMs + 15 * 60_000

  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 py-8 sm:py-12">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
          <Link href="/bookings">
            <ArrowLeft className="size-4" />
            My Bookings
          </Link>
        </Button>
        <span className="font-mono text-xs font-semibold text-muted-foreground">
          {ticket.bookingRef}
        </span>
      </div>

      {isCheckedIn ? (
        <Notice
          tone="success"
          title="Checked In"
          autoDismissMs={false}
          className="border-[#a21c78]/35 bg-[#a21c78]/[0.07] text-[#7e155d] dark:border-[#a21c78]/50 dark:bg-[#a21c78]/15 dark:text-[#f5c2e7]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              You&apos;re checked in at <strong>{ticket.venueName}</strong>.
            </span>
            {liveTimer ? (
              <span className={`font-semibold tabular-nums ${liveTimer.tone}`}>
                {liveTimer.label}
              </span>
            ) : null}
          </div>
        </Notice>
      ) : null}

      <Card className="overflow-hidden border-[#a21c78]/30 bg-card text-foreground shadow-lg">
        {/* Ticket Header Band */}
        <div className="bg-gradient-to-r from-[#a21c78] to-[#6f1353] px-6 py-5 text-white">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/80">
                <Ticket className="size-3.5" />
                Khel.com Digital Ticket
              </div>
              <h1 className="text-xl font-black tracking-tight">{ticket.venueName}</h1>
              <p className="flex items-center gap-1 text-xs text-white/85">
                <MapPin className="size-3.5 shrink-0" />
                <span>{ticket.venueAddress}</span>
              </p>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <span
                className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold tracking-wide ${headerStatus.className}`}
              >
                {headerStatus.label}
              </span>
              {ticket.checkInMethod ? (
                <Badge className="bg-white/20 text-[10px] font-semibold text-white hover:bg-white/20">
                  {ticket.checkInMethod === "qr_self" ? "QR Self Check-In" : "Staff Override"}
                </Badge>
              ) : null}
            </div>
          </div>
        </div>

        <CardContent className="space-y-5 p-6">
          {/* Core Details Grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <User className="size-3 text-[#a21c78]" />
                Player
              </p>
              <p className="mt-1 text-sm font-semibold">{ticket.playerName}</p>
            </div>

            <div className="rounded-xl border border-border bg-background p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <CheckCircle2 className="size-3 text-[#a21c78]" />
                Room / Unit
              </p>
              <p className="mt-1 text-sm font-semibold">
                {ticket.roomName ? `${ticket.roomName} · ${ticket.resourceName}` : ticket.resourceName}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-background p-3 sm:col-span-2">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <CalendarDays className="size-3 text-[#a21c78]" />
                Date &amp; Time Slot
              </p>
              <p className="mt-1 text-sm font-semibold tabular-nums">
                {formatSlotWindowPKT(ticket.startTime, ticket.endTime)}
              </p>
              <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                Booked on {formatDateTimePKT(ticket.createdAt)}
              </p>
            </div>
          </div>

          {/* Add-On Extras */}
          {ticket.extras.length > 0 ? (
            <div className="space-y-2 rounded-xl border border-border bg-background p-3.5">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <PackagePlus className="size-3 text-[#a21c78]" />
                Add-On Extras
              </p>
              <div className="space-y-1.5 text-xs">
                {ticket.extras.map((ex) => (
                  <div key={ex.id} className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      {ex.quantity}× {ex.name}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {formatCurrency(ex.lineTotal)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* 6-Char Check-In Code + Matching QR Code */}
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-[#a21c78]/40 bg-[#a21c78]/[0.04] p-5 text-center">
            {checkInCode ? (
              <QrCodeSvg
                value={checkInCode}
                size={184}
                ariaLabel={`Check-in code QR for booking ${ticket.bookingRef}`}
              />
            ) : null}
            <div className="space-y-1.5">
              <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-foreground">
                <KeyRound className="size-3.5 text-[#a21c78]" />
                Check-In Code
              </p>
              <div className="inline-flex rounded-lg border border-[#a21c78]/35 bg-card px-4 py-1.5 font-mono text-xl font-black tracking-[0.25em] text-[#a21c78] dark:text-[#F0ABDC]">
                {checkInCode || "------"}
              </div>
              <p className="max-w-xs text-[11px] text-muted-foreground">
                Staff can scan this QR or enter the code.
              </p>
            </div>

            {inSelfCheckInWindow ? (
              <Button
                asChild
                size="sm"
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                <Link href={`/check-in/${ticket.venueQrToken}`}>
                  <QrCode className="size-4" />
                  Self Check-In Now
                </Link>
              </Button>
            ) : null}
          </div>

          {/* Payment Footer */}
          <div className="flex items-center justify-between border-t border-border pt-4 text-sm">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Clock className="size-4" />
              <span className="text-xs">Total Paid</span>
              <StatusBadge status={ticket.paymentStatus} />
            </div>
            <span className="text-lg font-black tabular-nums text-foreground">
              {formatCurrency(ticket.totalCharged)}
            </span>
          </div>
        </CardContent>
      </Card>
    </main>
  )
}
