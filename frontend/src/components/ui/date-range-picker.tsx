"use client"

import { useState } from "react"
import {
  addMonths,
  endOfDay,
  endOfMonth,
  format,
  isAfter,
  isSameDay,
  isValid,
  startOfDay,
  startOfMonth,
  subDays,
  subMonths,
} from "date-fns"
import type { DateRange } from "react-day-picker"
import { CalendarDays, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

export interface DateRangePickerProps {
  value: DateRange | undefined
  isActive: boolean
  onApply: (range: { from: Date; to: Date }) => void
  onReset: () => void
  className?: string
}

const QUICK_PRESETS: ReadonlyArray<{
  label: string
  getRange: () => { from: Date; to: Date }
}> = [
  {
    label: "Today",
    getRange: () => {
      const now = new Date()
      return { from: startOfDay(now), to: endOfDay(now) }
    },
  },
  {
    label: "Last 7 Days",
    getRange: () => {
      const now = new Date()
      return { from: startOfDay(subDays(now, 6)), to: endOfDay(now) }
    },
  },
  {
    label: "Last 30 Days",
    getRange: () => {
      const now = new Date()
      return { from: startOfDay(subDays(now, 29)), to: endOfDay(now) }
    },
  },
  {
    label: "Last 90 Days",
    getRange: () => {
      const now = new Date()
      return { from: startOfDay(subDays(now, 89)), to: endOfDay(now) }
    },
  },
  {
    label: "This Month",
    getRange: () => {
      const now = new Date()
      return { from: startOfMonth(now), to: endOfDay(now) }
    },
  },
  {
    label: "Last Month",
    getRange: () => {
      const prev = subMonths(new Date(), 1)
      return { from: startOfMonth(prev), to: endOfMonth(prev) }
    },
  },
]

function toInputDate(date: Date | undefined): string {
  if (!date || !isValid(date)) return ""
  return format(date, "yyyy-MM-dd")
}

function parseInputDate(raw: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined
  const [y, m, d] = raw.split("-").map(Number)
  const parsed = new Date(y, m - 1, d)
  return isValid(parsed) ? startOfDay(parsed) : undefined
}

function matchPresetLabel(range: DateRange | undefined): string | null {
  if (!range?.from || !range?.to) return null
  for (const preset of QUICK_PRESETS) {
    const bounds = preset.getRange()
    if (isSameDay(range.from, bounds.from) && isSameDay(range.to, bounds.to)) {
      return preset.label
    }
  }
  return null
}

export function DateRangePicker({
  value,
  isActive,
  onApply,
  onReset,
  className,
}: DateRangePickerProps) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<DateRange | undefined>(value)
  const [activeField, setActiveField] = useState<"start" | "end">("start")
  const [displayMonth, setDisplayMonth] = useState<Date>(() =>
    startOfMonth(value?.from ?? new Date()),
  )
  const [startInput, setStartInput] = useState(() => toInputDate(value?.from))
  const [endInput, setEndInput] = useState(() => toInputDate(value?.to ?? value?.from))
  const [validationError, setValidationError] = useState<string | null>(null)

  const activePreset = matchPresetLabel(draft)

  function syncDraft(next: DateRange | undefined, focusMonth?: Date) {
    setDraft(next)
    setStartInput(toInputDate(next?.from))
    setEndInput(toInputDate(next?.to))
    setValidationError(null)
    if (focusMonth) {
      setDisplayMonth(startOfMonth(focusMonth))
    }
  }

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen)
    if (nextOpen) {
      setActiveField("start")
      syncDraft(value, value?.from ?? new Date())
    }
  }

  function handleStartInputChange(raw: string) {
    setStartInput(raw)
    setActiveField("start")
    const parsed = parseInputDate(raw)
    if (!parsed) return
    const nextTo = draft?.to
    if (nextTo && isAfter(parsed, startOfDay(nextTo))) {
      setValidationError("End date cannot be earlier than start date.")
    } else {
      setValidationError(null)
    }
    setDraft({ from: parsed, to: nextTo })
    setDisplayMonth(startOfMonth(parsed))
  }

  function handleEndInputChange(raw: string) {
    setEndInput(raw)
    setActiveField("end")
    const parsed = parseInputDate(raw)
    if (!parsed) return
    const nextFrom = draft?.from
    if (nextFrom && isAfter(startOfDay(nextFrom), parsed)) {
      setValidationError("End date cannot be earlier than start date.")
    } else {
      setValidationError(null)
    }
    setDraft({ from: nextFrom, to: parsed })
    setDisplayMonth(startOfMonth(parsed))
  }

  function handleCalendarSelect(range: DateRange | undefined) {
    syncDraft(range)
    if (range?.from && !range?.to) {
      setActiveField("end")
    } else {
      setActiveField("start")
    }
  }

  function handlePresetClick(getRange: () => { from: Date; to: Date }) {
    const bounds = getRange()
    syncDraft(bounds, bounds.from)
    setActiveField("start")
  }

  function handleApply() {
    const from = parseInputDate(startInput) ?? draft?.from
    const to = parseInputDate(endInput) ?? draft?.to
    if (!from) {
      setValidationError("Select a start date.")
      return
    }
    if (!to) {
      setValidationError("Select an end date.")
      return
    }
    if (isAfter(startOfDay(from), startOfDay(to))) {
      setValidationError("End date cannot be earlier than start date.")
      return
    }
    setValidationError(null)
    onApply({ from: startOfDay(from), to: endOfDay(to) })
    setOpen(false)
  }

  function handleReset() {
    setValidationError(null)
    onReset()
    setOpen(false)
  }

  const triggerLabel =
    isActive && value?.from
      ? `${format(value.from, "MMM d")} – ${format(value.to ?? value.from, "MMM d")}`
      : "Custom"

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant={isActive ? "default" : "outline"}
          className={cn(
            "h-8 gap-1.5 rounded-lg text-xs font-medium focus-visible:ring-[#a21c78]",
            isActive
              ? "bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              : "border-border bg-card text-foreground hover:border-[#a21c78]/50",
            className,
          )}
        >
          <CalendarDays className="size-3.5" />
          <span className="tabular-nums">{triggerLabel}</span>
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        className="z-50 w-auto max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border-border bg-card p-0 text-foreground shadow-xl"
      >
        <div className="flex flex-col sm:flex-row">
          {/* Quick Select Sidebar */}
          <div className="flex flex-row flex-wrap gap-1 border-b border-border bg-muted/25 p-3 sm:w-40 sm:shrink-0 sm:flex-col sm:border-b-0 sm:border-r sm:pr-3">
            <p className="hidden px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground sm:block">
              Quick Select
            </p>
            {QUICK_PRESETS.map((preset) => {
              const selected = activePreset === preset.label
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handlePresetClick(preset.getRange)}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]",
                    selected
                      ? "bg-[#a21c78]/12 font-semibold text-[#a21c78] dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]"
                      : "font-medium text-foreground/85 hover:bg-[#a21c78]/8 hover:text-[#a21c78] dark:hover:text-[#F0ABDC]",
                  )}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>

          {/* Right Panel: Inputs + Single Month Calendar + Footer */}
          <div className="flex flex-col gap-3 p-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="range-start-date" className="text-[11px] font-medium text-muted-foreground">
                  Start Date
                </Label>
                <div
                  className={cn(
                    "rounded-lg border bg-card transition-colors focus-within:border-[#a21c78] focus-within:ring-2 focus-within:ring-[#a21c78]/15",
                    activeField === "start" ? "border-[#a21c78]" : "border-gray-200 dark:border-border",
                  )}
                >
                  <Input
                    id="range-start-date"
                    type="date"
                    value={startInput}
                    onFocus={() => setActiveField("start")}
                    onClick={() => setActiveField("start")}
                    onChange={(e) => handleStartInputChange(e.target.value)}
                    className="h-8 border-0 bg-transparent text-xs tabular-nums shadow-none focus-visible:ring-0"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="range-end-date" className="text-[11px] font-medium text-muted-foreground">
                  End Date
                </Label>
                <div
                  className={cn(
                    "rounded-lg border bg-card transition-colors focus-within:border-[#a21c78] focus-within:ring-2 focus-within:ring-[#a21c78]/15",
                    activeField === "end" ? "border-[#a21c78]" : "border-gray-200 dark:border-border",
                  )}
                >
                  <Input
                    id="range-end-date"
                    type="date"
                    value={endInput}
                    min={startInput || undefined}
                    onFocus={() => setActiveField("end")}
                    onClick={() => setActiveField("end")}
                    onChange={(e) => handleEndInputChange(e.target.value)}
                    className="h-8 border-0 bg-transparent text-xs tabular-nums shadow-none focus-visible:ring-0"
                  />
                </div>
              </div>
            </div>

            {/* Single Centered Month with Inline Header Navigation */}
            <div className="mx-auto w-full max-w-[280px] rounded-xl border border-border/70 bg-background/40 p-2.5">
              <div className="mb-2 flex items-center justify-between px-1">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => setDisplayMonth((prev) => startOfMonth(subMonths(prev, 1)))}
                  className="inline-flex size-7 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:border-[#a21c78]/50 hover:text-[#a21c78] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <span className="text-sm font-semibold text-foreground">
                  {format(displayMonth, "MMMM yyyy")}
                </span>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => setDisplayMonth((prev) => startOfMonth(addMonths(prev, 1)))}
                  className="inline-flex size-7 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:border-[#a21c78]/50 hover:text-[#a21c78] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>

              <Calendar
                mode="range"
                hideNavigation
                month={displayMonth}
                onMonthChange={(m) => setDisplayMonth(startOfMonth(m))}
                selected={draft}
                onSelect={handleCalendarSelect}
                numberOfMonths={1}
                className="p-0"
                classNames={{
                  months: "flex justify-center",
                  month: "w-full",
                  month_caption: "hidden",
                  month_grid: "w-full border-collapse",
                  weekdays: "grid grid-cols-7 mb-1",
                  weekday:
                    "text-center text-[11px] font-medium text-muted-foreground h-7 flex items-center justify-center",
                  week: "grid grid-cols-7 mt-1 gap-y-0.5",
                  day: "relative h-9 p-0 text-center text-xs focus-within:relative focus-within:z-20",
                  day_button:
                    "inline-flex size-9 w-full items-center justify-center rounded-full p-0 text-xs font-medium text-foreground transition-colors hover:bg-[#a21c78]/10 hover:text-[#a21c78] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]",
                  selected: "",
                  today: "font-bold text-[#a21c78] dark:text-[#F0ABDC]",
                  outside: "text-muted-foreground/40",
                  disabled: "text-muted-foreground/30 pointer-events-none",
                  range_start:
                    "rounded-l-full bg-[#a21c78]/10 [&>button]:bg-[#a21c78] [&>button]:text-white [&>button]:font-semibold [&>button]:hover:bg-[#a21c78]",
                  range_end:
                    "rounded-r-full bg-[#a21c78]/10 [&>button]:bg-[#a21c78] [&>button]:text-white [&>button]:font-semibold [&>button]:hover:bg-[#a21c78]",
                  range_middle:
                    "rounded-none bg-[#a21c78]/10 [&>button]:rounded-none [&>button]:bg-transparent [&>button]:text-[#a21c78] dark:[&>button]:text-[#F0ABDC] [&>button]:hover:bg-[#a21c78]/15",
                }}
              />
            </div>

            {validationError ? (
              <p className="rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs font-medium text-destructive">
                {validationError}
              </p>
            ) : null}

            <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleReset}
                className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground focus-visible:ring-[#a21c78]"
              >
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setOpen(false)}
                  className="h-8 border-border bg-card text-xs focus-visible:ring-[#a21c78]"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleApply}
                  className="h-8 bg-[#a21c78] text-xs font-semibold text-white hover:bg-[#a21c78]/90 focus-visible:ring-[#a21c78]"
                >
                  Apply Range
                </Button>
              </div>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
