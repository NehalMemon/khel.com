"use client"

import { useState, type FormEvent } from "react"
import { LoaderCircle, PackagePlus, Pencil, Plus, Trash2, X } from "lucide-react"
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
import { Notice } from "@/components/app/notice"
import {
  useDeleteVenueExtraMutation,
  useSaveVenueExtraMutation,
  useVenueExtras,
} from "@/hooks/use-partner-data"
import type { ResourceRow } from "@/lib/database.types"
import { normalizeError, type AppError } from "@/lib/errors"
import type { VenueExtraWithResources } from "@/lib/queries/partner"
import { formatCurrency } from "@/lib/utils"

type ExtraFormState = {
  id: string | null
  name: string
  description: string
  price: string
  billingType: "per_hour" | "flat"
  scope: "venue_wide" | "selected_resources"
  isActive: boolean
  resourceIds: string[]
}

function emptyExtraForm(): ExtraFormState {
  return {
    id: null,
    name: "",
    description: "",
    price: "",
    billingType: "flat",
    scope: "venue_wide",
    isActive: true,
    resourceIds: [],
  }
}

export function VenueExtrasManager({
  venueId,
  resources,
}: {
  venueId: string
  resources: ResourceRow[]
}) {
  const { data: extras = [], isLoading } = useVenueExtras(venueId)
  const saveMutation = useSaveVenueExtraMutation()
  const deleteMutation = useDeleteVenueExtraMutation()

  const [form, setForm] = useState<ExtraFormState | null>(null)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const resourceMap = new Map(resources.map((r) => [r.id, r]))

  function startEdit(extra: VenueExtraWithResources) {
    setError(null)
    setNotice(null)
    setForm({
      id: extra.id,
      name: extra.name,
      description: extra.description ?? "",
      price: String(extra.price),
      billingType: extra.billing_type === "per_hour" ? "per_hour" : "flat",
      scope: extra.scope === "selected_resources" ? "selected_resources" : "venue_wide",
      isActive: extra.is_active,
      resourceIds: extra.resource_ids,
    })
  }

  function toggleResource(resourceId: string) {
    setForm((prev) => {
      if (!prev) return prev
      const exists = prev.resourceIds.includes(resourceId)
      return {
        ...prev,
        resourceIds: exists
          ? prev.resourceIds.filter((id) => id !== resourceId)
          : [...prev.resourceIds, resourceId],
      }
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!form) return
    setError(null)
    setNotice(null)

    const price = Number(form.price)
    if (!form.name.trim() || !Number.isFinite(price) || price <= 0) {
      setError(
        normalizeError("Enter an extra name and a positive price in PKR.", {
          source: "ui",
          operation: "validate_venue_extra",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (form.scope === "selected_resources" && form.resourceIds.length === 0) {
      setError(
        normalizeError(
          "Select at least one Zone or Unit when scoping an extra to selected resources.",
          {
            source: "ui",
            operation: "validate_venue_extra",
            httpStatus: 400,
            log: false,
          },
        ),
      )
      return
    }

    try {
      await saveMutation.mutateAsync({
        id: form.id ?? undefined,
        values: {
          venue_id: venueId,
          name: form.name.trim(),
          description: form.description.trim() || null,
          price,
          billing_type: form.billingType,
          scope: form.scope,
          is_active: form.isActive,
        },
        resourceIds: form.scope === "selected_resources" ? form.resourceIds : [],
      })
      setNotice(form.id ? `Updated "${form.name.trim()}".` : `Added "${form.name.trim()}".`)
      setForm(null)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "save_venue_extra" }))
    }
  }

  async function handleDelete(extra: VenueExtraWithResources) {
    setError(null)
    setNotice(null)
    try {
      await deleteMutation.mutateAsync(extra.id)
      setNotice(`Removed "${extra.name}".`)
      if (form?.id === extra.id) setForm(null)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "delete_venue_extra" }))
    }
  }

  const isBusy = saveMutation.isPending || deleteMutation.isPending

  return (
    <Card className="border-white/10 bg-[#18181B]">
      <CardHeader className="flex flex-col gap-3 border-b border-white/[0.08] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <PackagePlus className="size-4 text-primary" />
            Add-On Extras & Equipment
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Offer gear, refreshments, or controllers either venue-wide or scoped to specific Zones or Units.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={() => {
            setError(null)
            setNotice(null)
            setForm(emptyExtraForm())
          }}
        >
          <Plus className="size-4" />
          Add Extra
        </Button>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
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

        {form ? (
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-xl border border-white/10 bg-[#121212] p-4"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">
                {form.id ? "Edit Extra" : "New Add-On Extra"}
              </p>
              <Button type="button" size="icon-xs" variant="ghost" onClick={() => setForm(null)}>
                <X className="size-3.5" />
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="extra-name">Name</Label>
                <Input
                  id="extra-name"
                  placeholder="Bat & Ball Kit"
                  value={form.name}
                  onChange={(e) => setForm((p) => (p ? { ...p, name: e.target.value } : p))}
                  className="bg-[#222226]"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="extra-price">Price (PKR)</Label>
                <Input
                  id="extra-price"
                  type="number"
                  min={1}
                  step="50"
                  placeholder="500"
                  value={form.price}
                  onChange={(e) => setForm((p) => (p ? { ...p, price: e.target.value } : p))}
                  className="bg-[#222226] tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <Label>Billing</Label>
                <Select
                  value={form.billingType}
                  onValueChange={(value) =>
                    setForm((p) =>
                      p ? { ...p, billingType: value === "per_hour" ? "per_hour" : "flat" } : p,
                    )
                  }
                >
                  <SelectTrigger className="bg-[#222226]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="flat">Flat Fee (per booking)</SelectItem>
                    <SelectItem value="per_hour">Per Hour</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="extra-desc">Description (optional)</Label>
                <Input
                  id="extra-desc"
                  placeholder="2 tape-ball bats + 2 tennis balls"
                  value={form.description}
                  onChange={(e) => setForm((p) => (p ? { ...p, description: e.target.value } : p))}
                  className="bg-[#222226]"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label>Availability Scope</Label>
                <Select
                  value={form.scope}
                  onValueChange={(value) =>
                    setForm((p) =>
                      p
                        ? {
                            ...p,
                            scope: value === "selected_resources" ? "selected_resources" : "venue_wide",
                          }
                        : p,
                    )
                  }
                >
                  <SelectTrigger className="bg-[#222226]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="venue_wide">Venue-Wide (all bookings)</SelectItem>
                    <SelectItem value="selected_resources">Selected Zones / Units only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {form.scope === "selected_resources" ? (
              <div className="space-y-2 rounded-lg border border-white/[0.08] bg-[#18181B] p-3">
                <p className="text-xs font-medium text-muted-foreground">
                  Attach to specific Zones or Units:
                </p>
                {resources.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Create a Zone or Unit first.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {resources.map((resource) => {
                      const checked = form.resourceIds.includes(resource.id)
                      return (
                        <label
                          key={resource.id}
                          className="flex cursor-pointer items-center gap-2 rounded-md border border-white/[0.08] bg-[#222226] px-2.5 py-2 text-xs hover:border-primary/40"
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleResource(resource.id)}
                          />
                          <span className="truncate font-medium">{resource.name}</span>
                          <Badge variant="outline" className="ml-auto text-[10px]">
                            {resource.is_zone ? "Zone" : resource.category ?? "Unit"}
                          </Badge>
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <Checkbox
                  checked={form.isActive}
                  onCheckedChange={(checked) =>
                    setForm((p) => (p ? { ...p, isActive: checked === true } : p))
                  }
                />
                Active in customer checkout
              </label>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setForm(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={isBusy}>
                  {saveMutation.isPending ? (
                    <LoaderCircle className="size-3.5 animate-spin" />
                  ) : null}
                  {form.id ? "Save Extra" : "Create Extra"}
                </Button>
              </div>
            </div>
          </form>
        ) : null}

        {isLoading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            Loading extras...
          </div>
        ) : extras.length === 0 ? (
          <p className="rounded-lg border border-dashed border-white/10 p-4 text-center text-xs text-muted-foreground">
            No extras configured yet. Add equipment rentals, controllers, or refreshments above.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {extras.map((extra) => (
              <div
                key={extra.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#121212] p-3.5"
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold">{extra.name}</span>
                      {!extra.is_active ? (
                        <Badge variant="outline" className="text-[10px] text-muted-foreground">
                          Paused
                        </Badge>
                      ) : null}
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">
                      {formatCurrency(extra.price)}
                      <span className="text-[11px] font-normal text-muted-foreground">
                        {extra.billing_type === "per_hour" ? "/hr" : " flat"}
                      </span>
                    </span>
                  </div>
                  {extra.description ? (
                    <p className="text-xs text-muted-foreground">{extra.description}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-1 pt-1">
                    {extra.scope === "venue_wide" ? (
                      <Badge variant="secondary" className="text-[10px]">
                        Venue-Wide
                      </Badge>
                    ) : (
                      extra.resource_ids.map((rid) => (
                        <Badge key={rid} variant="outline" className="text-[10px]">
                          {resourceMap.get(rid)?.name ?? "Resource"}
                        </Badge>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1 border-t border-white/[0.06] pt-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => startEdit(extra)}
                    disabled={isBusy}
                  >
                    <Pencil className="size-3" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => handleDelete(extra)}
                    disabled={isBusy}
                  >
                    <Trash2 className="size-3" />
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
