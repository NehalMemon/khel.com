import type {
  BookingRow,
  BookingStatus,
  Database,
  HoldSlotResult,
  NearbyVenueRow,
  PaymentStatus,
  ResourceRow,
  SlotRow,
  SlotStatus,
  VenueExtraRow,
  VenueRow,
} from "@/lib/database.types"
import { normalizeError } from "@/lib/errors"
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase-browser"
import { getErrorMessage, getHoldSlotErrorMessage, readVenueImages } from "@/lib/utils"

export type VenueFilters = {
  search?: string
  sport?: string
}

export type PublicVenueRow = Omit<VenueRow, "owner_id">
export type PublicVenueWithResources = PublicVenueRow & {
  resources: ResourceRow[]
}
/** @deprecated Pre-migration alias kept so older imports keep compiling. */
export type PublicVenueWithCourts = PublicVenueWithResources
export type PublicSlotRow = Omit<SlotRow, "held_by" | "held_until">
export type CustomerBookingRow = Omit<
  BookingRow,
  "payment_gateway_ref" | "venue_payout_amount" | "commission_amount_snapshot"
> & {
  venue_name?: string | null
  resource_name?: string | null
  room_name?: string | null
}
export type BookingActionRow = Omit<
  BookingRow,
  "customer_id" | "payment_gateway_ref" | "venue_payout_amount" | "commission_amount_snapshot"
>

/** A public venue plus its PostGIS distance from the user's coordinates. */
export type NearbyVenue = PublicVenueWithResources & {
  distanceKm: number
  images: string[]
}

const publicVenueFields =
  "id, name, slug, description, address, coordinates, area_id, status, avg_rating, amenities, max_advance_booking_days, operating_hours, subscription_tier, avatar_url, business_email, business_phone, business_whatsapp, brand_group_id, created_at, updated_at"
/** Public resource fields; `category` is the display/grouping label. */
const resourceFields =
  "id, venue_id, name, category, hourly_rate, metadata, layout_position, parent_id, is_active, is_zone, container_booking_mode, bundle_discount_type, bundle_discount_value, auto_fallback_on_maintenance, operational_status, sort_order, created_at, updated_at"
const publicSlotFields =
  "id, court_id, date, start_time, end_time, status"
const customerBookingFields =
  "id, booking_ref, booking_source, customer_id, slot_id, resource_id, venue_id, status, payment_status, needs_refund, refund_reason, total_charged, created_at, updated_at, start_time, end_time"
const bookingActionFields =
  "id, booking_ref, booking_source, slot_id, resource_id, venue_id, status, payment_status, needs_refund, refund_reason, total_charged, created_at, updated_at, start_time, end_time"

function requireConfigured(): void {
  if (!isSupabaseConfigured()) {
    throw new Error("Connect Supabase before using live data.")
  }
}

function handleError(error: { message: string; code?: string; details?: string; hint?: string } | null): void {
  if (error) throw normalizeError(error, { source: "supabase_db", operation: "customer_query" })
}

function attachResources(
  venues: PublicVenueRow[],
  resources: ResourceRow[],
): PublicVenueWithResources[] {
  return venues.map((venue) => ({
    ...venue,
    resources: resources.filter((resource) => resource.venue_id === venue.id),
  }))
}

/* -------------------------------------------------------------------------- */
/* Venues (public marketplace)                                                  */
/* -------------------------------------------------------------------------- */

export async function fetchPublishedVenues(
  filters: VenueFilters = {},
): Promise<PublicVenueWithResources[]> {
  if (!isSupabaseConfigured()) return []
  const client = getSupabaseBrowserClient()
  let request = client
    .from("venues")
    .select(publicVenueFields)
    .eq("status", "published")
    .order("avg_rating", { ascending: false })
  const search = filters.search?.trim()
  if (search) {
    // PostgREST `or` takes a comma separated filter list, so commas, percent
    // signs, and parentheses are stripped from user input to avoid injection
    // through the filter string and to keep the pattern valid.
    const safeSearch = search.replace(/[,%()]/g, " ")
    request = request.or(`name.ilike.%${safeSearch}%,address.ilike.%${safeSearch}%`)
  }
  const { data, error } = await request
  handleError(error)
  const venues = (data ?? []) as PublicVenueRow[]
  if (venues.length === 0) return []
  const { data: resourceData, error: resourceError } = await client
    .from("resources")
    .select(resourceFields)
    .in(
      "venue_id",
      venues.map((venue) => venue.id),
    )
  handleError(resourceError)
  return attachResources(venues, (resourceData ?? []) as ResourceRow[]).filter((venue) => {
    if (!filters.sport) return true
    return venue.resources.some(
      (resource) => resource.category?.toLowerCase() === filters.sport?.toLowerCase(),
    )
  })
}

