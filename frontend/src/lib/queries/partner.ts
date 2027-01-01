import {
  WEEKDAYS,
  type BookingRow,
  type BookingStatus,
  type Json,
  type ResourceInsert,
  type ResourceRow,
  type ResourceUpdate,
  type SlotInsert,
  type SlotRow,
  type SlotStatus,
  type UserRole,
  type VenueExtraInsert,
  type VenueExtraRow,
  type VenueExtraUpdate,
  type VenueInsert,
  type VenueRow,
  type VenueUpdate,
  type WeeklyOperatingHours,
} from "@/lib/database.types"
import { AppError, fetchJson, invokeEdgeFunction, normalizeError } from "@/lib/errors"
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase-browser"
import type { PartnerPermission } from "@/lib/partner-permissions"
import {
  formatDateTimePKT,
  getErrorMessage,
  readVenueImages,
  withVenueImages,
} from "@/lib/utils"

/* -------------------------------------------------------------------------- */
/* Select field lists — must match the columns that actually exist            */
/* -------------------------------------------------------------------------- */

const venueFieldsCore =
  "id, owner_id, name, slug, description, address, coordinates, latitude, longitude, area_id, status, avg_rating, amenities, max_advance_booking_days, operating_hours, subscription_tier, avatar_url, business_email, business_phone, business_whatsapp, brand_group_id, created_at, updated_at"
const venueFields = `${venueFieldsCore}, banner_url`
const resourceFieldsCore =
  "id, venue_id, name, category, hourly_rate, metadata, parent_id, is_active, is_zone, container_booking_mode, bundle_discount_type, bundle_discount_value, auto_fallback_on_maintenance, operational_status, sort_order, created_at, updated_at"
const resourceFields = `${resourceFieldsCore}, layout_position`

function isMissingColumnError(error: { message?: string } | null, column: string): boolean {
  if (!error?.message) return false
  return error.message.toLowerCase().includes(column.toLowerCase())
}
const slotFields = "id, court_id, date, start_time, end_time, status, held_by, held_until"
const partnerBookingFields =
  "id, booking_ref, booking_source, customer_id, check_in_method, checked_in_at, checked_in_by, slot_id, resource_id, venue_id, status, payment_status, needs_refund, refund_reason, total_charged, venue_payout_amount, start_time, end_time, created_at, updated_at"

export type VenueWithResources = VenueRow & { resources: ResourceRow[] }
/** @deprecated Pre-migration alias kept so older imports keep compiling. */
export type VenueWithCourts = VenueWithResources
export type PublicSlotRow = Omit<SlotRow, "held_by" | "held_until">
export type PartnerBookingRow = Omit<
  BookingRow,
  "payment_gateway_ref" | "commission_amount_snapshot" | "check_in_code"
> & {
  customer_name?: string | null
  customer_phone?: string | null
}

export interface VerifiedCheckInPreview {
  id: string
  booking_ref: string
  venue_id: string
  resource_id: string | null
  customer_name: string | null
  customer_phone: string | null
  start_time: string | null
  end_time: string | null
  total_charged: number
  status: BookingStatus
  payment_status: BookingRow["payment_status"]
  checked_in_at: string | null
  check_in_method: string | null
}

export type VerifyOnlineCheckInResult =
  | { ok: true; booking: VerifiedCheckInPreview }
  | { ok: false; status: number; code: string; error: string }

/** Venue-owner-writable columns. `status` is intentionally excluded. */
export type PartnerVenueValues = Omit<VenueInsert, "owner_id" | "status">
export type PartnerSlotValues = Pick<SlotInsert, "court_id" | "date" | "start_time" | "end_time">

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

function requireConfigured(): void {
  if (!isSupabaseConfigured()) {
    throw new Error("Connect Supabase before using live data.")
  }
}

function handleError(error: { message: string; code?: string; details?: string; hint?: string } | null): void {
  if (error) throw normalizeError(error, { source: "supabase_db", operation: "partner_query" })
}

/**
 * `venues.amenities` is a jsonb bag that also stores the venue image list
 * (`amenities->'images'`, which is what `search_venues_nearby` reads back).
 * `readVenueImages` / `withVenueImages` live in `utils` so the customer app can
 * use the same reader for venue cards.
 */
export { readVenueImages, withVenueImages }

/* -------------------------------------------------------------------------- */
/* Venues                                                                      */
/* -------------------------------------------------------------------------- */

export async function fetchOwnedVenues(ownerId: string): Promise<VenueWithResources[]> {
  if (!isSupabaseConfigured()) return []
  const client = getSupabaseBrowserClient()
  let venueRes = await client
    .from("venues")
    .select(venueFields)
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: false })
  if (isMissingColumnError(venueRes.error, "banner_url")) {
    venueRes = (await client
      .from("venues")
      .select(venueFieldsCore)
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false })) as typeof venueRes
  }
  handleError(venueRes.error)
  const venues = (venueRes.data ?? []) as VenueRow[]
  if (venues.length === 0) return []
  const venueIds = venues.map((venue) => venue.id)
  let resQuery = await client
    .from("resources")
    .select(resourceFields)
    .in("venue_id", venueIds)
    .order("name")
  if (isMissingColumnError(resQuery.error, "layout_position")) {
    resQuery = (await client
      .from("resources")
      .select(resourceFieldsCore)
      .in("venue_id", venueIds)
      .order("name")) as typeof resQuery
  }
  handleError(resQuery.error)
  const resources = (resQuery.data ?? []) as ResourceRow[]
  return venues.map((venue) => ({
    ...venue,
    resources: resources.filter((resource) => resource.venue_id === venue.id),
  }))
}

