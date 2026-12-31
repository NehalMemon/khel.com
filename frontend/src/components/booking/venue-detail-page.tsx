"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Boxes,
  CalendarDays,
  Check,
  Clock3,
  Layers,
  LockKeyhole,
  MapPin,
  Minus,
  PackagePlus,
  Plus,
  Sparkles,
  Star,
  Users,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Notice } from "@/components/app/notice"
import { EmptyState, LoadingState } from "@/components/app/loading-state"
import { FreemiumLimitSheet } from "@/components/booking/freemium-limit-sheet"
import {
  ResourceLayoutEditor,
  parseLayoutPosition,
} from "@/components/partner/resource-layout-editor"
import { HoldCountdown } from "@/components/booking/hold-countdown"
import { SafepayCheckoutButton } from "@/components/booking/safepay-checkout-button"
import { VenueReviewsSection } from "@/components/booking/venue-reviews-section"
import { useAuth } from "@/components/auth/auth-provider"
import {
  useHoldResourceTimeMutation,
  usePublicVenueExtras,
  useVenue,
} from "@/hooks/use-customer-data"
import { useHoldExpiryMinutes } from "@/lib/app-config"
import { isSupabaseConfigured } from "@/lib/supabase-browser"
import { WEEKDAYS, type ResourceRow, type WeeklyOperatingHours } from "@/lib/database.types"
import type { PublicVenueExtra } from "@/lib/queries/customer"
import {
  FREEMIUM_LIMIT_REACHED,
  formatCurrency,
  formatDate,
  formatTime,
  getDateInputValue,
  isPendingPhone,
  isSlotInFuture,
} from "@/lib/utils"

const DEFAULT_ADVANCE_DAYS = 14

function shiftDate(value: string, days: number): string {
  const parsed = new Date(`${value}T00:00:00`)
  parsed.setDate(parsed.getDate() + days)
  return getDateInputValue(parsed)
}

function getAmenities(amenities: unknown): string[] {
  if (!amenities || typeof amenities !== "object" || Array.isArray(amenities)) return []
  return Object.entries(amenities as Record<string, unknown>)
    .filter(([, value]) => value === true || value === "true" || value === 1)
    .map(([key]) => key.replaceAll("_", " "))
}

function computeZoneBundleRate(
  zone: ResourceRow,
  children: ResourceRow[],
): { baseSum: number; finalRate: number; operationalCount: number; valid: boolean } {
  const operationalChildren = children.filter(
    (c) => c.is_active !== false && c.operational_status !== "maintenance",
  )
  const baseSum = operationalChildren.reduce((sum, c) => sum + Number(c.hourly_rate || 0), 0)
  if (operationalChildren.length === 0) {
    return { baseSum: 0, finalRate: 0, operationalCount: 0, valid: false }
  }
  const discountVal = Number(zone.bundle_discount_value || 0)
  let finalRate = baseSum
  if (zone.bundle_discount_type === "percentage") {
    finalRate = Math.round(baseSum * (1 - discountVal / 100) * 100) / 100
  } else if (zone.bundle_discount_type === "fixed") {
    finalRate = Math.round((baseSum - discountVal) * 100) / 100
  }
  return {
    baseSum,
    finalRate: Math.max(0, finalRate),
    operationalCount: operationalChildren.length,
    valid: finalRate > 0,
  }
}

function getTimeWindowsForDate(
  operatingHours: unknown,
  dateStr: string,
): Array<{ startTime: string; endTime: string }> {
  const parsed = new Date(`${dateStr}T00:00:00`)
  const jsDay = parsed.getDay()
  const weekday = WEEKDAYS[(jsDay + 6) % 7]

  let openHour = 9
  let closeHour = 23

  if (operatingHours && typeof operatingHours === "object" && !Array.isArray(operatingHours)) {
    const schedule = (operatingHours as WeeklyOperatingHours)[weekday]
    if (!schedule) return []
    const [oh] = (schedule.open ?? "09:00").split(":").map(Number)
    const [ch] = (schedule.close ?? "23:00").split(":").map(Number)
    if (Number.isFinite(oh)) openHour = oh
    if (Number.isFinite(ch) && ch > openHour) closeHour = ch
  }

  const windows: Array<{ startTime: string; endTime: string }> = []
  for (let h = openHour; h < closeHour; h++) {
    const startTime = `${String(h).padStart(2, "0")}:00`
    const endTime = `${String(h + 1).padStart(2, "0")}:00`
    if (isSlotInFuture(dateStr, startTime)) {
      windows.push({ startTime, endTime })
    }
  }
  return windows
}