/**
 * Spatial discovery via `public.search_venues_nearby`
 * (migration 20260925141031). The RPC returns published venues within the
 * radius, already ordered by `distance_km`, plus the image list it reads from
 * `amenities->'images'`. Courts are hydrated separately because the RPC does
 * not return them.
 */
export async function fetchNearbyVenues(input: {
  lat: number
  lon: number
  radiusKm: number
}): Promise<NearbyVenue[]> {
  if (!isSupabaseConfigured()) return []
  const client = getSupabaseBrowserClient()
  const { data, error } = await client.rpc("search_venues_nearby", {
    p_lat: input.lat,
    p_lon: input.lon,
    p_radius_km: input.radiusKm,
  })
  handleError(error)
  const rows = (data ?? []) as NearbyVenueRow[]
  if (rows.length === 0) return []
  const { data: venueData, error: venueError } = await client
    .from("venues")
    .select(publicVenueFields)
    .in(
      "id",
      rows.map((row) => row.id),
    )
  handleError(venueError)
  const venuesById = new Map(
    ((venueData ?? []) as PublicVenueRow[]).map((venue) => [venue.id, venue]),
  )
  const ordered = rows
    .map((row) => ({ row, venue: venuesById.get(row.id) }))
    .filter((entry): entry is { row: NearbyVenueRow; venue: PublicVenueRow } =>
      Boolean(entry.venue),
    )
  if (ordered.length === 0) return []
  const { data: resourceData, error: resourceError } = await client
    .from("resources")
    .select(resourceFields)
    .in(
      "venue_id",
      ordered.map((entry) => entry.venue.id),
    )
  handleError(resourceError)
  const allResources = (resourceData ?? []) as ResourceRow[]
  return ordered.map(({ row, venue }) => ({
    ...venue,
    resources: allResources.filter((resource) => resource.venue_id === venue.id),
    distanceKm: Number(row.distance_km),
    // The RPC already projects `amenities->'images'`, so read that column and
    // only fall back to the raw jsonb bag if it is missing.
    images: Array.isArray(row.images) ? toStringList(row.images) : readVenueImages(row.amenities),
  }))
}

function toStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string" && item.length > 0)
}

export async function fetchVenueBySlug(
  slug: string,
): Promise<PublicVenueWithResources | null> {
  if (!isSupabaseConfigured()) return null
  const client = getSupabaseBrowserClient()
  const { data, error } = await client
    .from("venues")
    .select(publicVenueFields)
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle()
  handleError(error)
  if (!data) return null
  const venue = data as PublicVenueRow
  const { data: resourceData, error: resourceError } = await client
    .from("resources")
    .select(resourceFields)
    .eq("venue_id", venue.id)
    .order("name")
  handleError(resourceError)
  return { ...venue, resources: (resourceData ?? []) as ResourceRow[] }
}

/**
 * Every resource of a venue (flat assets + rooms + the assets nested inside
 * those rooms), in one request. The storefront groups the nested rows under
 * their parent for the "movie theater" category view, and the owner timeline
 * renders the same hierarchy.
 */
export async function fetchVenueResources(venueId: string): Promise<ResourceRow[]> {
  if (!isSupabaseConfigured()) return []
  const { data, error } = await getSupabaseBrowserClient()
    .from("resources")
    .select(resourceFields)
    .eq("venue_id", venueId)
    .order("name")
  handleError(error)
  return (data ?? []) as ResourceRow[]
}

/* -------------------------------------------------------------------------- */
/* Slots                                                                        */
/* -------------------------------------------------------------------------- */

export async function fetchSlots(
  courtId: string,
  date: string,
  status?: SlotStatus,
): Promise<PublicSlotRow[]> {
  if (!isSupabaseConfigured()) return []
  let request = getSupabaseBrowserClient()
    .from("slots")
    .select(publicSlotFields)
    .eq("court_id", courtId)
    .eq("date", date)
  if (status) request = request.eq("status", status)
  const { data, error } = await request.order("start_time")
  handleError(error)
  return (data ?? []) as PublicSlotRow[]
}

/**
 * Slots for every court of a venue on one date, in a single request.
 *
 * The booking page needs availability across all the venue's courts at once to
 * pick a default court and to render the grid, so it must not fall back to one
 * request per court. `court_id` is the only venue link on `slots`, so the filter
 * is an `in` over the venue's court ids.
 */
