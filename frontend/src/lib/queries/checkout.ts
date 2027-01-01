import { AppError, invokeEdgeFunction } from "@/lib/errors"
import { isSupabaseConfigured } from "@/lib/supabase-browser"

/**
 * Checkout orchestration seam.
 *
 * The browser never creates a booking, a price, or a Safepay session on its
 * own. `initiate-checkout` (Supabase Edge Function) does all of it in one
 * server-side step:
 *
 *   1. verifies the held slot and computes the amount + commission,
 *   2. inserts (or reuses) the pending `bookings` row,
 *   3. creates the Safepay tracker with `metadata.booking_id` attached so the
 *      webhook can identify the transaction, and
 *   4. returns `{ booking_id, booking_ref, amount, tracker, tbt }`.
 *
 * The client's only jobs are to pass the returned `tracker`/`tbt` to the
 * Safepay widget (`@sfpy/checkout-components`) and to watch
 * `bookings.payment_status` on the confirmation page — the gateway webhook is
 * the only writer that finalizes the ledger.
 */

export type PendingBooking = {
  bookingId: string
  bookingRef: string
  /** PKR, computed server-side. Display only; never trusted for charging. */
  amount: number
  /** Safepay tracker token; feed this to the widget's `Checkout` component. */
  tracker: string
  /** Safepay passport time-based token; required by the widget alongside it. */
  tbt: string
  /** Server-built Safepay Hosted Checkout URL (`/embedded/?...`). */
  checkoutUrl: string
}

type InitiateCheckoutResponse = {
  success?: boolean
  booking_id?: string
  booking_ref?: string
  amount?: number
  tracker?: string
  tbt?: string
  checkout_url?: string
  error?: string
}

export class CheckoutNotConfiguredError extends Error {
  constructor(message = "Supabase is not connected, so checkout cannot start.") {
    super(message)
    this.name = "CheckoutNotConfiguredError"
  }
}

/**
 * Calls `initiate-checkout` for a held slot and returns the server-issued
 * booking identifiers plus the Safepay session tokens. Throws the Edge
 * Function's error message (slot no longer held, venue not configured, …)
 * so the UI can show it verbatim.
 */
export type CreatePendingBookingOptions = {
  slotId?: string
  holdLogId?: string
  extras?: Array<{ extra_id: string; quantity: number }>
}

export async function createPendingBooking(
  slotIdOrOptions: string | CreatePendingBookingOptions,
): Promise<PendingBooking> {
  if (!isSupabaseConfigured()) throw new CheckoutNotConfiguredError()
  const options: CreatePendingBookingOptions =
    typeof slotIdOrOptions === "string" ? { slotId: slotIdOrOptions } : slotIdOrOptions

  const body: Record<string, unknown> = {}
  if (options.slotId) body.slot_id = options.slotId
  if (options.holdLogId) body.hold_log_id = options.holdLogId
  if (options.extras && options.extras.length > 0) body.extras = options.extras

  const payload = await invokeEdgeFunction<InitiateCheckoutResponse>("initiate-checkout", {
    body,
    operation: "initiate_checkout",
    fallbackMessage: "Could not start checkout.",
  })
  if (!payload?.booking_id) {
    throw new AppError({
      code: "EDGE_FUNCTION_ERROR",
      source: "edge_function",
      operation: "initiate_checkout",
      userMessage: "The checkout session could not be created. Please try again.",
      rawBody: payload,
      retryable: false,
    })
  }
  return {
    bookingId: payload.booking_id,
    bookingRef: payload.booking_ref ?? "",
    amount: Number(payload.amount ?? 0),
    tracker: payload.tracker ?? "",
    tbt: payload.tbt ?? "",
    checkoutUrl: payload.checkout_url ?? "",
  }
}