type BookingSelectionState = {
  resource: ResourceRow
  label: string
  hourlyRate: number
  startTime: string
  endTime: string
  isBundle: boolean
}

export function VenueDetailPage({ slug }: { slug: string }) {
  const venueQuery = useVenue(slug)
  const { profile, isAuthenticated, isLoading: authLoading } = useAuth()
  const router = useRouter()
  const queryClient = useQueryClient()

  const today = useMemo(() => getDateInputValue(), [])
  const [date, setDate] = useState(today)
  const [selectedCategory, setSelectedCategory] = useState<string>("all")
  const [selection, setSelection] = useState<BookingSelectionState | null>(null)
  const [extraQuantities, setExtraQuantities] = useState<Record<string, number>>({})
  const [holdLogId, setHoldLogId] = useState<string | null>(null)
  const [heldUntil, setHeldUntil] = useState<string | null>(null)
  const [holdExpired, setHoldExpired] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [paywallOpen, setPaywallOpen] = useState(false)

  const venue = venueQuery.data ?? null
  const extrasQuery = usePublicVenueExtras(venue?.id ?? null)
  const holdExpiryMinutes = useHoldExpiryMinutes()
  const holdMutation = useHoldResourceTimeMutation()

  const resources = useMemo(
    () => (venue?.resources ?? []).filter((r) => r.is_active !== false),
    [venue],
  )
  const hasSavedLayout = useMemo(
    () => resources.some((r) => parseLayoutPosition(r.layout_position) !== null),
    [resources],
  )
  const [showFloorMap, setShowFloorMap] = useState(false)

  const { zones, standaloneUnits, childrenByZone, categories } = useMemo(() => {
    const z: ResourceRow[] = []
    const standalone: ResourceRow[] = []
    const byZone = new Map<string, ResourceRow[]>()
    const cats = new Set<string>()

    for (const r of resources) {
      if (r.is_zone) {
        z.push(r)
      } else {
        if (r.category?.trim()) cats.add(r.category.trim())
        if (r.parent_id) {
          const list = byZone.get(r.parent_id) ?? []
          list.push(r)
          byZone.set(r.parent_id, list)
        } else {
          standalone.push(r)
        }
      }
    }

    const byOrder = (a: ResourceRow, b: ResourceRow) =>
      a.sort_order !== b.sort_order ? a.sort_order - b.sort_order : a.name.localeCompare(b.name)
    z.sort(byOrder)
    standalone.sort(byOrder)
    for (const list of byZone.values()) list.sort(byOrder)

    return {
      zones: z,
      standaloneUnits: standalone,
      childrenByZone: byZone,
      categories: Array.from(cats).sort((a, b) => a.localeCompare(b)),
    }
  }, [resources])

  const filteredZones = useMemo(() => {
    if (selectedCategory === "all") return zones
    return zones.filter((zone) => {
      const children = childrenByZone.get(zone.id) ?? []
      return children.some((c) => c.category?.trim() === selectedCategory)
    })
  }, [zones, childrenByZone, selectedCategory])

  const filteredStandaloneUnits = useMemo(() => {
    if (selectedCategory === "all") return standaloneUnits
    return standaloneUnits.filter((u) => u.category?.trim() === selectedCategory)
  }, [standaloneUnits, selectedCategory])

  const timeWindows = useMemo(
    () => getTimeWindowsForDate(venue?.operating_hours, date),
    [venue?.operating_hours, date],
  )

  const applicableExtras = useMemo<PublicVenueExtra[]>(() => {
    if (!selection) return []
    const allExtras = extrasQuery.data ?? []
    const selectedId = selection.resource.id
    const parentId = selection.resource.parent_id
    return allExtras.filter((extra) => {
      if (!extra.is_active) return false
      if (extra.scope === "venue_wide") return true
      if (extra.resource_ids.includes(selectedId)) return true
      if (parentId && extra.resource_ids.includes(parentId)) return true
      return false
    })
  }, [extrasQuery.data, selection])

  const durationHours = useMemo(() => {
    if (!selection) return 1
    const [sh, sm] = selection.startTime.split(":").map(Number)
    const [eh, em] = selection.endTime.split(":").map(Number)
    const diff = eh * 60 + (em || 0) - (sh * 60 + (sm || 0))
    return diff > 0 ? diff / 60 : 1
  }, [selection])

  const basePrice = selection ? Math.round(selection.hourlyRate * durationHours * 100) / 100 : 0
  const extrasSubtotal = useMemo(() => {
    return applicableExtras.reduce((sum, extra) => {
      const qty = extraQuantities[extra.id] ?? 0
      if (qty <= 0) return sum
      const multiplier = extra.billing_type === "per_hour" ? durationHours : 1
      return sum + Math.round(Number(extra.price) * qty * multiplier * 100) / 100
    }, 0)
  }, [applicableExtras, extraQuantities, durationHours])

  const totalAmount = basePrice + extrasSubtotal
  const selectedExtrasPayload = useMemo(
    () =>
      applicableExtras
        .map((extra) => ({
          extra_id: extra.id,
          quantity: extraQuantities[extra.id] ?? 0,
        }))
        .filter((item) => item.quantity > 0),
    [applicableExtras, extraQuantities],
  )

  function resetHold() {
    setHoldLogId(null)
    setHeldUntil(null)
    setHoldExpired(false)
    setError(null)
  }

  function openBookingDrawer(next: BookingSelectionState) {
    resetHold()
    setExtraQuantities({})
    setSelection(next)
  }

  function updateExtraQty(extraId: string, delta: number) {
    setExtraQuantities((prev) => {
      const current = prev[extraId] ?? 0
      const next = Math.max(0, Math.min(20, current + delta))
      return { ...prev, [extraId]: next }
    })
  }

  async function handleHold() {
    setError(null)
    if (!selection) return
    if (!isAuthenticated || !profile) {
      router.push(`/auth/sign-in?next=${encodeURIComponent(`/venues/${slug}`)}`)
      return
    }
    if (isPendingPhone(profile.phone)) {
      setError("Add a real mobile number to your profile before booking.")
      return
    }

    const startIso = new Date(`${date}T${selection.startTime}:00`).toISOString()
    const endIso = new Date(`${date}T${selection.endTime}:00`).toISOString()

    try {
      const newHoldId = await holdMutation.mutateAsync({
        resourceId: selection.resource.id,
        startTime: startIso,
        endTime: endIso,
        userId: profile.id,
      })
      setHoldLogId(newHoldId)
      setHeldUntil(new Date(Date.now() + holdExpiryMinutes * 60 * 1000).toISOString())
      setHoldExpired(false)
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "That time is no longer available."
      if (message === FREEMIUM_LIMIT_REACHED) {
        setPaywallOpen(true)
        return
      }
      setError(message)
    }
  }

  if (!isSupabaseConfigured()) {
    return (
      <Notice tone="warning" title="Supabase connection required">
        Add the public Supabase URL and anon key before loading live venue data.
      </Notice>
    )
  }
  if (venueQuery.isPending) return <LoadingState label="Loading venue" />
  if (venueQuery.isError) {
    return <Notice tone="error" title="Could not load this venue">{venueQuery.error.message}</Notice>
  }
  if (!venue) {
    return (
      <EmptyState
        title="Venue not found"
        description="This venue may have moved, is not published, or is no longer available."
        action={
          <Button asChild>
            <Link href="/">Back to discover</Link>
          </Button>
        }
      />
    )
  }

  const maxAdvanceDays = venue.max_advance_booking_days ?? DEFAULT_ADVANCE_DAYS
  const amenities = getAmenities(venue.amenities)
  const dateOptions = Array.from({ length: Math.max(0, maxAdvanceDays) + 1 }, (_, index) =>
    shiftDate(today, index),
  )

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
      <FreemiumLimitSheet open={paywallOpen} onOpenChange={setPaywallOpen} />
      <Link
        href="/"
        className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Back to discover
      </Link>

      {!profile?.phone || isPendingPhone(profile.phone) ? (
        <Notice tone="warning" title="Add your mobile number" className="mt-6">
          Update your profile with a real number before booking or listing a venue.
        </Notice>
      ) : null}

      <section className="mt-7 grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-end">
        <div>
          <div className="flex items-center gap-3">
            {venue.avatar_url ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={venue.avatar_url}
                alt={`${venue.name} logo`}
                className="size-12 rounded-xl border border-border object-cover"
              />
            ) : null}
            <Badge variant="secondary">Published venue</Badge>
          </div>
          <h1 className="mt-4 max-w-3xl text-4xl font-black tracking-[-0.05em] sm:text-5xl">
            {venue.name}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground">
            {venue.description ?? "A welcoming indoor space for your next game."}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-4 text-primary" />
              {venue.address}
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Star className="size-4 fill-amber-400 text-amber-400" />
              {Number(venue.avg_rating).toFixed(1)} rating
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <CalendarDays className="size-4 text-primary" />
              Book up to {maxAdvanceDays} days ahead
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Instant Booking
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight">
            Pick a Zone or Unit.
            <br />
            Add gear at checkout.
          </p>
          <Button asChild className="mt-5 w-full">
            <a href="#times">
              Browse Spaces & Times <ArrowRight className="size-4" />
            </a>
          </Button>
        </div>
      </section>

      <section id="times" className="mt-12 grid gap-8 lg:grid-cols-[1fr_0.42fr]">
        <div className="space-y-6">
          <div className="rounded-2xl border border-border bg-card p-3 text-card-foreground">
            <div className="flex items-center gap-2 px-1 pb-2">
              <CalendarDays className="size-4 text-primary" />
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
                Select a date
              </p>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {dateOptions.map((option) => {
                const active = option === date
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      resetHold()
                      setSelection(null)
                      setDate(option)
                    }}
                    className={`min-w-20 shrink-0 rounded-xl border px-3 py-2 text-center transition-all ${
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-sm"
                        : "border-border bg-background text-foreground hover:border-primary/50 hover:bg-primary/5"
                    }`}
                  >
                    <span className="block text-[11px] font-semibold uppercase opacity-70">
                      {option === today ? "Today" : formatDate(option).split(" ")[0]}
                    </span>
                    <span className="block text-sm font-bold tabular-nums">
                      {formatDate(option).split(" ").slice(1).join(" ")}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {categories.length > 0 || hasSavedLayout ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {categories.length > 0 ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant={selectedCategory === "all" ? "default" : "outline"}
                      onClick={() => setSelectedCategory("all")}
                    >
                      All Spaces
                    </Button>
                    {categories.map((cat) => (
                      <Button
                        key={cat}
                        type="button"
                        size="sm"
                        variant={selectedCategory === cat ? "default" : "outline"}
                        onClick={() => setSelectedCategory(cat)}
                      >
                        {cat}
                      </Button>
                    ))}
                  </>
                ) : null}
              </div>

              {hasSavedLayout ? (
                <Button
                  type="button"
                  size="sm"
                  variant={showFloorMap ? "default" : "outline"}
                  className={showFloorMap ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""}
                  onClick={() => setShowFloorMap((prev) => !prev)}
                >
                  <MapPin className="size-4" />
                  {showFloorMap ? "Hide Map" : "View Map"}
                </Button>
              ) : null}
            </div>
          ) : null}

          {hasSavedLayout && showFloorMap ? (
            <ResourceLayoutEditor
              resources={resources}
              readOnly
              onSelectResource={(r) => {
                if (r.category) setSelectedCategory(r.category)
              }}
            />
          ) : null}

          {filteredZones.length === 0 && filteredStandaloneUnits.length === 0 ? (
            <EmptyState
              title="No bookable spaces found"
              description="Try switching categories or checking another date."
            />
          ) : null}

          {filteredZones.length > 0 ? (
            <div className="space-y-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                <Layers className="size-4" />
                Zones & Rooms
              </h2>

              {filteredZones.map((zone) => {
                const children = childrenByZone.get(zone.id) ?? []
                const visibleChildren =
                  selectedCategory === "all"
                    ? children
                    : children.filter((c) => c.category?.trim() === selectedCategory)
                const rateInfo = computeZoneBundleRate(zone, children)
                const hasMaintenanceChild = children.some(
                  (c) => c.operational_status === "maintenance",
                )
                const bundleBlocked =
                  (zone.container_booking_mode === "bundle_only" &&
                    !zone.auto_fallback_on_maintenance &&
                    hasMaintenanceChild) ||
                  !rateInfo.valid

                return (
                  <Card key={zone.id} className="border-border bg-card text-card-foreground">
                    <CardHeader className="border-b border-border pb-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <CardTitle className="text-lg text-card-foreground">{zone.name}</CardTitle>
                            <Badge variant="secondary" className="text-[11px]">
                              {zone.container_booking_mode === "bundle_only"
                                ? "Full Zone Bundle"
                                : "Hybrid Zone"}
                            </Badge>
                            {zone.bundle_discount_type !== "none" &&
                            Number(zone.bundle_discount_value) > 0 ? (
                              <Badge
                                variant="outline"
                                className="border-emerald-600/30 bg-emerald-500/10 text-[11px] tabular-nums text-emerald-700 dark:border-emerald-500/40 dark:text-emerald-400"
                              >
                                Save{" "}
                                {zone.bundle_discount_type === "percentage"
                                  ? `${zone.bundle_discount_value}%`
                                  : formatCurrency(zone.bundle_discount_value)}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Includes {rateInfo.operationalCount} operational unit
                            {rateInfo.operationalCount === 1 ? "" : "s"}
                          </p>
                        </div>

                        {rateInfo.valid ? (
                          <div className="text-left sm:text-right">
                            <p className="text-base font-bold tabular-nums text-primary">
                              {formatCurrency(rateInfo.finalRate)}/hr
                            </p>
                            {rateInfo.baseSum > rateInfo.finalRate ? (
                              <p className="text-xs line-through tabular-nums text-muted-foreground">
                                {formatCurrency(rateInfo.baseSum)}/hr
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-4 pt-4">
                      {bundleBlocked ? (
                        <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                          <AlertTriangle className="size-4 shrink-0" />
                          <span>
                            Full-Zone bundle is temporarily unavailable due to unit maintenance.
                          </span>
                        </div>
                      ) : timeWindows.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          Closed or no remaining hours on {formatDate(date)}.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                            Book Full Zone
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {timeWindows.map((win) => {
                              const isSelected =
                                selection?.resource.id === zone.id &&
                                selection?.startTime === win.startTime
                              return (
                                <Button
                                  key={`${zone.id}-${win.startTime}`}
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  aria-pressed={isSelected}
                                  className={
                                    isSelected
                                      ? "border-primary bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/30 tabular-nums hover:bg-primary/90 hover:text-primary-foreground"
                                      : "border-border bg-background text-foreground tabular-nums hover:border-primary hover:bg-primary/10 hover:text-primary disabled:cursor-not-allowed disabled:border-border/60 disabled:bg-muted disabled:text-muted-foreground disabled:line-through disabled:opacity-70"
                                  }
                                  onClick={() =>
                                    openBookingDrawer({
                                      resource: zone,
                                      label: `${zone.name} (Full Zone)`,
                                      hourlyRate: rateInfo.finalRate,
                                      startTime: win.startTime,
                                      endTime: win.endTime,
                                      isBundle: true,
                                    })
                                  }
                                >
                                  {formatTime(win.startTime)}
                                </Button>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {zone.container_booking_mode === "hybrid" && visibleChildren.length > 0 ? (
                        <div className="space-y-3 border-t border-border pt-4">
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Or book an individual unit inside {zone.name}
                          </p>
                          <div className="grid gap-3">
                            {visibleChildren.map((unit) => (
                              <UnitBookingCard
                                key={unit.id}
                                unit={unit}
                                timeWindows={timeWindows}
                                date={date}
                                selectedStartTime={
                                  selection?.resource.id === unit.id ? selection.startTime : null
                                }
                                onPick={(win) =>
                                  openBookingDrawer({
                                    resource: unit,
                                    label: `${unit.name} (${zone.name})`,
                                    hourlyRate: Number(unit.hourly_rate),
                                    startTime: win.startTime,
                                    endTime: win.endTime,
                                    isBundle: false,
                                  })
                                }
                              />
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          ) : null}

          {filteredStandaloneUnits.length > 0 ? (
            <div className="space-y-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                <Boxes className="size-4" />
                Standalone Units
              </h2>
              <div className="grid gap-3">
                {filteredStandaloneUnits.map((unit) => (
                  <UnitBookingCard
                    key={unit.id}
                    unit={unit}
                    timeWindows={timeWindows}
                    date={date}
                    selectedStartTime={
                      selection?.resource.id === unit.id ? selection.startTime : null
                    }
                    onPick={(win) =>
                      openBookingDrawer({
                        resource: unit,
                        label: unit.name,
                        hourlyRate: Number(unit.hourly_rate),
                        startTime: win.startTime,
                        endTime: win.endTime,
                        isBundle: false,
                      })
                    }
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <aside className="space-y-5">
          <Card className="border-border bg-card text-card-foreground">
            <CardHeader>
              <CardTitle>Amenities</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-3 text-sm text-foreground">
                {amenities.length ? (
                  amenities.map((amenity) => (
                    <li key={amenity} className="flex items-center gap-2 capitalize">
                      <Check className="size-4 text-primary" />
                      {amenity}
                    </li>
                  ))
                ) : (
                  <li className="text-muted-foreground">
                    Amenities are being updated by the venue.
                  </li>
                )}
              </ul>
            </CardContent>
          </Card>

          <Card className="border-border bg-card text-card-foreground">
            <CardHeader>
              <CardTitle>Good sports etiquette</CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-6 text-muted-foreground">
              Arrive on time, respect the space, and keep your booking reference handy at check-in.
            </CardContent>
          </Card>
        </aside>
      </section>

      <VenueReviewsSection venueId={venue.id} venueName={venue.name} />

      <Sheet
        open={selection !== null}
        onOpenChange={(open) => {
          if (!open) {
            resetHold()
            setSelection(null)
          }
        }}
      >
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          {selection ? (
            <>
              <SheetHeader>
                <span className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                  <Sparkles className="size-5" />
                </span>
                <SheetTitle>{selection.label}</SheetTitle>
                <SheetDescription>
                  {formatDate(date)} · {formatTime(selection.startTime)}–
                  {formatTime(selection.endTime)}
                </SheetDescription>
              </SheetHeader>

              <div className="grid gap-4 px-4 pb-6">
                {error ? (
                  <Notice tone="error" title="Could not hold this time">
                    {error}
                  </Notice>
                ) : null}

                <div className="grid gap-3 rounded-xl border border-border bg-muted/40 p-4 text-sm text-foreground">
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-muted-foreground">
                      <Clock3 className="size-4" /> Time
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatTime(selection.startTime)}–{formatTime(selection.endTime)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-muted-foreground">
                      <Users className="size-4" /> Space
                    </span>
                    <span className="font-semibold">{selection.label}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">Base Space Rate</span>
                    <span className="font-semibold tabular-nums">{formatCurrency(basePrice)}</span>
                  </div>
                </div>

                {applicableExtras.length > 0 ? (
                  <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4 text-foreground">
                    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
                      <PackagePlus className="size-4" />
                      Add-On Extras
                    </p>
                    <div className="space-y-2.5">
                      {applicableExtras.map((extra) => {
                        const qty = extraQuantities[extra.id] ?? 0
                        return (
                          <div
                            key={extra.id}
                            className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background p-2.5 text-foreground"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{extra.name}</p>
                              <p className="text-xs tabular-nums text-muted-foreground">
                                {formatCurrency(extra.price)}
                                {extra.billing_type === "per_hour" ? "/hr" : " flat"}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="outline"
                                disabled={qty === 0 || Boolean(holdLogId)}
                                onClick={() => updateExtraQty(extra.id, -1)}
                              >
                                <Minus className="size-3" />
                              </Button>
                              <span className="w-5 text-center text-sm font-semibold tabular-nums">
                                {qty}
                              </span>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="outline"
                                disabled={Boolean(holdLogId)}
                                onClick={() => updateExtraQty(extra.id, 1)}
                              >
                                <Plus className="size-3" />
                              </Button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="flex items-center justify-between rounded-xl border border-border bg-muted/40 px-4 py-3 text-foreground">
                  <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                    <LockKeyhole className="size-4" /> Total Payable
                  </span>
                  <span className="text-lg font-bold tabular-nums text-primary">
                    {formatCurrency(totalAmount)}
                  </span>
                </div>

                {holdLogId && heldUntil && !holdExpired ? (
                  <div className="grid gap-4">
                    <HoldCountdown
                      key={holdLogId}
                      expiresAt={heldUntil}
                      onExpire={() => {
                        setHoldExpired(true)
                        void queryClient.invalidateQueries({ queryKey: ["time-chips"] })
                      }}
                    />
                    <SafepayCheckoutButton
                      slotId={null}
                      holdLogId={holdLogId}
                      extras={selectedExtrasPayload}
                      holdExpired={holdExpired}
                      amount={totalAmount}
                    />
                  </div>
                ) : (
                  <Button
                    size="lg"
                    className="w-full"
                    onClick={() => void handleHold()}
                    disabled={
                      holdMutation.isPending ||
                      authLoading ||
                      (isAuthenticated && !profile) ||
                      holdExpired
                    }
                  >
                    {holdMutation.isPending ? (
                      <>
                        <LockKeyhole className="animate-pulse" /> Holding your time...
                      </>
                    ) : holdExpired ? (
                      "Hold expired — pick the time again"
                    ) : isAuthenticated ? (
                      <>
                        <LockKeyhole /> Hold & continue to payment
                      </>
                    ) : (
                      <>
                        <LockKeyhole /> Sign in to book
                      </>
                    )}
                  </Button>
                )}

                <p className="text-center text-xs text-muted-foreground">
                  Holds are time-limited and automatically released if payment is not completed.
                </p>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </main>
  )
}

function UnitBookingCard({
  unit,
  timeWindows,
  date,
  selectedStartTime,
  onPick,
}: {
  unit: ResourceRow
  timeWindows: Array<{ startTime: string; endTime: string }>
  date: string
  selectedStartTime: string | null
  onPick: (window: { startTime: string; endTime: string }) => void
}) {
  const isMaintenance = unit.operational_status === "maintenance"

  return (
    <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-foreground">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground">{unit.name}</span>
            {unit.category ? (
              <Badge variant="outline" className="text-[10px]">
                {unit.category}
              </Badge>
            ) : null}
            {isMaintenance ? (
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-300"
              >
                Maintenance
              </Badge>
            ) : null}
          </div>
        </div>
        <span className="text-sm font-semibold tabular-nums text-primary">
          {formatCurrency(unit.hourly_rate)}/hr
        </span>
      </div>

      {isMaintenance ? (
        <p className="mt-2 text-xs text-amber-800 dark:text-amber-300/90">
          Temporarily unavailable for maintenance.
        </p>
      ) : timeWindows.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          No remaining hours on {formatDate(date)}.
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {timeWindows.map((win) => {
            const isSelected = selectedStartTime === win.startTime
            return (
              <Button
                key={`${unit.id}-${win.startTime}`}
                type="button"
                size="xs"
                variant="outline"
                aria-pressed={isSelected}
                className={
                  isSelected
                    ? "border-primary bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/30 tabular-nums hover:bg-primary/90 hover:text-primary-foreground"
                    : "border-border bg-background text-foreground tabular-nums hover:border-primary hover:bg-primary/10 hover:text-primary disabled:cursor-not-allowed disabled:border-border/60 disabled:bg-muted disabled:text-muted-foreground disabled:line-through disabled:opacity-70"
                }
                onClick={() => onPick(win)}
              >
                {formatTime(win.startTime)}
              </Button>
            )
          })}
        </div>
      )}
    </div>
  )
}