export async function fetchSlotsForCourts(
  courtIds: string[],
  date: string,
  status?: SlotStatus,
): Promise<PublicSlotRow[]> {
  if (!isSupabaseConfigured() || courtIds.length === 0) return []
  let request = getSupabaseBrowserClient()
    .from("slots")
    .select(publicSlotFields)
    .in("court_id", courtIds)
    .eq("date", date)
  if (status) request = request.eq("status", status)
  const { data, error } = await request.order("start_time")
  handleError(error)
  return (data ?? []) as PublicSlotRow[]
}

/**
 * `public.hold_slot` (migration 20260925123004) is the only supported way to
 * reserve inventory. It returns `RETURNS TABLE (slot_id, held_until)`, so the
 * caller keeps its own copy of the selected public slot and only the hold id
 * and backend-issued expiry come back from the call.
 *
 * Raises `Slot is not available`, `Not authenticated`, or
 * `freemium_limit_reached`; the messages are mapped for display.
 */
export async function holdSlot(input: {
  courtId: string
  date: string
  startTime: string
}): Promise<HoldSlotResult> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient().rpc("hold_slot", {
    p_court_id: input.courtId,
    p_date: input.date,
    p_start_time: input.startTime,
  })
  if (error) throw new Error(getHoldSlotErrorMessage(error.message))
  const result = (data ?? []) as HoldSlotResult[]
  const held = result[0]
  if (!held) throw new Error("Slot is not available")
  return held
}

export type PublicVenueExtra = VenueExtraRow & {
  resource_ids: string[]
}

export async function fetchPublicVenueExtras(venueId: string): Promise<PublicVenueExtra[]> {
  if (!isSupabaseConfigured()) return []
  const supabase = getSupabaseBrowserClient()
  const { data: extras, error } = await supabase
    .from("venue_extras")
    .select("id, venue_id, name, description, price, billing_type, scope, is_active, created_at")
    .eq("venue_id", venueId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
  handleError(error)
  if (!extras || extras.length === 0) return []

  const extraIds = extras.map((e) => e.id)
  const { data: links, error: linkError } = await supabase
    .from("resource_extras")
    .select("resource_id, extra_id")
    .in("extra_id", extraIds)
  handleError(linkError)

  const linkMap = new Map<string, string[]>()
  for (const row of links ?? []) {
    const list = linkMap.get(row.extra_id) ?? []
    list.push(row.resource_id)
    linkMap.set(row.extra_id, list)
  }

  return extras.map((extra) => ({
    ...extra,
    resource_ids: linkMap.get(extra.id) ?? [],
  }))
}

export async function holdResourceTime(params: {
  resourceId: string
  startTime: string
  endTime: string
  userId: string
}): Promise<string> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient().rpc("hold_resource_time", {
    p_resource_id: params.resourceId,
    p_start_time: params.startTime,
    p_end_time: params.endTime,
    p_user_id: params.userId,
  })
  if (error) {
    throw new Error(getHoldSlotErrorMessage(error.message))
  }
  if (!data) {
    throw new Error("Could not reserve this time window. Please try again.")
  }
  return data
}

/* -------------------------------------------------------------------------- */
/* Bookings                                                                     */
/* -------------------------------------------------------------------------- */

