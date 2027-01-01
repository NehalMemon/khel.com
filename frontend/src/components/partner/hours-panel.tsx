"use client"

import { useState } from "react"
import {
  ArrowRight,
  CalendarDays,
  Check,
  Clock,
  LoaderCircle,
  Minus,
  Plus,
  Sparkles,
} from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { TimePicker, formatTime12Label } from "@/components/ui/time-picker"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { BranchSelector } from "@/components/partner/branch-selector"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { WEEKDAYS, type DayOfWeek, type Json, type WeeklyOperatingHours } from "@/lib/database.types"
import { normalizeError, type AppError } from "@/lib/errors"
import { hasValidOperatingHours, updateVenueOperatingHours } from "@/lib/queries/partner"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"
import { cn } from "@/lib/utils"

type DayMode = "open" | "closed" | "24h"

type DayState = {
  mode: DayMode
  open: string
  close: string
  durationHours: number
}

type HoursFormState = Record<DayOfWeek, DayState>

type ApplyPresetTarget = {
  label: string
  rangeLabel: string
  state: DayState
}

const MINUTES_PER_DAY = 24 * 60

const DAY_SHORT: Record<DayOfWeek, string> = {
  monday: "Mon",
  tuesday: "Tue",
  wednesday: "Wed",
  thursday: "Thu",
  friday: "Fri",
  saturday: "Sat",
  sunday: "Sun",
}

const DAY_TITLE: Record<DayOfWeek, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
}

function toMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!match) return 10 * 60
  const h = Number.parseInt(match[1], 10)
  const m = Number.parseInt(match[2], 10)
  if (!Number.isInteger(h) || !Number.isInteger(m)) return 10 * 60
  return Math.min(23, Math.max(0, h)) * 60 + Math.min(59, Math.max(0, m))
}

