"use client"

import { FormEvent, useMemo, useState } from "react"
import { CalendarDays, LocateFixed, MapPin, Search, SlidersHorizontal, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { VenueCard } from "@/components/app/venue-card"
import { EmptyState, LoadingState } from "@/components/app/loading-state"
import { Notice } from "@/components/app/notice"
import { useNearbyVenues, usePublishedVenues } from "@/hooks/use-customer-data"
import { useUserOrigin } from "@/hooks/use-user-origin"
import { useDefaultSearchRadiusKm } from "@/lib/app-config"
import { isSupabaseConfigured } from "@/lib/supabase-browser"
import { cn, formatDate, getDateInputValue } from "@/lib/utils"

type Mode = "nearby" | "all"

const WEEKDAY_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const

function extractCity(venue: { address: string; amenities?: unknown }): string {
  if (venue.amenities && typeof venue.amenities === "object" && !Array.isArray(venue.amenities)) {
    const cityVal = (venue.amenities as Record<string, unknown>).city
    if (typeof cityVal === "string" && cityVal.trim()) return cityVal.trim()
  }
  const parts = venue.address
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : "Karachi"
}

function isOpenOnDate(operatingHours: unknown, dateValue: string): boolean {
  if (!operatingHours || typeof operatingHours !== "object" || Array.isArray(operatingHours)) {
    return true
  }
  const parsed = new Date(`${dateValue}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return true
  const dayKey = WEEKDAY_KEYS[parsed.getDay()]
  const dayEntry = (operatingHours as Record<string, unknown>)[dayKey]
  if (dayEntry === undefined) return true
  if (dayEntry === null) return false
  if (typeof dayEntry !== "object" || Array.isArray(dayEntry)) return false
  const open = (dayEntry as Record<string, unknown>).open
  const close = (dayEntry as Record<string, unknown>).close
  return typeof open === "string" && typeof close === "string" && open < close
}

function matchesSport(sports: string[], sport: string): boolean {
  if (sport === "all") return true
  return sports.some((value) => value.toLowerCase() === sport.toLowerCase())
}

function matchesSearch(venue: { name: string; address: string }, search: string): boolean {
  if (!search) return true
  const needle = search.toLowerCase()
  return venue.name.toLowerCase().includes(needle) || venue.address.toLowerCase().includes(needle)
}

export function DiscoverPage() {
  const today = useMemo(() => getDateInputValue(), [])
  const [searchInput, setSearchInput] = useState("")
  const [search, setSearch] = useState("")
  const [city, setCity] = useState("all")
  const [sport, setSport] = useState("all")
  const [date, setDate] = useState(today)
  const [mode, setMode] = useState<Mode>("nearby")

  const { origin, isLocating, error: locationError, requestLocation } = useUserOrigin()
  const radiusKm = useDefaultSearchRadiusKm()

  const nearbyQuery = useNearbyVenues(
    origin ? { lat: origin.lat, lon: origin.lon } : null,
    radiusKm,
    mode === "nearby",
  )
  const filters = useMemo(
    () => ({
      search: search || undefined,
      sport: sport === "all" ? undefined : sport,
    }),
    [search, sport],
  )
  const allQuery = usePublishedVenues(filters)

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearch(searchInput.trim())
  }

  const rawSource = useMemo(
    () => (mode === "nearby" ? (nearbyQuery.data ?? []) : (allQuery.data ?? [])),
    [allQuery.data, mode, nearbyQuery.data],
  )

  const cityOptions = useMemo(
    () =>
      Array.from(new Set(rawSource.map((venue) => extractCity(venue)))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [rawSource],
  )

  const sportOptions = useMemo(
    () =>
      Array.from(
        new Set(
          rawSource
            .flatMap((venue) => venue.resources)
            .map((resource) => resource.category)
            .filter((value): value is string => Boolean(value && value.trim())),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [rawSource],
  )

  const filteredNearby = useMemo(() => {
    const rows = nearbyQuery.data ?? []
    return rows
      .filter((venue) =>
        matchesSport(
          venue.resources.map((resource) => resource.category ?? ""),
          sport,
        ),
      )
      .filter((venue) => matchesSearch(venue, search))
      .filter((venue) => city === "all" || extractCity(venue).toLowerCase() === city.toLowerCase())
      .filter((venue) => isOpenOnDate(venue.operating_hours, date))
  }, [city, date, nearbyQuery.data, search, sport])

  const filteredAll = useMemo(() => {
    const rows = allQuery.data ?? []
    return rows
      .filter((venue) => city === "all" || extractCity(venue).toLowerCase() === city.toLowerCase())
      .filter((venue) => isOpenOnDate(venue.operating_hours, date))
  }, [allQuery.data, city, date])

  const activeQuery = mode === "nearby" ? nearbyQuery : allQuery
  const visibleCount = mode === "nearby" ? filteredNearby.length : filteredAll.length
  const activeFilters = [
    city !== "all" ? city : null,
    sport !== "all" ? sport : null,
    search ? `“${search}”` : null,
  ].filter(Boolean) as string[]

  function clearFilters() {
    setSearch("")
    setSearchInput("")
    setCity("all")
    setSport("all")
    setDate(today)
  }

  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-14 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <section className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="min-w-0 max-w-2xl">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
              <span className="size-1.5 rounded-full bg-primary" aria-hidden />
              Live availability · Karachi
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">
              Book indoor courts and arenas
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Filter by city, sport and date, then lock a slot in seconds.
            </p>
          </div>

          <div
            role="group"
            aria-label="Search area"
            className="inline-flex max-w-full self-start rounded-lg border border-border/80 bg-card p-1 shadow-xs sm:self-auto"
          >
            <button
              type="button"
              aria-pressed={mode === "nearby"}
              onClick={() => setMode("nearby")}
              className={cn(
                "whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors",
                mode === "nearby"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              Nearby
              <span
                className={cn(
                  "ml-1.5 tabular-nums",
                  mode === "nearby" ? "text-white/80" : "text-muted-foreground",
                )}
              >
                {radiusKm} km
              </span>
            </button>
            <button
              type="button"
              aria-pressed={mode === "all"}
              onClick={() => setMode("all")}
              className={cn(
                "whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors",
                mode === "all"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              All venues
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSearch}
          className="rounded-xl border border-border/80 bg-card p-2.5 shadow-xs transition-[border-color,box-shadow] focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10"
        >
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,0.85fr))_auto]">
            <div className="relative min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={(event) => {
                  setSearchInput(event.target.value)
                  if (!event.target.value.trim()) setSearch("")
                }}
                placeholder="Search venue or area"
                aria-label="Search venue or area"
                className="h-10 pl-9 focus-visible:border-primary/50 focus-visible:ring-primary/20"
              />
            </div>

            <Select value={city} onValueChange={setCity}>
              <SelectTrigger
                className="h-10 w-full min-w-0 focus-visible:border-primary/50 focus-visible:ring-primary/20"
                aria-label="Filter by city"
              >
                <MapPin className="size-3.5 shrink-0 text-muted-foreground" />
                <SelectValue placeholder="City" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All cities</SelectItem>
                {cityOptions.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={sport} onValueChange={setSport} disabled={sportOptions.length === 0}>
              <SelectTrigger
                className="h-10 w-full min-w-0 focus-visible:border-primary/50 focus-visible:ring-primary/20"
                aria-label="Filter by sport"
              >
                <SlidersHorizontal className="size-3.5 shrink-0 text-muted-foreground" />
                <SelectValue placeholder="Sport" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All sports</SelectItem>
                {sportOptions.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="relative min-w-0">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="date"
                value={date}
                min={today}
                onChange={(event) => setDate(event.target.value || today)}
                aria-label="Filter by date"
                className="h-10 pl-9 tabular-nums focus-visible:border-primary/50 focus-visible:ring-primary/20 dark:[color-scheme:dark]"
              />
            </div>

            <Button
              type="submit"
              className="h-10 w-full bg-primary px-5 hover:bg-primary/90 sm:col-span-2 lg:col-span-1"
            >
              <Search className="sm:hidden" />
              Search
            </Button>
          </div>
        </form>
      </section>

      <section className="pt-6">
        {mode === "nearby" && (locationError || origin?.isFallback) ? (
          <Notice
            tone="info"
            title="Using central Karachi"
            className="mb-5"
            action={
              <Button
                size="sm"
                variant="outline"
                onClick={requestLocation}
                disabled={isLocating}
                className="hover:border-primary/40 hover:bg-primary/[0.06] hover:text-primary"
              >
                <LocateFixed />
                {isLocating ? "Locating…" : "Use my location"}
              </Button>
            }
          >
            {locationError ?? "Location access is off, so distances are centred on Karachi."}
          </Notice>
        ) : null}

        {!isSupabaseConfigured() ? (
          <Notice tone="warning" title="Connect your backend" className="mb-5">
            Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to load live venues.
          </Notice>
        ) : null}

        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border/80 pb-2.5">
          <p className="min-w-0 text-xs text-muted-foreground">
            <span className="font-semibold tabular-nums text-foreground">{visibleCount}</span>{" "}
            {visibleCount === 1 ? "venue" : "venues"}
            <span aria-hidden> · </span>
            {formatDate(date)}
            {activeFilters.length > 0 ? (
              <>
                <span aria-hidden> · </span>
                {activeFilters.join(" · ")}
              </>
            ) : null}
          </p>
          {activeFilters.length > 0 || date !== today ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              className="-mr-2 text-muted-foreground transition-colors hover:bg-primary/[0.06] hover:text-primary"
            >
              <X />
              Clear filters
            </Button>
          ) : null}
        </div>

        {activeQuery.isPending ? <LoadingState label="Finding venues" /> : null}
        {activeQuery.isError ? (
          <Notice tone="error" title="Could not load venues">
            {activeQuery.error.message}
          </Notice>
        ) : null}

        {!activeQuery.isPending && !activeQuery.isError && visibleCount === 0 ? (
          <EmptyState
            title="No venues match these filters"
            description={
              isSupabaseConfigured()
                ? "Clear your search or switch city, sport and date to see more venues."
                : "Venue cards will appear once Supabase is connected."
            }
            action={
              <Button
                variant="outline"
                onClick={clearFilters}
                className="hover:border-primary/40 hover:bg-primary/[0.06] hover:text-primary"
              >
                Clear filters
              </Button>
            }
          />
        ) : null}

        {mode === "nearby" && filteredNearby.length > 0 ? (
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-3">
            {filteredNearby.map((venue) => (
              <VenueCard
                key={venue.id}
                venue={venue}
                images={venue.images}
                distanceKm={venue.distanceKm}
                selectedDate={date}
              />
            ))}
          </div>
        ) : null}

        {mode === "all" && filteredAll.length > 0 ? (
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-3">
            {filteredAll.map((venue) => (
              <VenueCard key={venue.id} venue={venue} selectedDate={date} />
            ))}
          </div>
        ) : null}
      </section>
    </main>
  )
}