export async function createVenue(
  ownerId: string,
  values: PartnerVenueValues,
): Promise<VenueRow> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient()
    .from("venues")
    .insert({ ...values, owner_id: ownerId, status: "draft" })
    .select(venueFields)
    .single()
  handleError(error)
  return data as VenueRow
}

export async function updateVenue(venueId: string, values: VenueUpdate): Promise<VenueRow> {
  requireConfigured()
  // Ownership is enforced by the `owners_update_own_venues` RLS policy, which
  // is the authorization boundary. No client-side owner check is needed.
  const { data, error } = await getSupabaseBrowserClient()
    .from("venues")
    .update(values)
    .eq("id", venueId)
    .select(venueFields)
    .single()
  handleError(error)
  return data as VenueRow
}

/**
 * `draft -> submitted` only. Every later transition (under_review, approved,
 * published, rejected, suspended, archived) is owned by the platform team, so
 * the client never writes those directly.
 */
export async function submitVenueForReview(venueId: string): Promise<VenueRow> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient()
    .from("venues")
    .update({ status: "submitted" })
    .eq("id", venueId)
    .eq("status", "draft")
    .select(venueFields)
    .single()
  handleError(error)
  return data as VenueRow
}

const TIME_24H_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

export function parseWeeklyOperatingHours(raw: unknown): WeeklyOperatingHours {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const record = raw as Record<string, unknown>
  const parsed: WeeklyOperatingHours = {}
  for (const day of WEEKDAYS) {
    const entry = record[day]
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const open = (entry as Record<string, unknown>).open
      const close = (entry as Record<string, unknown>).close
      if (typeof open === "string" && typeof close === "string") {
        parsed[day] = { open, close }
        continue
      }
    }
    parsed[day] = null
  }
  return parsed
}

export function hasValidOperatingHours(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false
  const record = raw as Record<string, unknown>
  const allowedDays = new Set<string>(WEEKDAYS)
  let openDays = 0

  for (const [key, entry] of Object.entries(record)) {
    if (!allowedDays.has(key)) return false
    if (entry === null || entry === undefined) continue
    if (typeof entry !== "object" || Array.isArray(entry)) return false
    const rec = entry as Record<string, unknown>
    const open = rec.open
    const close = rec.close
    const is24h = Boolean(rec.is_24h)
    if (
      typeof open !== "string" ||
      typeof close !== "string" ||
      !TIME_24H_RE.test(open) ||
      !TIME_24H_RE.test(close) ||
      (open === close && !is24h)
    ) {
      return false
    }
    openDays += 1
  }

  return openDays > 0
}

export async function updateVenueOperatingHours(
  venueId: string,
  operatingHours: WeeklyOperatingHours,
): Promise<VenueRow> {
  requireConfigured()
  if (!hasValidOperatingHours(operatingHours)) {
    throw new Error("Enable at least one open day with valid opening and closing times.")
  }
  const payload: Record<string, Json> = {}
  for (const day of WEEKDAYS) {
    const entry = operatingHours[day]
    if (!entry) continue
    const is24h = Boolean((entry as { is_24h?: boolean }).is_24h)
    if (TIME_24H_RE.test(entry.open) && TIME_24H_RE.test(entry.close) && (entry.open !== entry.close || is24h)) {
      payload[day] = is24h
        ? { open: entry.open, close: entry.close, is_24h: true }
        : { open: entry.open, close: entry.close }
    }
  }
  const { data, error } = await getSupabaseBrowserClient()
    .from("venues")
    .update({ operating_hours: payload })
    .eq("id", venueId)
    .select(venueFields)
    .single()
  handleError(error)
  return data as VenueRow
}

export async function publishVenue(venueId: string): Promise<VenueRow> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient()
    .from("venues")
    .update({ status: "published" })
    .eq("id", venueId)
    .eq("status", "draft")
    .select(venueFields)
    .single()
  handleError(error)
  return data as VenueRow
}

/* -------------------------------------------------------------------------- */
/* Resources (universal inventory: flat assets + nested rooms/zones)           */
/* -------------------------------------------------------------------------- */

/**
 * Creates one inventory row. `parent_id` is what makes a resource "nested":
 * leave it `null` for a flat asset (or a new room/zone), or pass a room's id to
 * place the asset inside that room. The customer never picks the specific row —
 * the storefront auto-assigns whichever row in the category is free.
 */
export async function createResource(values: ResourceInsert): Promise<ResourceRow> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient()
    .from("resources")
    .insert(values)
    .select(resourceFields)
    .single()
  handleError(error)
  return data as ResourceRow
}

export async function updateResource(
  resourceId: string,
  values: ResourceUpdate,
): Promise<ResourceRow> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient()
    .from("resources")
    .update(values)
    .eq("id", resourceId)
    .select(resourceFields)
    .single()
  handleError(error)
  return data as ResourceRow
}

/** Remove an asset or room. Children cascade via the `parent_id` FK. */
export async function deleteResource(resourceId: string): Promise<void> {
  requireConfigured()
  const { error } = await getSupabaseBrowserClient()
    .from("resources")
    .delete()
    .eq("id", resourceId)
  handleError(error)
}

/* -------------------------------------------------------------------------- */
/* Slots / availability                                                        */
/* -------------------------------------------------------------------------- */