function fromMinutes(total: number): string {
  const normalized = ((Math.round(total) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  const h = Math.floor(normalized / 60)
  const m = normalized % 60
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

function addHoursToTime(
  startHHMM: string,
  durationHours: number,
): { time: string; wrapsNextDay: boolean } {
  const startMin = toMinutes(startHHMM)
  const endRaw = startMin + Math.round(durationHours * 60)
  return {
    time: fromMinutes(endRaw),
    wrapsNextDay: endRaw >= MINUTES_PER_DAY,
  }
}

function computeDurationHours(startHHMM: string, endHHMM: string): number {
  const startMin = toMinutes(startHHMM)
  const endMin = toMinutes(endHHMM)
  let diff = endMin - startMin
  if (diff <= 0) diff += MINUTES_PER_DAY
  return Math.min(24, Math.max(1, Math.round((diff / 60) * 10) / 10))
}

function formatDayRange(state: DayState): string {
  if (state.mode === "closed") return "Closed for the day"
  if (state.mode === "24h") return "Open 24 Hours"
  const wraps = toMinutes(state.close) <= toMinutes(state.open)
  return `${formatTime12Label(state.open)} – ${formatTime12Label(state.close)}${wraps ? " (+1d)" : ""}`
}

function isDayDirty(current: DayState, saved: DayState): boolean {
  if (current.mode !== saved.mode) return true
  if (current.mode !== "open") return false
  return (
    current.open !== saved.open ||
    current.close !== saved.close ||
    current.durationHours !== saved.durationHours
  )
}

function parseOperatingHours(raw: unknown): HoursFormState {
  const src =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, { open?: string; close?: string } | null | undefined>)
      : {}

  const out = {} as HoursFormState
  for (const day of WEEKDAYS) {
    const entry = src[day]
    if (entry && typeof entry.open === "string" && typeof entry.close === "string") {
      if (entry.open === "00:00" && (entry.close === "23:59" || entry.close === "24:00")) {
        out[day] = { mode: "24h", open: "00:00", close: "23:59", durationHours: 24 }
      } else {
        out[day] = {
          mode: "open",
          open: entry.open,
          close: entry.close,
          durationHours: computeDurationHours(entry.open, entry.close),
        }
      }
    } else {
      out[day] = { mode: "closed", open: "10:00", close: "22:00", durationHours: 12 }
    }
  }
  return out
}

export default function PartnerHoursPage() {
  const queryClient = useQueryClient()
  const {
    venues,
    activeVenue,
    isCombinedView,
    isLocalBranch,
    updateLocalBranch,
    setSelectedBranchId,
    can,
    isOwner,
  } = useVenuePermissions()
  const canEdit = isOwner || can("edit_venue_profile")

  const [savedHours, setSavedHours] = useState<HoursFormState>(() =>
    parseOperatingHours(activeVenue?.operating_hours),
  )
  const [hours, setHours] = useState<HoursFormState>(() =>
    parseOperatingHours(activeVenue?.operating_hours),
  )
  const [syncedVenueId, setSyncedVenueId] = useState<string | null>(activeVenue?.id ?? null)
  const [applyModalOpen, setApplyModalOpen] = useState(false)
  const [presetTarget, setPresetTarget] = useState<ApplyPresetTarget | null>(null)
  const [sourceDay, setSourceDay] = useState<DayOfWeek>("monday")
  const [selectedDays, setSelectedDays] = useState<Set<DayOfWeek>>(() => new Set(["monday"]))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (activeVenue && activeVenue.id !== syncedVenueId) {
    const parsed = parseOperatingHours(activeVenue.operating_hours)
    setSyncedVenueId(activeVenue.id)
    setSavedHours(parsed)
    setHours(parsed)
    setApplyModalOpen(false)
    setPresetTarget(null)
  }

  if (isCombinedView) {
    return (
      <div className="w-full max-w-none space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
              <Clock className="size-5 text-primary" />
              Operating Timings
            </h1>
            <p className="text-sm text-muted-foreground">
              Cross-branch summary across {venues.length} branches. Select a single branch to edit timings.
            </p>
          </div>
          <BranchSelector />
        </div>

        <Card className="border-border bg-card text-foreground">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="text-base">Branch Schedule Summary</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            {venues.map((branch) => {
              const parsed = parseOperatingHours(branch.operating_hours)
              const open24Count = WEEKDAYS.filter((d) => parsed[d].mode === "24h").length
              const openCount = WEEKDAYS.filter((d) => parsed[d].mode === "open").length
              const closedCount = WEEKDAYS.filter((d) => parsed[d].mode === "closed").length
              return (
                <div
                  key={branch.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">{branch.name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {open24Count === 7
                        ? "Open 24/7 (all 7 days)"
                        : `${openCount} open · ${open24Count} 24h · ${closedCount} closed`}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-fit border-border bg-card hover:border-[#a21c78] hover:text-[#a21c78]"
                    onClick={() => setSelectedBranchId(branch.id)}
                  >
                    Edit Timings
                  </Button>
                </div>
              )
            })}
          </CardContent>
        </Card>
      </div>
    )
  }

  if (!activeVenue) {
    return (
      <Card className="border-border bg-card text-foreground">
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Select a venue branch to configure operating timings.
        </CardContent>
      </Card>
    )
  }

  function updateDay(day: DayOfWeek, updater: (prev: DayState) => DayState) {
    setHours((prev) => ({ ...prev, [day]: updater(prev[day]) }))
  }

  function setDayMode(day: DayOfWeek, mode: DayMode) {
    updateDay(day, (prev) => {
      if (mode === "24h") {
        return { mode: "24h", open: "00:00", close: "23:59", durationHours: 24 }
      }
      if (mode === "closed") {
        return { ...prev, mode: "closed" }
      }
      const open = prev.mode === "24h" ? "10:00" : prev.open
      const duration = prev.durationHours >= 24 ? 12 : Math.max(1, prev.durationHours)
      const { time: close } = addHoursToTime(open, duration)
      return { mode: "open", open, close, durationHours: duration }
    })
  }

  function setDayDuration(day: DayOfWeek, nextDuration: number) {
    const clamped = Math.min(24, Math.max(1, Math.round(nextDuration)))
    if (clamped === 24) {
      setDayMode(day, "24h")
      return
    }
    updateDay(day, (prev) => {
      const open = prev.mode === "24h" ? "10:00" : prev.open
      const { time: close } = addHoursToTime(open, clamped)
      return { ...prev, mode: "open", open, durationHours: clamped, close }
    })
  }

  function setDayStartTime(day: DayOfWeek, nextOpen: string) {
    updateDay(day, (prev) => {
      const duration = prev.durationHours >= 24 ? 12 : Math.max(1, prev.durationHours)
      const { time: close } = addHoursToTime(nextOpen, duration)
      return { ...prev, mode: "open", open: nextOpen, close, durationHours: duration }
    })
  }

  function openApplyModal(day: DayOfWeek) {
    setError(null)
    setPresetTarget(null)
    setSourceDay(day)
    setSelectedDays(new Set([day]))
    setApplyModalOpen(true)
  }

  function openPresetModal(
    label: string,
    open: string,
    close: string,
    durationHours: number,
    rangeLabel: string,
  ) {
    if (!canEdit || saving) return
    setError(null)
    setPresetTarget({
      label,
      rangeLabel,
      state: { mode: "open", open, close, durationHours },
    })
    setSelectedDays(new Set())
    setApplyModalOpen(true)
  }

  function closeApplyModal() {
    if (saving) return
    setApplyModalOpen(false)
    setPresetTarget(null)
  }

  function toggleTargetDay(day: DayOfWeek) {
    if (!presetTarget && day === sourceDay) return
    setSelectedDays((prev) => {
      const next = new Set(prev)
      if (next.has(day)) {
        next.delete(day)
      } else {
        next.add(day)
      }
      return next
    })
  }

  const allSelected = selectedDays.size === WEEKDAYS.length

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedDays(presetTarget ? new Set() : new Set([sourceDay]))
    } else {
      setSelectedDays(new Set(WEEKDAYS))
    }
  }

  async function persistSchedule(
    nextSaved: HoursFormState,
    appliedDays: DayOfWeek[],
    successMessage: string,
  ) {
    if (!activeVenue || !canEdit) return
    setError(null)
    setNotice(null)

    const payload: WeeklyOperatingHours = {}
    for (const day of WEEKDAYS) {
      const entry = nextSaved[day]
      if (entry.mode === "closed") {
        payload[day] = null
        continue
      }
      if (entry.mode === "24h") {
        payload[day] = { open: "00:00", close: "23:59" }
        continue
      }
      if (!entry.open || !entry.close || entry.open === entry.close) {
        setError(
          normalizeError(
            `Check timings for ${DAY_TITLE[day]}: opening and closing times cannot be identical.`,
            {
              source: "ui",
              operation: "validate_operating_hours",
              httpStatus: 400,
              log: false,
            },
          ),
        )
        return
      }
      payload[day] = { open: entry.open, close: entry.close }
    }

    setSaving(true)
    try {
      if (isLocalBranch(activeVenue.id)) {
        updateLocalBranch(activeVenue.id, { operating_hours: payload })
      } else if (hasValidOperatingHours(payload)) {
        await updateVenueOperatingHours(activeVenue.id, payload)
        await queryClient.invalidateQueries({ queryKey: ["partner", "venues"] })
      } else {
        // Fallback for overnight (close <= open) or all-closed schedules until partner.ts supports them.
        const jsonPayload: Record<string, Json> = {}
        for (const day of WEEKDAYS) {
          const entry = payload[day]
          jsonPayload[day] = entry ? { open: entry.open, close: entry.close } : null
        }
        const supabase = getSupabaseBrowserClient()
        const { error: updateErr } = await supabase
          .from("venues")
          .update({ operating_hours: jsonPayload })
          .eq("id", activeVenue.id)
        if (updateErr) throw updateErr
        await queryClient.invalidateQueries({ queryKey: ["partner", "venues"] })
      }

      setSavedHours(nextSaved)
      setHours((prev) => {
        const merged = { ...prev }
        for (const day of appliedDays) {
          merged[day] = { ...nextSaved[day] }
        }
        return merged
      })
      setApplyModalOpen(false)
      setPresetTarget(null)
      setNotice(successMessage)
    } catch (err) {
      setApplyModalOpen(false)
      setPresetTarget(null)
      setError(normalizeError(err, { source: "supabase_db", operation: "save_operating_hours" }))
    } finally {
      setSaving(false)
    }
  }

  function handleSetAll247() {
    if (!canEdit || saving) return
    const nextSaved = {} as HoursFormState
    for (const day of WEEKDAYS) {
      nextSaved[day] = { mode: "24h", open: "00:00", close: "23:59", durationHours: 24 }
    }
    void persistSchedule(nextSaved, [...WEEKDAYS], "Saved. Open 24/7 all week.")
  }

  function handleApplyAndSubmit() {
    if (presetTarget) {
      const appliedDays = WEEKDAYS.filter((day) => selectedDays.has(day))
      if (appliedDays.length === 0) return
      const nextSaved: HoursFormState = { ...savedHours }
      for (const day of appliedDays) {
        nextSaved[day] = { ...presetTarget.state }
      }
      const daysSummary =
        appliedDays.length === WEEKDAYS.length
          ? "all 7 days"
          : appliedDays.map((day) => DAY_SHORT[day]).join(", ")
      void persistSchedule(
        nextSaved,
        appliedDays,
        `Updated ${daysSummary} to ${presetTarget.label} (${presetTarget.rangeLabel}).`,
      )
      return
    }

    const template = hours[sourceDay]
    const nextSaved: HoursFormState = { ...savedHours }
    const appliedDays = WEEKDAYS.filter((day) => day === sourceDay || selectedDays.has(day))
    for (const day of appliedDays) {
      nextSaved[day] = { ...template }
    }
    const msg =
      appliedDays.length > 1
        ? `Saved ${DAY_TITLE[sourceDay]}'s hours across ${appliedDays.length} days.`
        : `Saved ${DAY_TITLE[sourceDay]}'s operating timings.`
    void persistSchedule(nextSaved, appliedDays, msg)
  }

  return (
    <div className="w-full max-w-none space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <Clock className="size-5 text-primary" />
            Operating Timings
          </h1>
          <p className="text-sm text-muted-foreground">
            Configure daily hours for <strong>{activeVenue.name}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <BranchSelector />
          {canEdit ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() =>
                  openPresetModal("Standard", "10:00", "22:00", 12, "10 AM – 10 PM")
                }
                className="w-fit rounded-full border-border bg-card text-xs font-medium text-foreground hover:border-[#a21c78] hover:text-[#a21c78]"
              >
                Standard 10 AM – 10 PM
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() =>
                  openPresetModal("Evening Peak", "16:00", "02:00", 10, "4 PM – 2 AM")
                }
                className="w-fit rounded-full border-border bg-card text-xs font-medium text-foreground hover:border-[#a21c78] hover:text-[#a21c78]"
              >
                Evening Peak 4 PM – 2 AM
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={handleSetAll247}
                className="w-fit rounded-full border-primary/30 bg-primary-soft text-xs font-semibold text-primary hover:border-primary hover:bg-primary/10"
              >
                {saving ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <Sparkles className="size-3.5" />
                )}
                Set All Days 24/7
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {error ? (
        <ErrorAlert
          error={error}
          operation={error.operation}
          onDismiss={() => setError(null)}
        />
      ) : null}
      {notice ? (
        <Notice
          tone="success"
          title="Saved"
          autoDismissMs={5000}
          onDismiss={() => setNotice(null)}
        >
          {notice}
        </Notice>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {WEEKDAYS.map((day) => {
          const entry = hours[day]
          const dirty = isDayDirty(entry, savedHours[day])
          const wrapsNextDay =
            entry.mode === "open" && toMinutes(entry.close) <= toMinutes(entry.open)

          return (
            <Card
              key={day}
              className={cn(
                "flex flex-col border bg-card text-foreground transition-all",
                dirty
                  ? "border-primary ring-1 ring-primary/25"
                  : entry.mode === "closed"
                    ? "border-border bg-muted/50"
                    : "border-border",
              )}
            >
              <CardHeader className="space-y-3 pb-3">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold capitalize">
                  <CalendarDays
                    className={cn(
                      "size-4 shrink-0",
                      entry.mode === "closed" ? "text-muted-foreground/80" : "text-primary",
                    )}
                  />
                  <span>{day}</span>
                </CardTitle>

                <div
                  role="group"
                  aria-label={`${day} status`}
                  className="grid grid-cols-3 gap-0.5 rounded-full border border-border bg-background p-0.5 text-[11px] font-medium"
                >
                  {(
                    [
                      { id: "open", label: "Open" },
                      { id: "24h", label: "24 Hours" },
                      { id: "closed", label: "Closed" },
                    ] as const
                  ).map((opt) => {
                    const active = entry.mode === opt.id
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!canEdit}
                        aria-pressed={active}
                        onClick={() => setDayMode(day, opt.id)}
                        className={cn(
                          "rounded-full px-1.5 py-1 text-center transition-colors disabled:opacity-50",
                          active
                            ? opt.id === "closed"
                              ? "bg-slate-700 text-white"
                              : "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </CardHeader>

              <CardContent className="flex flex-1 flex-col justify-between gap-3 pt-0">
                {entry.mode === "closed" ? (
                  <div className="flex min-h-[124px] items-center justify-center rounded-xl border border-dashed border-border bg-card/60 px-3 text-center text-xs font-medium text-muted-foreground/80">
                    Closed for the day
                  </div>
                ) : entry.mode === "24h" ? (
                  <div className="flex min-h-[124px] flex-col items-center justify-center gap-1 rounded-xl border border-primary/20 bg-primary-soft px-3 text-center">
                    <span className="text-xs font-semibold text-primary">Open 24 hrs</span>
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      12:00 AM &ndash; 11:59 PM
                    </span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium text-muted-foreground">Start Time</span>
                      <TimePicker
                        disabled={!canEdit}
                        value={entry.open}
                        align="start"
                        aria-label={`${day} start time`}
                        onChange={(nextValue) => setDayStartTime(day, nextValue)}
                        className="w-full"
                      />
                    </div>

                    <div className="space-y-1">
                      <span className="text-[11px] font-medium text-muted-foreground">Duration</span>
                      <div className="flex h-9 items-center justify-between rounded-full border border-border bg-background px-1.5">
                        <button
                          type="button"
                          disabled={!canEdit || entry.durationHours <= 1}
                          aria-label={`Decrease ${day} duration`}
                          onClick={() => setDayDuration(day, Math.floor(entry.durationHours) - 1)}
                          className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-primary disabled:opacity-40"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <span className="text-xs font-semibold tabular-nums text-foreground">
                          {Number.isInteger(entry.durationHours)
                            ? entry.durationHours
                            : entry.durationHours.toFixed(1)}{" "}
                          hrs
                        </span>
                        <button
                          type="button"
                          disabled={!canEdit || entry.durationHours >= 24}
                          aria-label={`Increase ${day} duration`}
                          onClick={() => setDayDuration(day, Math.ceil(entry.durationHours) + 1)}
                          className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-primary disabled:opacity-40"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-primary/15 bg-primary-soft/70 px-3 py-2 text-xs">
                      <span className="text-muted-foreground">Closes at</span>
                      <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-primary">
                        <ArrowRight className="size-3" />
                        <span>{formatTime12Label(entry.close)}</span>
                        {wrapsNextDay ? (
                          <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold">
                            +1d
                          </span>
                        ) : null}
                      </span>
                    </div>
                  </div>
                )}

                {canEdit && dirty ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={saving}
                    onClick={() => openApplyModal(day)}
                    className="w-full rounded-full bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    Confirm
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          )
        })}
      </div>

      <Dialog
        open={applyModalOpen}
        onOpenChange={(open) => {
          if (!open) closeApplyModal()
        }}
      >
        <DialogContent className="bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              {presetTarget ? "Apply Preset to Days" : "Apply to Other Days"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {presetTarget ? (
                <>
                  Select days to set to{" "}
                  <span className="font-medium text-foreground">{presetTarget.label}</span> (
                  <span className="font-medium text-foreground tabular-nums">
                    {presetTarget.rangeLabel}
                  </span>
                  ):
                </>
              ) : (
                <>
                  Select other days to copy {DAY_TITLE[sourceDay]}&rsquo;s hours (
                  <span className="font-medium text-foreground tabular-nums">
                    {formatDayRange(hours[sourceDay])}
                  </span>
                  ):
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {selectedDays.size} of {WEEKDAYS.length} selected
              </span>
              <button
                type="button"
                onClick={toggleSelectAll}
                className="text-xs font-semibold text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
              >
                {allSelected ? "Clear All" : "Select All"}
              </button>
            </div>

            <div className="grid grid-cols-7 gap-2">
              {WEEKDAYS.map((day) => {
                const isLockedSource = !presetTarget && day === sourceDay
                const checked = isLockedSource || selectedDays.has(day)
                return (
                  <button
                    key={day}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    aria-disabled={isLockedSource}
                    disabled={isLockedSource}
                    onClick={() => toggleTargetDay(day)}
                    className={cn(
                      "group flex flex-col items-center gap-1.5 focus-visible:outline-none",
                      isLockedSource && "cursor-not-allowed opacity-90",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-6 items-center justify-center rounded-md border transition-colors",
                        checked
                          ? "border-[#a21c78] bg-[#a21c78] text-white"
                          : "border-input bg-card text-transparent group-hover:border-[#a21c78]/60",
                        "group-focus-visible:ring-2 group-focus-visible:ring-[#a21c78]/35",
                      )}
                    >
                      <Check className="size-3.5 stroke-[3]" />
                    </span>
                    <span
                      className={cn(
                        "text-[11px] font-medium",
                        checked ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {DAY_SHORT[day]}
                    </span>
                  </button>
                )
              })}
            </div>

            <p className="rounded-lg border border-border bg-background px-3 py-2 text-center text-xs text-muted-foreground">
              {presetTarget
                ? selectedDays.size === 0
                  ? "Select at least one day to apply this preset."
                  : "Unchecked days will keep their current timings."
                : `These days will be updated with ${DAY_TITLE[sourceDay]}’s timings.`}
            </p>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={closeApplyModal}
              className="border-border bg-card text-foreground"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={saving || selectedDays.size === 0}
              onClick={handleApplyAndSubmit}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90 disabled:opacity-50"
            >
              {saving ? <LoaderCircle className="size-4 animate-spin" /> : null}
              Apply &amp; Submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
