"use client"

import { useMemo, useState, type FormEvent } from "react"
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  DoorOpen,
  Layers,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
  Wrench,
  X,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ErrorAlert } from "@/components/app/error-alert"
import { EmptyState } from "@/components/app/loading-state"
import { Notice } from "@/components/app/notice"
import { VenueExtrasManager } from "@/components/partner/venue-extras-manager"
import {
  useCreateResourceMutation,
  useDeleteResourceMutation,
  useUpcomingVenueBookings,
  useUpdateResourceMutation,
} from "@/hooks/use-partner-data"
import type { Json, ResourceRow } from "@/lib/database.types"
import { normalizeError, type AppError } from "@/lib/errors"
import type { VenueWithResources } from "@/lib/queries/partner"
import { cn, formatCurrency } from "@/lib/utils"

const PRESET_CATEGORIES = [
  "PC",
  "PS5",
  "Snooker",
  "Table Tennis",
  "Foosball",
  "Carrom",
  "Cricket Pitch",
  "Futsal",
  "Padel",
  "Badminton",
]

type EditorMode = "unit" | "zone"
type BookingMode = "hybrid" | "bundle_only"
type DiscountType = "none" | "percentage" | "fixed"

type EditorState = {
  resourceId: string | null
  mode: EditorMode
  name: string
  category: string
  rate: string
  parentId: string
  capacity: string
  containerBookingMode: BookingMode
  bundleDiscountType: DiscountType
  bundleDiscountValue: string
  autoFallbackOnMaintenance: boolean
}

function emptyEditor(mode: EditorMode, parentId = ""): EditorState {
  return {
    resourceId: null,
    mode,
    name: "",
    category: mode === "zone" ? "Mixed" : "",
    rate: mode === "zone" ? "0" : "",
    parentId,
    capacity: "",
    containerBookingMode: "hybrid",
    bundleDiscountType: "none",
    bundleDiscountValue: "0",
    autoFallbackOnMaintenance: true,
  }
}

function readCapacity(resource: ResourceRow): number | undefined {
  const metadata = resource.metadata
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return undefined
  const bag = metadata as Record<string, Json | undefined>
  return typeof bag.capacity === "number" ? bag.capacity : undefined
}

function computeZoneBundleRate(
  zone: ResourceRow,
  children: ResourceRow[],
): { baseSum: number; finalRate: number; operationalCount: number; valid: boolean } {
  const operationalChildren = children.filter((c) => c.operational_status !== "maintenance")
  const baseSum = operationalChildren.reduce((sum, c) => sum + Number(c.hourly_rate || 0), 0)
  if (operationalChildren.length === 0) {
    return { baseSum: 0, finalRate: 0, operationalCount: 0, valid: false }
  }
  const discountVal = Number(zone.bundle_discount_value || 0)
  let finalRate = baseSum
  if (zone.bundle_discount_type === "percentage") {
    finalRate = Math.round(baseSum * (1 - discountVal / 100) * 100) / 100
  } else if (zone.bundle_discount_type === "fixed") {
    finalRate = Math.round((baseSum - discountVal) * 100) / 100
  }
  return {
    baseSum,
    finalRate: Math.max(0, finalRate),
    operationalCount: operationalChildren.length,
    valid: finalRate > 0,
  }
}

function partitionResources(resources: ResourceRow[]): {
  zones: ResourceRow[]
  standaloneUnits: ResourceRow[]
  childrenByZone: Map<string, ResourceRow[]>
} {
  const zones: ResourceRow[] = []
  const standaloneUnits: ResourceRow[] = []
  const childrenByZone = new Map<string, ResourceRow[]>()

  for (const r of resources) {
    if (r.is_zone) {
      zones.push(r)
    } else if (r.parent_id) {
      const list = childrenByZone.get(r.parent_id) ?? []
      list.push(r)
      childrenByZone.set(r.parent_id, list)
    } else {
      standaloneUnits.push(r)
    }
  }

  const byOrderThenName = (a: ResourceRow, b: ResourceRow) =>
    a.sort_order !== b.sort_order ? a.sort_order - b.sort_order : a.name.localeCompare(b.name)

  zones.sort(byOrderThenName)
  standaloneUnits.sort(byOrderThenName)
  for (const list of childrenByZone.values()) list.sort(byOrderThenName)

  return { zones, standaloneUnits, childrenByZone }
}

