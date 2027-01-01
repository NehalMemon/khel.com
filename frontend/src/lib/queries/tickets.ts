import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase-browser"
import type { BookingStatus, PaymentStatus } from "@/lib/database.types"

export type CheckInMethod = "qr_self" | "staff_code" | "staff_manual"
export type CheckInWindowState =
  | "eligible"
  | "too_early"
  | "too_late"
  | "already_checked_in"
  | "missing_time"

export interface TicketExtraItem {
  id: string
  name: string
  quantity: number
  lineTotal: number
}

export interface BookingTicketView {
  id: string
  bookingRef: string
  status: BookingStatus
  paymentStatus: PaymentStatus
  needsRefund: boolean
  refundReason: string | null
  bookingSource: string
  checkInCode: string | null
  checkInMethod: CheckInMethod | null
  checkedInAt: string | null
  startTime: string | null
  endTime: string | null
  createdAt: string
  totalCharged: number
  playerName: string
  venueId: string
  venueName: string
  venueSlug: string
  venueAddress: string
  venueQrToken: string
  roomName: string | null
  resourceName: string
  extras: TicketExtraItem[]
}

export interface CheckInCandidateBooking {
  id: string
  booking_ref: string
  status: BookingStatus
  start_time: string | null
  end_time: string | null
  checked_in_at: string | null
  check_in_code: string | null
  total_charged: number
  resource_name: string | null
  window_state: CheckInWindowState
}

export interface CheckInQrLookupResult {
  found_venue: boolean
  venue: {
    id: string
    name: string
    slug: string
    address: string
  } | null
  bookings: CheckInCandidateBooking[]
}

export interface SelfCheckInResult {
  id: string
  booking_ref: string
  status: BookingStatus
  checked_in_at: string
  check_in_method: CheckInMethod
  check_in_code: string | null
  venue_name: string
  start_time: string | null
  end_time: string | null
  already_checked_in: boolean
}

export interface LifecycleSweepResult {
  auto_no_show: number
  auto_completed: number
  auto_expired: number
}

function isCheckInMethod(value: unknown): value is CheckInMethod {
  return value === "qr_self" || value === "staff_code" || value === "staff_manual"
}

export async function fetchBookingTicket(bookingId: string): Promise<BookingTicketView> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase is not configured for this environment.")
  }
  const supabase = getSupabaseBrowserClient()

  const { data: booking, error: bookingErr } = await supabase
    .from("bookings")
    .select(
      "id, booking_ref, customer_id, venue_id, resource_id, status, payment_status, needs_refund, refund_reason, booking_source, check_in_method, checked_in_at, start_time, end_time, created_at, total_charged",
    )
    .eq("id", bookingId)
    .single()
  if (bookingErr) throw bookingErr

  const [venueRes, resourceRes, extrasRes, profileRes, secretRes] = await Promise.all([
    supabase
      .from("venues")
      .select("id, name, slug, address, checkin_qr_token")
      .eq("id", booking.venue_id)
      .single(),
    supabase
      .from("resources")
      .select("id, name, parent_id")
      .eq("id", booking.resource_id)
      .single(),
    supabase
      .from("booking_extras")
      .select("id, extra_id, quantity, line_total")
      .eq("booking_id", booking.id),
    supabase.from("profiles").select("id, name").eq("id", booking.customer_id).maybeSingle(),
    supabase
      .from("booking_check_in_secrets" as never)
      .select("code")
      .eq("booking_id", booking.id)
      .maybeSingle(),
  ])

  if (venueRes.error) throw venueRes.error

  let roomName: string | null = null
  const resourceName = resourceRes.data?.name ?? "Venue Resource"
  if (resourceRes.data?.parent_id) {
    const { data: parent } = await supabase
      .from("resources")
      .select("name")
      .eq("id", resourceRes.data.parent_id)
      .maybeSingle()
    roomName = parent?.name ?? null
  }

  let extras: TicketExtraItem[] = []
  if (!extrasRes.error && extrasRes.data && extrasRes.data.length > 0) {
    const extraIds = Array.from(new Set(extrasRes.data.map((e) => e.extra_id)))
    const { data: extraDefs } = await supabase
      .from("venue_extras")
      .select("id, name")
      .in("id", extraIds)
    const nameMap = new Map((extraDefs ?? []).map((d) => [d.id, d.name]))
    extras = extrasRes.data.map((row) => ({
      id: row.id,
      name: nameMap.get(row.extra_id) ?? "Add-On Extra",
      quantity: row.quantity,
      lineTotal: Number(row.line_total ?? 0),
    }))
  }

  return {
    id: booking.id,
    bookingRef: booking.booking_ref,
    status: booking.status,
    paymentStatus: booking.payment_status,
    needsRefund: Boolean(booking.needs_refund),
    refundReason: booking.refund_reason ?? null,
    bookingSource: booking.booking_source,
    checkInCode: (() => {
      const secretRow = secretRes.data as unknown as { code?: unknown } | null
      return typeof secretRow?.code === "string" ? secretRow.code : null
    })(),
    checkInMethod: isCheckInMethod(booking.check_in_method) ? booking.check_in_method : null,
    checkedInAt: booking.checked_in_at,
    startTime: booking.start_time,
    endTime: booking.end_time,
    createdAt: booking.created_at,
    totalCharged: Number(booking.total_charged ?? 0),
    playerName: profileRes.data?.name?.trim() || "Player",
    venueId: venueRes.data.id,
    venueName: venueRes.data.name,
    venueSlug: venueRes.data.slug,
    venueAddress: venueRes.data.address,
    venueQrToken: venueRes.data.checkin_qr_token,
    roomName,
    resourceName,
    extras,
  }
}