export async function fetchSlots(courtId: string, date: string): Promise<PublicSlotRow[]> {
  if (!isSupabaseConfigured()) return []
  const { data, error } = await getSupabaseBrowserClient()
    .from("slots")
    .select("id, court_id, date, start_time, end_time, status")
    .eq("court_id", courtId)
    .eq("date", date)
    .order("start_time")
  handleError(error)
  return (data ?? []) as PublicSlotRow[]
}

/** Owner schedule view needs the hold metadata to explain stuck slots. */
export async function fetchOwnerSlots(courtId: string, date: string): Promise<SlotRow[]> {
  if (!isSupabaseConfigured()) return []
  const { data, error } = await getSupabaseBrowserClient()
    .from("slots")
    .select(slotFields)
    .eq("court_id", courtId)
    .eq("date", date)
    .order("start_time")
  handleError(error)
  return (data ?? []) as SlotRow[]
}

/**
 * Bulk-generate inventory. Relies on the unique index on
 * `(court_id, date, start_time)` to make this idempotent, so re-running the
 * generator for the same day never duplicates slots.
 */
export async function createSlots(values: PartnerSlotValues[]): Promise<SlotRow[]> {
  requireConfigured()
  if (values.length === 0) return []
  const { data, error } = await getSupabaseBrowserClient()
    .from("slots")
    .upsert(values, { onConflict: "court_id,date,start_time", ignoreDuplicates: true })
    .select(slotFields)
  handleError(error)
  return (data ?? []) as SlotRow[]
}

/**
 * Owners may only move inventory between the operator-controlled states.
 * `held` and `booked` are never writable from the client: `held` is owned by
 * the `hold_slot` RPC and `booked` by the payment webhook.
 */
export type OwnerSlotStatus = Extract<SlotStatus, "available" | "blocked" | "maintenance">

export async function setOwnerSlotStatus(
  slotId: string,
  status: OwnerSlotStatus,
  expectedStatus: OwnerSlotStatus,
): Promise<SlotRow> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient()
    .from("slots")
    .update({ status })
    .eq("id", slotId)
    .eq("status", expectedStatus)
    .select(slotFields)
    .single()
  handleError(error)
  return data as SlotRow
}

/* -------------------------------------------------------------------------- */
/* Bookings                                                                    */
/* -------------------------------------------------------------------------- */

async function hydratePartnerBookingProfiles(
  rows: PartnerBookingRow[],
): Promise<PartnerBookingRow[]> {
  const customerIds = Array.from(
    new Set(
      rows
        .map((r) => r.customer_id)
        .filter((cid): cid is string => typeof cid === "string" && cid.length > 0),
    ),
  )
  if (customerIds.length === 0) return rows
  const { data: profiles } = await getSupabaseBrowserClient()
    .from("profiles")
    .select("id, name, phone")
    .in("id", customerIds)
  const profileMap = new Map(
    (profiles ?? []).map((p) => [p.id, { name: p.name, phone: p.phone }]),
  )
  return rows.map((row) => {
    const profile = row.customer_id ? profileMap.get(row.customer_id) : undefined
    const rawPhone = profile?.phone ?? null
    return {
      ...row,
      customer_name: profile?.name?.trim() || null,
      customer_phone: rawPhone && !rawPhone.startsWith("pending-") ? rawPhone : null,
    }
  })
}

export async function fetchBookingsForVenues(venueIds: string[]): Promise<PartnerBookingRow[]> {
  const validIds = venueIds.filter((id) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
  )
  if (!isSupabaseConfigured() || validIds.length === 0) return []
  const { data, error } = await getSupabaseBrowserClient()
    .from("bookings")
    .select(partnerBookingFields)
    .in("venue_id", validIds)
    .order("created_at", { ascending: false })
  handleError(error)
  return hydratePartnerBookingProfiles((data ?? []) as PartnerBookingRow[])
}

export async function fetchOwnedBookings(ownerId: string): Promise<PartnerBookingRow[]> {
  const venues = await fetchOwnedVenues(ownerId)
  return fetchBookingsForVenues(venues.map((venue) => venue.id))
}

export type VenueAnalyticsSummary = {
  total_earnings_pkr: number
  extras_earnings_pkr: number
  total_bookings: number
  completed_bookings?: number
  cancelled_bookings: number
  no_show_bookings?: number
  online_bookings_count?: number
  online_revenue_pkr?: number
  walk_in_bookings_count?: number
  walk_in_revenue_pkr?: number
  platform_fee_rate?: number
  platform_fee_pkr?: number
  net_payout_pkr?: number
  settled_payout_pkr?: number
  avg_booking_value_pkr: number
  active_units_count: number
  maintenance_units_count: number
}

export type PayoutStatus = "pending" | "processing" | "paid" | "failed"

export type PartnerPayoutRow = {
  id: string
  venue_id: string
  owner_id: string
  period_start: string
  period_end: string
  gross_amount: number
  platform_fee: number
  net_amount: number
  currency: string
  status: PayoutStatus
  payout_method: string | null
  reference_code: string | null
  paid_at: string | null
  created_at: string
}

export async function fetchPartnerPayouts(venueIds: string[]): Promise<PartnerPayoutRow[]> {
  const validIds = venueIds.filter((id) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
  )
  if (!isSupabaseConfigured() || validIds.length === 0) return []
  const { data, error } = await getSupabaseBrowserClient()
    .from("partner_payouts")
    .select(
      "id, venue_id, owner_id, period_start, period_end, gross_amount, platform_fee, net_amount, currency, status, payout_method, reference_code, paid_at, created_at",
    )
    .in("venue_id", validIds)
    .order("period_start", { ascending: false })
  handleError(error)
  return (data ?? []).map((row) => ({
    ...row,
    gross_amount: Number(row.gross_amount ?? 0),
    platform_fee: Number(row.platform_fee ?? 0),
    net_amount: Number(row.net_amount ?? 0),
    status:
      row.status === "processing" || row.status === "paid" || row.status === "failed"
        ? row.status
        : "pending",
  }))
}

