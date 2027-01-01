"use client"

import { useState } from "react"
import { CreditCard, Loader2, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Notice } from "@/components/app/notice"
import { createPendingBooking, type PendingBooking } from "@/lib/queries/checkout"
import { formatCurrency } from "@/lib/utils"

const SAFEPAY_ENV_RAW = process.env.NEXT_PUBLIC_SAFEPAY_ENV ?? "sandbox"

const SAFEPAY_ENV: "development" | "sandbox" | "production" =
  SAFEPAY_ENV_RAW === "production"
    ? "production"
    : SAFEPAY_ENV_RAW === "development"
      ? "development"
      : "sandbox"

const ALLOWED_CHECKOUT_HOSTS = new Set([
  "getsafepay.com",
  "sandbox.api.getsafepay.com",
  "dev.api.getsafepay.com",
])

function isValidSafepayCheckoutUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === "https:" && ALLOWED_CHECKOUT_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}

type CheckoutStatus = "idle" | "launching" | "redirecting" | "error"

/**
 * Starts Safepay Hosted Checkout for a held slot or `hold_logs` entry.
 *
 * Flow: invoke `initiate-checkout` → receive server-computed booking +
 * `checkout_url` (`/embedded/?...`) → redirect the browser to Safepay.
 * Returning from Safepay never marks a booking paid; only the verified
 * `safepay-webhook` settles the booking in Postgres.
 */
export function SafepayCheckoutButton({
  slotId,
  holdLogId = null,
  extras = [],
  holdExpired = false,
  amount,
  compact = false,
}: {
  slotId: string | null
  holdLogId?: string | null
  extras?: Array<{ extra_id: string; quantity: number }>
  holdExpired?: boolean
  amount?: number | null
  /** Small form for the sticky mobile booking bar. */
  compact?: boolean
}) {
  const [status, setStatus] = useState<CheckoutStatus>("idle")
  const [message, setMessage] = useState<string | null>(null)

  async function startCheckout() {
    if (
      status === "launching" ||
      status === "redirecting" ||
      (!slotId && !holdLogId) ||
      holdExpired
    ) {
      return
    }
    setStatus("launching")
    setMessage(null)
    try {
      const pending: PendingBooking = await createPendingBooking({
        slotId: slotId ?? undefined,
        holdLogId: holdLogId ?? undefined,
        extras: extras.length > 0 ? extras : undefined,
      })

      if (!pending.checkoutUrl || !isValidSafepayCheckoutUrl(pending.checkoutUrl)) {
        setStatus("error")
        setMessage(
          "Could not launch Safepay checkout (missing or invalid checkout URL). Your slot is still held.",
        )
        return
      }

      setStatus("redirecting")
      window.location.assign(pending.checkoutUrl)
    } catch (caught) {
      setStatus("error")
      setMessage(caught instanceof Error ? caught.message : "Could not start checkout.")
    }
  }

  const busy = status === "launching" || status === "redirecting"

  if (compact) {
    return (
      <div className="grid justify-items-end gap-1">
        {status === "error" && message ? (
          <p className="max-w-48 text-right text-[11px] text-destructive">{message}</p>
        ) : null}
        <Button
          size="sm"
          onClick={startCheckout}
          disabled={(!slotId && !holdLogId) || holdExpired || busy}
        >
          {busy ? <Loader2 className="animate-spin" /> : <CreditCard />}
          {holdExpired
            ? "Expired"
            : status === "redirecting"
              ? "Redirecting…"
              : status === "launching"
                ? "Starting…"
                : "Pay now"}
        </Button>
      </div>
    )
  }

  return (
    <div className="grid gap-3">
      {holdExpired ? (
        <Notice tone="warning" title="Your hold expired">
          Pick the slot again to restart the countdown before paying.
        </Notice>
      ) : null}
      {status === "error" && message ? (
        <Notice tone="error" title="Could not start checkout">
          {message}
        </Notice>
      ) : null}
      <Button
        size="lg"
        className="w-full"
        onClick={startCheckout}
        disabled={(!slotId && !holdLogId) || holdExpired || busy}
      >
        {busy ? <Loader2 className="animate-spin" /> : <CreditCard />}
        {holdExpired
          ? "Hold expired"
          : status === "redirecting"
            ? "Redirecting to Safepay…"
            : status === "launching"
              ? "Starting checkout…"
              : amount && amount > 0
                ? `Pay ${formatCurrency(amount)}`
                : "Pay and confirm"}
      </Button>
      <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5" />
        {SAFEPAY_ENV === "production"
          ? "Secure Safepay checkout"
          : `Secure Safepay checkout (${SAFEPAY_ENV})`}
      </p>
    </div>
  )
}
