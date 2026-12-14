"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Clock3,
  CornerDownRight,
  Layers,
  LockKeyhole,
  MapPin,
  Star,
  Users,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Notice } from "@/components/app/notice"
import { EmptyState, LoadingState } from "@/components/app/loading-state"
import { FreemiumLimitSheet } from "@/components/booking/freemium-limit-sheet"
import { HoldCountdown } from "@/components/booking/hold-countdown"
import { SafepayCheckoutButton } from "@/components/booking/safepay-checkout-button"
import { useAuth } from "@/components/auth/auth-provider"
import { useBookingSelection } from "@/components/booking/booking-selection-provider"
import { useAvailableTimeChips, useHoldSlotMutation, useVenue } from "@/hooks/use-customer-data"
import { isSupabaseConfigured } from "@/lib/supabase-browser"
import type { HoldSlotResult, Json, ResourceRow } from "@/lib/database.types"
import type { PublicSlotRow } from "@/lib/queries/customer"
import {
  cn,
  FREEMIUM_LIMIT_REACHED,
  formatCurrency,
  formatDate,
  formatTime,
  getDateInputValue,
  isPendingPhone,
  readVenueImages,
} from "@/lib/utils"

const DEFAULT_ADVANCE_DAYS = 14

const weekdayFormatter = new Intl.DateTimeFormat("en-PK", { weekday: "short" })
const dayFormatter = new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short" })

function shiftDate(value: string, days: number): string {
  const parsed = new Date(`${value}T00:00:00`)
  parsed.setDate(parsed.getDate() + days)
  return getDateInputValue(parsed)
}

function dateParts(value: string): { weekday: string; day: string } {
  const parsed = new Date(`${value}T12:00:00`)
  return { weekday: weekdayFormatter.format(parsed), day: dayFormatter.format(parsed) }
}

function getAmenities(amenities: unknown): string[] {
  if (!amenities || typeof amenities !== "object" || Array.isArray(amenities)) return []
  return Object.entries(amenities as Record<string, unknown>)
    .filter(([key, value]) => key !== "images" && (value === true || value === "true" || value === 1))
    .map(([key]) => key.replaceAll("_", " "))
}

function readCapacity(metadata: Json): number | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null
  const cap = (metadata as Record<string, Json | undefined>).capacity
  return typeof cap === "number" && Number.isFinite(cap) && cap > 0 ? cap : null
}

