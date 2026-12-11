"use client"

import { useState } from "react"
import { CheckCircle2, Circle, Clock, Layers, LoaderCircle, Rocket, Save } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Notice } from "@/components/app/notice"
import { ResourceDesigner } from "@/components/partner/resource-designer"
import {
  usePublishVenueMutation,
  useUpdateVenueOperatingHoursMutation,
} from "@/hooks/use-partner-data"
import {
  WEEKDAYS,
  type DayOfWeek,
  type WeeklyOperatingHours,
} from "@/lib/database.types"
import {
  hasValidOperatingHours,
  parseWeeklyOperatingHours,
  type VenueWithResources,
} from "@/lib/queries/partner"
import { getErrorMessage } from "@/lib/utils"

const DAY_LABELS: Record<DayOfWeek, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
}

const DEFAULT_DAY_HOURS = { open: "10:00", close: "22:00" }

export function DraftVenueSetupWizard({
  venue,
  phonePending,
}: {
  venue: VenueWithResources
  phonePending: boolean
}) {
  const [hours, setHours] = useState<WeeklyOperatingHours>(() =>
    parseWeeklyOperatingHours(venue.operating_hours),
  )
  const [step, setStep] = useState<"hours" | "resources" | "publish">("hours")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const saveHoursMutation = useUpdateVenueOperatingHoursMutation()
  const publishMutation = usePublishVenueMutation()

  const hoursReady = hasValidOperatingHours(venue.operating_hours)
  const activeResourcesCount = venue.resources.filter((r) => r.is_active !== false).length
  const resourcesReady = activeResourcesCount > 0
  const canPublish = hoursReady && resourcesReady && !phonePending

  function toggleDay(day: DayOfWeek) {
    setHours((current) => ({
      ...current,
      [day]: current[day] ? null : { ...DEFAULT_DAY_HOURS },
    }))
  }

  function updateDayTime(day: DayOfWeek, field: "open" | "close", value: string) {
    setHours((current) => {
      const existing = current[day] ?? { ...DEFAULT_DAY_HOURS }
      return {
        ...current,
        [day]: {
          ...existing,
          [field]: value,
        },
      }
    })
  }

  async function handleSaveHours() {
    setError(null)
    setNotice(null)
    if (!hasValidOperatingHours(hours)) {
      setError("Enable at least one day with an opening time earlier than closing time.")
      return
    }
    try {
      await saveHoursMutation.mutateAsync({ venueId: venue.id, operatingHours: hours })
      setNotice("Weekly operating hours saved.")
      setStep("resources")
    } catch (caught) {
      setError(getErrorMessage(caught))
    }
  }

  async function handlePublish() {
    setError(null)
    setNotice(null)
    try {
      await publishMutation.mutateAsync(venue.id)
      setNotice(`${venue.name} is now published and live for bookings.`)
    } catch (caught) {
      setError(getErrorMessage(caught))
    }
  }

  return (
    <Card>
      <CardHeader className="border-b">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>Setup checklist: {venue.name}</CardTitle>
              <Badge variant="outline">Draft</Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Complete weekly operating hours and add at least one active resource to publish.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={step === "hours" ? "default" : "outline"}
              onClick={() => setStep("hours")}
            >
              <Clock />
              1. Hours
            </Button>
            <Button
              type="button"
              size="sm"
              variant={step === "resources" ? "default" : "outline"}
              onClick={() => setStep("resources")}
            >
              <Layers />
              2. Resources ({activeResourcesCount})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={step === "publish" ? "default" : "outline"}
              onClick={() => setStep("publish")}
            >
              <Rocket />
              3. Publish
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="grid gap-5 pt-5">
        {error ? (
          <Notice tone="error" title="Setup action failed">
            {error}
          </Notice>
        ) : null}
        {notice ? (
          <Notice tone="success" title="Updated">
            {notice}
          </Notice>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-3">
          <ChecklistPill done={hoursReady} label="Operating hours saved" />
          <ChecklistPill done={resourcesReady} label={`${activeResourcesCount} active resource(s)`} />
          <ChecklistPill done={!phonePending} label="Verified owner phone" />
        </div>

        {step === "hours" ? (
          <div className="grid gap-3">
            {WEEKDAYS.map((day) => {
              const entry = hours[day]
              const enabled = Boolean(entry)
              return (
                <div
                  key={day}
                  className="flex flex-col justify-between gap-3 rounded-xl border p-3 sm:flex-row sm:items-center"
                >
                  <div className="flex items-center gap-3">
                    <Button
                      type="button"
                      size="sm"
                      variant={enabled ? "secondary" : "outline"}
                      onClick={() => toggleDay(day)}
                    >
                      {enabled ? "Open" : "Closed"}
                    </Button>
                    <Label className="font-medium">{DAY_LABELS[day]}</Label>
                  </div>
                  {enabled && entry ? (
                    <div className="flex items-center gap-2">
                      <Input
                        type="time"
                        aria-label={`${DAY_LABELS[day]} open`}
                        value={entry.open}
                        onChange={(e) => updateDayTime(day, "open", e.target.value)}
                        className="h-9 w-32"
                      />
                      <span className="text-sm text-muted-foreground">to</span>
                      <Input
                        type="time"
                        aria-label={`${DAY_LABELS[day]} close`}
                        value={entry.close}
                        onChange={(e) => updateDayTime(day, "close", e.target.value)}
                        className="h-9 w-32"
                      />
                    </div>
                  ) : (
                    <span className="text-sm text-muted-foreground">Closed all day</span>
                  )}
                </div>
              )
            })}
            <div className="flex justify-end">
              <Button
                type="button"
                disabled={saveHoursMutation.isPending}
                onClick={handleSaveHours}
              >
                {saveHoursMutation.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}
                Save operating hours
              </Button>
            </div>
          </div>
        ) : null}

        {step === "resources" ? <ResourceDesigner venues={[venue]} /> : null}

        {step === "publish" ? (
          <div className="flex flex-col justify-between gap-4 rounded-xl border p-4 sm:flex-row sm:items-center">
            <div>
              <p className="font-semibold">
                {canPublish ? "Ready to go live" : "Complete all checklist items before publishing"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Publishing makes {venue.name} visible in customer search and opens dynamic slot holds.
              </p>
            </div>
            <Button
              type="button"
              disabled={!canPublish || publishMutation.isPending}
              onClick={handlePublish}
            >
              {publishMutation.isPending ? <LoaderCircle className="animate-spin" /> : <Rocket />}
              Publish venue
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function ChecklistPill({ done, label }: { done: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
      {done ? (
        <CheckCircle2 className="size-4 text-emerald-600" />
      ) : (
        <Circle className="size-4 text-muted-foreground" />
      )}
      <span className={done ? "font-medium" : "text-muted-foreground"}>{label}</span>
    </div>
  )
}