export type VenueAnalyticsDailyPoint = {
  date: string
  earnings_pkr: number
  bookings_count: number
}

export type VenueAnalyticsHourPoint = {
  hour: number
  bookings_count: number
  earnings_pkr: number
}

export type VenueAnalyticsCategoryPoint = {
  category: string
  bookings_count: number
  earnings_pkr: number
}

export type VenueAnalyticsTopResource = {
  resource_id: string
  name: string
  category: string
  is_zone: boolean
  bookings_count: number
  booked_hours: number
  earnings_pkr: number
}

export type VenueAnalyticsResponse = {
  summary: VenueAnalyticsSummary
  daily_trend: VenueAnalyticsDailyPoint[]
  peak_hours: VenueAnalyticsHourPoint[]
  category_breakdown: VenueAnalyticsCategoryPoint[]
  top_resources: VenueAnalyticsTopResource[]
}

export async function fetchVenueAnalytics(params: {
  venueId: string
  startTs: string
  endTs: string
}): Promise<VenueAnalyticsResponse> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient().rpc("get_venue_analytics", {
    p_venue_id: params.venueId,
    p_start_ts: params.startTs,
    p_end_ts: params.endTs,
  })
  handleError(error)
  return data as unknown as VenueAnalyticsResponse
}

/* -------------------------------------------------------------------------- */
/* RAM RBAC & Audit Logs                                                       */
/* -------------------------------------------------------------------------- */

export type MyVenuePermissions = {
  is_owner: boolean
  role_name: string
  permissions: PartnerPermission[]
}

export async function fetchMyVenuePermissions(venueId: string): Promise<MyVenuePermissions> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient().rpc("get_my_venue_permissions", {
    p_venue_id: venueId,
  })
  handleError(error)
  const raw = (data ?? {}) as {
    is_owner?: boolean
    role_name?: string
    permissions?: string[]
  }
  return {
    is_owner: Boolean(raw.is_owner),
    role_name: raw.role_name ?? "Guest",
    permissions: Array.isArray(raw.permissions) ? (raw.permissions as PartnerPermission[]) : [],
  }
}

export type VenueRoleRow = {
  id: string
  venue_id: string | null
  name: string
  slug: string
  is_system_preset: boolean
  permissions: PartnerPermission[]
  created_at: string
}

export async function fetchVenueRoles(venueId: string): Promise<VenueRoleRow[]> {
  if (!isSupabaseConfigured()) return []
  const { data, error } = await getSupabaseBrowserClient()
    .from("venue_roles")
    .select("id, venue_id, name, slug, is_system_preset, permissions, created_at")
    .or(`venue_id.is.null,venue_id.eq.${venueId}`)
    .order("is_system_preset", { ascending: false })
    .order("name", { ascending: true })
  handleError(error)
  return (data ?? []).map((row) => ({
    ...row,
    permissions: Array.isArray(row.permissions) ? (row.permissions as PartnerPermission[]) : [],
  }))
}

export async function saveVenueCustomRole(params: {
  id?: string
  venueId: string
  name: string
  permissions: PartnerPermission[]
}): Promise<VenueRoleRow> {
  requireConfigured()
  const slug = params.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "")

  if (params.id) {
    const { data, error } = await getSupabaseBrowserClient()
      .from("venue_roles")
      .update({
        name: params.name.trim(),
        slug: slug || "custom-role",
        permissions: params.permissions,
      })
      .eq("id", params.id)
      .select("id, venue_id, name, slug, is_system_preset, permissions, created_at")
      .single()
    handleError(error)
    return {
      ...data!,
      permissions: Array.isArray(data?.permissions)
        ? (data.permissions as PartnerPermission[])
        : [],
    }
  }

  const { data, error } = await getSupabaseBrowserClient()
    .from("venue_roles")
    .insert({
      venue_id: params.venueId,
      name: params.name.trim(),
      slug: slug || `custom-${Date.now()}`,
      is_system_preset: false,
      permissions: params.permissions,
    })
    .select("id, venue_id, name, slug, is_system_preset, permissions, created_at")
    .single()
  handleError(error)
  return {
    ...data!,
    permissions: Array.isArray(data?.permissions)
      ? (data.permissions as PartnerPermission[])
      : [],
  }
}

export async function deleteVenueCustomRole(roleId: string): Promise<void> {
  requireConfigured()
  const { error } = await getSupabaseBrowserClient()
    .from("venue_roles")
    .delete()
    .eq("id", roleId)
  handleError(error)
}

export type VenueMemberWithDetails = {
  id: string
  venue_id: string
  user_id: string
  role_id: string
  is_active: boolean
  created_at: string
  role_name: string
  is_system_preset: boolean
  user_name: string | null
  user_email: string | null
  user_avatar: string | null
}

