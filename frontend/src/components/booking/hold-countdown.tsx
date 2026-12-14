"use client"

import { useEffect, useState } from "react"
import { Clock3 } from "lucide-react"
import { cn } from "@/lib/utils"

function formatRemaining(seconds: number): string {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0")
  const remainder = (seconds % 60).toString().padStart(2, "0")
  return `${minutes}:${remainder}`
}

/**
 * The countdown is driven only by `held_until`, the timestamp returned by the
 * `hold_slot` RPC. There is deliberately no client-side TTL constant: the hold
 * window is a backend rule (`app_config.hold_expiry_minutes`) and inventing one
 * here would let the UI disagree with the database.
 *
 * The parent keys this component by `slot_id`, so a new hold remounts it and the
 * lazy state initializer is always correct for the current deadline.
 */
export function HoldCountdown({
  expiresAt,
  onExpire,
  compact = false,
}: {
  expiresAt: string | null | undefined
  onExpire?: () => void
  /** Single-line form for the mobile booking bar. */
  compact?: boolean
}) {
  const deadline = expiresAt ? Date.parse(expiresAt) : Number.NaN
  const [remaining, setRemaining] = useState(() =>
    Number.isFinite(deadline) ? getRemaining(deadline) : 0,
  )

  useEffect(() => {
    if (!Number.isFinite(deadline)) return
    const timer = window.setInterval(() => {
      const next = getRemaining(deadline)
      setRemaining(next)
      if (next === 0) {
        window.clearInterval(timer)
        onExpire?.()
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [deadline, onExpire])

  if (!Number.isFinite(deadline)) return null

  if (compact) {
    return (
      <span
        role="timer"
        aria-live="polite"
        className={cn(
          "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
          remaining === 0
            ? "border-destructive/30 bg-destructive/10 text-destructive"
            : "border-slot-held-line bg-slot-held-soft text-warning",
        )}
      >
        <Clock3 className="size-3" />
        {remaining === 0 ? "Expired" : `${formatRemaining(remaining)} left`}
      </span>
    )
  }

  return (
    <div
      role="timer"
      aria-live="polite"
      className={cn(
        "flex items-center gap-2 rounded-lg border border-slot-held-line bg-slot-held-soft px-3 py-2 text-[13px] font-semibold tabular-nums text-warning",
        remaining === 0 && "border-destructive/30 bg-destructive/10 text-destructive",
      )}
    >
      <Clock3 className="size-4" />
      {remaining === 0
        ? "Hold expired"
        : `${formatRemaining(remaining)} left to complete payment`}
    </div>
  )
}

function getRemaining(deadline: number): number {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
}