export async function fetchCheckInCandidatesForQr(
  qrToken: string,
): Promise<CheckInQrLookupResult> {
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase.rpc("get_my_checkin_candidates_for_qr", {
    p_qr_token: qrToken.trim(),
  })
  if (error) throw error
  const parsed = data as unknown as CheckInQrLookupResult | null
  if (!parsed || typeof parsed !== "object") {
    return { found_venue: false, venue: null, bookings: [] }
  }
  return {
    found_venue: Boolean(parsed.found_venue),
    venue: parsed.venue ?? null,
    bookings: Array.isArray(parsed.bookings) ? parsed.bookings : [],
  }
}

export async function selfCheckInBooking(
  bookingId: string,
  qrToken: string,
): Promise<SelfCheckInResult> {
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase.rpc("self_check_in_booking", {
    p_booking_id: bookingId,
    p_qr_token: qrToken.trim(),
  })
  if (error) throw error
  return data as unknown as SelfCheckInResult
}

export async function fetchVenueCheckInToken(venueId: string): Promise<string> {
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase
    .from("venues")
    .select("checkin_qr_token")
    .eq("id", venueId)
    .single()
  if (error) throw error
  return data.checkin_qr_token
}

export async function regenerateVenueCheckInQr(venueId: string): Promise<string> {
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase.rpc("regenerate_venue_checkin_qr", {
    p_venue_id: venueId,
  })
  if (error) throw error
  return String(data)
}

export async function processBookingLifecycleSweeps(
  venueId?: string | null,
): Promise<LifecycleSweepResult> {
  if (!isSupabaseConfigured()) {
    return { auto_no_show: 0, auto_completed: 0, auto_expired: 0 }
  }
  try {
    const supabase = getSupabaseBrowserClient()
    const { data, error } = await supabase.rpc("process_booking_lifecycle_sweeps", {
      p_venue_id: venueId ?? null,
    })
    if (error || !data || typeof data !== "object") {
      return { auto_no_show: 0, auto_completed: 0, auto_expired: 0 }
    }
    const obj = data as { auto_no_show?: unknown; auto_completed?: unknown; auto_expired?: unknown }
    return {
      auto_no_show: Number(obj.auto_no_show ?? 0) || 0,
      auto_completed: Number(obj.auto_completed ?? 0) || 0,
      auto_expired: Number(obj.auto_expired ?? 0) || 0,
    }
  } catch {
    return { auto_no_show: 0, auto_completed: 0, auto_expired: 0 }
  }
}

export function buildCheckInUrl(qrToken: string): string {
  const origin =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
    (typeof window !== "undefined" ? window.location.origin : "")
  return origin ? `${origin}/check-in/${qrToken}` : `/check-in/${qrToken}`
}
