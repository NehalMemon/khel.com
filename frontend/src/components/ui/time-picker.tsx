"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Clock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

export type TimePeriod = "AM" | "PM"

export interface ParsedTime12 {
  hour12: number
  minute: number
  period: TimePeriod
}

const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const
const MINUTE_PILLS = [0, 15, 30, 45] as const

const QUICK_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: "09:00 AM", value: "09:00" },
  { label: "10:00 AM", value: "10:00" },
  { label: "12:00 PM", value: "12:00" },
  { label: "06:00 PM", value: "18:00" },
  { label: "10:00 PM", value: "22:00" },
  { label: "11:59 PM", value: "23:59" },
]

const POPOVER_ESTIMATED_HEIGHT = 320

let activePickerId: string | null = null
const openChangeListeners = new Map<string, (open: boolean) => void>()

function claimOpenPicker(id: string) {
  if (activePickerId && activePickerId !== id) {
    openChangeListeners.get(activePickerId)?.(false)
  }
  activePickerId = id
}

function releaseOpenPicker(id: string) {
  if (activePickerId === id) {
    activePickerId = null
  }
}

export function parseTime24(value: string): ParsedTime12 {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? "").trim())
  if (!match) {
    return { hour12: 10, minute: 0, period: "AM" }
  }
  const h24 = Number.parseInt(match[1], 10)
  const m = Number.parseInt(match[2], 10)
  if (!Number.isInteger(h24) || h24 < 0 || h24 > 23 || !Number.isInteger(m) || m < 0 || m > 59) {
    return { hour12: 10, minute: 0, period: "AM" }
  }
  const period: TimePeriod = h24 >= 12 ? "PM" : "AM"
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12
  return { hour12, minute: m, period }
}

export function formatTime24(hour12: number, minute: number, period: TimePeriod): string {
  const clampedH12 = Math.min(12, Math.max(1, Math.round(hour12)))
  const clampedMin = Math.min(59, Math.max(0, Math.round(minute)))
  let h24 = clampedH12 % 12
  if (period === "PM") h24 += 12
  return `${String(h24).padStart(2, "0")}:${String(clampedMin).padStart(2, "0")}`
}

export function formatTime12Label(value: string): string {
  const { hour12, minute, period } = parseTime24(value)
  return `${String(hour12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${period}`
}

export interface TimePickerProps {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  id?: string
  "aria-label"?: string
  className?: string
  align?: "start" | "center" | "end"
}

export function TimePicker({
  value,
  onChange,
  disabled = false,
  id,
  "aria-label": ariaLabel,
  className,
  align = "end",
}: TimePickerProps) {
  const instanceId = useId()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState<"bottom" | "top">("bottom")

  useEffect(() => {
    openChangeListeners.set(instanceId, setOpen)
    return () => {
      openChangeListeners.delete(instanceId)
      releaseOpenPicker(instanceId)
    }
  }, [instanceId])

  const parsed = parseTime24(value)
  const displayLabel = formatTime12Label(value)

  function handleOpenChange(nextOpen: boolean) {
    if (disabled && nextOpen) return
    if (nextOpen) {
      claimOpenPicker(instanceId)
      const rect = triggerRef.current?.getBoundingClientRect()
      if (rect) {
        const spaceBelow = window.innerHeight - rect.bottom
        const spaceAbove = rect.top
        setSide(
          spaceBelow < POPOVER_ESTIMATED_HEIGHT && spaceAbove > spaceBelow ? "top" : "bottom",
        )
      } else {
        setSide("bottom")
      }
      setOpen(true)
    } else {
      releaseOpenPicker(instanceId)
      setOpen(false)
    }
  }

  function updatePart(next: Partial<ParsedTime12>) {
    onChange(
      formatTime24(
        next.hour12 ?? parsed.hour12,
        next.minute ?? parsed.minute,
        next.period ?? parsed.period,
      ),
    )
  }

  function applyPreset(presetValue: string) {
    onChange(presetValue)
    handleOpenChange(false)
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel ?? `Select time, currently ${displayLabel}`}
          aria-expanded={open}
          className={cn(
            "inline-flex h-9 w-[124px] items-center justify-between gap-2 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground tabular-nums shadow-2xs transition-colors",
            "hover:border-primary/50 hover:bg-primary-soft/60",
            "focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35",
            "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border disabled:hover:bg-card",
            open && "border-primary ring-2 ring-primary/25",
            className,
          )}
        >
          <span>{displayLabel}</span>
          <Clock className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        side={side}
        align={align}
        sideOffset={8}
        collisionPadding={16}
        avoidCollisions
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault()
          event.stopPropagation()
          handleOpenChange(false)
        }}
        className="pointer-events-auto z-[70] max-h-[min(360px,calc(100vh-2rem))] w-[296px] overflow-y-auto rounded-2xl border border-border bg-card p-3.5 text-foreground shadow-lg"
      >
        <div className="space-y-3">
          <div className="space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Quick presets
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PRESETS.map((preset) => {
                const isActive = value === preset.value
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => applyPreset(preset.value)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors",
                      isActive
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-primary",
                    )}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="border-t border-border/70 pt-2.5">
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Hour
              </p>
              <div
                role="group"
                aria-label="AM or PM"
                className="inline-flex rounded-full border border-border bg-background p-0.5"
              >
                {(["AM", "PM"] as const).map((period) => {
                  const isActive = parsed.period === period
                  return (
                    <button
                      key={period}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => updatePart({ period })}
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
                        isActive
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {period}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid grid-cols-6 gap-1">
              {HOURS_12.map((h) => {
                const isActive = parsed.hour12 === h
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => updatePart({ hour12: h })}
                    className={cn(
                      "flex h-8 items-center justify-center rounded-lg border text-xs font-medium tabular-nums transition-colors",
                      isActive
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:border-primary/50 hover:bg-primary-soft",
                    )}
                  >
                    {h}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-1.5 border-t border-border/70 pt-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Minute
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {MINUTE_PILLS.map((m) => {
                const isActive = parsed.minute === m
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => updatePart({ minute: m })}
                    className={cn(
                      "flex h-8 items-center justify-center rounded-full border text-xs font-medium tabular-nums transition-colors",
                      isActive
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:border-primary/50 hover:bg-primary-soft",
                    )}
                  >
                    :{String(m).padStart(2, "0")}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-border/70 pt-2.5">
            <span className="text-xs font-semibold tabular-nums text-primary">
              {displayLabel}
            </span>
            <Button
              type="button"
              size="xs"
              onClick={() => handleOpenChange(false)}
              className="rounded-full bg-primary px-3 text-primary-foreground hover:bg-primary/90"
            >
              Done
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