export async function fetchVenueMembers(venueId: string): Promise<VenueMemberWithDetails[]> {
  if (!isSupabaseConfigured()) return []
  const supabase = getSupabaseBrowserClient()
  const { data: members, error } = await supabase
    .from("venue_members")
    .select("id, venue_id, user_id, role_id, is_active, created_at")
    .eq("venue_id", venueId)
    .order("created_at", { ascending: true })
  handleError(error)
  if (!members || members.length === 0) return []

  const userIds = Array.from(new Set(members.map((m) => m.user_id)))
  const roleIds = Array.from(new Set(members.map((m) => m.role_id)))

  const [{ data: profiles }, { data: roles }] = await Promise.all([
    supabase.from("profiles").select("id, name, email, avatar_url").in("id", userIds),
    supabase.from("venue_roles").select("id, name, is_system_preset").in("id", roleIds),
  ])

  const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]))
  const roleMap = new Map((roles ?? []).map((r) => [r.id, r]))

  return members.map((m) => {
    const prof = profileMap.get(m.user_id)
    const role = roleMap.get(m.role_id)
    return {
      ...m,
      role_name: role?.name ?? "Staff",
      is_system_preset: role?.is_system_preset ?? false,
      user_name: prof?.name ?? null,
      user_email: prof?.email ?? null,
      user_avatar: prof?.avatar_url ?? null,
    }
  })
}

export async function addVenueMemberByEmail(params: {
  venueId: string
  email: string
  roleId: string
  invitedBy: string
}): Promise<void> {
  requireConfigured()
  const supabase = getSupabaseBrowserClient()
  const { data: profile, error: profErr } = await supabase
    .from("profiles")
    .select("id")
    .ilike("email", params.email.trim())
    .maybeSingle()
  handleError(profErr)

  if (!profile) {
    throw new Error("No Khel.com user found with that email address.")
  }

  const { error } = await supabase.from("venue_members").insert({
    venue_id: params.venueId,
    user_id: profile.id,
    role_id: params.roleId,
    invited_by: params.invitedBy,
    is_active: true,
  })
  handleError(error)
}

export async function updateVenueMember(params: {
  memberId: string
  roleId?: string
  isActive?: boolean
}): Promise<void> {
  requireConfigured()
  const patch: { role_id?: string; is_active?: boolean } = {}
  if (params.roleId !== undefined) patch.role_id = params.roleId
  if (params.isActive !== undefined) patch.is_active = params.isActive

  const { error } = await getSupabaseBrowserClient()
    .from("venue_members")
    .update(patch)
    .eq("id", params.memberId)
  handleError(error)
}

export async function removeVenueMember(memberId: string): Promise<void> {
  requireConfigured()
  const { error } = await getSupabaseBrowserClient()
    .from("venue_members")
    .delete()
    .eq("id", memberId)
  handleError(error)
}

export type VenueAuditLogEntry = {
  id: string
  venue_id: string
  actor_id: string | null
  actor_name: string | null
  actor_email: string | null
  action: string
  entity_type: string
  entity_id: string | null
  metadata: Record<string, unknown>
  created_at: string
}

export async function fetchVenueAuditLogs(params: {
  venueId: string
  limit?: number
}): Promise<VenueAuditLogEntry[]> {
  if (!isSupabaseConfigured()) return []
  const supabase = getSupabaseBrowserClient()
  const { data: logs, error } = await supabase
    .from("venue_audit_logs")
    .select("id, venue_id, actor_id, action, entity_type, entity_id, metadata, created_at")
    .eq("venue_id", params.venueId)
    .order("created_at", { ascending: false })
    .limit(params.limit ?? 100)
  handleError(error)
  if (!logs || logs.length === 0) return []

  const actorIds = Array.from(
    new Set(logs.map((l) => l.actor_id).filter((id): id is string => Boolean(id))),
  )
  const profileMap = new Map<string, { name: string | null; email: string | null }>()
  if (actorIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, name, email")
      .in("id", actorIds)
    for (const p of profiles ?? []) {
      profileMap.set(p.id, { name: p.name, email: p.email })
    }
  }

  return logs.map((log) => {
    const actor = log.actor_id ? profileMap.get(log.actor_id) : undefined
    return {
      ...log,
      actor_name: actor?.name ?? null,
      actor_email: actor?.email ?? null,
      metadata:
        log.metadata && typeof log.metadata === "object" && !Array.isArray(log.metadata)
          ? (log.metadata as Record<string, unknown>)
          : {},
    }
  })
}

/**
 * Bookings for one venue on one date, for the timeline POS grid. Kept as its
 * own query so the walk-in view refreshes on its own cadence instead of
 * invalidating the owner's whole booking list.
 */
export async function fetchVenueBookings(
  venueId: string,
  date: string,
): Promise<PartnerBookingRow[]> {
  if (!isSupabaseConfigured()) return []
  const { data, error } = await getSupabaseBrowserClient()
    .from("bookings")
    .select(partnerBookingFields)
    .eq("venue_id", venueId)
    .neq("status", "cancelled_by_customer")
    .neq("status", "cancelled_by_venue")
    .neq("status", "expired")
    .order("created_at", { ascending: true })
  handleError(error)
  // Legacy (slot-based) bookings have no `start_time`; they are filtered out
  // of the timeline rather than guessed at. `date` filters the dynamic
  // start_time window below.
  const dayStart = `${date}T00:00:00`
  const dayEnd = `${date}T23:59:59`
  const filtered = ((data ?? []) as PartnerBookingRow[]).filter((booking) => {
    if (!booking.start_time) return false
    return booking.start_time >= dayStart && booking.start_time <= dayEnd
  })
  return hydratePartnerBookingProfiles(filtered)
}

export type WalkInBookingValues = {
  venueId: string
  resourceId: string
  /** `HH:MM` on `date`, local time. */
  startTime: string
  /** `HH:MM` on `date`, local time, strictly after `startTime`. */
  endTime: string
  date: string
  customerName?: string
}

