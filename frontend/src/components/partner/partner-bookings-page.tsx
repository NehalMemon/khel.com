"use client"

import { useEffect, useMemo, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import {
  AlertTriangle,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  KeyRound,
  LoaderCircle,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  ShieldAlert,
  UserCheck,
  UserX,
  XCircle,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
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
import { ErrorAlert } from "@/components/app/error-alert"
import { ExportMenu } from "@/components/app/export-menu"
import { EmptyState, LoadingState } from "@/components/app/loading-state"
import { Notice } from "@/components/app/notice"
import { formatExportTimestamp, type ExportColumn } from "@/lib/export-data"
import { StatusBadge } from "@/components/app/status-badge"
import { useAuth } from "@/components/auth/auth-provider"
import { BranchSelector } from "@/components/partner/branch-selector"
import { QrScannerDialog } from "@/components/partner/qr-scanner-dialog"
import { VenueQrModal } from "@/components/partner/venue-qr-modal"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { processBookingLifecycleSweeps } from "@/lib/queries/tickets"
import {
  useCancelPartnerBookingMutation,
  useCheckInBookingMutation,
  useExtendBookingMutation,
  useMarkPartnerBookingCompletedMutation,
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
import { cn, formatCurrency, formatDateTime, formatSlotWindowPKT } from "@/lib/utils"
import {
  verifyOnlineBookingCheckIn,
  type PartnerBookingRow,
  type VerifiedCheckInPreview,
} from "@/lib/queries/partner"

type CheckInDialogTarget = (PartnerBookingRow | VerifiedCheckInPreview) & {
  booking_source?: string | null
}

type BookingTypeFilter = "all" | "online" | "walk_in"
type BookingStatusFilter =
  | "all"
  | "confirmed"
  | "checked_in"
  | "completed"
  | "no_show"
  | "cancelled"
  | "expired"

const TYPE_FILTER_OPTIONS: ReadonlyArray<{ id: BookingTypeFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "online", label: "Online" },
  { id: "walk_in", label: "Walk-In" },
]

const STATUS_FILTER_OPTIONS: ReadonlyArray<{ id: BookingStatusFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "confirmed", label: "Confirmed" },
  { id: "checked_in", label: "Checked-In" },
  { id: "completed", label: "Completed" },
  { id: "no_show", label: "No-Show" },
  { id: "cancelled", label: "Cancelled" },
  { id: "expired", label: "Expired" },
]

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
  const { profile, user } = useAuth()
  const {
    venues,
    activeVenue,
    isCombinedView,
    isMultiBranch,
    isLocalBranch,
    isLoading: venuesLoading,
    can,
  } = useVenuePermissions()
  const canViewBookings = can("bookings.view") || can("manage_bookings")
  const canOperateBookings = can("bookings.operate") || can("manage_bookings")
  const canCancelBookings = can("bookings.refund_cancel") || can("manage_bookings")
  const bookingVenueIds = useMemo(() => venues.map((v) => v.id), [venues])
  const bookingsQuery = usePartnerBookings(profile?.id ?? null, bookingVenueIds)
  const checkInMutation = useCheckInBookingMutation()
  const extendMutation = useExtendBookingMutation()
  const completedMutation = useMarkPartnerBookingCompletedMutation()
  const noShowMutation = useMarkPartnerBookingNoShowMutation()
  const cancelMutation = useCancelPartnerBookingMutation()
  const occupancy = useOccupancyStore()

  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const endingSoonOnly = searchParams.get("filter") === "ending-soon"

  const [search, setSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState<BookingTypeFilter>("all")
  const [statusFilter, setStatusFilter] = useState<BookingStatusFilter>("all")
  const [quickCode, setQuickCode] = useState("")
  const [quickCodeError, setQuickCodeError] = useState<AppError | null>(null)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [lookingUpCode, setLookingUpCode] = useState(false)
  const [pendingCheckInCode, setPendingCheckInCode] = useState<string | null>(null)
  const [checkInTarget, setCheckInTarget] = useState<CheckInDialogTarget | null>(null)
  const [checkInMethod, setCheckInMethod] = useState<"staff_code" | "staff_manual">("staff_manual")
  const [checkInError, setCheckInError] = useState<AppError | null>(null)
  const [qrModalOpen, setQrModalOpen] = useState(false)
  const [cancelTarget, setCancelTarget] = useState<PartnerBookingRow | null>(null)
  const [cancelError, setCancelError] = useState<AppError | null>(null)
  const [actionError, setActionError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [warningNotice, setWarningNotice] = useState<string | null>(null)
  const [pendingBookingId, setPendingBookingId] = useState<string | null>(null)
  const [showAwaitingPayment, setShowAwaitingPayment] = useState(false)

  useEffect(() => {
    if (!canViewBookings || !activeVenue || isLocalBranch(activeVenue.id)) return
    const targetVenueId = isCombinedView ? null : activeVenue.id
    let cancelled = false
    const runSweep = async () => {
      const result = await processBookingLifecycleSweeps(targetVenueId)
      if (cancelled) return
      if (result.auto_no_show > 0 || result.auto_completed > 0 || result.auto_expired > 0) {
        void bookingsQuery.refetch()
        const parts: string[] = []
        if (result.auto_expired > 0) parts.push(`${result.auto_expired} expired`)
        if (result.auto_no_show > 0) parts.push(`${result.auto_no_show} auto no-show`)
        if (result.auto_completed > 0) parts.push(`${result.auto_completed} auto completed`)
        setNotice(`Lifecycle sweep updated: ${parts.join(", ")}.`)
      }
    }
    void runSweep()
    const intervalId = window.setInterval(() => {
      void runSweep()
    }, 60_000)
    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canViewBookings, activeVenue?.id, isCombinedView])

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
    setActionError(null)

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
      try {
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
      } catch (err) {
        const normalized = normalizeError(err, {
          source: "ui",
          operation: "start_walk_in_batch",
        })
        setActionError(normalized)
        setModalError(normalized)
      }
      return
    }

    const unit = (modalBranch.resources ?? []).find((r) => r.id === modalUnitId)
    if (!unit) return
    try {
      const session = occupancy.startWalkIn(modalBranch.id, unit.id, modalDuration, label)
      setWalkInOpen(false)
      setNotice(`${unit.name} occupied until ${formatEndsAtLabel(session.endsAt)}.`)
    } catch (err) {
      const normalized = normalizeError(err, {
        source: "ui",
        operation: "start_walk_in",
      })
      setActionError(normalized)
      setModalError(normalized)
    }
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
  const isUnpaidOnlineBooking = (booking: PartnerBookingRow) =>
    booking.booking_source !== "walk_in" && booking.payment_status !== "paid"
  const awaitingPaymentBookings = bookings.filter(
    (booking) =>
      isUnpaidOnlineBooking(booking) &&
      (typeFilter === "all" || typeFilter === "online") &&
      (booking.status === "pending" || booking.status === "expired"),
  )
  const filteredBookings = bookings.filter((booking) => {
    if (isUnpaidOnlineBooking(booking)) return false
    const isWalkInSource = booking.booking_source === "walk_in"
    if (typeFilter === "online" && isWalkInSource) return false
    if (typeFilter === "walk_in" && !isWalkInSource) return false
    if (statusFilter === "confirmed" && booking.status !== "confirmed") return false
    if (statusFilter === "checked_in" && booking.status !== "checked_in" && !booking.checked_in_at)
      return false
    if (statusFilter === "completed" && booking.status !== "completed") return false
    if (statusFilter === "no_show" && booking.status !== "no_show") return false
    if (statusFilter === "expired" && booking.status !== "expired") return false
    if (
      statusFilter === "cancelled" &&
      booking.status !== "cancelled_by_venue" &&
      booking.status !== "cancelled_by_customer"
    )
      return false
    if (searchValue) {
      const venueName = venueNames.get(booking.venue_id)?.toLowerCase() ?? ""
      const customerName = (booking.customer_name ?? "").toLowerCase()
      const customerPhone = (booking.customer_phone ?? "").toLowerCase()
      if (
        !booking.booking_ref.toLowerCase().includes(searchValue) &&
        !venueName.includes(searchValue) &&
        !customerName.includes(searchValue) &&
        !customerPhone.includes(searchValue)
      ) {
        return false
      }
    }
    return true
  })

  const filteredWalkIns = displayedWalkIns.filter((item) => {
    if (typeFilter === "online") return false
    if (statusFilter !== "all" && statusFilter !== "checked_in") return false
    if (searchValue) {
      const hay = `${item.roomName} ${item.unitName} ${item.playerLabel} ${item.branchName}`.toLowerCase()
      if (!hay.includes(searchValue)) return false
    }
    return true
  })

  const nowMs = occupancy.nowMs
  const checkedInBookingsCount = bookings.filter(
    (b) => b.status === "checked_in" || (b.checked_in_at !== null && b.status === "confirmed"),
  ).length
  const checkedInNowCount = checkedInBookingsCount + activeWalkIns.length
  const arrivingSoonCount = bookings.filter((b) => {
    if (isUnpaidOnlineBooking(b) || b.needs_refund) return false
    if (b.status !== "confirmed") return false
    if (b.checked_in_at) return false
    const startMs = b.start_time ? Date.parse(b.start_time) : NaN
    if (!Number.isFinite(startMs)) return false
    return startMs >= nowMs && startMs <= nowMs + 60 * 60_000
  }).length
  const startOfTodayMs = new Date(
    new Date(nowMs).getFullYear(),
    new Date(nowMs).getMonth(),
    new Date(nowMs).getDate(),
  ).getTime()
  const autoNoShowTodayCount = bookings.filter((b) => {
    if (b.status !== "no_show") return false
    const ts = Date.parse(b.updated_at || b.start_time || b.created_at)
    return Number.isFinite(ts) && ts >= startOfTodayMs
  }).length

  async function lookupBookingByCode(rawCode: string, source: "typed" | "scanned") {
    setQuickCodeError(null)
    if (lookingUpCode) return
    const normalized = rawCode.trim().toUpperCase()
    if (normalized.length !== 6) {
      setQuickCodeError(
        normalizeError(
          source === "scanned"
            ? "Scanned QR code is not a valid 6-character check-in code."
            : "Enter a 6-character check-in code.",
          {
            source: "ui",
            operation: "quick_check_in_lookup",
            httpStatus: 400,
            log: false,
          },
        ),
      )
      return
    }
    if (!activeVenue || isCombinedView || isLocalBranch(activeVenue.id)) {
      setQuickCodeError(
        normalizeError("Select a specific branch before verifying a check-in code.", {
          source: "ui",
          operation: "quick_check_in_lookup",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    setLookingUpCode(true)
    try {
      const result = await verifyOnlineBookingCheckIn({
        venueId: activeVenue.id,
        code: normalized,
        confirm: false,
      })
      if (!result.ok) {
        setQuickCodeError(
          normalizeError(result.error, {
            source: "supabase_db",
            operation: "verify_online_booking_check_in",
            httpStatus: result.status,
            log: false,
          }),
        )
        return
      }
      setCheckInError(null)
      setCheckInMethod("staff_code")
      setPendingCheckInCode(normalized)
      setCheckInTarget({ ...result.booking, booking_source: "online" })
    } catch (err) {
      setQuickCodeError(
        normalizeError(err, {
          source: "supabase_db",
          operation: "verify_online_booking_check_in",
        }),
      )
    } finally {
      setLookingUpCode(false)
    }
  }

  function handleQuickCodeLookup() {
    void lookupBookingByCode(quickCode, "typed")
  }

  function handleScannedCode(rawValue: string) {
    setScannerOpen(false)
    const normalized = rawValue.trim().toUpperCase()
    setQuickCode(normalized.slice(0, 6))
    void lookupBookingByCode(rawValue, "scanned")
  }

  async function handleConfirmCheckIn() {
    if (!checkInTarget || pendingBookingId) return
    setCheckInError(null)
    setActionError(null)
    setPendingBookingId(checkInTarget.id)
    try {
      if (checkInMethod === "staff_code") {
        if (!pendingCheckInCode) {
          setCheckInError(
            normalizeError("Enter or scan the customer's check-in code again.", {
              source: "ui",
              operation: "check_in_booking",
              httpStatus: 400,
              log: false,
            }),
          )
          return
        }
        const result = await verifyOnlineBookingCheckIn({
          venueId: checkInTarget.venue_id,
          code: pendingCheckInCode,
          confirm: true,
        })
        if (!result.ok) {
          setCheckInError(
            normalizeError(result.error, {
              source: "supabase_db",
              operation: "verify_online_booking_check_in",
              httpStatus: result.status,
              log: false,
            }),
          )
          return
        }
        void bookingsQuery.refetch()
      } else {
        await checkInMutation.mutateAsync({
          bookingId: checkInTarget.id,
          checkedInBy: user?.id ?? null,
          method: "staff_manual",
        })
      }
      const ref = checkInTarget.booking_ref
      setCheckInTarget(null)
      setPendingCheckInCode(null)
      setQuickCode("")
      setNotice(`Checked in booking ${ref}.`)
    } catch (err) {
      setCheckInError(
        normalizeError(err, { source: "supabase_db", operation: "check_in_booking" }),
      )
    } finally {
      setPendingBookingId(null)
    }
  }

  async function handleExtendBooking(booking: PartnerBookingRow, extraMinutes: number) {
    if (pendingBookingId || !booking.end_time) return
    setActionError(null)
    setNotice(null)
    setPendingBookingId(booking.id)
    try {
      const updated = await extendMutation.mutateAsync({
        bookingId: booking.id,
        currentEndTime: booking.end_time,
        extraMinutes,
      })
      setNotice(
        `Extended booking ${booking.booking_ref} by ${extraMinutes}m until ${formatEndsAtLabel(updated.end_time ?? booking.end_time)}.`,
      )
    } catch (err) {
      setActionError(
        normalizeError(err, { source: "supabase_db", operation: "extend_booking" }),
      )
    } finally {
      setPendingBookingId(null)
    }
  }

  async function handleConfirmCancelBooking() {
    if (!cancelTarget || pendingBookingId) return
    setCancelError(null)
    setActionError(null)
    setPendingBookingId(cancelTarget.id)
    try {
      await cancelMutation.mutateAsync(cancelTarget.id)
      const ref = cancelTarget.booking_ref
      setCancelTarget(null)
      setNotice(`Cancelled booking ${ref}.`)
    } catch (err) {
      setCancelError(
        normalizeError(err, { source: "supabase_db", operation: "cancel_booking" }),
      )
    } finally {
      setPendingBookingId(null)
    }
  }

  async function runBookingAction(
    action: "complete" | "no_show" | "cancel",
    bookingId: string,
    bookingRef: string,
  ) {
    if (pendingBookingId) return
    setActionError(null)
    setNotice(null)
    setPendingBookingId(bookingId)
    try {
      if (action === "complete") {
        await completedMutation.mutateAsync(bookingId)
        setNotice(`Marked booking ${bookingRef} as completed.`)
      } else if (action === "no_show") {
        await noShowMutation.mutateAsync(bookingId)
        setNotice(`Marked booking ${bookingRef} as no-show.`)
      } else {
        await cancelMutation.mutateAsync(bookingId)
        setNotice(`Cancelled booking ${bookingRef}.`)
      }
    } catch (error) {
      const operation =
        action === "complete"
          ? "mark_booking_completed"
          : action === "no_show"
            ? "mark_booking_no_show"
            : "cancel_booking_by_venue"
      setActionError(
        normalizeError(error, {
          source: "supabase_db",
          operation,
        }),
      )
    } finally {
      setPendingBookingId(null)
    }
  }

  const resourceNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const venue of venues) {
      const list = venue.resources ?? []
      const byId = new Map(list.map((r) => [r.id, r]))
      for (const r of list) {
        const parent = r.parent_id ? byId.get(r.parent_id) : null
        map.set(r.id, parent ? `${parent.name} · ${r.name}` : r.name)
      }
    }
    return map
  }, [venues])

  interface BookingExportRow {
    branch: string
    type: "Online" | "Walk-in"
    roomUnit: string
    customer: string
    status: string
    startTime: string
    endTime: string
    amount: number | string
  }

  const exportRows: BookingExportRow[] = [
    ...filteredWalkIns.map((item): BookingExportRow => ({
      branch: item.branchName,
      type: "Walk-in",
      roomUnit: `${item.roomName} · ${item.unitName}`,
      customer: item.playerLabel,
      status: item.inGrace ? "In Grace" : item.endingSoon ? "Ending Soon" : "Active",
      startTime: formatExportTimestamp(item.startedAt),
      endTime: formatExportTimestamp(item.endsAt),
      amount: "",
    })),
    ...filteredBookings.map((b): BookingExportRow => ({
      branch: venueNames.get(b.venue_id) ?? "Venue",
      type: b.booking_source === "walk_in" ? "Walk-in" : "Online",
      roomUnit: (b.resource_id && resourceNameById.get(b.resource_id)) || b.resource_id || "",
      customer: b.customer_name || b.customer_phone || b.booking_ref || b.id,
      status: b.status,
      startTime: formatExportTimestamp(b.start_time),
      endTime: formatExportTimestamp(b.end_time),
      amount: Number(b.total_charged ?? 0),
    })),
  ]

  const bookingExportColumns = useMemo<ExportColumn<BookingExportRow>[]>(
    () => [
      { header: "Branch", value: (r) => r.branch },
      { header: "Type", value: (r) => r.type },
      { header: "Room / Unit", value: (r) => r.roomUnit },
      { header: "Customer / Contact", value: (r) => r.customer, asText: true },
      { header: "Status", value: (r) => r.status },
      { header: "Start Time", value: (r) => r.startTime, asText: true },
      { header: "End Time", value: (r) => r.endTime, asText: true },
      { header: "Amount (PKR)", value: (r) => r.amount },
    ],
    [],
  )

  if (venuesLoading || bookingsQuery.isPending) {
    return <LoadingState label="Loading partner bookings" />
  }
  if (!canViewBookings) {
    return (
      <Card className="border-border bg-card text-foreground">
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <ShieldAlert className="size-5 text-destructive" />
          You do not have permission to view bookings for this branch.
        </CardContent>
      </Card>
    )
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
          {activeVenue && !isLocalBranch(activeVenue.id) && !isCombinedView ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setQrModalOpen(true)}
              className="border-[#a21c78]/35 bg-card text-[#a21c78] hover:border-[#a21c78] hover:bg-[#a21c78]/10 dark:text-[#F0ABDC]"
            >
              <QrCode className="size-4" />
              Venue QR
            </Button>
          ) : null}
          <ExportMenu
            filename={
              isCombinedView
                ? "all-branches-bookings"
                : `${activeVenue?.name ?? "venue"}-bookings`
            }
            sheetName="Bookings & Walk-Ins"
            columns={bookingExportColumns}
            rows={exportRows}
            onExported={(format, count) =>
              setNotice(`Exported ${count} row(s) as ${format.toUpperCase()}.`)
            }
            onError={(err) => setActionError(err)}
          />
          {canOperateBookings ? (
            <Button
              type="button"
              size="sm"
              onClick={openWalkInModal}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              <Plus className="size-4" />
              Walk-In
            </Button>
          ) : null}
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
          className="border-[#a21c78]/35 bg-[#a21c78]/[0.07] text-[#7e155d] dark:border-[#a21c78]/50 dark:bg-[#a21c78]/15 dark:text-[#f5c2e7]"
        >
          {notice}
        </Notice>
      ) : null}

      {/* Top KPI Cards */}
      <div
        className={cn(
          "grid gap-3",
          endingSoonCount > 0 || graceCount > 0 || endingSoonOnly
            ? "grid-cols-2 lg:grid-cols-4"
            : "grid-cols-1 sm:grid-cols-3",
        )}
      >
        <Card className="border-border bg-card text-foreground">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium text-muted-foreground">Checked-In Now</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-[#a21c78] dark:text-[#F0ABDC]">
              {checkedInNowCount}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
              {checkedInBookingsCount} online · {activeWalkIns.length} walk-in
            </p>
          </CardContent>
        </Card>
        <Card className="border-border bg-card text-foreground">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium text-muted-foreground">Arriving Soon (60m)</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
              {arrivingSoonCount}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Upcoming confirmed</p>
          </CardContent>
        </Card>
        <Card className="border-border bg-card text-foreground">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium text-muted-foreground">Auto No-Show (Today)</p>
            <p
              className={cn(
                "mt-1 text-2xl font-bold tabular-nums",
                autoNoShowTodayCount > 0 ? "text-amber-600 dark:text-amber-400" : "text-foreground",
              )}
            >
              {autoNoShowTodayCount}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Past +15m check-in window</p>
          </CardContent>
        </Card>
        {endingSoonCount > 0 || graceCount > 0 || endingSoonOnly ? (
          <Card
            role="button"
            tabIndex={0}
            aria-pressed={endingSoonOnly}
            onClick={() => setEndingSoonFilter(!endingSoonOnly)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                setEndingSoonFilter(!endingSoonOnly)
              }
            }}
            className={cn(
              "cursor-pointer border-border bg-card text-foreground transition-colors hover:border-[#a21c78]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/40",
              endingSoonOnly ? "border-[#a21c78] ring-1 ring-[#a21c78]/30" : "",
            )}
          >
            <CardContent className="p-4">
              <p className="text-[11px] font-medium text-muted-foreground">
                {endingSoonCount > 0 && graceCount > 0
                  ? "Ending Soon / Grace"
                  : graceCount > 0
                    ? "Grace / Overdue"
                    : endingSoonCount > 0
                      ? "Ending Soon"
                      : "Ending Soon Filter"}
              </p>
              <p
                className={cn(
                  "mt-1 text-2xl font-bold tabular-nums",
                  graceCount > 0
                    ? "text-destructive"
                    : endingSoonCount > 0
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-foreground",
                )}
              >
                {endingSoonCount + graceCount}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                {[
                  endingSoonCount > 0 ? `${endingSoonCount} ending` : null,
                  graceCount > 0 ? `${graceCount} in grace` : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Filter active · click to clear"}
              </p>
            </CardContent>
          </Card>
        ) : null}
      </div>

      {/* Quick Check-In Action Bar */}
      {canOperateBookings ? (
        <Card className="border-[#a21c78]/25 bg-[#a21c78]/[0.04] text-foreground">
          <CardContent className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#a21c78] text-white">
                <KeyRound className="size-4" />
              </span>
              <div>
                <p className="text-xs font-semibold text-foreground">Quick Check-In</p>
                <p className="text-[11px] text-muted-foreground">
                  Enter a 6-character booking code to verify and check in a guest immediately.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Input
                value={quickCode}
                maxLength={6}
                onChange={(e) => {
                  setQuickCode(e.target.value.toUpperCase())
                  setQuickCodeError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleQuickCodeLookup()
                }}
                placeholder="e.g. A7K9M2"
                className="h-9 w-36 bg-card font-mono text-xs uppercase tracking-widest focus-visible:ring-[#a21c78]/40"
              />
              <Button
                type="button"
                size="sm"
                disabled={lookingUpCode}
                onClick={handleQuickCodeLookup}
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                {lookingUpCode ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <UserCheck className="size-3.5" />
                )}
                Verify
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setQuickCodeError(null)
                  setScannerOpen(true)
                }}
                className="border-[#a21c78]/35 bg-card text-[#a21c78] hover:border-[#a21c78] hover:bg-[#a21c78]/10 dark:text-[#F0ABDC]"
              >
                <QrCode className="size-3.5" />
                Scan QR
              </Button>
            </div>
          </CardContent>
          {quickCodeError ? (
            <div className="px-3.5 pb-3.5">
              <ErrorAlert
                error={quickCodeError}
                operation={quickCodeError.operation}
                onDismiss={() => setQuickCodeError(null)}
              />
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Unified Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
            {TYPE_FILTER_OPTIONS.map((opt) => {
              const active = typeFilter === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTypeFilter(opt.id)}
                  className={cn(
                    "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    active
                      ? "bg-[#a21c78] text-white"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const active = statusFilter === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(opt.id)}
                  className={cn(
                    "cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    active
                      ? "border-[#a21c78] bg-[#a21c78] text-white"
                      : "border-border bg-background text-muted-foreground hover:border-[#a21c78]/40 hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, phone, or booking ref"
            className="h-9 border-border bg-background pl-9 text-xs"
          />
        </div>
      </div>

      {/* Unified Front-Desk Card Grid */}
      {filteredWalkIns.length === 0 && filteredBookings.length === 0 ? (
        <Card className="border-border bg-card text-foreground">
          <CardContent className="py-10">
            <EmptyState
              title="No bookings or walk-ins match"
              description={
                bookings.length === 0 && activeWalkIns.length === 0
                  ? "Reservations and live walk-ins will appear here."
                  : "Adjust your type, status, or search filter."
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {filteredWalkIns.map((item) => (
            <Card
              key={item.key}
              className={cn(
                "flex flex-col justify-between gap-3 border-border bg-card p-4 text-xs text-foreground",
                item.remaining.isOverdue
                  ? "border-destructive/50 bg-destructive/[0.06]"
                  : item.endingSoon
                    ? "border-amber-500/50 bg-amber-500/[0.06]"
                    : "",
              )}
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge className="bg-[#a21c78]/12 text-[10px] font-semibold text-[#a21c78] hover:bg-[#a21c78]/12 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]">
                      Walk-In
                    </Badge>
                    <Badge
                      className={cn(
                        "text-[10px] font-semibold tabular-nums text-white",
                        item.remaining.isOverdue
                          ? "bg-destructive hover:bg-destructive"
                          : item.endingSoon
                            ? "bg-amber-600 hover:bg-amber-600"
                            : "bg-emerald-600 hover:bg-emerald-600",
                      )}
                    >
                      {item.remaining.badgeLabel}
                    </Badge>
                  </div>
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {isCombinedView ? item.branchName : ""}
                  </span>
                </div>

                <div>
                  <p className="truncate text-sm font-bold text-foreground">
                    {item.roomName} · {item.unitName}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">{item.playerLabel}</p>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] tabular-nums text-muted-foreground">
                  <Clock className="size-3.5 shrink-0 text-[#a21c78]" />
                  <span>
                    {formatEndsAtLabel(item.startedAt)} – {formatEndsAtLabel(item.endsAt)}
                  </span>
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
                        : "border-border bg-background text-muted-foreground",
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
              </div>

              {canOperateBookings ? (
                <div className="space-y-2 border-t border-border/70 pt-3">
                  <div className="flex items-center gap-1.5">
                    {EXTENSION_DURATIONS.map((mins) => (
                      <Button
                        key={mins}
                        type="button"
                        size="xs"
                        variant="outline"
                        className="flex-1 border-border bg-background tabular-nums hover:border-[#a21c78] hover:text-[#a21c78]"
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
                              setWarningNotice(
                                overlap
                                  ? `${item.unitName} now overlaps an upcoming booking starting at ${formatEndsAtLabel(overlap.startTime)}.`
                                  : null,
                              )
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
                  <Button
                    type="button"
                    size="xs"
                    className="w-full bg-foreground text-background hover:bg-foreground/90"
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
              ) : null}
            </Card>
          ))}

          {filteredBookings.map((booking) => {
            const isWalkInSource = booking.booking_source === "walk_in"
            const isCheckedIn = booking.status === "checked_in" || Boolean(booking.checked_in_at)
            const isRefundRequired = Boolean(booking.needs_refund)
            const canMutateBooking = !isUnpaidOnlineBooking(booking) && !isRefundRequired
            const startMs = booking.start_time ? Date.parse(booking.start_time) : NaN
            const pastCheckInWindow =
              !Number.isFinite(startMs) || nowMs > startMs + 15 * 60_000
            const canCheckIn =
              isWalkInSource &&
              canOperateBookings &&
              canMutateBooking &&
              booking.status === "confirmed" &&
              !booking.checked_in_at
            const canComplete =
              canOperateBookings &&
              canMutateBooking &&
              (isWalkInSource
                ? booking.status === "confirmed" || booking.status === "checked_in"
                : booking.status === "checked_in")
            const canExtend =
              canOperateBookings &&
              canMutateBooking &&
              Boolean(booking.end_time) &&
              (booking.status === "confirmed" || booking.status === "checked_in")
            const canNoShow =
              canOperateBookings &&
              canMutateBooking &&
              booking.status === "confirmed" &&
              !booking.checked_in_at &&
              (isWalkInSource || pastCheckInWindow)
            const canCancel =
              canCancelBookings &&
              !isRefundRequired &&
              (booking.status === "confirmed" || booking.status === "checked_in")
            const resourceLabel =
              (booking.resource_id && resourceNameById.get(booking.resource_id)) || "Venue Resource"
            const isBusy = pendingBookingId === booking.id

            return (
              <Card
                key={booking.id}
                className="flex flex-col justify-between gap-3 border-border bg-card p-4 text-xs text-foreground"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className="border-border bg-background text-[10px] font-semibold"
                      >
                        {booking.booking_source === "walk_in" ? "Walk-In" : "Online"}
                      </Badge>
                      <StatusBadge status={isCheckedIn && booking.status === "confirmed" ? "checked_in" : booking.status} />
                      <StatusBadge status={booking.payment_status} />
                      {isRefundRequired ? (
                        <Badge
                          variant="outline"
                          className="border-amber-500/40 bg-amber-500/10 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                        >
                          Refund required
                        </Badge>
                      ) : null}
                      {booking.check_in_method ? (
                        <Badge
                          variant="outline"
                          className="border-[#a21c78]/30 bg-[#a21c78]/[0.06] text-[10px] font-semibold text-[#a21c78] dark:text-[#F0ABDC]"
                        >
                          {booking.check_in_method === "qr_self" ? "QR Self" : "Staff Override"}
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div>
                    <p className="truncate text-sm font-bold text-foreground">{resourceLabel}</p>
                    <p className="truncate text-[11px] font-medium text-foreground/85">
                      {booking.customer_name || booking.booking_ref}
                      {booking.customer_name ? ` · ${booking.booking_ref}` : ""}
                      {booking.customer_phone ? ` · ${booking.customer_phone}` : ""}
                    </p>
                    {isCombinedView ? (
                      <p className="truncate text-[11px] text-muted-foreground">
                        {venueNames.get(booking.venue_id) ?? "Venue"}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 tabular-nums text-muted-foreground">
                      <Clock className="size-3.5 shrink-0 text-[#a21c78]" />
                      {booking.start_time
                        ? formatSlotWindowPKT(booking.start_time, booking.end_time)
                        : formatDateTime(booking.created_at)}
                    </span>
                    <span className="text-sm font-bold tabular-nums text-foreground">
                      {formatCurrency(booking.total_charged)}
                    </span>
                  </div>
                </div>

                {canCheckIn || canExtend || canComplete || canNoShow || canCancel ? (
                  <div className="space-y-2 border-t border-border/70 pt-3">
                    {canExtend ? (
                      <div className="flex items-center gap-1.5">
                        {EXTENSION_DURATIONS.map((mins) => (
                          <Button
                            key={mins}
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={isBusy || pendingBookingId !== null}
                            onClick={() => void handleExtendBooking(booking, mins)}
                            className="flex-1 border-border bg-background tabular-nums hover:border-[#a21c78] hover:text-[#a21c78]"
                          >
                            <Plus className="size-3" />
                            {mins}m
                          </Button>
                        ))}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-1.5">
                      {canCheckIn ? (
                        <Button
                          type="button"
                          size="xs"
                          disabled={pendingBookingId !== null}
                          onClick={() => {
                            setCheckInError(null)
                            setCheckInMethod("staff_manual")
                            setCheckInTarget(booking)
                          }}
                          className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                        >
                          <UserCheck className="size-3.5" />
                          Check In
                        </Button>
                      ) : null}
                      {canComplete ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={pendingBookingId !== null}
                          onClick={() =>
                            void runBookingAction("complete", booking.id, booking.booking_ref)
                          }
                          className="border-[#a21c78]/35 bg-background text-[#a21c78] hover:border-[#a21c78] hover:bg-[#a21c78]/10 dark:text-[#F0ABDC]"
                        >
                          <CheckCircle2 className="size-3.5" />
                          Complete
                        </Button>
                      ) : null}
                      {canNoShow ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={pendingBookingId !== null}
                          onClick={() =>
                            void runBookingAction("no_show", booking.id, booking.booking_ref)
                          }
                          className="border-border bg-background"
                        >
                          <UserX className="size-3.5" />
                          No-Show
                        </Button>
                      ) : null}
                      {canCancel ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={pendingBookingId !== null}
                          onClick={() => {
                            setCancelError(null)
                            setCancelTarget(booking)
                          }}
                          className="border-destructive/35 bg-background text-destructive hover:border-destructive hover:bg-destructive/10"
                        >
                          <XCircle className="size-3.5" />
                          Cancel
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </Card>
            )
          })}
        </div>
      )}

      {/* Quiet separate section for unpaid online checkouts (no check-in / action buttons) */}
      {awaitingPaymentBookings.length > 0 ? (
        <div className="rounded-xl border border-border bg-card/60">
          <button
            type="button"
            aria-expanded={showAwaitingPayment}
            onClick={() => setShowAwaitingPayment((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            <span>
              Awaiting payment / unpaid online attempts ({awaitingPaymentBookings.length})
            </span>
            <span className="text-[11px] font-medium text-[#a21c78]">
              {showAwaitingPayment ? "Hide" : "Show"}
            </span>
          </button>
          {showAwaitingPayment ? (
            <div className="grid grid-cols-1 gap-3 border-t border-border p-3.5 lg:grid-cols-2 xl:grid-cols-3">
              {awaitingPaymentBookings.map((booking) => {
                const resourceLabel =
                  (booking.resource_id && resourceNameById.get(booking.resource_id)) ||
                  "Venue Resource"
                const label =
                  booking.payment_status === "failed"
                    ? "Payment failed"
                    : booking.status === "expired"
                      ? "Expired"
                      : "Awaiting payment"
                return (
                  <Card
                    key={booking.id}
                    className="border-border/80 bg-background/70 p-3.5 text-xs text-muted-foreground"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge
                        variant="outline"
                        className="border-amber-500/35 bg-amber-500/10 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                      >
                        {label}
                      </Badge>
                      <span className="font-mono text-[10px]">{booking.booking_ref}</span>
                    </div>
                    <p className="mt-2 truncate text-sm font-semibold text-foreground">
                      {resourceLabel}
                    </p>
                    {booking.customer_name ? (
                      <p className="truncate text-[11px] text-foreground/80">
                        {booking.customer_name}
                        {booking.customer_phone ? ` · ${booking.customer_phone}` : ""}
                      </p>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="tabular-nums">
                        {booking.start_time
                          ? formatSlotWindowPKT(booking.start_time, booking.end_time)
                          : formatDateTime(booking.created_at)}
                      </span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {formatCurrency(booking.total_charged)}
                      </span>
                    </div>
                  </Card>
                )
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Check-In Confirmation Modal */}
      <Dialog
        open={checkInTarget !== null}
        onOpenChange={(open) => {
          if (!open && pendingBookingId === null) {
            setCheckInTarget(null)
            setPendingCheckInCode(null)
            setCheckInError(null)
          }
        }}
      >
        <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCheck className="size-4 text-[#a21c78]" />
              Confirm Guest Check-In
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Verify booking details before checking the guest in.
            </DialogDescription>
          </DialogHeader>
          {checkInTarget ? (
            <div className="space-y-2 rounded-xl border border-border bg-background p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-foreground">
                  {checkInTarget.booking_ref}
                </span>
              </div>
              <p className="font-medium text-foreground">
                {(checkInTarget.resource_id && resourceNameById.get(checkInTarget.resource_id)) ||
                  "Venue Resource"}
              </p>
              <p className="text-muted-foreground">
                {checkInTarget.customer_name || "Guest"}
                {checkInTarget.customer_phone ? ` · ${checkInTarget.customer_phone}` : ""}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                <span className="tabular-nums text-muted-foreground">
                  {checkInTarget.start_time
                    ? formatSlotWindowPKT(checkInTarget.start_time, checkInTarget.end_time)
                    : "created_at" in checkInTarget
                      ? formatDateTime(checkInTarget.created_at)
                      : "Scheduled slot"}
                </span>
                <span className="font-bold tabular-nums text-foreground">
                  {formatCurrency(checkInTarget.total_charged)}
                </span>
              </div>
            </div>
          ) : null}
          {checkInError ? (
            <ErrorAlert
              error={checkInError}
              operation={checkInError.operation}
              onDismiss={() => setCheckInError(null)}
            />
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pendingBookingId !== null}
              onClick={() => {
                setCheckInTarget(null)
                setPendingCheckInCode(null)
                setCheckInError(null)
              }}
            >
              Close
            </Button>
            <Button
              type="button"
              disabled={
                pendingBookingId !== null ||
                !checkInTarget ||
                Boolean(checkInTarget.checked_in_at) ||
                checkInTarget.status === "checked_in"
              }
              onClick={() => void handleConfirmCheckIn()}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              {pendingBookingId ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <UserCheck className="size-3.5" />
              )}
              Confirm Check In
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Ticket QR Camera Scanner Modal */}
      <QrScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onScan={handleScannedCode}
      />

      {/* Venue Static Check-In QR Poster Modal */}
      <VenueQrModal
        open={qrModalOpen}
        onOpenChange={setQrModalOpen}
        venueId={activeVenue && !isLocalBranch(activeVenue.id) ? activeVenue.id : null}
        venueName={activeVenue?.name ?? "Venue"}
        venueAddress={activeVenue?.address}
        canRegenerate={
          can("edit_venue_profile") || can("manage_team") || canOperateBookings
        }
        onNotice={(msg) => setNotice(msg)}
      />

      {/* Cancel Booking Confirmation Modal */}
      <Dialog
        open={cancelTarget !== null}
        onOpenChange={(open) => {
          if (!open && pendingBookingId === null) {
            setCancelTarget(null)
            setCancelError(null)
          }
        }}
      >
        <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel booking {cancelTarget?.booking_ref}?</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              This marks the reservation as cancelled by the venue and frees up front-desk status.
            </DialogDescription>
          </DialogHeader>
          {cancelError ? (
            <ErrorAlert
              error={cancelError}
              operation={cancelError.operation}
              onDismiss={() => setCancelError(null)}
            />
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pendingBookingId !== null}
              onClick={() => {
                setCancelTarget(null)
                setCancelError(null)
              }}
            >
              Keep Booking
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pendingBookingId !== null}
              onClick={() => void handleConfirmCancelBooking()}
            >
              {pendingBookingId ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <XCircle className="size-3.5" />
              )}
              Cancel Booking
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
