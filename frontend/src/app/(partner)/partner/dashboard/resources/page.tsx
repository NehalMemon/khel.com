"use client"

import { useMemo, useState, type FormEvent } from "react"
import {
  ChevronDown,
  ChevronRight,
  Layers,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
  Wrench,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Notice } from "@/components/app/notice"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import {
  useCreateResourceMutation,
  useDeleteResourceMutation,
  useUpdateResourceMutation,
} from "@/hooks/use-partner-data"
import type { Json, ResourceRow } from "@/lib/database.types"
import { formatCurrency, getErrorMessage } from "@/lib/utils"

const CATEGORIES = [
  "Futsal",
  "Cricket",
  "Padel",
  "Badminton",
  "PC",
  "PS5",
  "Snooker",
  "Table Tennis",
  "Foosball",
  "Other",
]

type ResourceFormState = {
  id: string | null
  isZone: boolean
  name: string
  category: string
  hourlyRate: string
  parentId: string
  capacity: string
  notes: string
}

function readMeta(resource: ResourceRow): { capacity?: number; notes?: string } {
  const m = resource.metadata
  if (!m || typeof m !== "object" || Array.isArray(m)) return {}
  const bag = m as Record<string, Json | undefined>
  return {
    capacity: typeof bag.capacity === "number" ? bag.capacity : undefined,
    notes: typeof bag.notes === "string" ? bag.notes : undefined,
  }
}