/**
 * Rapid walk-in block. The timeline POS creates the booking record directly —
 * no Safepay session — which simply occupies the time on the grid. The signed-in
 * owner is recorded as `customer_id` because the `Customers can insert bookings`
 * RLS policy only allows inserts where `customer_id = auth.uid()`; the block
 * reserves the time, and the guest's name stays at the venue's door register.
 */
export async function createWalkInBooking(
  ownerId: string,
  values: WalkInBookingValues,
): Promise<PartnerBookingRow> {
  requireConfigured()
  const suffix = Math.random().toString(36).substring(2, 7).toUpperCase()
  const { data, error } = await getSupabaseBrowserClient()
    .from("bookings")
    .insert({
      booking_ref: `KHEL-W-${suffix}`,
      booking_source: "walk_in",
      customer_id: ownerId,
      venue_id: values.venueId,
      resource_id: values.resourceId,
      slot_id: null,
      status: "confirmed",
      payment_status: "pending",
      total_charged: 0,
      venue_payout_amount: 0,
      commission_amount_snapshot: 0,
      start_time: `${values.date}T${values.startTime}:00`,
      end_time: `${values.date}T${values.endTime}:00`,
    })
    .select(partnerBookingFields)
    .single()
  handleError(error)
  return data as PartnerBookingRow
}

/**
 * Venue owners may transition bookings out of `confirmed` only, matching the
 * `owners_update_own_venue_bookings` RLS policy.
 */
async function setBookingStatus(
  bookingId: string,
  status: BookingStatus,
  allowedFrom: BookingStatus[] = ["confirmed"],
): Promise<PartnerBookingRow> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient()
    .from("bookings")
    .update({ status })
    .eq("id", bookingId)
    .in("status", allowedFrom)
    .select(partnerBookingFields)
    .single()
  handleError(error)
  return data as PartnerBookingRow
}

export function markBookingNoShow(bookingId: string): Promise<PartnerBookingRow> {
  return setBookingStatus(bookingId, "no_show", ["confirmed", "pending"])
}

export function markBookingCompleted(bookingId: string): Promise<PartnerBookingRow> {
  return setBookingStatus(bookingId, "completed", ["confirmed", "checked_in"])
}

export function cancelBookingByVenue(bookingId: string): Promise<PartnerBookingRow> {
  return setBookingStatus(bookingId, "cancelled_by_venue", ["pending", "confirmed", "checked_in"])
}

export interface CheckInEligibilityFields {
  booking_ref: string
  booking_source: string | null
  status: BookingStatus
  payment_status: BookingRow["payment_status"]
  needs_refund?: boolean | null
  checked_in_at: string | null
}

/** Returns a user-facing reason if a booking cannot be checked in by staff, or null when eligible. */
export function getCheckInBlockReason(
  booking: CheckInEligibilityFields,
): { message: string; httpStatus: number } | null {
  if (booking.booking_source !== "walk_in" && booking.payment_status !== "paid") {
    return {
      message: "Payment has not been completed for this online booking.",
      httpStatus: 400,
    }
  }
  if (booking.needs_refund) {
    return {
      message: "This booking is flagged for refund and cannot be checked in.",
      httpStatus: 400,
    }
  }
  if (booking.status === "checked_in" || Boolean(booking.checked_in_at)) {
    const checkedAt = booking.checked_in_at ? ` (${formatDateTimePKT(booking.checked_in_at)})` : ""
    return {
      message: `Booking ${booking.booking_ref} is already checked in${checkedAt}.`,
      httpStatus: 409,
    }
  }
  if (booking.status === "no_show") {
    return {
      message: `Booking ${booking.booking_ref} cannot be checked in — it was marked as no-show (check-in window passed).`,
      httpStatus: 409,
    }
  }
  if (booking.status === "completed") {
    return {
      message: `Booking ${booking.booking_ref} is already completed.`,
      httpStatus: 409,
    }
  }
  if (booking.status === "cancelled_by_customer" || booking.status === "cancelled_by_venue") {
    return {
      message: `Booking ${booking.booking_ref} was cancelled and cannot be checked in.`,
      httpStatus: 409,
    }
  }
  if (booking.status === "expired") {
    return {
      message: `Booking ${booking.booking_ref} expired and cannot be checked in.`,
      httpStatus: 409,
    }
  }
  if (booking.status !== "confirmed") {
    return {
      message: `Booking ${booking.booking_ref} cannot be checked in (status: ${booking.status.replaceAll("_", " ")}).`,
      httpStatus: 409,
    }
  }
  return null
}

export async function verifyOnlineBookingCheckIn(input: {
  venueId: string
  code: string
  confirm: boolean
}): Promise<VerifyOnlineCheckInResult> {
  requireConfigured()
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase.rpc("verify_online_booking_check_in" as never, {
    p_venue_id: input.venueId,
    p_code: input.code.trim().toUpperCase(),
    p_confirm: input.confirm,
  } as never)
  if (error) {
    throw normalizeError(error, {
      source: "supabase_db",
      operation: "verify_online_booking_check_in",
    })
  }
  const result = data as unknown as VerifyOnlineCheckInResult | null
  if (!result || typeof result !== "object" || typeof result.ok !== "boolean") {
    return {
      ok: false,
      status: 500,
      code: "invalid_response",
      error: "Unexpected response from check-in verification.",
    }
  }
  return result
}

