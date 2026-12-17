"use client"

import { useMemo, useState, type FormEvent } from "react"
import { LoaderCircle, PackagePlus, Pencil, Plus, Tag, Trash2 } from "lucide-react"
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Notice } from "@/components/app/notice"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import {
  useDeleteVenueExtraMutation,
  useSaveVenueExtraMutation,
  useUpdateResourceMutation,
  useVenueExtras,
} from "@/hooks/use-partner-data"
import type { Json, ResourceRow } from "@/lib/database.types"
import type { VenueExtraWithResources } from "@/lib/queries/partner"
import { formatCurrency, getErrorMessage } from "@/lib/utils"

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const

type RuleType = "base" | "peak" | "bundle"

type PricingRule = {
  id: string
  resourceId: string
  name: string
  type: RuleType
  rate: number
  days: string[]
  startTime: string
  endTime: string
  isActive: boolean
}

function readPricingRules(resource: ResourceRow): PricingRule[] {
  const m = resource.metadata
  if (!m || typeof m !== "object" || Array.isArray(m)) return []
  const raw = (m as Record<string, Json | undefined>).pricing_rules
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, Json> => Boolean(item && typeof item === "object" && !Array.isArray(item)))
    .map((item): PricingRule => ({
      id: String(item.id ?? ""),
      resourceId: resource.id,
      name: String(item.name ?? "Rate Rule"),
      type: item.type === "peak" || item.type === "bundle" ? item.type : ("base" as const),
      rate: Number(item.rate ?? 0),
      days: Array.isArray(item.days) ? item.days.map(String) : ["Mon", "Tue", "Wed", "Thu", "Fri"],
      startTime: String(item.startTime ?? "09:00"),
      endTime: String(item.endTime ?? "23:00"),
      isActive: item.isActive !== false,
    }))
    .filter((r) => r.id)
}

