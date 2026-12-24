"use client"

import { useState } from "react"
import { AlertCircle, Check, Copy, RotateCcw, WifiOff, X } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { getErrorHeadline, normalizeError, type AppError } from "@/lib/errors"
import { cn } from "@/lib/utils"

export interface ErrorAlertProps {
  error: AppError | unknown
  title?: string
  operation?: string
  onRetry?: () => void
  onDismiss?: () => void
  className?: string
}

export function ErrorAlert({
  error,
  title,
  operation,
  onRetry,
  onDismiss,
  className,
}: ErrorAlertProps) {
  const [copied, setCopied] = useState(false)
  const appError = normalizeError(error, {
    operation: operation ?? "ui_render",
    log: false,
  })

  const isUnavailable = appError.code === "SERVICE_UNAVAILABLE"
  const Icon = isUnavailable ? WifiOff : AlertCircle
  const headline = title ?? getErrorHeadline(appError.code)

  async function handleCopyDiagnostic() {
    try {
      await navigator.clipboard.writeText(appError.toDiagnosticText())
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard API unavailable in non-secure contexts.
    }
  }

  return (
    <Alert
      className={cn(
        "relative border-destructive/25 bg-destructive/10 text-destructive",
        onDismiss ? "pr-9" : "",
        className,
      )}
    >
      <Icon />
      <AlertTitle className="flex flex-wrap items-center gap-2">
        <span>{headline}</span>
        <span className="inline-flex items-center rounded border border-destructive/25 bg-card/70 px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-tight text-destructive">
          {appError.diagnosticTag}
        </span>
      </AlertTitle>
      <AlertDescription className="space-y-2.5">
        <p>{appError.userMessage}</p>
        <div className="flex flex-wrap items-center gap-2">
          {onRetry ? (
            <Button
              type="button"
              size="xs"
              variant={appError.retryable ? "destructive" : "outline"}
              onClick={onRetry}
              className={appError.retryable ? "" : "border-destructive/30 bg-card text-destructive hover:bg-destructive/5"}
            >
              <RotateCcw className="size-3" />
              Retry
            </Button>
          ) : null}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => void handleCopyDiagnostic()}
            className="h-6 px-2 text-[11px] text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
          >
            {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
            {copied ? "Copied" : "Copy diagnostic"}
          </Button>
        </div>
      </AlertDescription>
      {onDismiss ? (
        <button
          type="button"
          aria-label="Dismiss error"
          onClick={onDismiss}
          className="absolute right-2.5 top-2.5 inline-flex size-6 items-center justify-center rounded-md opacity-70 transition-opacity hover:bg-black/5 hover:opacity-100"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </Alert>
  )
}