export async function checkInBooking(input: {
  bookingId: string
  checkInCode?: string | null
  checkedInBy?: string | null
  method?: "staff_code" | "staff_manual"
}): Promise<PartnerBookingRow> {
  requireConfigured()
  const supabase = getSupabaseBrowserClient()

  const { data, error } = await supabase
    .from("bookings")
    .update({
      status: "checked_in",
      checked_in_at: new Date().toISOString(),
      checked_in_by: input.checkedInBy ?? null,
      check_in_method: input.method ?? "staff_manual",
    })
    .eq("id", input.bookingId)
    .eq("booking_source", "walk_in")
    .eq("status", "confirmed")
    .select(partnerBookingFields)
    .maybeSingle()

  if (error) {
    handleError(error)
  }
  if (data) {
    return data as PartnerBookingRow
  }

  const { data: current } = await supabase
    .from("bookings")
    .select("booking_ref, booking_source, status, payment_status, needs_refund, checked_in_at")
    .eq("id", input.bookingId)
    .maybeSingle()

  if (current) {
    if (current.booking_source !== "walk_in") {
      throw normalizeError(
        "Online bookings can only be checked in with the customer's check-in code or player self-check-in.",
        {
          source: "supabase_db",
          operation: "check_in_booking",
          httpStatus: 403,
          log: false,
        },
      )
    }
    const reason = getCheckInBlockReason(current as CheckInEligibilityFields)
    if (reason) {
      throw normalizeError(reason.message, {
        source: "supabase_db",
        operation: "check_in_booking",
        httpStatus: reason.httpStatus,
        log: false,
      })
    }
    throw normalizeError(
      "This booking could not be checked in. You may not have permission for this branch.",
      {
        source: "supabase_db",
        operation: "check_in_booking",
        httpStatus: 403,
        log: false,
      },
    )
  }

  throw normalizeError("This booking could not be found.", {
    source: "supabase_db",
    operation: "check_in_booking",
    httpStatus: 404,
    log: false,
  })
}

export async function extendBookingEndTime(input: {
  bookingId: string
  currentEndTime: string
  extraMinutes: number
}): Promise<PartnerBookingRow> {
  requireConfigured()
  const baseMs = Date.parse(input.currentEndTime)
  if (!Number.isFinite(baseMs)) {
    throw new Error("This booking does not have a valid end time to extend.")
  }
  const nextEndIso = new Date(baseMs + input.extraMinutes * 60_000).toISOString()
  const { data, error } = await getSupabaseBrowserClient()
    .from("bookings")
    .update({ end_time: nextEndIso })
    .eq("id", input.bookingId)
    .in("status", ["confirmed", "checked_in"])
    .select(partnerBookingFields)
    .single()
  handleError(error)
  return data as PartnerBookingRow
}

/* -------------------------------------------------------------------------- */
/* Venue team                                                                  */
/* -------------------------------------------------------------------------- */

export type TeamMemberProfile = {
  id: string
  name: string | null
  email: string | null
  avatar_url: string | null
  role: UserRole
}

export type OwnedTeamMember = {
  id: string
  venue_id: string
  venue_name: string
  user_id: string
  permissions: Json
  created_at: string | null
  member: TeamMemberProfile | null
}

/**
 * Team members across the owner's venues, joined to `profiles` for name/email.
 * Read-only: adding/removing members is intentionally deferred to a backend Edge
 * Function so invitation + account creation stay server-side (see task list).
 */
export async function fetchOwnedTeamMembers(ownerId: string): Promise<OwnedTeamMember[]> {
  const venues = await fetchOwnedVenues(ownerId)
  if (!isSupabaseConfigured() || venues.length === 0) return []
  const venueNames = new Map(venues.map((venue) => [venue.id, venue.name]))
  const { data, error } = await getSupabaseBrowserClient()
    .from("venue_team")
    .select(
      "id, venue_id, user_id, permissions, created_at, member:profiles ( id, name, email, avatar_url, role )",
    )
    .in(
      "venue_id",
      venues.map((venue) => venue.id),
    )
    .order("created_at", { ascending: true })
  handleError(error)
  type RawTeamRow = {
    id: string
    venue_id: string
    user_id: string
    permissions: Json
    created_at: string | null
    member: TeamMemberProfile | null
  }
  return ((data ?? []) as RawTeamRow[]).map((row) => ({
    ...row,
    venue_name: venueNames.get(row.venue_id) ?? "Venue",
  }))
}

export type InviteTeamMemberValues = {
  email: string
  venueId: string
  permissions: string[]
}

export type InviteTeamMemberResult = {
  success: boolean
  message?: string
}

/**
 * Invites a teammate through the `invite-team-member` Edge Function. The
 * function verifies the caller owns `venue_id`, creates the auth invite, and
 * upserts the `venue_team` row — none of which the browser may split up.
 */
export async function inviteTeamMember(
  values: InviteTeamMemberValues,
): Promise<InviteTeamMemberResult> {
  requireConfigured()
  const payload = await invokeEdgeFunction<InviteTeamMemberResult & { error?: string }>(
    "invite-team-member",
    {
      body: {
        email: values.email.trim(),
        venue_id: values.venueId,
        permissions: values.permissions,
      },
      operation: "invite_team_member",
      fallbackMessage: "The invite request failed.",
    },
  )
  return { success: true, message: payload?.message ?? "Team member invited." }
}

/* -------------------------------------------------------------------------- */
/* Cloudinary signed upload (edge function `sign-cloudinary-upload`)            */
/* -------------------------------------------------------------------------- */

export type CloudinarySignature = {
  signature: string
  timestamp: number
  api_key: string
  cloud_name: string
  folder?: string
}

export type UploadResult = {
  secure_url: string
  public_id?: string
}