export function ResourceDesigner({ venues }: { venues: VenueWithResources[] }) {
  const [nowMs] = useState(() => Date.now())
  const [venueId, setVenueId] = useState(venues[0]?.id ?? "")
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const createMutation = useCreateResourceMutation()
  const updateMutation = useUpdateResourceMutation()
  const deleteMutation = useDeleteResourceMutation()

  const venue = useMemo(
    () => venues.find((candidate) => candidate.id === venueId) ?? venues[0],
    [venueId, venues],
  )
  const { data: upcomingBookings = [] } = useUpcomingVenueBookings(venue?.id ?? null)

  const { zones, standaloneUnits, childrenByZone } = useMemo(
    () => partitionResources(venue?.resources ?? []),
    [venue],
  )

  const maintenanceBookingAlerts = useMemo(() => {
    if (!venue) return []
    const resourceMap = new Map(venue.resources.map((r) => [r.id, r]))
    const maintenanceIds = new Set(
      venue.resources
        .filter((r) => !r.is_zone && r.operational_status === "maintenance")
        .map((r) => r.id),
    )
    if (maintenanceIds.size === 0) return []

    const twentyFourHoursMs = 24 * 60 * 60 * 1000

    return upcomingBookings
      .filter((booking) => {
        if (!booking.start_time) return false
        const startMs = new Date(booking.start_time).getTime()
        if (!Number.isFinite(startMs) || startMs - nowMs <= twentyFourHoursMs) return false
        if (maintenanceIds.has(booking.resource_id)) return true
        const target = resourceMap.get(booking.resource_id)
        if (target?.is_zone) {
          const children = childrenByZone.get(target.id) ?? []
          return children.some((c) => maintenanceIds.has(c.id))
        }
        return false
      })
      .map((booking) => {
        const startMs = new Date(booking.start_time!).getTime()
        const deadline = new Date(startMs - 2 * 60 * 60 * 1000)
        return {
          booking,
          resourceName: resourceMap.get(booking.resource_id)?.name ?? "Resource",
          deadlineIso: deadline.toLocaleString("en-PK", {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          }),
        }
      })
  }, [venue, upcomingBookings, childrenByZone, nowMs])

  const categorySuggestions = useMemo(() => {
    const existing = (venue?.resources ?? [])
      .map((r) => r.category)
      .filter((c): c is string => Boolean(c && c.trim()))
    return Array.from(new Set([...PRESET_CATEGORIES, ...existing])).sort((a, b) =>
      a.localeCompare(b),
    )
  }, [venue])

  const isPending =
    createMutation.isPending || updateMutation.isPending || deleteMutation.isPending

  function startAdd(mode: EditorMode, parentId = "") {
    setError(null)
    setNotice(null)
    setEditor(emptyEditor(mode, parentId))
  }

  function startEdit(resource: ResourceRow) {
    setError(null)
    setNotice(null)
    const capacity = readCapacity(resource)
    setEditor({
      resourceId: resource.id,
      mode: resource.is_zone ? "zone" : "unit",
      name: resource.name,
      category: resource.category ?? (resource.is_zone ? "Mixed" : ""),
      rate: String(resource.hourly_rate),
      parentId: resource.parent_id ?? "",
      capacity: capacity !== undefined ? String(capacity) : "",
      containerBookingMode:
        resource.container_booking_mode === "bundle_only" ? "bundle_only" : "hybrid",
      bundleDiscountType:
        resource.bundle_discount_type === "percentage" ||
        resource.bundle_discount_type === "fixed"
          ? resource.bundle_discount_type
          : "none",
      bundleDiscountValue: String(resource.bundle_discount_value ?? 0),
      autoFallbackOnMaintenance: resource.auto_fallback_on_maintenance ?? true,
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || !venue) return
    setError(null)
    setNotice(null)

    const isZone = editor.mode === "zone"
    const rate = isZone ? 0 : Number(editor.rate)
    if (!editor.name.trim()) {
      setError(
        normalizeError("Enter a name.", {
          source: "ui",
          operation: "validate_resource",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (!isZone && (!editor.category.trim() || !Number.isFinite(rate) || rate <= 0)) {
      setError(
        normalizeError("Enter a category and a positive hourly rate in PKR.", {
          source: "ui",
          operation: "validate_resource",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    const discountValue = Number(editor.bundleDiscountValue || 0)
    if (isZone && (!Number.isFinite(discountValue) || discountValue < 0)) {
      setError(
        normalizeError("Bundle discount must be 0 or greater.", {
          source: "ui",
          operation: "validate_resource",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (isZone && editor.bundleDiscountType === "percentage" && discountValue >= 100) {
      setError(
        normalizeError("Percentage bundle discount must be less than 100%.", {
          source: "ui",
          operation: "validate_resource",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    const capacity = Number(editor.capacity)
    const metadata: Json =
      Number.isFinite(capacity) && capacity > 0 && editor.capacity.trim() ? { capacity } : {}

    const payload = {
      name: editor.name.trim(),
      category: isZone ? editor.category.trim() || "Mixed" : editor.category.trim(),
      hourly_rate: rate,
      parent_id: isZone ? null : editor.parentId || null,
      is_zone: isZone,
      container_booking_mode: isZone ? editor.containerBookingMode : "hybrid",
      bundle_discount_type: isZone ? editor.bundleDiscountType : "none",
      bundle_discount_value: isZone ? discountValue : 0,
      auto_fallback_on_maintenance: isZone ? editor.autoFallbackOnMaintenance : true,
      metadata,
    }

    try {
      if (editor.resourceId) {
        await updateMutation.mutateAsync({
          resourceId: editor.resourceId,
          values: payload,
        })
        setNotice(`Updated "${editor.name.trim()}".`)
      } else {
        await createMutation.mutateAsync({
          venue_id: venue.id,
          ...payload,
        })
        setNotice(
          isZone
            ? `Zone "${editor.name.trim()}" created.`
            : `Unit "${editor.name.trim()}" added.`,
        )
      }
      setEditor(null)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "save_resource" }))
    }
  }

  async function handleToggleMaintenance(unit: ResourceRow) {
    setError(null)
    setNotice(null)
    const nextStatus =
      unit.operational_status === "maintenance" ? "operational" : "maintenance"
    try {
      await updateMutation.mutateAsync({
        resourceId: unit.id,
        values: { operational_status: nextStatus },
      })
      setNotice(
        nextStatus === "maintenance"
          ? `${unit.name} marked under maintenance.`
          : `${unit.name} restored to operational.`,
      )
    } catch (err) {
      setError(
        normalizeError(err, { source: "supabase_db", operation: "toggle_resource_maintenance" }),
      )
    }
  }

  async function handleQuickZoneUpdate(
    zone: ResourceRow,
    patch: Partial<{
      container_booking_mode: BookingMode
      auto_fallback_on_maintenance: boolean
    }>,
  ) {
    setError(null)
    setNotice(null)
    try {
      await updateMutation.mutateAsync({
        resourceId: zone.id,
        values: patch,
      })
      setNotice(`Updated ${zone.name} settings.`)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "update_zone_settings" }))
    }
  }

  async function handleDelete(resource: ResourceRow) {
    setError(null)
    setNotice(null)
    try {
      await deleteMutation.mutateAsync(resource.id)
      setNotice(`Removed "${resource.name}".`)
      if (editor?.resourceId === resource.id) setEditor(null)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "delete_resource" }))
    }
  }

  if (venues.length === 0) {
    return (
      <EmptyState
        title="No venues yet"
        description="Create your venue first, then design Zones and Bookable Units here."
      />
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#18181B] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          {venues.length > 1 ? (
            <Select
              value={venue?.id}
              onValueChange={(value) => {
                setVenueId(value)
                setEditor(null)
              }}
            >
              <SelectTrigger className="w-[240px] bg-[#222226]">
                <SelectValue placeholder="Select venue" />
              </SelectTrigger>
              <SelectContent>
                {venues.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <div>
              <p className="text-sm font-semibold">{venue?.name}</p>
              <p className="text-xs text-muted-foreground">
                2-Level Inventory: Zones & Standalone Bookable Units
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => startAdd("zone")}>
            <DoorOpen className="size-4" />+ Add Zone / Room
          </Button>
          <Button type="button" size="sm" onClick={() => startAdd("unit")}>
            <Plus className="size-4" />+ Add Bookable Unit
          </Button>
        </div>
      </div>

      {error ? (
        <ErrorAlert
          error={error}
          operation={error.operation}
          title="Action failed"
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

      {maintenanceBookingAlerts.length > 0 ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-amber-200">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-400" />
            <div className="space-y-2">
              <div>
                <p className="text-sm font-semibold text-amber-100">
                  Maintenance Reassignment Needed (Deadline: 2h before kickoff)
                </p>
                <p className="text-xs text-amber-200/80">
                  These confirmed/pending bookings are more than 24h away on units currently marked under maintenance. Reassign or cancel at least 2 hours before kickoff.
                </p>
              </div>
              <ul className="space-y-1.5 text-xs">
                {maintenanceBookingAlerts.map(({ booking, resourceName, deadlineIso }) => (
                  <li
                    key={booking.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-[#121212]/70 px-3 py-2"
                  >
                    <span>
                      <strong className="font-mono">{booking.booking_ref}</strong> —{" "}
                      {resourceName}
                    </span>
                    <span className="tabular-nums text-amber-300">
                      Reassign by {deadlineIso}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : null}

      {editor ? (
        <Card className="border-primary/40 bg-[#18181B]">
          <CardHeader className="flex flex-row items-center justify-between border-b border-white/[0.08] pb-3">
            <CardTitle className="text-base">
              {editor.resourceId
                ? `Edit ${editor.mode === "zone" ? "Zone / Room" : "Bookable Unit"}`
                : editor.mode === "zone"
                  ? "New Zone / Room"
                  : "New Bookable Unit"}
            </CardTitle>
            <Button type="button" size="icon-xs" variant="ghost" onClick={() => setEditor(null)}>
              <X className="size-4" />
            </Button>
          </CardHeader>
          <CardContent className="pt-4">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="res-name">
                    {editor.mode === "zone" ? "Zone / Room Name" : "Unit Name"}
                  </Label>
                  <Input
                    id="res-name"
                    placeholder={editor.mode === "zone" ? "VIP Gaming Hall" : "PC Station 01"}
                    value={editor.name}
                    onChange={(e) =>
                      setEditor((p) => (p ? { ...p, name: e.target.value } : p))
                    }
                    className="bg-[#222226]"
                  />
                </div>

                {editor.mode === "unit" ? (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="res-category">Category</Label>
                      <Input
                        id="res-category"
                        list="khel-resource-categories"
                        placeholder="PC, Snooker, Cricket Pitch"
                        value={editor.category}
                        onChange={(e) =>
                          setEditor((p) => (p ? { ...p, category: e.target.value } : p))
                        }
                        className="bg-[#222226]"
                      />
                      <datalist id="khel-resource-categories">
                        {categorySuggestions.map((cat) => (
                          <option key={cat} value={cat} />
                        ))}
                      </datalist>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="res-rate">Hourly Rate (PKR)</Label>
                      <Input
                        id="res-rate"
                        type="number"
                        min={1}
                        step="50"
                        placeholder="600"
                        value={editor.rate}
                        onChange={(e) =>
                          setEditor((p) => (p ? { ...p, rate: e.target.value } : p))
                        }
                        className="bg-[#222226] tabular-nums"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-2">
                      <Label>Placement</Label>
                      <Select
                        value={editor.parentId || "__standalone__"}
                        onValueChange={(val) =>
                          setEditor((p) =>
                            p
                              ? { ...p, parentId: val === "__standalone__" ? "" : val }
                              : p,
                          )
                        }
                      >
                        <SelectTrigger className="bg-[#222226]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__standalone__">
                            Standalone Unit (Venue Root)
                          </SelectItem>
                          {zones.map((z) => (
                            <SelectItem key={z.id} value={z.id}>
                              Inside Zone: {z.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="res-cap">Capacity (optional)</Label>
                      <Input
                        id="res-cap"
                        type="number"
                        min={1}
                        placeholder="1"
                        value={editor.capacity}
                        onChange={(e) =>
                          setEditor((p) => (p ? { ...p, capacity: e.target.value } : p))
                        }
                        className="bg-[#222226] tabular-nums"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <Label>Zone Booking Mode</Label>
                      <Select
                        value={editor.containerBookingMode}
                        onValueChange={(val) =>
                          setEditor((p) =>
                            p
                              ? {
                                  ...p,
                                  containerBookingMode:
                                    val === "bundle_only" ? "bundle_only" : "hybrid",
                                }
                              : p,
                          )
                        }
                      >
                        <SelectTrigger className="bg-[#222226]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="hybrid">Hybrid (Units or Full Zone)</SelectItem>
                          <SelectItem value="bundle_only">Bundle Only (Full Zone)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Bundle Discount</Label>
                      <Select
                        value={editor.bundleDiscountType}
                        onValueChange={(val) =>
                          setEditor((p) =>
                            p
                              ? {
                                  ...p,
                                  bundleDiscountType:
                                    val === "percentage" || val === "fixed" ? val : "none",
                                }
                              : p,
                          )
                        }
                      >
                        <SelectTrigger className="bg-[#222226]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No Discount</SelectItem>
                          <SelectItem value="percentage">Percentage (%)</SelectItem>
                          <SelectItem value="fixed">Fixed PKR Off</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {editor.bundleDiscountType !== "none" ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="res-discount-val">
                          {editor.bundleDiscountType === "percentage"
                            ? "Discount (%)"
                            : "Discount (PKR)"}
                        </Label>
                        <Input
                          id="res-discount-val"
                          type="number"
                          min={0}
                          max={editor.bundleDiscountType === "percentage" ? 99 : undefined}
                          step={editor.bundleDiscountType === "percentage" ? "1" : "50"}
                          value={editor.bundleDiscountValue}
                          onChange={(e) =>
                            setEditor((p) =>
                              p ? { ...p, bundleDiscountValue: e.target.value } : p,
                            )
                          }
                          className="bg-[#222226] tabular-nums"
                        />
                      </div>
                    ) : null}

                    <div className="flex items-center sm:col-span-2 lg:col-span-3">
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                        <Checkbox
                          checked={editor.autoFallbackOnMaintenance}
                          onCheckedChange={(checked) =>
                            setEditor((p) =>
                              p
                                ? { ...p, autoFallbackOnMaintenance: checked === true }
                                : p,
                            )
                          }
                        />
                        Auto-switch Bundle Only to Hybrid if a child unit goes under maintenance
                      </label>
                    </div>
                  </>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setEditor(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={isPending}>
                  {isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : null}
                  {editor.resourceId ? "Save Changes" : "Create"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            <Layers className="size-4" />
            Zones & Rooms ({zones.length})
          </h3>
        </div>

        {zones.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-[#18181B]/60 p-6 text-center text-xs text-muted-foreground">
            No Zones created yet. Click <strong>+ Add Zone / Room</strong> to group units into a bookable hall or room with optional bundle discounts.
          </div>
        ) : (
          <div className="grid gap-4">
            {zones.map((zone) => {
              const children = childrenByZone.get(zone.id) ?? []
              const rateInfo = computeZoneBundleRate(zone, children)
              const hasMaintenanceChild = children.some(
                (c) => c.operational_status === "maintenance",
              )
              const bundleBlocked =
                zone.container_booking_mode === "bundle_only" &&
                !zone.auto_fallback_on_maintenance &&
                hasMaintenanceChild

              return (
                <Card key={zone.id} className="border-white/10 bg-[#18181B]">
                  <CardHeader className="space-y-3 border-b border-white/[0.08] pb-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="text-base font-semibold">{zone.name}</CardTitle>
                          <Badge
                            variant={
                              zone.container_booking_mode === "bundle_only"
                                ? "default"
                                : "secondary"
                            }
                            className="text-[11px]"
                          >
                            {zone.container_booking_mode === "bundle_only"
                              ? "Bundle Only"
                              : "Hybrid"}
                          </Badge>
                          {zone.bundle_discount_type !== "none" &&
                          Number(zone.bundle_discount_value) > 0 ? (
                            <Badge
                              variant="outline"
                              className="border-emerald-500/40 text-[11px] tabular-nums text-emerald-400"
                            >
                              {zone.bundle_discount_type === "percentage"
                                ? `${zone.bundle_discount_value}% Bundle Off`
                                : `${formatCurrency(zone.bundle_discount_value)} Bundle Off`}
                            </Badge>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span className="tabular-nums">
                            {children.length} unit{children.length === 1 ? "" : "s"} (
                            {rateInfo.operationalCount} operational)
                          </span>
                          {rateInfo.valid ? (
                            <span className="font-semibold tabular-nums text-foreground">
                              Bundle Rate: {formatCurrency(rateInfo.finalRate)}/hr
                              {rateInfo.baseSum > rateInfo.finalRate ? (
                                <span className="ml-1.5 line-through text-muted-foreground">
                                  {formatCurrency(rateInfo.baseSum)}
                                </span>
                              ) : null}
                            </span>
                          ) : (
                            <span className="text-amber-400">
                              Add operational units to calculate bundle rate
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => startAdd("unit", zone.id)}
                          disabled={isPending}
                        >
                          <Plus className="size-3.5" />
                          Add Unit
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() =>
                            handleQuickZoneUpdate(zone, {
                              container_booking_mode:
                                zone.container_booking_mode === "bundle_only"
                                  ? "hybrid"
                                  : "bundle_only",
                            })
                          }
                          disabled={isPending}
                        >
                          Switch to{" "}
                          {zone.container_booking_mode === "bundle_only"
                            ? "Hybrid"
                            : "Bundle Only"}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => startEdit(zone)}
                          disabled={isPending}
                        >
                          <Pencil className="size-3" />
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() => handleDelete(zone)}
                          disabled={isPending}
                        >
                          <Trash2 className="size-3" />
                        </Button>
                      </div>
                    </div>

                    {bundleBlocked ? (
                      <div className="flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-400" />
                        <div>
                          <p className="font-semibold text-red-100">
                            Bundle Blocked by Maintenance
                          </p>
                          <p className="text-red-200/80">
                            This Zone is set to Bundle Only with auto-fallback disabled, and at least one child unit is under maintenance. New bundle holds are blocked until repaired or switched to Hybrid.
                          </p>
                        </div>
                      </div>
                    ) : null}
                  </CardHeader>

                  <CardContent className="pt-4">
                    {children.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-white/10 p-4 text-center text-xs text-muted-foreground">
                        No units inside {zone.name} yet. Click <strong>Add Unit</strong> above.
                      </p>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {children.map((unit) => (
                          <UnitTile
                            key={unit.id}
                            unit={unit}
                            disabled={isPending}
                            onEdit={() => startEdit(unit)}
                            onDelete={() => handleDelete(unit)}
                            onToggleMaintenance={() => handleToggleMaintenance(unit)}
                          />
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      <div className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          <Boxes className="size-4" />
          Standalone Units ({standaloneUnits.length})
        </h3>
        {standaloneUnits.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-[#18181B]/60 p-6 text-center text-xs text-muted-foreground">
            No standalone units. Add units directly at the venue root when they do not belong inside a Zone.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {standaloneUnits.map((unit) => (
              <UnitTile
                key={unit.id}
                unit={unit}
                disabled={isPending}
                onEdit={() => startEdit(unit)}
                onDelete={() => handleDelete(unit)}
                onToggleMaintenance={() => handleToggleMaintenance(unit)}
              />
            ))}
          </div>
        )}
      </div>

      {venue ? <VenueExtrasManager venueId={venue.id} resources={venue.resources} /> : null}
    </div>
  )
}

function UnitTile({
  unit,
  disabled,
  onEdit,
  onDelete,
  onToggleMaintenance,
}: {
  unit: ResourceRow
  disabled: boolean
  onEdit: () => void
  onDelete: () => void
  onToggleMaintenance: () => void
}) {
  const isMaintenance = unit.operational_status === "maintenance"
  const capacity = readCapacity(unit)

  return (
    <div
      className={cn(
        "flex flex-col justify-between gap-3 rounded-xl border p-3.5 transition-colors",
        isMaintenance
          ? "border-amber-500/40 bg-amber-500/[0.06]"
          : "border-white/[0.08] bg-[#121212]",
      )}
    >
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{unit.name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {unit.category ? (
                <Badge variant="outline" className="text-[10px]">
                  {unit.category}
                </Badge>
              ) : null}
              {capacity ? (
                <Badge variant="secondary" className="text-[10px] tabular-nums">
                  Cap {capacity}
                </Badge>
              ) : null}
            </div>
          </div>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">
            {formatCurrency(unit.hourly_rate)}
            <span className="text-[11px] font-normal text-muted-foreground">/hr</span>
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.06] pt-2.5">
        <Button
          type="button"
          size="xs"
          variant={isMaintenance ? "outline" : "ghost"}
          className={cn(
            "text-[11px]",
            isMaintenance
              ? "border-amber-500/40 text-amber-300 hover:bg-amber-500/15"
              : "text-emerald-400 hover:text-emerald-300",
          )}
          onClick={onToggleMaintenance}
          disabled={disabled}
        >
          {isMaintenance ? (
            <>
              <Wrench className="size-3" />
              Maintenance
            </>
          ) : (
            <>
              <CheckCircle2 className="size-3" />
              Operational
            </>
          )}
        </Button>

        <div className="flex items-center gap-1">
          <Button type="button" size="xs" variant="ghost" onClick={onEdit} disabled={disabled}>
            <Pencil className="size-3" />
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={onDelete}
            disabled={disabled}
          >
            <Trash2 className="size-3" />
          </Button>
        </div>
      </div>
    </div>
  )
}