async function hydrateCustomerBookingDetails(
  rows: CustomerBookingRow[],
): Promise<CustomerBookingRow[]> {
  if (rows.length === 0) return rows
  const client = getSupabaseBrowserClient()
  const venueIds = Array.from(new Set(rows.map((r) => r.venue_id).filter(Boolean)))
  const resourceIds = Array.from(new Set(rows.map((r) => r.resource_id).filter(Boolean)))

  const [venuesRes, resourcesRes] = await Promise.all([
    venueIds.length > 0
      ? client.from("venues").select("id, name").in("id", venueIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    resourceIds.length > 0
      ? client.from("resources").select("id, name, parent_id").in("id", resourceIds)
      : Promise.resolve({
          data: [] as Array<{ id: string; name: string; parent_id: string | null }>,
        }),
  ])

  const venueNameMap = new Map((venuesRes.data ?? []).map((v) => [v.id, v.name]))
  const resourceRows = resourcesRes.data ?? []
  const resourceMap = new Map(resourceRows.map((r) => [r.id, r]))
  const parentIds = Array.from(
    new Set(
      resourceRows
        .map((r) => r.parent_id)
        .filter((pid): pid is string => typeof pid === "string" && pid.length > 0),
    ),
  )

  const parentNameMap = new Map<string, string>()
  if (parentIds.length > 0) {
    const { data: parents } = await client
      .from("resources")
      .select("id, name")
      .in("id", parentIds)
    for (const p of parents ?? []) {
      parentNameMap.set(p.id, p.name)
    }
  }

  return rows.map((row) => {
    const resource = resourceMap.get(row.resource_id)
    return {
      ...row,
      venue_name: venueNameMap.get(row.venue_id) ?? null,
      resource_name: resource?.name ?? null,
      room_name: resource?.parent_id ? (parentNameMap.get(resource.parent_id) ?? null) : null,
    }
  })
}

export async function fetchCustomerBookings(userId: string): Promise<CustomerBookingRow[]> {
  if (!isSupabaseConfigured()) return []
  const { data, error } = await getSupabaseBrowserClient()
    .from("bookings")
    .select(customerBookingFields)
    .eq("customer_id", userId)
    .order("created_at", { ascending: false })
  handleError(error)
  return hydrateCustomerBookingDetails((data ?? []) as CustomerBookingRow[])
}

/**
 * A single booking by its `booking_ref`, scoped to the signed-in customer.
 * `booking_ref` is UNIQUE, and the `customer_id` filter keeps the row-level
 * policy honest even if a ref is guessed. The confirmation page polls this to
 * watch `payment_status` move from `pending` to `paid`/`failed`.
 */
export async function fetchCustomerBookingByRef(
  userId: string,
  bookingRef: string,
): Promise<CustomerBookingRow | null> {
  if (!isSupabaseConfigured()) return null
  const { data, error } = await getSupabaseBrowserClient()
    .from("bookings")
    .select(customerBookingFields)
    .eq("customer_id", userId)
    .eq("booking_ref", bookingRef)
    .maybeSingle()
  handleError(error)
  if (!data) return null
  const [hydrated] = await hydrateCustomerBookingDetails([data as CustomerBookingRow])
  return hydrated ?? null
}

async function setBookingStatus(
  bookingId: string,
  status: BookingStatus,
  expectedStatus: BookingStatus,
): Promise<BookingActionRow> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient()
    .from("bookings")
    .update({ status })
    .eq("id", bookingId)
    .eq("status", expectedStatus)
    .select(bookingActionFields)
    .single()
  handleError(error)
  return data as BookingActionRow
}

export function cancelCustomerBooking(bookingId: string): Promise<BookingActionRow> {
  return setBookingStatus(bookingId, "cancelled_by_customer", "confirmed")
}

export type BookingFilters = {
  status?: BookingStatus
  paymentStatus?: PaymentStatus
}

export type AvailableTimeChip = {
  time: string
  available_inventory: number
}

export async function fetchAvailableTimeChips(input: {
  venueId: string
  category: string
  targetDate: string
}): Promise<AvailableTimeChip[]> {
  if (!isSupabaseConfigured()) return []
  const { data, error } = await getSupabaseBrowserClient().rpc("get_available_time_chips", {
    p_venue_id: input.venueId,
    p_category: input.category,
    p_target_date: input.targetDate,
  })
  handleError(error)
  if (!data) return []
  if (Array.isArray(data)) {
    return data as AvailableTimeChip[]
  }
  if (typeof data === "object") {
    // Could be returned as JSON object in some cases
    return data as unknown as AvailableTimeChip[]
  }
  return []
}

/**
 * `hold_logs` is resource + time range based since `20261027180200`: the old
 * `slot_id` column was dropped, so reading it back made the whole query fail.
 */
export type HoldLogRow = {
  id: string
  user_id: string
  resource_id: string
  start_time: string
  end_time: string
  created_at: string
}

export async function fetchHoldLogs(userId: string, limit = 10): Promise<HoldLogRow[]> {
  if (!isSupabaseConfigured()) return []
  const { data, error } = await getSupabaseBrowserClient()
    .from("hold_logs")
    .select("id, user_id, resource_id, start_time, end_time, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit)
  handleError(error)
  return (data ?? []) as HoldLogRow[]
}

export async function fetchHoldLogsCountThisWeek(userId: string): Promise<number> {
  if (!isSupabaseConfigured()) return 0
  const now = new Date()
  const startOfWeek = new Date(now)
  startOfWeek.setDate(now.getDate() - now.getDay())
  startOfWeek.setHours(0, 0, 0, 0)
  const { data, error } = await getSupabaseBrowserClient()
    .from("hold_logs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", startOfWeek.toISOString())
  if (error) return 0
  return data?.length ?? 0
}

export type QueryError = { message: string }

export function formatQueryError(error: unknown): string {
  return getErrorMessage(error)
}

export type DatabaseSchema = Database
export type SlotStatusValue = SlotStatus