/**
 * Step 1 of the documented upload flow: ask the backend Edge Function to sign
 * the request. Only the signature and public API key ever reach the browser;
 * the Cloudinary secret stays server-side.
 */
export async function requestUploadSignature(
  folder: string,
  venueId?: string,
): Promise<CloudinarySignature> {
  requireConfigured()
  const body: Record<string, unknown> = { folder }
  if (venueId) body.venue_id = venueId
  const data = await invokeEdgeFunction<CloudinarySignature>("sign-cloudinary-upload", {
    body,
    operation: "sign_cloudinary_upload",
    fallbackMessage: "Could not start the upload. Please try again.",
  })
  if (!data || typeof data !== "object") {
    throw new AppError({
      code: "EDGE_FUNCTION_ERROR",
      source: "edge_function",
      operation: "sign_cloudinary_upload",
      userMessage: "Could not start the upload. Please try again.",
      retryable: false,
    })
  }
  return data
}

/** Step 2: POST the file straight to Cloudinary using the signed values. */
export async function uploadImageToCloudinary(
  file: File,
  folder: string,
  venueId?: string,
): Promise<UploadResult> {
  const signed = await requestUploadSignature(folder, venueId)
  const body = new FormData()
  body.append("file", file)
  body.append("api_key", signed.api_key)
  body.append("timestamp", String(signed.timestamp))
  body.append("signature", signed.signature)
  body.append("folder", signed.folder ?? folder)

  const payload = await fetchJson<{ secure_url?: string; public_id?: string }>(
    `https://api.cloudinary.com/v1_1/${signed.cloud_name}/image/upload`,
    { method: "POST", body },
    {
      source: "fetch",
      operation: "cloudinary_upload",
      fallbackMessage: "The image upload failed. Please try another file.",
    },
  )
  if (!payload?.secure_url) {
    throw new AppError({
      code: "UNKNOWN_ERROR",
      source: "fetch",
      operation: "cloudinary_upload",
      userMessage: "The image upload returned no URL. Please try again.",
      rawBody: payload,
      retryable: true,
    })
  }
  return { secure_url: payload.secure_url, public_id: payload.public_id }
}

/* -------------------------------------------------------------------------- */
/* Misc                                                                        */
/* -------------------------------------------------------------------------- */

export function formatQueryError(error: unknown): string {
  return getErrorMessage(error)
}

export type VenueExtraWithResources = VenueExtraRow & {
  resource_ids: string[]
}

export async function calculateBundleHourlyRate(resourceId: string): Promise<number> {
  requireConfigured()
  const { data, error } = await getSupabaseBrowserClient().rpc(
    "calculate_resource_hourly_rate",
    { p_resource_id: resourceId },
  )
  handleError(error)
  return Number(data ?? 0)
}

export async function fetchVenueExtras(venueId: string): Promise<VenueExtraWithResources[]> {
  if (!isSupabaseConfigured()) return []
  const supabase = getSupabaseBrowserClient()
  const { data: extras, error } = await supabase
    .from("venue_extras")
    .select("id, venue_id, name, description, price, billing_type, scope, is_active, created_at")
    .eq("venue_id", venueId)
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

export async function saveVenueExtra(params: {
  id?: string
  values: VenueExtraInsert | VenueExtraUpdate
  resourceIds: string[]
}): Promise<VenueExtraWithResources> {
  requireConfigured()
  const supabase = getSupabaseBrowserClient()

  let saved: VenueExtraRow
  if (params.id) {
    const { data, error } = await supabase
      .from("venue_extras")
      .update(params.values as VenueExtraUpdate)
      .eq("id", params.id)
      .select("id, venue_id, name, description, price, billing_type, scope, is_active, created_at")
      .single()
    handleError(error)
    saved = data as VenueExtraRow
  } else {
    const { data, error } = await supabase
      .from("venue_extras")
      .insert(params.values as VenueExtraInsert)
      .select("id, venue_id, name, description, price, billing_type, scope, is_active, created_at")
      .single()
    handleError(error)
    saved = data as VenueExtraRow
  }

  const { error: deleteErr } = await supabase
    .from("resource_extras")
    .delete()
    .eq("extra_id", saved.id)
  handleError(deleteErr)

  const uniqueResourceIds =
    saved.scope === "selected_resources" ? Array.from(new Set(params.resourceIds)) : []

  if (uniqueResourceIds.length > 0) {
    const { error: insertErr } = await supabase
      .from("resource_extras")
      .insert(
        uniqueResourceIds.map((resourceId) => ({
          extra_id: saved.id,
          resource_id: resourceId,
        })),
      )
    handleError(insertErr)
  }

  return {
    ...saved,
    resource_ids: uniqueResourceIds,
  }
}

export async function deleteVenueExtra(extraId: string): Promise<void> {
  requireConfigured()
  const { error } = await getSupabaseBrowserClient()
    .from("venue_extras")
    .delete()
    .eq("id", extraId)
  handleError(error)
}

export async function fetchUpcomingBookingsForVenue(
  venueId: string,
): Promise<PartnerBookingRow[]> {
  if (!isSupabaseConfigured()) return []
  const nowIso = new Date().toISOString()
  const { data, error } = await getSupabaseBrowserClient()
    .from("bookings")
    .select(partnerBookingFields)
    .eq("venue_id", venueId)
    .in("status", ["confirmed", "pending"])
    .gte("end_time", nowIso)
    .order("start_time", { ascending: true })
  handleError(error)
  return (data ?? []) as PartnerBookingRow[]
}