export default function PartnerPricingPage() {
  const { activeVenue, can } = useVenuePermissions()
  const updateResourceMutation = useUpdateResourceMutation()
  const extrasQuery = useVenueExtras(activeVenue?.id ?? null)
  const saveExtraMutation = useSaveVenueExtraMutation()
  const deleteExtraMutation = useDeleteVenueExtraMutation()

  const canManage = can("apply_manual_discount") || can("manage_zones")

  const [ruleModalOpen, setRuleModalOpen] = useState(false)
  const [ruleId, setRuleId] = useState<string | null>(null)
  const [ruleResourceId, setRuleResourceId] = useState("")
  const [ruleName, setRuleName] = useState("")
  const [ruleType, setRuleType] = useState<RuleType>("base")
  const [ruleRate, setRuleRate] = useState("")
  const [ruleDays, setRuleDays] = useState<string[]>(["Mon", "Tue", "Wed", "Thu", "Fri"])
  const [ruleStart, setRuleStart] = useState("18:00")
  const [ruleEnd, setRuleEnd] = useState("23:00")

  const [extraModalOpen, setExtraModalOpen] = useState(false)
  const [extraId, setExtraId] = useState<string | null>(null)
  const [extraName, setExtraName] = useState("")
  const [extraDesc, setExtraDesc] = useState("")
  const [extraPrice, setExtraPrice] = useState("")
  const [extraBilling, setExtraBilling] = useState<"flat" | "per_hour">("flat")
  const [extraActive, setExtraActive] = useState(true)

  const [deleteRuleTarget, setDeleteRuleTarget] = useState<PricingRule | null>(null)
  const [deleteExtraTarget, setDeleteExtraTarget] = useState<VenueExtraWithResources | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const resources = useMemo(() => activeVenue?.resources ?? [], [activeVenue])
  const resourceMap = useMemo(() => new Map(resources.map((r) => [r.id, r])), [resources])

  const allRules = useMemo(
    () => resources.flatMap((r) => readPricingRules(r)),
    [resources],
  )
  const extras = extrasQuery.data ?? []

  if (!activeVenue) return null

  function openNewRule() {
    setError(null)
    setRuleId(null)
    setRuleResourceId(resources[0]?.id ?? "")
    setRuleName("")
    setRuleType("peak")
    setRuleRate("")
    setRuleDays(["Mon", "Tue", "Wed", "Thu", "Fri"])
    setRuleStart("18:00")
    setRuleEnd("23:00")
    setRuleModalOpen(true)
  }

  function openEditRule(rule: PricingRule) {
    setError(null)
    setRuleId(rule.id)
    setRuleResourceId(rule.resourceId)
    setRuleName(rule.name)
    setRuleType(rule.type)
    setRuleRate(String(rule.rate))
    setRuleDays(rule.days)
    setRuleStart(rule.startTime)
    setRuleEnd(rule.endTime)
    setRuleModalOpen(true)
  }

  async function persistResourceRules(resource: ResourceRow, nextRules: PricingRule[]) {
    const existingMeta =
      resource.metadata && typeof resource.metadata === "object" && !Array.isArray(resource.metadata)
        ? (resource.metadata as Record<string, Json | undefined>)
        : {}
    await updateResourceMutation.mutateAsync({
      resourceId: resource.id,
      values: {
        metadata: {
          ...existingMeta,
          pricing_rules: nextRules as unknown as Json,
        },
      },
    })
  }

  async function handleSaveRule(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    const target = resourceMap.get(ruleResourceId)
    const rateNum = Number(ruleRate)
    if (!target || !ruleName.trim() || !Number.isFinite(rateNum) || rateNum <= 0) {
      setError("Select a resource, enter a rule name, and enter a positive rate.")
      return
    }
    if (ruleDays.length === 0) {
      setError("Select at least one day of the week.")
      return
    }
    if (ruleEnd <= ruleStart) {
      setError("End time must be after start time.")
      return
    }

    const currentRules = readPricingRules(target)
    if (ruleType === "peak") {
      const overlap = currentRules.find(
        (r) =>
          r.id !== ruleId &&
          r.type === "peak" &&
          r.isActive &&
          r.days.some((d) => ruleDays.includes(d)) &&
          r.startTime < ruleEnd &&
          r.endTime > ruleStart,
      )
      if (overlap) {
        setError(`Overlaps with existing peak rule "${overlap.name}".`)
        return
      }
    }

    const nextRule: PricingRule = {
      id: ruleId ?? crypto.randomUUID(),
      resourceId: target.id,
      name: ruleName.trim(),
      type: ruleType,
      rate: rateNum,
      days: ruleDays,
      startTime: ruleStart,
      endTime: ruleEnd,
      isActive: true,
    }

    const nextRules = ruleId
      ? currentRules.map((r) => (r.id === ruleId ? nextRule : r))
      : [...currentRules, nextRule]

    try {
      await persistResourceRules(target, nextRules)
      setNotice(ruleId ? `Updated "${nextRule.name}".` : `Created "${nextRule.name}".`)
      setRuleModalOpen(false)
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  async function toggleRuleActive(rule: PricingRule) {
    const target = resourceMap.get(rule.resourceId)
    if (!target) return
    const nextRules = readPricingRules(target).map((r) =>
      r.id === rule.id ? { ...r, isActive: !r.isActive } : r,
    )
    try {
      await persistResourceRules(target, nextRules)
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  async function confirmDeleteRule() {
    if (!deleteRuleTarget) return
    const target = resourceMap.get(deleteRuleTarget.resourceId)
    if (!target) return
    const nextRules = readPricingRules(target).filter((r) => r.id !== deleteRuleTarget.id)
    try {
      await persistResourceRules(target, nextRules)
      setNotice(`Removed "${deleteRuleTarget.name}".`)
      setDeleteRuleTarget(null)
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  function openNewExtra() {
    setError(null)
    setExtraId(null)
    setExtraName("")
    setExtraDesc("")
    setExtraPrice("")
    setExtraBilling("flat")
    setExtraActive(true)
    setExtraModalOpen(true)
  }

  function openEditExtra(extra: VenueExtraWithResources) {
    setError(null)
    setExtraId(extra.id)
    setExtraName(extra.name)
    setExtraDesc(extra.description ?? "")
    setExtraPrice(String(extra.price))
    setExtraBilling(extra.billing_type === "per_hour" ? "per_hour" : "flat")
    setExtraActive(extra.is_active)
    setExtraModalOpen(true)
  }

  async function handleSaveExtra(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!activeVenue) return
    setError(null)
    setNotice(null)
    const priceNum = Number(extraPrice)
    if (!extraName.trim() || !Number.isFinite(priceNum) || priceNum <= 0) {
      setError("Enter an extra name and a positive price.")
      return
    }
    try {
      await saveExtraMutation.mutateAsync({
        id: extraId ?? undefined,
        values: {
          venue_id: activeVenue.id,
          name: extraName.trim(),
          description: extraDesc.trim() || null,
          price: priceNum,
          billing_type: extraBilling,
          scope: "venue_wide",
          is_active: extraActive,
        },
        resourceIds: [],
      })
      setNotice(extraId ? `Updated "${extraName.trim()}".` : `Added "${extraName.trim()}".`)
      setExtraModalOpen(false)
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  async function confirmDeleteExtra() {
    if (!deleteExtraTarget) return
    try {
      await deleteExtraMutation.mutateAsync(deleteExtraTarget.id)
      setNotice(`Removed "${deleteExtraTarget.name}".`)
      setDeleteExtraTarget(null)
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  const isBusy =
    updateResourceMutation.isPending ||
    saveExtraMutation.isPending ||
    deleteExtraMutation.isPending

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#121420]">
          <Tag className="size-5 text-[#B0228C]" />
          Pricing & Add-Ons
        </h1>
        <p className="text-sm text-slate-500">
          Manage peak-hour rates, bundles, and paid add-on extras for{" "}
          <strong>{activeVenue.name}</strong>.
        </p>
      </div>

      {error ? <Notice tone="error" title="Action failed">{error}</Notice> : null}
      {notice ? <Notice tone="success" title="Saved">{notice}</Notice> : null}

      <Tabs defaultValue="rules">
        <TabsList>
          <TabsTrigger value="rules">Rate Rules & Bundles ({allRules.length})</TabsTrigger>
          <TabsTrigger value="extras">Add-On Extras ({extras.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="mt-4 space-y-4">
          <div className="flex justify-end">
            {canManage ? (
              <Button
                size="sm"
                className="bg-[#B0228C] text-white hover:bg-[#B0228C]/90"
                disabled={resources.length === 0}
                onClick={openNewRule}
              >
                <Plus className="size-4" />
                Add Pricing Rule
              </Button>
            ) : null}
          </div>

          {allRules.length === 0 ? (
            <Card className="border-slate-200 bg-white text-[#121420]">
              <CardContent className="py-12 text-center text-sm text-slate-500">
                No custom pricing rules yet. Base hourly rates from your Resources tree apply.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {allRules.map((rule) => {
                const res = resourceMap.get(rule.resourceId)
                return (
                  <Card key={rule.id} className="border-slate-200 bg-white text-[#121420]">
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="text-base">{rule.name}</CardTitle>
                          <p className="text-xs text-slate-500">{res?.name ?? "Resource"}</p>
                        </div>
                        <span className="font-bold tabular-nums text-[#B0228C]">
                          {formatCurrency(rule.rate)}/hr
                        </span>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          className={
                            rule.type === "peak"
                              ? "bg-[#F97316] text-white"
                              : rule.type === "bundle"
                                ? "bg-[#B0228C] text-white"
                                : "bg-slate-100 text-[#121420]"
                          }
                        >
                          {rule.type === "peak"
                            ? "Peak / Weekend"
                            : rule.type === "bundle"
                              ? "Bundle"
                              : "Base Rate"}
                        </Badge>
                        <Badge
                          className={
                            rule.isActive
                              ? "bg-[#10B981]/15 text-[#10B981]"
                              : "bg-slate-100 text-slate-500"
                          }
                        >
                          {rule.isActive ? "Active" : "Paused"}
                        </Badge>
                        <span className="text-xs tabular-nums text-slate-500">
                          {rule.days.join(", ")} · {rule.startTime}–{rule.endTime}
                        </span>
                      </div>

                      {canManage ? (
                        <div className="flex justify-end gap-1.5 border-t border-slate-100 pt-2">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => void toggleRuleActive(rule)}
                          >
                            {rule.isActive ? "Pause" : "Activate"}
                          </Button>
                          <Button size="xs" variant="ghost" onClick={() => openEditRule(rule)}>
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            className="text-destructive"
                            onClick={() => setDeleteRuleTarget(rule)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="extras" className="mt-4 space-y-4">
          <div className="flex justify-end">
            {canManage ? (
              <Button
                size="sm"
                className="bg-[#B0228C] text-white hover:bg-[#B0228C]/90"
                onClick={openNewExtra}
              >
                <PackagePlus className="size-4" />
                Add Extra
              </Button>
            ) : null}
          </div>

          {extras.length === 0 ? (
            <Card className="border-slate-200 bg-white text-[#121420]">
              <CardContent className="py-12 text-center text-sm text-slate-500">
                No add-on extras configured yet.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {extras.map((extra) => (
                <Card key={extra.id} className="border-slate-200 bg-white text-[#121420]">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle className="text-base">{extra.name}</CardTitle>
                        {extra.description ? (
                          <p className="text-xs text-slate-500">{extra.description}</p>
                        ) : null}
                      </div>
                      <span className="font-bold tabular-nums text-[#B0228C]">
                        {formatCurrency(extra.price)}
                        <span className="text-xs font-normal text-slate-500">
                          {extra.billing_type === "per_hour" ? "/hr" : " flat"}
                        </span>
                      </span>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <Badge
                      className={
                        extra.is_active
                          ? "bg-[#10B981]/15 text-[#10B981]"
                          : "bg-slate-100 text-slate-500"
                      }
                    >
                      {extra.is_active ? "Active" : "Paused"}
                    </Badge>
                    {canManage ? (
                      <div className="flex justify-end gap-1.5 border-t border-slate-100 pt-2">
                        <Button size="xs" variant="ghost" onClick={() => openEditExtra(extra)}>
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => setDeleteExtraTarget(extra)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={ruleModalOpen} onOpenChange={setRuleModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{ruleId ? "Edit Pricing Rule" : "Create Pricing Rule"}</DialogTitle>
            <DialogDescription>Set time-based or bundle pricing for a resource.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveRule} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Target Resource</Label>
              <Select value={ruleResourceId} onValueChange={setRuleResourceId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select resource" />
                </SelectTrigger>
                <SelectContent>
                  {resources.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rule-name">Rule Name</Label>
                <Input
                  id="rule-name"
                  required
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="Friday Night Peak"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Rule Type</Label>
                <Select value={ruleType} onValueChange={(v) => setRuleType(v as RuleType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="base">Base Rate</SelectItem>
                    <SelectItem value="peak">Peak / Weekend</SelectItem>
                    <SelectItem value="bundle">Bundle</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="rule-rate">Rate (PKR)</Label>
                <Input
                  id="rule-rate"
                  type="number"
                  min={1}
                  required
                  value={ruleRate}
                  onChange={(e) => setRuleRate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rule-start">Start</Label>
                <Input
                  id="rule-start"
                  type="time"
                  value={ruleStart}
                  onChange={(e) => setRuleStart(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rule-end">End</Label>
                <Input
                  id="rule-end"
                  type="time"
                  value={ruleEnd}
                  onChange={(e) => setRuleEnd(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Applicable Days</Label>
              <div className="flex flex-wrap gap-1.5">
                {DAYS.map((day) => {
                  const active = ruleDays.includes(day)
                  return (
                    <Button
                      key={day}
                      type="button"
                      size="xs"
                      variant={active ? "default" : "outline"}
                      className={active ? "bg-[#B0228C] text-white" : ""}
                      onClick={() =>
                        setRuleDays((p) =>
                          p.includes(day) ? p.filter((d) => d !== day) : [...p, day],
                        )
                      }
                    >
                      {day}
                    </Button>
                  )
                })}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRuleModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isBusy}
                className="bg-[#B0228C] text-white hover:bg-[#B0228C]/90"
              >
                {isBusy ? <LoaderCircle className="size-4 animate-spin" /> : null}
                Save Rule
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={extraModalOpen} onOpenChange={setExtraModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{extraId ? "Edit Add-On Extra" : "Create Add-On Extra"}</DialogTitle>
            <DialogDescription>Configure optional paid extras for bookings.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveExtra} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ex-name">Name</Label>
              <Input
                id="ex-name"
                required
                value={extraName}
                onChange={(e) => setExtraName(e.target.value)}
                placeholder="Extra Controller"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ex-desc">Description (optional)</Label>
              <Input
                id="ex-desc"
                value={extraDesc}
                onChange={(e) => setExtraDesc(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ex-price">Price (PKR)</Label>
                <Input
                  id="ex-price"
                  type="number"
                  min={1}
                  required
                  value={extraPrice}
                  onChange={(e) => setExtraPrice(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Pricing Mode</Label>
                <Select
                  value={extraBilling}
                  onValueChange={(v) => setExtraBilling(v === "per_hour" ? "per_hour" : "flat")}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="flat">Flat per booking</SelectItem>
                    <SelectItem value="per_hour">Per hour</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={extraActive}
                onChange={(e) => setExtraActive(e.target.checked)}
              />
              Active for customer checkout
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setExtraModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isBusy}
                className="bg-[#B0228C] text-white hover:bg-[#B0228C]/90"
              >
                {isBusy ? <LoaderCircle className="size-4 animate-spin" /> : null}
                Save Extra
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteRuleTarget !== null} onOpenChange={(o) => !o && setDeleteRuleTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete &ldquo;{deleteRuleTarget?.name}&rdquo;?</DialogTitle>
            <DialogDescription>This pricing rule will be removed immediately.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteRuleTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirmDeleteRule()}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteExtraTarget !== null} onOpenChange={(o) => !o && setDeleteExtraTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete &ldquo;{deleteExtraTarget?.name}&rdquo;?</DialogTitle>
            <DialogDescription>This add-on extra will be removed immediately.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteExtraTarget(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirmDeleteExtra()}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