export default function PartnerResourcesPage() {
  const { activeVenue, can } = useVenuePermissions()
  const createMutation = useCreateResourceMutation()
  const updateMutation = useUpdateResourceMutation()
  const deleteMutation = useDeleteResourceMutation()

  const canManage = can("manage_zones")
  const canToggleMaint = can("toggle_maintenance") || canManage

  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<ResourceFormState>({
    id: null,
    isZone: false,
    name: "",
    category: "Futsal",
    hourlyRate: "1500",
    parentId: "",
    capacity: "1",
    notes: "",
  })

  const [maintTarget, setMaintTarget] = useState<ResourceRow | null>(null)
  const [maintReason, setMaintReason] = useState("")
  const [deleteTarget, setDeleteTarget] = useState<ResourceRow | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const resources = useMemo(() => activeVenue?.resources ?? [], [activeVenue])

  const { zones, standaloneUnits, childrenByZone } = useMemo(() => {
    const z: ResourceRow[] = []
    const standalone: ResourceRow[] = []
    const byZone = new Map<string, ResourceRow[]>()

    for (const r of resources) {
      if (r.is_zone) {
        z.push(r)
      } else if (r.parent_id) {
        const list = byZone.get(r.parent_id) ?? []
        list.push(r)
        byZone.set(r.parent_id, list)
      } else {
        standalone.push(r)
      }
    }
    return { zones: z, standaloneUnits: standalone, childrenByZone: byZone }
  }, [resources])

  if (!activeVenue) return null

  function openCreate(isZone: boolean, parentId = "") {
    setError(null)
    setForm({
      id: null,
      isZone,
      name: "",
      category: isZone ? "Mixed" : "Futsal",
      hourlyRate: isZone ? "0" : "1500",
      parentId,
      capacity: "1",
      notes: "",
    })
    setModalOpen(true)
  }

  function openEdit(resource: ResourceRow) {
    setError(null)
    const meta = readMeta(resource)
    setForm({
      id: resource.id,
      isZone: resource.is_zone,
      name: resource.name,
      category: resource.category ?? "Other",
      hourlyRate: String(resource.hourly_rate),
      parentId: resource.parent_id ?? "",
      capacity: meta.capacity ? String(meta.capacity) : "1",
      notes: meta.notes ?? "",
    })
    setModalOpen(true)
  }

  async function handleSaveResource(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!activeVenue) return
    setError(null)
    setNotice(null)

    const rate = form.isZone ? 0 : Number(form.hourlyRate)
    const cap = Number(form.capacity)
    if (!form.name.trim()) {
      setError("Resource name is required.")
      return
    }
    if (!form.isZone && (!Number.isFinite(rate) || rate <= 0)) {
      setError("Enter a valid positive hourly rate.")
      return
    }

    const metadata: Json = {
      ...(Number.isFinite(cap) && cap > 0 ? { capacity: cap } : {}),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
    }

    try {
      if (form.id) {
        await updateMutation.mutateAsync({
          resourceId: form.id,
          values: {
            name: form.name.trim(),
            category: form.category,
            hourly_rate: rate,
            parent_id: form.isZone ? null : form.parentId || null,
            metadata,
          },
        })
        setNotice(`Updated "${form.name.trim()}".`)
      } else {
        await createMutation.mutateAsync({
          venue_id: activeVenue.id,
          is_zone: form.isZone,
          name: form.name.trim(),
          category: form.category,
          hourly_rate: rate,
          parent_id: form.isZone ? null : form.parentId || null,
          metadata,
        })
        setNotice(`Created "${form.name.trim()}".`)
      }
      setModalOpen(false)
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  async function confirmToggleMaintenance() {
    if (!maintTarget) return
    setError(null)
    setNotice(null)
    const nextStatus =
      maintTarget.operational_status === "maintenance" ? "operational" : "maintenance"
    const meta = readMeta(maintTarget)
    try {
      await updateMutation.mutateAsync({
        resourceId: maintTarget.id,
        values: {
          operational_status: nextStatus,
          metadata: {
            ...(meta.capacity ? { capacity: meta.capacity } : {}),
            ...(meta.notes ? { notes: meta.notes } : {}),
            ...(nextStatus === "maintenance" && maintReason.trim()
              ? { maintenance_reason: maintReason.trim() }
              : {}),
          },
        },
      })
      setNotice(
        nextStatus === "maintenance"
          ? `"${maintTarget.name}" placed in Maintenance Mode.`
          : `"${maintTarget.name}" restored to Active.`,
      )
      setMaintTarget(null)
      setMaintReason("")
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return
    setError(null)
    setNotice(null)
    try {
      await deleteMutation.mutateAsync(deleteTarget.id)
      setNotice(`Removed "${deleteTarget.name}".`)
      setDeleteTarget(null)
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  const isBusy =
    createMutation.isPending || updateMutation.isPending || deleteMutation.isPending

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#121420]">
            <Layers className="size-5 text-[#B0228C]" />
            Resources & Courts
          </h1>
          <p className="text-sm text-slate-500">
            Organize parent zones, bookable units, and maintenance availability for{" "}
            <strong>{activeVenue.name}</strong>.
          </p>
        </div>

        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="border-slate-200 bg-white text-[#121420]"
              onClick={() => openCreate(true)}
            >
              <Plus className="size-4" />
              Add Parent Zone
            </Button>
            <Button
              size="sm"
              className="bg-[#B0228C] text-white hover:bg-[#B0228C]/90"
              onClick={() => openCreate(false)}
            >
              <Plus className="size-4" />
              Add Bookable Unit
            </Button>
          </div>
        ) : null}
      </div>

      {error ? <Notice tone="error" title="Action failed">{error}</Notice> : null}
      {notice ? <Notice tone="success" title="Updated">{notice}</Notice> : null}

      {resources.length === 0 ? (
        <Card className="border-slate-200 bg-white text-[#121420]">
          <CardContent className="py-12 text-center">
            <Layers className="mx-auto size-10 text-slate-400" />
            <h2 className="mt-3 text-lg font-semibold">No resources yet</h2>
            <p className="mt-1 text-sm text-slate-500">
              Create your first parent zone or standalone bookable unit to start accepting bookings.
            </p>
            {canManage ? (
              <Button
                className="mt-5 bg-[#B0228C] text-white hover:bg-[#B0228C]/90"
                onClick={() => openCreate(false)}
              >
                <Plus className="size-4" />+ Add First Resource
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {zones.map((zone) => {
            const children = childrenByZone.get(zone.id) ?? []
            const isExpanded = expanded[zone.id] ?? true
            const zoneMaint = zone.operational_status === "maintenance"
            const zoneMeta = readMeta(zone)

            return (
              <Card
                key={zone.id}
                className={
                  zoneMaint
                    ? "border-[#F97316]/50 bg-orange-50/40 text-[#121420]"
                    : "border-slate-200 bg-white text-[#121420]"
                }
              >
                <CardHeader className="border-b border-slate-100 pb-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded((p) => ({ ...p, [zone.id]: !isExpanded }))
                        }
                        className="rounded p-1 text-slate-500 hover:bg-slate-100"
                        aria-label="Toggle zone"
                      >
                        {isExpanded ? (
                          <ChevronDown className="size-4" />
                        ) : (
                          <ChevronRight className="size-4" />
                        )}
                      </button>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="text-base">{zone.name}</CardTitle>
                          <Badge variant="outline" className="border-slate-200 text-[11px]">
                            {zone.category ?? "Zone"}
                          </Badge>
                          <Badge
                            className={
                              zoneMaint
                                ? "bg-[#F97316] text-white"
                                : "bg-[#10B981]/15 text-[#10B981]"
                            }
                          >
                            {zoneMaint ? "Maintenance" : "Active"}
                          </Badge>
                          {zoneMeta.capacity ? (
                            <span className="text-xs tabular-nums text-slate-500">
                              Cap {zoneMeta.capacity}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {canManage ? (
                        <Button
                          size="xs"
                          variant="outline"
                          className="border-slate-200"
                          onClick={() => openCreate(false, zone.id)}
                        >
                          <Plus className="size-3.5" />
                          Add Child
                        </Button>
                      ) : null}
                      {canToggleMaint ? (
                        <Button
                          size="xs"
                          variant="outline"
                          className="border-slate-200"
                          onClick={() => {
                            setMaintReason("")
                            setMaintTarget(zone)
                          }}
                        >
                          <Wrench className="size-3.5" />
                          {zoneMaint ? "Resume" : "Maintenance"}
                        </Button>
                      ) : null}
                      {canManage ? (
                        <>
                          <Button size="xs" variant="ghost" onClick={() => openEdit(zone)}>
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            className="text-destructive"
                            onClick={() => setDeleteTarget(zone)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                </CardHeader>

                {isExpanded ? (
                  <CardContent className="pt-3">
                    {children.length === 0 ? (
                      <p className="py-3 text-xs text-slate-500">
                        No child units in this zone yet.
                      </p>
                    ) : (
                      <div className="space-y-2 pl-4 sm:pl-7">
                        {children.map((unit) => {
                          const unitMaint =
                            unit.operational_status === "maintenance" || zoneMaint
                          const unitMeta = readMeta(unit)
                          return (
                            <div
                              key={unit.id}
                              className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 sm:flex-row sm:items-center"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-[#121420]">{unit.name}</span>
                                <Badge variant="outline" className="border-slate-200 text-[10px]">
                                  {unit.category ?? "Unit"}
                                </Badge>
                                <span className="text-xs font-semibold tabular-nums text-[#B0228C]">
                                  {formatCurrency(unit.hourly_rate)}/hr
                                </span>
                                {unitMeta.capacity ? (
                                  <span className="text-xs tabular-nums text-slate-500">
                                    Cap {unitMeta.capacity}
                                  </span>
                                ) : null}
                                <Badge
                                  className={
                                    unitMaint
                                      ? "bg-[#F97316] text-white"
                                      : "bg-[#10B981]/15 text-[#10B981]"
                                  }
                                >
                                  {zoneMaint && unit.operational_status !== "maintenance"
                                    ? "Paused (Zone)"
                                    : unit.operational_status === "maintenance"
                                      ? "Maintenance"
                                      : "Active"}
                                </Badge>
                              </div>

                              <div className="flex items-center gap-1.5">
                                {canToggleMaint ? (
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    className="border-slate-200 bg-white"
                                    onClick={() => {
                                      setMaintReason("")
                                      setMaintTarget(unit)
                                    }}
                                  >
                                    <Wrench className="size-3" />
                                  </Button>
                                ) : null}
                                {canManage ? (
                                  <>
                                    <Button
                                      size="xs"
                                      variant="ghost"
                                      onClick={() => openEdit(unit)}
                                    >
                                      <Pencil className="size-3" />
                                    </Button>
                                    <Button
                                      size="xs"
                                      variant="ghost"
                                      className="text-destructive"
                                      onClick={() => setDeleteTarget(unit)}
                                    >
                                      <Trash2 className="size-3" />
                                    </Button>
                                  </>
                                ) : null}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </CardContent>
                ) : null}
              </Card>
            )
          })}

          {standaloneUnits.length > 0 ? (
            <Card className="border-slate-200 bg-white text-[#121420]">
              <CardHeader className="border-b border-slate-100 pb-3">
                <CardTitle className="text-base">Standalone Units</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 pt-3">
                {standaloneUnits.map((unit) => {
                  const unitMaint = unit.operational_status === "maintenance"
                  const unitMeta = readMeta(unit)
                  return (
                    <div
                      key={unit.id}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 sm:flex-row sm:items-center"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{unit.name}</span>
                        <Badge variant="outline" className="border-slate-200 text-[10px]">
                          {unit.category ?? "Unit"}
                        </Badge>
                        <span className="text-xs font-semibold tabular-nums text-[#B0228C]">
                          {formatCurrency(unit.hourly_rate)}/hr
                        </span>
                        {unitMeta.capacity ? (
                          <span className="text-xs tabular-nums text-slate-500">
                            Cap {unitMeta.capacity}
                          </span>
                        ) : null}
                        <Badge
                          className={
                            unitMaint
                              ? "bg-[#F97316] text-white"
                              : "bg-[#10B981]/15 text-[#10B981]"
                          }
                        >
                          {unitMaint ? "Maintenance" : "Active"}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {canToggleMaint ? (
                          <Button
                            size="xs"
                            variant="outline"
                            className="border-slate-200 bg-white"
                            onClick={() => {
                              setMaintReason("")
                              setMaintTarget(unit)
                            }}
                          >
                            <Wrench className="size-3" />
                          </Button>
                        ) : null}
                        {canManage ? (
                          <>
                            <Button size="xs" variant="ghost" onClick={() => openEdit(unit)}>
                              <Pencil className="size-3" />
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              className="text-destructive"
                              onClick={() => setDeleteTarget(unit)}
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {form.id
                ? `Edit ${form.isZone ? "Parent Zone" : "Bookable Unit"}`
                : form.isZone
                  ? "Create Parent Zone"
                  : "Create Bookable Unit"}
            </DialogTitle>
            <DialogDescription>
              Configure resource details for {activeVenue.name}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveResource} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="res-name">Name</Label>
              <Input
                id="res-name"
                required
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder={form.isZone ? "e.g. Gaming Zone" : "e.g. PC Station 01"}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Sport / Category</Label>
                <Select
                  value={form.category}
                  onValueChange={(v) => setForm((p) => ({ ...p, category: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="res-cap">Capacity</Label>
                <Input
                  id="res-cap"
                  type="number"
                  min={1}
                  value={form.capacity}
                  onChange={(e) => setForm((p) => ({ ...p, capacity: e.target.value }))}
                />
              </div>
            </div>

            {!form.isZone ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="res-rate">Hourly Rate (PKR)</Label>
                  <Input
                    id="res-rate"
                    type="number"
                    min={1}
                    required
                    value={form.hourlyRate}
                    onChange={(e) => setForm((p) => ({ ...p, hourlyRate: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Parent Zone (optional)</Label>
                  <Select
                    value={form.parentId || "__none__"}
                    onValueChange={(v) =>
                      setForm((p) => ({ ...p, parentId: v === "__none__" ? "" : v }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Standalone (No Parent)</SelectItem>
                      {zones.map((z) => (
                        <SelectItem key={z.id} value={z.id}>
                          {z.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="res-notes">Notes (optional)</Label>
              <Textarea
                id="res-notes"
                rows={2}
                value={form.notes}
                onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Surface specs, equipment details..."
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isBusy}
                className="bg-[#B0228C] text-white hover:bg-[#B0228C]/90"
              >
                {isBusy ? <LoaderCircle className="size-4 animate-spin" /> : null}
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={maintTarget !== null} onOpenChange={(o) => !o && setMaintTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {maintTarget?.operational_status === "maintenance"
                ? `Restore "${maintTarget.name}" to Active?`
                : `Put "${maintTarget?.name}" in Maintenance Mode?`}
            </DialogTitle>
            <DialogDescription>
              {maintTarget?.operational_status === "maintenance"
                ? "Customers will be able to book this resource again."
                : "New holds and bookings will be blocked while in maintenance."}
            </DialogDescription>
          </DialogHeader>
          {maintTarget?.operational_status !== "maintenance" ? (
            <Textarea
              placeholder="Optional maintenance reason/note..."
              value={maintReason}
              onChange={(e) => setMaintReason(e.target.value)}
              rows={2}
            />
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setMaintTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={isBusy}
              className="bg-[#F97316] text-white hover:bg-[#F97316]/90"
              onClick={() => void confirmToggleMaintenance()}
            >
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete &ldquo;{deleteTarget?.name}&rdquo;?</DialogTitle>
            <DialogDescription>
              This action cannot be undone. Resources with bookings within 24 hours cannot be deleted.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={isBusy} onClick={() => void confirmDelete()}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
