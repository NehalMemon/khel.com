"use client"

import { useEffect, useMemo, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import {
  AlertTriangle,
  CalendarCheck2,
  Check,
  ChevronDown,
  CircleDollarSign,
  Clock,
  Play,
  Plus,
  RotateCcw,
  Search,
  UserX,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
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
import {
  EXTENSION_DURATIONS,
  findExtensionOverlapBooking,
  findNextBookingForResource,
  formatEndsAtLabel,
  getRemainingMinutes,
  makeOccupancyKey,
  restoreOccupancySession,
  useOccupancyStore,
  type NextBookingInfo,
  type WalkInDuration,
} from "@/lib/partner-occupancy"
import type { ResourceRow } from "@/lib/database.types"
import { cn, formatCurrency, formatDateTime } from "@/lib/utils"

const WALK_IN_DURATIONS: readonly WalkInDuration[] = [30, 60, 90, 120]
const STANDALONE_ROOM_KEY = "__standalone__"
const ENTIRE_ROOM_VALUE = "__entire_room__"

type SimpleOption = { value: string; label: string; subtitle?: string }

function ModalDropdown({
  id,
  value,
  placeholder,
  options,
  disabled = false,
  onChange,
}: {
  id: string
  value: string
  placeholder: string
  options: SimpleOption[]
  disabled?: boolean
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const selected = options.find((o) => o.value === value) ?? null

  return (
    <Popover open={open && !disabled} onOpenChange={(next) => !disabled && setOpen(next)}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-expanded={open}
          aria-haspopup="listbox"
          className={cn(
            "flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 text-left text-xs font-medium text-foreground transition-colors hover:border-[#a21c78]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/30 disabled:cursor-not-allowed disabled:opacity-50",
            open && "border-[#a21c78] ring-2 ring-[#a21c78]/20",
          )}
        >
          <span className={cn("truncate", !selected && "text-muted-foreground")}>
            {selected ? selected.label : placeholder}
          </span>
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
              open && "rotate-180 text-[#a21c78]",
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={16}
        avoidCollisions
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
        }}
        className="pointer-events-auto z-[70] w-[var(--radix-popover-trigger-width)] min-w-[200px] border-border bg-card p-1 text-foreground shadow-xl"
      >
        <div role="listbox" className="max-h-56 space-y-0.5 overflow-y-auto p-0.5">
          {options.length === 0 ? (
            <p className="px-2.5 py-3 text-center text-xs text-muted-foreground">
              No options available.
            </p>
          ) : (
            options.map((opt) => {
              const active = opt.value === value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                  }}
                  onClick={(e) => {
                    e.stopPropagation()
                    onChange(opt.value)
                    setOpen(false)
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors",
                    active
                      ? "bg-[#a21c78]/12 font-semibold text-[#a21c78] dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]"
                      : "text-foreground hover:bg-[#a21c78]/8 hover:text-[#a21c78] dark:hover:text-[#F0ABDC]",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{opt.label}</span>
                    {opt.subtitle ? (
                      <span className="block truncate text-[10px] text-muted-foreground">
                        {opt.subtitle}
                      </span>
                    ) : null}
                  </span>
                  {active ? <Check className="size-3.5 shrink-0 text-[#a21c78]" /> : null}
                </button>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function PartnerBookingsPage() {
  const { profile } = useAuth()
  const {
    venues,
    activeVenue,
    isCombinedView,
    isMultiBranch,
    isLocalBranch,
    isLoading: venuesLoading,
  } = useVenuePermissions()
  const bookingsQuery = usePartnerBookings(profile?.id ?? null)
  const noShowMutation = useMarkPartnerBookingNoShowMutation()
  const occupancy = useOccupancyStore()

  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const endingSoonOnly = searchParams.get("filter") === "ending-soon"

  const [search, setSearch] = useState("")
  const [actionError, setActionError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [warningNotice, setWarningNotice] = useState<string | null>(null)

  const { lastAutoRelease, clearLastAutoRelease } = occupancy

  useEffect(() => {
    if (!lastAutoRelease || lastAutoRelease.length === 0) return
    const timer = window.setTimeout(() => {
      if (lastAutoRelease.length === 1) {
        const entry = lastAutoRelease[0]
        const branch = venues.find((v) => v.id === entry.branchId)
        const unitName = branch?.resources?.find((r) => r.id === entry.unitId)?.name
        setNotice(
          unitName
            ? `${unitName} auto-released after 10m grace period.`
            : "1 expired walk-in session auto-released after 10m grace period.",
        )
      } else {
        setNotice(`${lastAutoRelease.length} expired walk-in sessions auto-released.`)
      }
      clearLastAutoRelease()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [lastAutoRelease, clearLastAutoRelease, venues])

  const [walkInOpen, setWalkInOpen] = useState(false)
  const [modalBranchId, setModalBranchId] = useState("")
  const [modalRoomId, setModalRoomId] = useState("")
  const [modalUnitId, setModalUnitId] = useState("")
  const [modalDuration, setModalDuration] = useState<WalkInDuration>(60)
  const [modalGuestNote, setModalGuestNote] = useState("")
  const [modalError, setModalError] = useState<AppError | null>(null)

  const accessibleVenueIds = useMemo(() => new Set(venues.map((v) => v.id)), [venues])
  const venueNames = useMemo(() => new Map(venues.map((v) => [v.id, v.name])), [venues])
  const allScopedBookings = useMemo(
    () => (bookingsQuery.data ?? []).filter((b) => accessibleVenueIds.has(b.venue_id)),
    [bookingsQuery.data, accessibleVenueIds],
  )

  const scopedVenues = useMemo(
    () => (!isCombinedView && activeVenue ? [activeVenue] : venues),
    [isCombinedView, activeVenue, venues],
  )

  const activeWalkIns = useMemo(() => {
    const items: Array<{
      key: string
      branchId: string
      branchName: string
      unitId: string
      unitName: string
      parentRoomId: string | null
      roomName: string
      playerLabel: string
      startedAt: string
      endsAt: string
      remaining: ReturnType<typeof getRemainingMinutes>
      endingSoon: boolean
      inGrace: boolean
      nextBooking: NextBookingInfo | null
    }> = []

    for (const venue of scopedVenues) {
      const resources = venue.resources ?? []
      const resMap = new Map<string, ResourceRow>(resources.map((r) => [r.id, r]))
      for (const res of resources) {
        if (res.is_zone) continue
        const key = makeOccupancyKey(venue.id, res.id)
        const session = occupancy.sessions[key]
        if (!session || session.status !== "occupied") continue
        const parentRoom = res.parent_id ? resMap.get(res.parent_id) : null
        const remaining = getRemainingMinutes(session, occupancy.nowMs)
        if (remaining.isExpired) continue
        const nextBooking = findNextBookingForResource(
          allScopedBookings,
          venue.id,
          res.id,
          res.parent_id ?? null,
          session,
          occupancy.nowMs,
        )
        items.push({
          key,
          branchId: venue.id,
          branchName: venue.name,
          unitId: res.id,
          unitName: res.name,
          parentRoomId: res.parent_id ?? null,
          roomName: parentRoom?.name ?? "Standalone",
          playerLabel: session.playerLabel || "Walk-in",
          startedAt: session.startedAt,
          endsAt: session.endsAt,
          remaining,
          endingSoon: !remaining.isInGrace && remaining.minutesLeft <= 10,
          inGrace: remaining.isInGrace,
          nextBooking,
        })
      }
    }

    return items.sort((a, b) => Date.parse(a.endsAt) - Date.parse(b.endsAt))
  }, [scopedVenues, occupancy.sessions, occupancy.nowMs, allScopedBookings])

  const endingSoonCount = useMemo(
    () => activeWalkIns.filter((item) => item.endingSoon).length,
    [activeWalkIns],
  )
  const graceCount = useMemo(
    () => activeWalkIns.filter((item) => item.inGrace).length,
    [activeWalkIns],
  )

  const displayedWalkIns = useMemo(
    () =>
      endingSoonOnly
        ? activeWalkIns.filter((item) => item.endingSoon || item.inGrace)
        : activeWalkIns,
    [activeWalkIns, endingSoonOnly],
  )

  function setEndingSoonFilter(next: boolean) {
    const params = new URLSearchParams(searchParams.toString())
    if (next) {
      params.set("filter", "ending-soon")
    } else {
      params.delete("filter")
    }
    const query = params.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  const modalBranch = useMemo(
    () => venues.find((v) => v.id === modalBranchId) ?? activeVenue ?? venues[0] ?? null,
    [venues, modalBranchId, activeVenue],
  )

  const { modalRooms, modalStandalone, modalUnitsByRoom } = useMemo(() => {
    const list = modalBranch?.resources ?? []
    const rList: ResourceRow[] = []
    const sList: ResourceRow[] = []
    const byRoom = new Map<string, ResourceRow[]>()

    for (const r of list) {
      if (r.is_zone) {
        rList.push(r)
      } else if (r.parent_id) {
        const group = byRoom.get(r.parent_id) ?? []
        group.push(r)
        byRoom.set(r.parent_id, group)
      } else {
        sList.push(r)
      }
    }
    return { modalRooms: rList, modalStandalone: sList, modalUnitsByRoom: byRoom }
  }, [modalBranch])

  const modalRoomOptions = useMemo<SimpleOption[]>(() => {
    if (!modalBranch) return []
    const opts: SimpleOption[] = modalRooms.map((room) => {
      const avail = (modalUnitsByRoom.get(room.id) ?? []).filter((u) => {
        if (u.operational_status === "maintenance" || room.operational_status === "maintenance") {
          return false
        }
        const s = occupancy.sessions[makeOccupancyKey(modalBranch.id, u.id)]
        return !s || s.status !== "occupied"
      }).length
      return {
        value: room.id,
        label: room.name,
        subtitle: `${avail} available`,
      }
    })
    if (modalStandalone.length > 0) {
      const avail = modalStandalone.filter((u) => {
        if (u.operational_status === "maintenance") return false
        const s = occupancy.sessions[makeOccupancyKey(modalBranch.id, u.id)]
        return !s || s.status !== "occupied"
      }).length
      opts.push({
        value: STANDALONE_ROOM_KEY,
        label: "Standalone Units",
        subtitle: `${avail} available`,
      })
    }
    return opts
  }, [modalBranch, modalRooms, modalStandalone, modalUnitsByRoom, occupancy.sessions])

  const modalAvailableUnits = useMemo<ResourceRow[]>(() => {
    if (!modalBranch || !modalRoomId) return []
    const candidates =
      modalRoomId === STANDALONE_ROOM_KEY
        ? modalStandalone
        : (modalUnitsByRoom.get(modalRoomId) ?? [])
    const parentRoom = modalRooms.find((r) => r.id === modalRoomId)
    return candidates.filter((u) => {
      if (
        u.operational_status === "maintenance" ||
        parentRoom?.operational_status === "maintenance"
      ) {
        return false
      }
      const s = occupancy.sessions[makeOccupancyKey(modalBranch.id, u.id)]
      return !s || s.status !== "occupied"
    })
  }, [modalBranch, modalRoomId, modalStandalone, modalUnitsByRoom, modalRooms, occupancy.sessions])

  const modalAvailableUnitOptions = useMemo<SimpleOption[]>(() => {
    if (!modalBranch || !modalRoomId || modalAvailableUnits.length === 0) return []
    const count = modalAvailableUnits.length
    const parentRoom = modalRooms.find((r) => r.id === modalRoomId)
    const entireOption: SimpleOption = {
      value: ENTIRE_ROOM_VALUE,
      label: `Entire Room · ${count} ${count === 1 ? "unit" : "units"}`,
      subtitle:
        modalRoomId === STANDALONE_ROOM_KEY
          ? "Occupy all available standalone units"
          : `Occupy all available in ${parentRoom?.name ?? "this room"}`,
    }
    return [
      entireOption,
      ...modalAvailableUnits.map((u) => ({
        value: u.id,
        label: u.name,
        subtitle: u.category ?? "Unit",
      })),
    ]
  }, [modalBranch, modalRoomId, modalAvailableUnits, modalRooms])

  function getAvailableUnitsForBranchRoom(
    branch: (typeof venues)[number],
    roomId: string,
  ): ResourceRow[] {
    const list = branch.resources ?? []
    if (!roomId) return []
    const parentRoom =
      roomId === STANDALONE_ROOM_KEY ? null : (list.find((r) => r.id === roomId) ?? null)
    const candidates =
      roomId === STANDALONE_ROOM_KEY
        ? list.filter((r) => !r.is_zone && !r.parent_id)
        : list.filter((r) => !r.is_zone && r.parent_id === roomId)
    return candidates.filter((u) => {
      if (
        u.operational_status === "maintenance" ||
        parentRoom?.operational_status === "maintenance"
      ) {
        return false
      }
      const s = occupancy.sessions[makeOccupancyKey(branch.id, u.id)]
      return !s || s.status !== "occupied"
    })
  }

  function pickSmartRoomAndUnit(branch: (typeof venues)[number]): {
    roomId: string
    unitId: string
  } {
    const list = branch.resources ?? []
    const rooms = list.filter((r) => r.is_zone)
    const hasStandalone = list.some((r) => !r.is_zone && !r.parent_id)
    const orderedRoomIds = [
      ...rooms.map((r) => r.id),
      ...(hasStandalone ? [STANDALONE_ROOM_KEY] : []),
    ]

    for (const candidateRoomId of orderedRoomIds) {
      const available = getAvailableUnitsForBranchRoom(branch, candidateRoomId)
      if (available.length > 0) {
        return { roomId: candidateRoomId, unitId: available[0].id }
      }
    }

    return { roomId: orderedRoomIds[0] ?? "", unitId: "" }
  }

  function openWalkInModal() {
    setModalError(null)
    const targetBranch = activeVenue ?? venues[0] ?? null
    if (!targetBranch) return
    setModalBranchId(targetBranch.id)
    const smart = pickSmartRoomAndUnit(targetBranch)
    setModalRoomId(smart.roomId)
    setModalUnitId(smart.unitId)
    setModalDuration(60)
    setModalGuestNote("")
    setWalkInOpen(true)
  }

  function handleConfirmWalkIn() {
    setModalError(null)
    if (!modalBranch || !modalRoomId || !modalUnitId) {
      setModalError(
        normalizeError("Select a room and an available unit to start a walk-in.", {
          source: "ui",
          operation: "validate_walk_in",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    const label = modalGuestNote.trim() || "Walk-in"

    if (modalUnitId === ENTIRE_ROOM_VALUE) {
      if (modalAvailableUnits.length === 0) {
        setModalError(
          normalizeError("No available units left in this room.", {
            source: "ui",
            operation: "validate_walk_in_room",
            httpStatus: 409,
            log: false,
          }),
        )
        return
      }
      const created = occupancy.startWalkInBatch(
        modalBranch.id,
        modalAvailableUnits.map((u) => u.id),
        modalDuration,
        label,
      )
      const first = created[0]
      if (!first) return
      const roomLabel =
        modalRoomId === STANDALONE_ROOM_KEY
          ? "Standalone Units"
          : (modalRooms.find((r) => r.id === modalRoomId)?.name ?? "Room")
      const count = created.length
      setWalkInOpen(false)
      setNotice(
        `${roomLabel} (${count} ${count === 1 ? "unit" : "units"}) occupied until ${formatEndsAtLabel(first.endsAt)}.`,
      )
      return
    }

    const unit = (modalBranch.resources ?? []).find((r) => r.id === modalUnitId)
    if (!unit) return
    const session = occupancy.startWalkIn(modalBranch.id, unit.id, modalDuration, label)
    setWalkInOpen(false)
    setNotice(`${unit.name} occupied until ${formatEndsAtLabel(session.endsAt)}.`)
  }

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
            <CalendarCheck2 className="size-5 text-[#a21c78]" />
            <span>Bookings</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            {isCombinedView
              ? `Consolidated reservations & walk-ins across ${venues.length} accessible branches.`
              : `Reservations & live walk-ins for ${activeVenue?.name ?? "your venue"}.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BranchSelector />
          <Button
            type="button"
            size="sm"
            onClick={openWalkInModal}
            className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
          >
            <Plus className="size-4" />
            Walk-In
          </Button>
        </div>
      </div>

      {actionError ? (
        <ErrorAlert
          error={actionError}
          title="Could not update booking"
          operation={actionError.operation}
          onDismiss={() => setActionError(null)}
        />
      ) : null}
      {warningNotice ? (
        <Notice
          tone="warning"
          title="Booking overlap"
          autoDismissMs={6000}
          onDismiss={() => setWarningNotice(null)}
        >
          {warningNotice}
        </Notice>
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

      {/* Active Walk-Ins Strip */}
      <Card id="active-walk-ins" className="border-border bg-card text-foreground">
        <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border/70 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-[#a21c78]" />
            <CardTitle className="text-base">Active Walk-Ins</CardTitle>
            <Badge className="bg-[#a21c78]/12 text-[11px] font-semibold tabular-nums text-[#a21c78] hover:bg-[#a21c78]/12 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]">
              {endingSoonOnly
                ? `${displayedWalkIns.length} of ${activeWalkIns.length}`
                : activeWalkIns.length}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {graceCount > 0 ? (
              <button
                type="button"
                aria-pressed={endingSoonOnly}
                onClick={() => setEndingSoonFilter(!endingSoonOnly)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/40",
                  endingSoonOnly
                    ? "bg-destructive text-white hover:bg-destructive/90"
                    : "bg-destructive/15 text-destructive hover:bg-destructive/20",
                )}
              >
                <AlertTriangle className="size-3" />
                {graceCount} in grace
              </button>
            ) : null}
            {endingSoonCount > 0 ? (
              <button
                type="button"
                aria-pressed={endingSoonOnly}
                onClick={() => setEndingSoonFilter(!endingSoonOnly)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/40",
                  endingSoonOnly
                    ? "bg-amber-600 text-white hover:bg-amber-700"
                    : "bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-400",
                )}
              >
                <AlertTriangle className="size-3" />
                {endingSoonCount} ending soon
              </button>
            ) : null}
            {endingSoonOnly ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setEndingSoonFilter(false)}
                className="border-border bg-background hover:border-[#a21c78] hover:text-[#a21c78]"
              >
                Show all
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {activeWalkIns.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              No active walk-in sessions right now. Click <strong>+ Walk-In</strong> or mark any
              unit occupied from Venue → Layout.
            </p>
          ) : displayedWalkIns.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <p className="text-xs text-muted-foreground">
                No units with 10 min left or overdue right now.
              </p>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setEndingSoonFilter(false)}
                className="border-border bg-background hover:border-[#a21c78] hover:text-[#a21c78]"
              >
                Show all active walk-ins
              </Button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {displayedWalkIns.map((item) => (
                <div
                  key={item.key}
                  className={cn(
                    "flex flex-col justify-between gap-3 rounded-xl border p-3.5 text-xs",
                    item.remaining.isOverdue
                      ? "border-destructive/50 bg-destructive/10"
                      : item.endingSoon
                        ? "border-amber-500/50 bg-amber-500/10"
                        : "border-border bg-background",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-foreground">
                        {item.roomName} · {item.unitName}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.playerLabel}
                        {isCombinedView ? ` · ${item.branchName}` : ""}
                      </p>
                    </div>
                    <Badge
                      className={cn(
                        "shrink-0 text-[10px] font-semibold tabular-nums text-white",
                        item.remaining.isOverdue
                          ? "bg-destructive hover:bg-destructive"
                          : item.endingSoon
                            ? "bg-amber-600 hover:bg-amber-600"
                            : "bg-[#a21c78] hover:bg-[#a21c78]",
                      )}
                    >
                      {item.remaining.badgeLabel}
                    </Badge>
                  </div>

                  {item.inGrace && item.remaining.graceLabel ? (
                    <div className="flex items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] font-medium text-destructive">
                      <Clock className="size-3 shrink-0" />
                      <span className="truncate tabular-nums">{item.remaining.graceLabel}</span>
                    </div>
                  ) : null}

                  {item.nextBooking ? (
                    <div
                      className={cn(
                        "flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px]",
                        item.nextBooking.overlapsActive || item.nextBooking.isSoon
                          ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                          : "border-border bg-card text-muted-foreground",
                      )}
                    >
                      <AlertTriangle className="size-3 shrink-0" />
                      <span className="truncate tabular-nums">
                        {item.nextBooking.overlapsActive
                          ? `Overlaps booking at ${formatEndsAtLabel(item.nextBooking.startTime)}`
                          : `Next up: ${formatEndsAtLabel(item.nextBooking.startTime)}`}
                      </span>
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        {formatEndsAtLabel(item.startedAt)} – {formatEndsAtLabel(item.endsAt)}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        className="bg-foreground text-background hover:bg-foreground/90"
                        onClick={() => {
                          const snapshot = occupancy.sessions[item.key] ?? null
                          setActionError(null)
                          try {
                            occupancy.releaseUnit(item.branchId, item.unitId)
                            setWarningNotice(null)
                            setNotice(`${item.unitName} ended and is now available.`)
                          } catch (err) {
                            restoreOccupancySession(item.branchId, item.unitId, snapshot)
                            setActionError(
                              normalizeError(err, {
                                source: "ui",
                                operation: "end_walk_in_session",
                              }),
                            )
                          }
                        }}
                      >
                        <RotateCcw className="size-3" />
                        End Session
                      </Button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {EXTENSION_DURATIONS.map((mins) => (
                        <Button
                          key={mins}
                          type="button"
                          size="xs"
                          variant="outline"
                          className="flex-1 border-border bg-card tabular-nums hover:border-[#a21c78] hover:text-[#a21c78]"
                          onClick={() => {
                            const snapshot = occupancy.sessions[item.key] ?? null
                            const overlap = findExtensionOverlapBooking(
                              allScopedBookings,
                              item.branchId,
                              item.unitId,
                              item.parentRoomId,
                              item.endsAt,
                              mins,
                              occupancy.nowMs,
                            )
                            setActionError(null)
                            try {
                              const updated = occupancy.extendWalkIn(
                                item.branchId,
                                item.unitId,
                                mins,
                              )
                              if (updated) {
                                setNotice(
                                  `${item.unitName} extended by ${mins}m until ${formatEndsAtLabel(updated.endsAt)}.`,
                                )
                                if (overlap) {
                                  setWarningNotice(
                                    `${item.unitName} now overlaps an upcoming booking starting at ${formatEndsAtLabel(overlap.startTime)}.`,
                                  )
                                } else {
                                  setWarningNotice(null)
                                }
                              }
                            } catch (err) {
                              restoreOccupancySession(item.branchId, item.unitId, snapshot)
                              setActionError(
                                normalizeError(err, {
                                  source: "ui",
                                  operation: "extend_walk_in_session",
                                }),
                              )
                            }
                          }}
                        >
                          <Plus className="size-3" />
                          {mins}m
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-border bg-card text-foreground">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total bookings</CardTitle>
            <Search className="size-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums">{bookings.length}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              {isMultiBranch ? "Across selected scope" : "For your venue"}
            </p>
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

      {/* Quick + Walk-In Modal */}
      <Dialog
        open={walkInOpen}
        onOpenChange={(open) => {
          setWalkInOpen(open)
          if (!open) setModalError(null)
        }}
      >
        <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start Quick Walk-In</DialogTitle>
            <DialogDescription>
              Pick an available room &amp; unit and choose session duration.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {modalError ? (
              <ErrorAlert
                error={modalError}
                operation={modalError.operation}
                onDismiss={() => setModalError(null)}
              />
            ) : null}

            {isMultiBranch && isCombinedView ? (
              <div className="space-y-1.5">
                <Label htmlFor="walkin-branch" className="text-xs font-semibold">
                  Branch
                </Label>
                <ModalDropdown
                  id="walkin-branch"
                  value={modalBranch?.id ?? ""}
                  placeholder="Select branch"
                  options={venues.map((v) => ({ value: v.id, label: v.name }))}
                  onChange={(nextId) => {
                    setModalBranchId(nextId)
                    const nextBranch = venues.find((v) => v.id === nextId)
                    if (!nextBranch) {
                      setModalRoomId("")
                      setModalUnitId("")
                      return
                    }
                    const smart = pickSmartRoomAndUnit(nextBranch)
                    setModalRoomId(smart.roomId)
                    setModalUnitId(smart.unitId)
                  }}
                />
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="walkin-room" className="text-xs font-semibold">
                  1. Room
                </Label>
                <ModalDropdown
                  id="walkin-room"
                  value={modalRoomId}
                  placeholder="Select room"
                  options={modalRoomOptions}
                  onChange={(nextRoomId) => {
                    setModalRoomId(nextRoomId)
                    if (!modalBranch) {
                      setModalUnitId("")
                      return
                    }
                    const available = getAvailableUnitsForBranchRoom(modalBranch, nextRoomId)
                    setModalUnitId(available[0]?.id ?? "")
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="walkin-unit" className="text-xs font-semibold">
                  2. Available Unit
                </Label>
                <ModalDropdown
                  id="walkin-unit"
                  value={modalUnitId}
                  placeholder={
                    !modalRoomId
                      ? "Pick room first"
                      : modalAvailableUnits.length === 0
                        ? "No units available"
                        : "Select unit"
                  }
                  options={modalAvailableUnitOptions}
                  disabled={!modalRoomId || modalAvailableUnits.length === 0}
                  onChange={setModalUnitId}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Duration</Label>
              <div className="grid grid-cols-4 gap-2">
                {WALK_IN_DURATIONS.map((mins) => {
                  const active = modalDuration === mins
                  return (
                    <button
                      key={mins}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setModalDuration(mins)}
                      className={cn(
                        "h-9 rounded-full border text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]",
                        active
                          ? "border-[#a21c78] bg-[#a21c78] text-white"
                          : "border-border bg-background text-foreground hover:border-[#a21c78]/50 hover:text-[#a21c78]",
                      )}
                    >
                      {mins}m
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="walkin-guest" className="text-xs font-semibold">
                Guest Note (optional)
              </Label>
              <Input
                id="walkin-guest"
                value={modalGuestNote}
                onChange={(e) => setModalGuestNote(e.target.value)}
                placeholder="Walk-in"
                className="bg-background"
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setWalkInOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!modalRoomId || !modalUnitId || modalAvailableUnits.length === 0}
              onClick={handleConfirmWalkIn}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90 disabled:opacity-50"
            >
              <Play className="size-3.5" />
              Mark Occupied
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
