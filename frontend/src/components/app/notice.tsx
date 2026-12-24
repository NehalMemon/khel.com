"use client"

import { useEffect, useState, type ReactNode } from "react"
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from "lucide-react"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { cn } from "@/lib/utils"

type NoticeTone = "info" | "success" | "warning" | "error"

const DEFAULT_AUTO_DISMISS_MS = 5000

const toneClasses: Record<NoticeTone, string> = {
  info: "border-info/25 bg-info/10 text-info",
  success: "border-slot-available-line bg-slot-available-soft text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  error: "border-destructive/25 bg-destructive/10 text-destructive",
}

const toneIcons: Record<NoticeTone, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  error: AlertCircle,
}

export function Notice({
  tone = "info",
  title,
  children,
  action,
  className,
  autoDismissMs,
  dismissible,
  onDismiss,
}: {
  tone?: NoticeTone
  title: string
  children: ReactNode
  action?: ReactNode
  className?: string
  autoDismissMs?: number | false
  dismissible?: boolean
  onDismiss?: () => void
}) {
  const effectiveDelay =
    autoDismissMs === false
      ? 0
      : typeof autoDismissMs === "number"
        ? autoDismissMs
        : tone === "success" || tone === "info"
          ? DEFAULT_AUTO_DISMISS_MS
          : 0

  const canDismiss = dismissible ?? (effectiveDelay > 0 || Boolean(onDismiss))
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const contentKey = `${tone}:${title}:${typeof children === "string" ? children : ""}`
  const isDismissed = dismissedKey === contentKey

  useEffect(() => {
    if (effectiveDelay <= 0 || isDismissed) return
    const timer = setTimeout(() => {
      setDismissedKey(contentKey)
      onDismiss?.()
    }, effectiveDelay)
    return () => clearTimeout(timer)
  }, [effectiveDelay, contentKey, isDismissed, onDismiss])

  if (isDismissed) return null

  const Icon = toneIcons[tone]
  return (
    <Alert className={cn("relative", canDismiss && !action ? "pr-9" : "", toneClasses[tone], className)}>
      <Icon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{children}</AlertDescription>
      {action ? (
        <AlertAction>{action}</AlertAction>
      ) : canDismiss ? (
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={() => {
            setDismissedKey(contentKey)
            onDismiss?.()
          }}
          className="absolute right-2.5 top-2.5 inline-flex size-6 items-center justify-center rounded-md opacity-70 transition-opacity hover:bg-black/5 hover:opacity-100"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </Alert>
  )
}