function addOneHour(time: string): string {
  if (time.length !== 5) return time
  const [h, m] = time.split(":").map(Number)
  return `${String((h + 1) % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

function slotHours(slot: PublicSlotRow): number {
  const [sh, sm] = (slot.start_time ?? "").split(":").map(Number)
  const [eh, em] = (slot.end_time ?? "").split(":").map(Number)
  const diff = eh * 60 + (em || 0) - (sh * 60 + (sm || 0))
  return diff > 0 ? diff / 60 : 1
}

type ChipChoice = {
  category: string
  slot: PublicSlotRow
  resource: ResourceRow
  parentResource: ResourceRow | null
  freeCount: number
  totalCount: number
}

type CategoryGroup = {
  category: string
  resources: ResourceRow[]
  lowestRate: number | null
}

/**
 * A slot is only "available" when every unit in the category is free. Fewer free
 * units than units means some are held or already booked, which the picker shows
 * as a limited (amber) state instead of pretending the time is wide open.
 */
type SlotTone = "available" | "limited" | "booked"

function slotTone(chip: ChipChoice): SlotTone {
  if (chip.freeCount <= 0) return "booked"
  if (chip.freeCount < chip.totalCount) return "limited"
  return "available"
}

const toneClasses: Record<SlotTone, string> = {
  available:
    "border-slot-available-line bg-slot-available-soft text-foreground hover:border-slot-available hover:bg-slot-available/15",
  limited:
    "border-slot-held-line bg-slot-held-soft text-foreground hover:border-slot-held hover:bg-slot-held/15",
  booked: "cursor-not-allowed border-border bg-slot-booked-soft text-slot-booked",
}

function ResourceTree({
  roots,
  childrenByParent,
  allResourcesById,
}: {
  roots: ResourceRow[]
  childrenByParent: Map<string, ResourceRow[]>
  allResourcesById: Map<string, ResourceRow>
}) {
  return (
    <div className="rounded-lg border border-border bg-surface-0/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          Resource hierarchy
        </p>
        <p className="text-[10px] tabular-nums text-muted-foreground">
          {roots.length} parent {roots.length === 1 ? "unit" : "units"} · auto-assigned on hold
        </p>
      </div>

      <ul className="mt-2.5 grid gap-2">
        {roots.map((root) => {
          const nested = childrenByParent.get(root.id) ?? []
          const externalParent = root.parent_id ? allResourcesById.get(root.parent_id) : undefined
          const cap = readCapacity(root.metadata)

          return (
            <li key={root.id} className="grid gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex min-w-0 items-center gap-1.5 text-xs">
                  <span className="size-1.5 shrink-0 rounded-full bg-primary/70" aria-hidden />
                  {externalParent ? (
                    <>
                      <span className="truncate text-muted-foreground">{externalParent.name}</span>
                      <CornerDownRight className="size-3 shrink-0 text-muted-foreground/60" />
                    </>
                  ) : null}
                  <span className="truncate font-medium text-foreground">{root.name}</span>
                  {cap ? (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-border bg-surface-2 px-1 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                      <Users className="size-2.5" />
                      {cap}
                    </span>
                  ) : null}
                </div>
                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                  {formatCurrency(root.hourly_rate)}/hr
                </span>
              </div>

              {nested.length > 0 ? (
                <ul className="ml-1 grid gap-1 border-l border-border pl-3">
                  {nested.map((child) => {
                    const childCap = readCapacity(child.metadata)
                    return (
                      <li
                        key={child.id}
                        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
                      >
                        <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                          <CornerDownRight className="size-3 shrink-0 text-muted-foreground/60" />
                          <span className="truncate">{child.name}</span>
                          {childCap ? (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-border bg-surface-2 px-1 py-0.5 text-[10px] tabular-nums">
                              <Users className="size-2.5" />
                              {childCap}
                            </span>
                          ) : null}
                        </div>
                        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/80">
                          {formatCurrency(child.hourly_rate)}/hr
                        </span>
                      </li>
                    )
                  })}
                </ul>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function CategorySlotGroup({
  venueId,
  group,
  allResourcesById,
  date,
  selectedSlotId,
  onSelectChip,
}: {
  venueId: string
  group: CategoryGroup
  allResourcesById: Map<string, ResourceRow>
  date: string
  selectedSlotId: string | null
  onSelectChip: (chip: ChipChoice) => void
}) {
  const chipsQuery = useAvailableTimeChips(venueId, group.category, date)

  const { roots, childrenByParent } = useMemo(() => {
    const childrenMap = new Map<string, ResourceRow[]>()
    const rootList: ResourceRow[] = []
    const groupIds = new Set(group.resources.map((r) => r.id))

    for (const resource of group.resources) {
      if (resource.parent_id && groupIds.has(resource.parent_id)) {
        const list = childrenMap.get(resource.parent_id) ?? []
        list.push(resource)
        childrenMap.set(resource.parent_id, list)
      } else {
        rootList.push(resource)
      }
    }
    return { roots: rootList, childrenByParent: childrenMap }
  }, [group.resources])

  const chips = useMemo(() => {
    const assigned = group.resources[0]
    if (!assigned) return []
    const parentResource = assigned.parent_id
      ? (allResourcesById.get(assigned.parent_id) ?? null)
      : null

    return (chipsQuery.data ?? [])
      .map((chip) => {
        const slot: PublicSlotRow = {
          id: `${assigned.id}-${chip.time}`,
          court_id: assigned.id,
          date,
          start_time: chip.time,
          end_time: addOneHour(chip.time),
          status: chip.available_inventory > 0 ? "available" : "booked",
        }
        return {
          category: group.category,
          slot,
          resource: assigned,
          parentResource,
          freeCount: chip.available_inventory,
          totalCount: group.resources.length,
        } satisfies ChipChoice
      })
      .sort((a, b) => a.slot.start_time.localeCompare(b.slot.start_time))
  }, [allResourcesById, chipsQuery.data, date, group.category, group.resources])

  return (
    <Card>
      <CardHeader className="border-b border-border">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <Layers className="size-4 shrink-0 text-primary" />
              {group.category}
            </CardTitle>
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">
              {group.resources.length} {group.resources.length === 1 ? "unit" : "units"}
              {group.lowestRate !== null ? (
                <> · from {formatCurrency(group.lowestRate)}/hr</>
              ) : null}
            </p>
          </div>
          {chips.length > 0 ? (
            <Badge variant="outline" className="border-border bg-surface-2/60 tabular-nums">
              {chips.filter((chip) => chip.freeCount > 0).length} open
            </Badge>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="grid gap-4 pt-4">
        <ResourceTree
          roots={roots}
          childrenByParent={childrenByParent}
          allResourcesById={allResourcesById}
        />

        {chipsQuery.isPending ? <LoadingState label="Loading time slots" /> : null}
        {chipsQuery.isError ? (
          <Notice tone="error" title="Could not load times">
            {chipsQuery.error.message}
          </Notice>
        ) : null}

        {!chipsQuery.isPending && !chipsQuery.isError && chips.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
            Closed or no bookable windows on {formatDate(date)}.
          </p>
        ) : null}

        {chips.length > 0 ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {chips.map((chip) => {
              const tone = slotTone(chip)
              const active = selectedSlotId === chip.slot.id
              return (
                <button
                  key={chip.slot.id}
                  type="button"
                  disabled={tone === "booked"}
                  aria-pressed={active}
                  aria-label={`${formatTime(chip.slot.start_time)} to ${formatTime(
                    chip.slot.end_time,
                  )}, ${
                    tone === "booked"
                      ? "booked"
                      : `${chip.freeCount} of ${chip.totalCount} units free`
                  }`}
                  onClick={() => onSelectChip(chip)}
                  className={cn(
                    "flex h-16 flex-col items-start justify-center gap-0.5 rounded-lg border px-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none",
                    active
                      ? "border-primary bg-primary text-primary-foreground ring-2 ring-primary/25"
                      : toneClasses[tone],
                  )}
                >
                  <span className="text-sm font-semibold tabular-nums">
                    {formatTime(chip.slot.start_time)}
                  </span>
                  <span
                    className={cn(
                      "text-[11px] tabular-nums",
                      active
                        ? "text-primary-foreground/75"
                        : tone === "booked"
                          ? "text-slot-booked"
                          : tone === "limited"
                            ? "text-warning"
                            : "text-success",
                    )}
                  >
                    {tone === "booked"
                      ? "Booked"
                      : tone === "limited"
                        ? `${chip.freeCount}/${chip.totalCount} left`
                        : `${chip.freeCount} free`}
                  </span>
                </button>
              )
            })}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function VenueDetailPage({ slug }: { slug: string }) {
  const venueQuery = useVenue(slug)
  const { profile, isAuthenticated, isLoading: authLoading } = useAuth()
  const { setSelection } = useBookingSelection()
  const router = useRouter()
  const queryClient = useQueryClient()

  const today = useMemo(() => getDateInputValue(), [])
  const [date, setDate] = useState(today)
  const [choice, setChoice] = useState<ChipChoice | null>(null)
  const [hold, setHold] = useState<HoldSlotResult | null>(null)
  const [holdExpired, setHoldExpired] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [paywallOpen, setPaywallOpen] = useState(false)

  const venue = venueQuery.data ?? null
  const resources = useMemo(() => venue?.resources ?? [], [venue])
  const maxAdvanceDays = venue?.max_advance_booking_days ?? DEFAULT_ADVANCE_DAYS
  const holdMutation = useHoldSlotMutation()

  const allResourcesById = useMemo(
    () => new Map(resources.map((resource) => [resource.id, resource])),
    [resources],
  )

  const groups = useMemo<CategoryGroup[]>(() => {
    const map = new Map<string, ResourceRow[]>()
    for (const resource of resources) {
      if (resource.is_active === false) continue
      const key = resource.category?.trim() || "Other"
      const bucket = map.get(key)
      if (bucket) bucket.push(resource)
      else map.set(key, [resource])
    }
    return [...map.entries()]
      .map(([category, members]) => {
        const rates = members
          .map((member) => Number(member.hourly_rate))
          .filter((rate) => Number.isFinite(rate) && rate > 0)
        return {
          category,
          resources: members,
          lowestRate: rates.length ? Math.min(...rates) : null,
        }
      })
      .sort((a, b) => a.category.localeCompare(b.category))
  }, [resources])

  function resetHold() {
    setHold(null)
    setHoldExpired(false)
    setError(null)
  }

  function pickChip(next: ChipChoice) {
    resetHold()
    setChoice(next)
  }

  function pickDate(nextDate: string) {
    resetHold()
    setChoice(null)
    setDate(nextDate)
  }

  function expireHold() {
    setHoldExpired(true)
    void queryClient.invalidateQueries({ queryKey: ["slots"] })
  }

  async function handleHold() {
    setError(null)
    if (!choice) return
    if (!isAuthenticated || !profile) {
      setSelection({
        slug,
        courtId: choice.resource.id,
        date,
        slotId: choice.slot.id,
      })
      router.push(`/auth/sign-in?next=${encodeURIComponent(`/venues/${slug}/book`)}`)
      return
    }
    if (isPendingPhone(profile.phone)) {
      setError("Add a real mobile number to your profile before booking.")
      return
    }
    try {
      const result = await holdMutation.mutateAsync({
        courtId: choice.resource.id,
        date,
        startTime: choice.slot.start_time,
      })
      setHold(result)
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

  const amenities = getAmenities(venue.amenities)
  const cover = readVenueImages(venue.amenities)[0]
  const dateOptions = Array.from({ length: Math.max(0, maxAdvanceDays) + 1 }, (_, index) =>
    shiftDate(today, index),
  )
  const price = choice ? Number(choice.resource.hourly_rate) * slotHours(choice.slot) : 0
  const holdLive = Boolean(hold && !holdExpired)
  const holdButton = (
    <Button
      size="lg"
      className="w-full"
      onClick={() => void handleHold()}
      disabled={
        holdMutation.isPending || authLoading || (isAuthenticated && !profile) || holdExpired
      }
    >
      {holdMutation.isPending ? (
        <>
          <LockKeyhole className="animate-pulse" />
          Holding slot…
        </>
      ) : holdExpired ? (
        "Hold expired — pick again"
      ) : isAuthenticated ? (
        <>
          <LockKeyhole />
          Hold &amp; continue
        </>
      ) : (
        <>
          <LockKeyhole />
          Sign in to book
        </>
      )}
    </Button>
  )

  return (
    <main className="mx-auto max-w-7xl px-4 pb-32 pt-5 sm:px-6 lg:px-8 lg:pb-16">
      <FreemiumLimitSheet open={paywallOpen} onOpenChange={setPaywallOpen} />

      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Back to discover
      </Link>

      {isAuthenticated && (!profile?.phone || isPendingPhone(profile.phone)) ? (
        <Notice tone="warning" title="Add your mobile number" className="mt-3">
          Update your profile with a real number before booking or listing a venue.
        </Notice>
      ) : null}

      {cover ? (
        <div className="relative mt-4 overflow-hidden rounded-xl border border-border bg-surface-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={cover}
            alt={venue.name}
            className="aspect-[16/10] w-full object-cover sm:aspect-[21/9]"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
        </div>
      ) : null}

      <section className="mt-5 flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary">
              Published venue
            </Badge>
            <span className="inline-flex items-center gap-1 text-[13px] font-semibold tabular-nums">
              <Star className="size-3.5 fill-warning text-warning" />
              {Number(venue.avg_rating).toFixed(1)}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-4xl">{venue.name}</h1>
          {venue.description ? (
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              {venue.description}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-3.5 text-muted-foreground" />
              {venue.address}
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <CalendarDays className="size-3.5 text-muted-foreground" />
              Up to {maxAdvanceDays} days ahead
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Layers className="size-3.5 text-muted-foreground" />
              {groups.length} {groups.length === 1 ? "category" : "categories"}
            </span>
          </div>
        </div>
      </section>

      <section className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_23rem]">
        {/* `min-w-0` keeps the scrollable date strip from stretching the grid track. */}
        <div className="grid min-w-0 gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Pick a date and time</h2>
              <p className="text-xs text-muted-foreground">Times are Pakistan Standard Time.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-slot-available" /> Available
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-slot-held" /> Limited
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-slot-booked" /> Booked
              </span>
            </div>
          </div>

          <div className="min-w-0 rounded-xl border border-border bg-card p-2">
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
              {dateOptions.map((option) => {
                const active = option === date
                const parts = dateParts(option)
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => pickDate(option)}
                    aria-pressed={active}
                    aria-label={option === today ? `Today, ${formatDate(option)}` : formatDate(option)}
                    className={cn(
                      "flex w-[4.25rem] shrink-0 flex-col items-center justify-center rounded-lg border px-2 py-2 transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-surface-2/60 text-foreground hover:border-white/20",
                    )}
                  >
                    <span
                      className={cn(
                        "text-[10px] font-semibold uppercase tracking-wider",
                        active ? "text-primary-foreground/75" : "text-muted-foreground",
                      )}
                    >
                      {option === today ? "Today" : parts.weekday}
                    </span>
                    <span className="text-[13px] font-semibold tabular-nums">{parts.day}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {groups.length === 0 ? (
            <EmptyState
              title="Nothing published yet"
              description="This venue has not added its bookable resources yet."
            />
          ) : (
            <div className="grid gap-4">
              {groups.map((group) => (
                <CategorySlotGroup
                  key={group.category}
                  venueId={venue.id}
                  group={group}
                  allResourcesById={allResourcesById}
                  date={date}
                  selectedSlotId={choice?.slot.id ?? null}
                  onSelectChip={pickChip}
                />
              ))}
            </div>
          )}
        </div>

        <aside className="grid min-w-0 gap-4 lg:sticky lg:top-24">
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle className="flex items-center justify-between gap-2 text-sm font-semibold">
                Booking summary
                {choice ? (
                  <Badge variant="outline" className="border-border bg-surface-2/60">
                    {choice.category}
                  </Badge>
                ) : null}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 pt-4">
              {error ? (
                <Notice tone="error" title="Could not hold this time">
                  {error}
                </Notice>
              ) : null}

              {choice ? (
                <>
                  <dl className="grid gap-2.5 text-[13px]">
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-muted-foreground">Unit</dt>
                      <dd className="text-right font-medium">
                        {choice.parentResource
                          ? `${choice.parentResource.name} → ${choice.resource.name}`
                          : choice.resource.name}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <CalendarDays className="size-3.5" /> Date
                      </dt>
                      <dd className="font-medium tabular-nums">{formatDate(date)}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <Clock3 className="size-3.5" /> Time
                      </dt>
                      <dd className="font-medium tabular-nums">
                        {formatTime(choice.slot.start_time)}–{formatTime(choice.slot.end_time)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                      <dt className="text-muted-foreground">Total</dt>
                      <dd className="text-lg font-bold tabular-nums text-primary">
                        {formatCurrency(price)}
                      </dd>
                    </div>
                  </dl>

                  {holdLive && hold ? (
                    <div className="grid gap-3">
                      <div className="hidden lg:block">
                        <HoldCountdown
                          key={hold.slot_id}
                          expiresAt={hold.held_until}
                          onExpire={expireHold}
                        />
                      </div>
                      <SafepayCheckoutButton
                        slotId={hold.slot_id}
                        holdExpired={holdExpired}
                        amount={price}
                      />
                    </div>
                  ) : (
                    holdButton
                  )}
                </>
              ) : (
                <div className="grid gap-3">
                  <ol className="grid gap-2.5 text-[13px] text-muted-foreground">
                    <li className="flex gap-2.5">
                      <span className="font-semibold tabular-nums text-foreground">01</span>
                      Pick an open time slot.
                    </li>
                    <li className="flex gap-2.5">
                      <span className="font-semibold tabular-nums text-foreground">02</span>
                      We hold the unit while you pay.
                    </li>
                    <li className="flex gap-2.5">
                      <span className="font-semibold tabular-nums text-foreground">03</span>
                      Your court is confirmed by email.
                    </li>
                  </ol>
                  <p className="border-t border-border pt-3 text-[11px] text-muted-foreground">
                    One unit is assigned automatically from the units that are free.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Amenities
              </CardTitle>
            </CardHeader>
            <CardContent>
              {amenities.length ? (
                <ul className="grid grid-cols-2 gap-x-3 gap-y-2 text-[13px] text-muted-foreground">
                  {amenities.map((amenity) => (
                    <li key={amenity} className="flex items-center gap-1.5 capitalize">
                      <Check className="size-3.5 shrink-0 text-primary" />
                      <span className="truncate">{amenity}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-muted-foreground">
                  Amenities are being updated by the venue.
                </p>
              )}
            </CardContent>
          </Card>
        </aside>
      </section>

      {choice ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 pt-3 sm:px-6">
            <div className="min-w-0">
              <p className="truncate text-[11px] tabular-nums text-muted-foreground">
                {formatDate(date)} · {formatTime(choice.slot.start_time)} · {choice.category}
              </p>
              <p className="text-base font-semibold tabular-nums">{formatCurrency(price)}</p>
            </div>
            {holdLive && hold ? (
              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <HoldCountdown
                  key={`bar-${hold.slot_id}`}
                  expiresAt={hold.held_until}
                  onExpire={expireHold}
                  compact
                />
                <SafepayCheckoutButton
                  slotId={hold.slot_id}
                  holdExpired={holdExpired}
                  amount={price}
                  compact
                />
              </div>
            ) : (
              <Button
                size="sm"
                className="shrink-0"
                onClick={() => void handleHold()}
                disabled={holdMutation.isPending || authLoading || holdExpired}
              >
                <LockKeyhole />
                {holdMutation.isPending
                  ? "Holding…"
                  : holdExpired
                    ? "Pick again"
                    : isAuthenticated
                      ? "Hold & pay"
                      : "Sign in"}
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </main>
  )
}
