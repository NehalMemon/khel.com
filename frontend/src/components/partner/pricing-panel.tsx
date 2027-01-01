"use client"

import { useMemo, useState, type FormEvent } from "react"
import {
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  LoaderCircle,
  Minus,
  PackagePlus,
  Pencil,
  Plus,
  Sparkles,
  Tag,
  Trash2,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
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
import { TimePicker, formatTime12Label } from "@/components/ui/time-picker"
import { ErrorAlert } from "@/components/app/error-alert"
import { ExportMenu } from "@/components/app/export-menu"
import { Notice } from "@/components/app/notice"
import type { ExportColumn } from "@/lib/export-data"
import { BranchSelector } from "@/components/partner/branch-selector"
import {
  MountBadges,
  buildMountGroupsFromExtraMounts,
  buildMountGroupsFromResourceIds,
} from "@/components/partner/mount-badges"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import {
  useDeleteVenueExtraMutation,
  useSaveVenueExtraMutation,
  useUpdateResourceMutation,
  useVenueExtras,
} from "@/hooks/use-partner-data"
import type { Json, ResourceRow } from "@/lib/database.types"
import { normalizeError, type AppError } from "@/lib/errors"
import {
  findPricingRuleOverlaps,
  flattenExtraMountIds,
  formatCompactPkr,
  formatExtraMountSummary,
  formatTemplateValueBadge,
  isPercentDiscountRule,
  readAllPricingRules,
  readExtraConfigs,
  readPricingRulesFromResource,
  readPricingTemplates,
  STANDALONE_ROOM_KEY,
  toPricingRuleRecord,
  writeExtraConfigs,
  writePricingTemplates,
  type DiscountMode,
  type ExtraMetaConfig,
  type ExtraMountTarget,
  type PricingRuleRecord,
  type PricingRuleTemplate,
  type PricingRuleType,
  type TemplateRuleScope,
} from "@/lib/partner-pricing"
import type { VenueExtraWithResources } from "@/lib/queries/partner"
import { cn, formatCurrency } from "@/lib/utils"

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const

const RULE_TYPE_LABELS: Record<PricingRuleType, string> = {
  base: "Base Rate",
  peak: "Peak Rate",
  bundle: "Bundle",
  discount: "Discount",
}

type PricingSubTab = "discount" | "peak" | "bundle"
type ActiveSectionTab = PricingSubTab | "extras"

const PRICING_SUB_TABS: ReadonlyArray<{
  id: PricingSubTab
  label: string
  ctaLabel: string
  singularTitle: string
  nameLabel: string
  namePlaceholder: string
  emptyText: string
  description: string
}> = [
  {
    id: "discount",
    label: "Discounts",
    ctaLabel: "New Discount",
    singularTitle: "Discount",
    nameLabel: "Discount Name",
    namePlaceholder: "Student Discount",
    emptyText: "No discounts yet. Create one once, then mount it to any rooms or units.",
    description: "Offer a fixed Rs or percentage (%) discount during selected days and hours.",
  },
  {
    id: "peak",
    label: "Peak Rates",
    ctaLabel: "New Peak Rate",
    singularTitle: "Peak Rate",
    nameLabel: "Rate Name",
    namePlaceholder: "Friday Night Peak",
    emptyText: "No peak or weekend rates yet. Create one to override hourly rates for busy times.",
    description: "Override the hourly rate during busy evenings or weekends.",
  },
  {
    id: "bundle",
    label: "Bundles",
    ctaLabel: "New Bundle",
    singularTitle: "Bundle",
    nameLabel: "Bundle Name",
    namePlaceholder: "2-Hour Duo Package",
    emptyText: "No bundle deals yet. Create a fixed package price, then mount it where offered.",
    description: "Set a fixed package price that can be mounted onto rooms or units.",
  },
]

const STARTER_RULE_PRESETS: ReadonlyArray<{
  label: string
  name: string
  type: PricingSubTab
  discountMode: DiscountMode
  value: string
  days: string[]
  startTime: string
  endTime: string
}> = [
  {
    label: "Student -10%",
    name: "Student Discount",
    type: "discount",
    discountMode: "percent",
    value: "10",
    days: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    startTime: "12:00",
    endTime: "17:00",
  },
  {
    label: "Weekday Rs 150 Off",
    name: "Weekday Off-Peak Discount",
    type: "discount",
    discountMode: "fixed",
    value: "150",
    days: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    startTime: "12:00",
    endTime: "17:00",
  },
  {
    label: "Weekend Peak",
    name: "Weekend Peak Rate",
    type: "peak",
    discountMode: "fixed",
    value: "1500",
    days: ["Fri", "Sat", "Sun"],
    startTime: "18:00",
    endTime: "23:00",
  },
  {
    label: "2-Hr Bundle",
    name: "2-Hour Bundle Rate",
    type: "bundle",
    discountMode: "fixed",
    value: "1200",
    days: [...DAYS],
    startTime: "10:00",
    endTime: "22:00",
  },
]

function seedTemplatesFromResources(
  venueId: string,
  resources: ResourceRow[],
): PricingRuleTemplate[] {
  const existingRules = readAllPricingRules(resources)
  const grouped = new Map<string, PricingRuleTemplate>()
  for (const rule of existingRules) {
    const scope: TemplateRuleScope =
      rule.targetScope === "entire_room" ? "room" : "unit"
    const discountMode: DiscountMode = isPercentDiscountRule(rule) ? "percent" : "fixed"
    const existing = grouped.get(rule.id)
    if (existing) {
      if (!existing.assignedIds.includes(rule.resourceId)) {
        existing.assignedIds.push(rule.resourceId)
      }
      continue
    }
    const now = new Date().toISOString()
    grouped.set(rule.id, {
      id: rule.id,
      venueId,
      name: rule.name,
      type: rule.type,
      discountMode,
      value: rule.rate,
      scope,
      assignedIds: [rule.resourceId],
      days: rule.days,
      startTime: rule.startTime,
      endTime: rule.endTime,
      isActive: rule.isActive,
      createdAt: now,
      updatedAt: now,
    })
  }
  return Array.from(grouped.values())
}

const STARTER_EXTRA_PRESETS: ReadonlyArray<{
  label: string
  name: string
  description: string
  price: string
  billing: "flat" | "per_hour"
}> = [
  {
    label: "Extra Controller",
    name: "Extra Controller",
    description: "Additional wireless controller",
    price: "300",
    billing: "per_hour",
  },
  {
    label: "Bat & Ball Set",
    name: "Bat & Ball Set",
    description: "Standard tape-ball cricket kit",
    price: "500",
    billing: "flat",
  },
  {
    label: "Water Bottle Pack",
    name: "Water Bottle Pack",
    description: "Chilled drinking water bottles",
    price: "200",
    billing: "flat",
  },
]

function CustomCheckbox({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: () => void
}) {
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          "flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[#a21c78]/30 peer-focus-visible:ring-offset-1 peer-focus-visible:ring-offset-background",
          checked
            ? "border-[#a21c78] bg-[#a21c78] text-white"
            : "border-black/20 bg-white group-hover:border-[#a21c78]/50 dark:border-white/25 dark:bg-card dark:group-hover:border-[#a21c78]/60",
        )}
      >
        <Check
          className={cn(
            "size-3 transition-opacity",
            checked ? "opacity-100" : "opacity-0",
          )}
          strokeWidth={3}
        />
      </span>
    </span>
  )
}

function formatDaysSummary(days: string[]): string {
  if (days.length === 7) return "Every day"
  if (days.length === 0) return "No days selected"
  const key = [...days].join(",")
  if (key === "Mon,Tue,Wed,Thu,Fri") return "Mon–Fri"
  if (key === "Sat,Sun") return "Sat–Sun"
  if (key === "Fri,Sat,Sun") return "Fri–Sun"
  return days.join(", ")
}

export default function PartnerPricingPage() {
  const { activeVenue, isCombinedView, isLocalBranch, can } = useVenuePermissions()
  const updateResourceMutation = useUpdateResourceMutation()
  const extrasQuery = useVenueExtras(
    !isCombinedView && activeVenue && !isLocalBranch(activeVenue.id) ? activeVenue.id : null,
  )
  const saveExtraMutation = useSaveVenueExtraMutation()
  const deleteExtraMutation = useDeleteVenueExtraMutation()

  const canManage = can("apply_manual_discount") || can("manage_zones")

  const [activeSectionTab, setActiveSectionTab] = useState<ActiveSectionTab>("discount")
  const [ruleModalOpen, setRuleModalOpen] = useState(false)
  const [ruleId, setRuleId] = useState<string | null>(null)
  const [ruleName, setRuleName] = useState("")
  const [ruleType, setRuleType] = useState<PricingSubTab>("discount")
  const [discountMode, setDiscountMode] = useState<DiscountMode>("fixed")
  const [ruleScope, setRuleScope] = useState<TemplateRuleScope>("unit")
  const [ruleRate, setRuleRate] = useState("")
  const [ruleDays, setRuleDays] = useState<string[]>(["Mon", "Tue", "Wed", "Thu", "Fri"])
  const [ruleStart, setRuleStart] = useState("18:00")
  const [ruleEnd, setRuleEnd] = useState("23:00")
  const [showAdvancedSchedule, setShowAdvancedSchedule] = useState(false)

  const [mountTarget, setMountTarget] = useState<PricingRuleTemplate | null>(null)
  const [mountSelection, setMountSelection] = useState<string[]>([])
  const [syncingMounts, setSyncingMounts] = useState(false)

  const [syncedVenueId, setSyncedVenueId] = useState<string | null>(activeVenue?.id ?? null)
  const [templates, setTemplates] = useState<PricingRuleTemplate[]>(() => {
    if (!activeVenue) return []
    const stored = readPricingTemplates(activeVenue.id)
    if (stored.length > 0) return stored
    return seedTemplatesFromResources(activeVenue.id, activeVenue.resources ?? [])
  })
  const [extraConfigs, setExtraConfigs] = useState<Record<string, ExtraMetaConfig>>(() =>
    activeVenue ? readExtraConfigs(activeVenue.id) : {},
  )

  const [extraModalOpen, setExtraModalOpen] = useState(false)
  const [extraId, setExtraId] = useState<string | null>(null)
  const [extraName, setExtraName] = useState("")
  const [extraDesc, setExtraDesc] = useState("")
  const [extraPrice, setExtraPrice] = useState("")
  const [extraBilling, setExtraBilling] = useState<"flat" | "per_hour">("flat")
  const [extraTotalStock, setExtraTotalStock] = useState("")
  const [extraMaxPerBooking, setExtraMaxPerBooking] = useState("1")
  const [extraActive, setExtraActive] = useState(true)

  const [extraMountTarget, setExtraMountTarget] = useState<VenueExtraWithResources | null>(null)
  const [extraMountDraft, setExtraMountDraft] = useState<ExtraMountTarget[]>([])
  const [savingExtraMounts, setSavingExtraMounts] = useState(false)

  if (activeVenue && activeVenue.id !== syncedVenueId) {
    setSyncedVenueId(activeVenue.id)
    const stored = readPricingTemplates(activeVenue.id)
    setTemplates(
      stored.length > 0
        ? stored
        : seedTemplatesFromResources(activeVenue.id, activeVenue.resources ?? []),
    )
    setExtraConfigs(readExtraConfigs(activeVenue.id))
    setMountTarget(null)
    setExtraMountTarget(null)
    setRuleModalOpen(false)
    setExtraModalOpen(false)
  }

  const [deleteRuleTarget, setDeleteRuleTarget] = useState<PricingRuleTemplate | null>(null)
  const [deleteExtraTarget, setDeleteExtraTarget] = useState<VenueExtraWithResources | null>(null)
  const [error, setError] = useState<AppError | null>(null)
  const [modalError, setModalError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const resources = useMemo(() => activeVenue?.resources ?? [], [activeVenue])
  const resourceMap = useMemo(() => new Map(resources.map((r) => [r.id, r])), [resources])

  const { rooms, standaloneUnits, unitsByRoom } = useMemo(() => {
    const roomList: ResourceRow[] = []
    const standalone: ResourceRow[] = []
    const byRoom = new Map<string, ResourceRow[]>()

    for (const r of resources) {
      if (r.is_zone) {
        roomList.push(r)
      } else if (r.parent_id) {
        const list = byRoom.get(r.parent_id) ?? []
        list.push(r)
        byRoom.set(r.parent_id, list)
      } else {
        standalone.push(r)
      }
    }

    roomList.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    standalone.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    for (const list of byRoom.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    }

    return { rooms: roomList, standaloneUnits: standalone, unitsByRoom: byRoom }
  }, [resources])

  const allUnits = useMemo(() => resources.filter((r) => !r.is_zone), [resources])
  const hasRooms = rooms.length > 0
  const extras = extrasQuery.data ?? []

  if (!activeVenue) return null

  if (isCombinedView) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
              <Tag className="size-5 text-[#a21c78]" />
              Pricing &amp; Add-Ons
            </h1>
            <p className="text-sm text-muted-foreground">
              Select a single branch to manage room and unit pricing rules or add-on extras.
            </p>
          </div>
          <BranchSelector />
        </div>
        <Card className="border-border bg-card text-foreground">
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Choose a specific branch from the selector above to view or edit pricing rules.
          </CardContent>
        </Card>
      </div>
    )
  }

  function saveTemplatesState(next: PricingRuleTemplate[]) {
    if (!activeVenue) return
    setTemplates(next)
    writePricingTemplates(activeVenue.id, next)
  }

  function saveExtraConfigsState(next: Record<string, ExtraMetaConfig>) {
    if (!activeVenue) return
    setExtraConfigs(next)
    writeExtraConfigs(activeVenue.id, next)
  }

  function deriveInitialExtraMounts(extra: VenueExtraWithResources): ExtraMountTarget[] {
    const saved = extraConfigs[extra.id]
    if (saved && saved.mounts.length > 0) return saved.mounts
    if (extra.scope !== "selected_resources" || extra.resource_ids.length === 0) return []
    const byRoom = new Map<string, ExtraMountTarget>()
    for (const id of extra.resource_ids) {
      const resource = resourceMap.get(id)
      if (!resource) continue
      if (resource.is_zone) {
        byRoom.set(resource.id, { roomId: resource.id, mode: "room" })
      } else if (resource.parent_id) {
        const existing = byRoom.get(resource.parent_id)
        if (!existing) {
          byRoom.set(resource.parent_id, {
            roomId: resource.parent_id,
            mode: "units",
            unitIds: [resource.id],
          })
        } else if (existing.mode === "units") {
          existing.unitIds = [...(existing.unitIds ?? []), resource.id]
        }
      } else {
        const standalone = byRoom.get(STANDALONE_ROOM_KEY) ?? {
          roomId: STANDALONE_ROOM_KEY,
          mode: "units" as const,
          unitIds: [],
        }
        standalone.unitIds = [...(standalone.unitIds ?? []), resource.id]
        byRoom.set(STANDALONE_ROOM_KEY, standalone)
      }
    }
    return Array.from(byRoom.values())
  }

  function openNewRule(targetType: PricingSubTab = activeSectionTab === "extras" ? "discount" : activeSectionTab) {
    setError(null)
    setModalError(null)
    setRuleId(null)
    setRuleName("")
    setRuleType(targetType)
    setDiscountMode("fixed")
    setRuleScope(hasRooms ? "room" : "unit")
    setRuleRate("")
    setRuleDays(
      targetType === "peak"
        ? ["Fri", "Sat", "Sun"]
        : ["Mon", "Tue", "Wed", "Thu", "Fri"],
    )
    setRuleStart(targetType === "bundle" ? "10:00" : "18:00")
    setRuleEnd("23:00")
    setShowAdvancedSchedule(false)
    setRuleModalOpen(true)
  }

  function openNewRuleWithPreset(preset: (typeof STARTER_RULE_PRESETS)[number]) {
    setError(null)
    setModalError(null)
    setRuleId(null)
    setRuleName(preset.name)
    setRuleType(preset.type)
    setDiscountMode(preset.discountMode)
    setRuleScope(hasRooms ? "room" : "unit")
    setRuleRate(preset.value)
    setRuleDays([...preset.days])
    setRuleStart(preset.startTime)
    setRuleEnd(preset.endTime)
    setShowAdvancedSchedule(false)
    setRuleModalOpen(true)
  }

  function openEditRule(template: PricingRuleTemplate) {
    const mappedType: PricingSubTab =
      template.type === "peak" || template.type === "bundle" ? template.type : "discount"
    setError(null)
    setModalError(null)
    setRuleId(template.id)
    setRuleName(template.name)
    setRuleType(mappedType)
    setDiscountMode(template.discountMode)
    setRuleScope(hasRooms ? template.scope : "unit")
    setRuleRate(String(template.value))
    setRuleDays([...template.days])
    setRuleStart(template.startTime)
    setRuleEnd(template.endTime)
    setShowAdvancedSchedule(false)
    setRuleModalOpen(true)
  }

  async function persistResourceRules(resource: ResourceRow, nextRules: PricingRuleRecord[]) {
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

  async function syncTemplateAcrossResources(
    template: PricingRuleTemplate,
    prevAssignedIds: string[],
  ) {
    if (!activeVenue || isLocalBranch(activeVenue.id)) return
    const nextSet = new Set(template.assignedIds)
    const touchedIds = Array.from(new Set([...prevAssignedIds, ...template.assignedIds]))

    for (const targetId of touchedIds) {
      const resource = resourceMap.get(targetId)
      if (!resource) continue
      const current = readPricingRulesFromResource(resource).filter((r) => r.id !== template.id)
      const nextRules = nextSet.has(targetId)
        ? [...current, toPricingRuleRecord(template, resource.id, resource.parent_id ?? undefined)]
        : current
      await persistResourceRules(resource, nextRules)
    }
  }

  async function handleSaveRule(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!activeVenue) return
    setModalError(null)
    setError(null)
    setNotice(null)

    const valueNum = Number(ruleRate)
    const effectiveScope: TemplateRuleScope = hasRooms ? ruleScope : "unit"

    if (!ruleName.trim()) {
      setModalError(
        normalizeError("Enter a rule name.", {
          source: "ui",
          operation: "validate_pricing_rule",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (ruleType === "discount" && discountMode === "percent") {
      if (!Number.isFinite(valueNum) || valueNum < 1 || valueNum > 100) {
        setModalError(
          normalizeError("Enter a percentage between 1% and 100%.", {
            source: "ui",
            operation: "validate_pricing_rule",
            httpStatus: 400,
            log: false,
          }),
        )
        return
      }
    } else if (!Number.isFinite(valueNum) || valueNum <= 0) {
      setModalError(
        normalizeError(
          ruleType === "discount"
            ? "Enter a positive discount amount in Rs."
            : "Enter a positive hourly rate (PKR).",
          {
            source: "ui",
            operation: "validate_pricing_rule",
            httpStatus: 400,
            log: false,
          },
        ),
      )
      return
    }
    if (ruleDays.length === 0) {
      setModalError(
        normalizeError("Select at least one day of the week.", {
          source: "ui",
          operation: "validate_pricing_rule",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (ruleStart === ruleEnd) {
      setModalError(
        normalizeError("Start and end times cannot be identical.", {
          source: "ui",
          operation: "validate_pricing_rule",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    const now = new Date().toISOString()
    const existing = ruleId ? templates.find((t) => t.id === ruleId) : null
    const scopeChanged = existing ? existing.scope !== effectiveScope : false
    const nextAssignedIds = existing && !scopeChanged ? existing.assignedIds : []
    const prevAssignedIds = existing ? existing.assignedIds : []

    const nextTemplate: PricingRuleTemplate = {
      id: ruleId ?? crypto.randomUUID(),
      venueId: activeVenue.id,
      name: ruleName.trim(),
      type: ruleType,
      discountMode: ruleType === "discount" ? discountMode : "fixed",
      value: valueNum,
      scope: effectiveScope,
      assignedIds: nextAssignedIds,
      days: [...ruleDays],
      startTime: ruleStart,
      endTime: ruleEnd,
      isActive: existing ? existing.isActive : true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }

    const prevTemplates = templates
    const nextList = existing
      ? templates.map((t) => (t.id === existing.id ? nextTemplate : t))
      : [nextTemplate, ...templates]

    saveTemplatesState(nextList)
    setRuleModalOpen(false)

    try {
      if (prevAssignedIds.length > 0 || nextTemplate.assignedIds.length > 0) {
        await syncTemplateAcrossResources(nextTemplate, prevAssignedIds)
      }
      const badge = formatTemplateValueBadge(nextTemplate)
      setNotice(
        existing
          ? `Saved "${nextTemplate.name}" (${badge}).`
          : `Saved "${nextTemplate.name}" (${badge}). Click Mount / Assign to apply it.`,
      )
    } catch (err) {
      saveTemplatesState(prevTemplates)
      setError(normalizeError(err, { source: "supabase_db", operation: "save_pricing_rule" }))
    }
  }

  function openMountModal(template: PricingRuleTemplate) {
    setError(null)
    setMountTarget(template)
    const validIds = new Set(
      template.scope === "room" ? rooms.map((r) => r.id) : allUnits.map((u) => u.id),
    )
    setMountSelection(template.assignedIds.filter((id) => validIds.has(id)))
  }

  function toggleMountId(id: string) {
    setMountSelection((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  async function handleSaveMounts() {
    if (!mountTarget || !activeVenue) return
    setError(null)
    setNotice(null)
    setSyncingMounts(true)

    const prevAssignedIds = mountTarget.assignedIds
    const updatedTemplate: PricingRuleTemplate = {
      ...mountTarget,
      assignedIds: [...mountSelection],
      updatedAt: new Date().toISOString(),
    }

    const prevTemplates = templates
    const nextList = templates.map((t) => (t.id === updatedTemplate.id ? updatedTemplate : t))
    saveTemplatesState(nextList)

    try {
      await syncTemplateAcrossResources(updatedTemplate, prevAssignedIds)
      const count = mountSelection.length
      const unitWord =
        mountTarget.scope === "room"
          ? count === 1
            ? "room"
            : "rooms"
          : count === 1
            ? "unit"
            : "units"
      setNotice(
        count === 0
          ? `${updatedTemplate.name} unassigned from all ${mountTarget.scope === "room" ? "rooms" : "units"}.`
          : `${updatedTemplate.name} mounted to ${count} ${unitWord}.`,
      )
      setMountTarget(null)
    } catch (err) {
      saveTemplatesState(prevTemplates)
      setError(normalizeError(err, { source: "supabase_db", operation: "mount_pricing_rule" }))
    } finally {
      setSyncingMounts(false)
    }
  }

  async function toggleRuleActive(template: PricingRuleTemplate) {
    setError(null)
    const prevTemplates = templates
    const updated: PricingRuleTemplate = {
      ...template,
      isActive: !template.isActive,
      updatedAt: new Date().toISOString(),
    }
    saveTemplatesState(templates.map((t) => (t.id === updated.id ? updated : t)))
    try {
      if (updated.assignedIds.length > 0) {
        await syncTemplateAcrossResources(updated, updated.assignedIds)
      }
    } catch (err) {
      saveTemplatesState(prevTemplates)
      setError(normalizeError(err, { source: "supabase_db", operation: "toggle_pricing_rule" }))
    }
  }

  async function confirmDeleteRule() {
    if (!deleteRuleTarget) return
    setError(null)
    const prevTemplates = templates
    const remaining = templates.filter((t) => t.id !== deleteRuleTarget.id)
    saveTemplatesState(remaining)
    const removed = deleteRuleTarget
    setDeleteRuleTarget(null)
    try {
      if (removed.assignedIds.length > 0 && activeVenue && !isLocalBranch(activeVenue.id)) {
        for (const targetId of removed.assignedIds) {
          const resource = resourceMap.get(targetId)
          if (!resource) continue
          const pruned = readPricingRulesFromResource(resource).filter((r) => r.id !== removed.id)
          await persistResourceRules(resource, pruned)
        }
      }
      setNotice(`Removed "${removed.name}".`)
    } catch (err) {
      saveTemplatesState(prevTemplates)
      setError(normalizeError(err, { source: "supabase_db", operation: "delete_pricing_rule" }))
    }
  }

  function openNewExtra() {
    setError(null)
    setModalError(null)
    setExtraId(null)
    setExtraName("")
    setExtraDesc("")
    setExtraPrice("")
    setExtraBilling("flat")
    setExtraTotalStock("")
    setExtraMaxPerBooking("1")
    setExtraActive(true)
    setExtraModalOpen(true)
  }

  function openNewExtraWithPreset(preset: (typeof STARTER_EXTRA_PRESETS)[number]) {
    setError(null)
    setModalError(null)
    setExtraId(null)
    setExtraName(preset.name)
    setExtraDesc(preset.description)
    setExtraPrice(preset.price)
    setExtraBilling(preset.billing)
    setExtraTotalStock("")
    setExtraMaxPerBooking("1")
    setExtraActive(true)
    setExtraModalOpen(true)
  }

  function openEditExtra(extra: VenueExtraWithResources) {
    const cfg = extraConfigs[extra.id]
    setError(null)
    setModalError(null)
    setExtraId(extra.id)
    setExtraName(extra.name)
    setExtraDesc(extra.description ?? "")
    setExtraPrice(String(extra.price))
    setExtraBilling(extra.billing_type === "per_hour" ? "per_hour" : "flat")
    setExtraTotalStock(cfg?.totalStock ? String(cfg.totalStock) : "")
    setExtraMaxPerBooking(String(cfg?.maxPerBooking ?? 1))
    setExtraActive(extra.is_active)
    setExtraModalOpen(true)
  }

  async function handleSaveExtra(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!activeVenue) return
    setModalError(null)
    setError(null)
    setNotice(null)
    const priceNum = Number(extraPrice)
    const stockRaw = extraTotalStock.trim()
    const totalStockNum = stockRaw ? Math.floor(Number(stockRaw)) : null
    const maxPerBookingNum = Math.floor(Number(extraMaxPerBooking || "1"))

    if (!extraName.trim() || !Number.isFinite(priceNum) || priceNum <= 0) {
      setModalError(
        normalizeError("Enter an extra name and a positive price.", {
          source: "ui",
          operation: "validate_venue_extra",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (totalStockNum !== null && (!Number.isFinite(totalStockNum) || totalStockNum < 1)) {
      setModalError(
        normalizeError("Total Stock must be at least 1, or left blank for unlimited.", {
          source: "ui",
          operation: "validate_venue_extra",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (!Number.isFinite(maxPerBookingNum) || maxPerBookingNum < 1) {
      setModalError(
        normalizeError("Max per Booking must be at least 1.", {
          source: "ui",
          operation: "validate_venue_extra",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (totalStockNum !== null && maxPerBookingNum > totalStockNum) {
      setModalError(
        normalizeError(
          `Max per Booking (${maxPerBookingNum}) cannot exceed Total Stock (${totalStockNum}).`,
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

    const existingExtra = extraId ? extras.find((item) => item.id === extraId) : null
    const existingCfg = extraId ? extraConfigs[extraId] : null
    const existingMounts = existingCfg?.mounts ?? []
    const flattenedIds = flattenExtraMountIds(existingMounts)

    try {
      const saved = await saveExtraMutation.mutateAsync({
        id: extraId ?? undefined,
        values: {
          venue_id: activeVenue.id,
          name: extraName.trim(),
          description: extraDesc.trim() || null,
          price: priceNum,
          billing_type: extraBilling,
          scope: existingExtra?.scope ?? "selected_resources",
          is_active: extraActive,
        },
        resourceIds:
          existingMounts.length > 0 ? flattenedIds : (existingExtra?.resource_ids ?? []),
      })
      const savedId = (saved as { id?: string } | null)?.id ?? extraId
      if (savedId) {
        saveExtraConfigsState({
          ...extraConfigs,
          [savedId]: {
            totalStock: totalStockNum,
            maxPerBooking: maxPerBookingNum,
            mounts: existingMounts,
          },
        })
      }
      setNotice(
        extraId
          ? `Saved "${extraName.trim()}".`
          : `Created "${extraName.trim()}". Click Mount to attach it to rooms or units.`,
      )
      setExtraModalOpen(false)
    } catch (err) {
      setModalError(normalizeError(err, { source: "supabase_db", operation: "save_venue_extra" }))
    }
  }

  function openExtraMountModal(extra: VenueExtraWithResources) {
    setError(null)
    setExtraMountTarget(extra)
    setExtraMountDraft(deriveInitialExtraMounts(extra))
  }

  function toggleExtraMountRoom(roomId: string) {
    setExtraMountDraft((prev) => {
      const exists = prev.some((m) => m.roomId === roomId)
      if (exists) return prev.filter((m) => m.roomId !== roomId)
      return [...prev, { roomId, mode: "room" }]
    })
  }

  function setExtraMountRoomMode(roomId: string, mode: "room" | "units") {
    setExtraMountDraft((prev) =>
      prev.map((m) => {
        if (m.roomId !== roomId) return m
        if (mode === "room") return { roomId, mode: "room" }
        const childIds = (unitsByRoom.get(roomId) ?? []).map((u) => u.id)
        return {
          roomId,
          mode: "units",
          unitIds: m.unitIds && m.unitIds.length > 0 ? m.unitIds : childIds,
        }
      }),
    )
  }

  function toggleExtraMountUnit(roomId: string, unitId: string) {
    setExtraMountDraft((prev) => {
      const existing = prev.find((m) => m.roomId === roomId)
      if (!existing) {
        return [...prev, { roomId, mode: "units", unitIds: [unitId] }]
      }
      const currentUnits = existing.unitIds ?? []
      const nextUnits = currentUnits.includes(unitId)
        ? currentUnits.filter((id) => id !== unitId)
        : [...currentUnits, unitId]
      if (roomId === STANDALONE_ROOM_KEY && nextUnits.length === 0) {
        return prev.filter((m) => m.roomId !== roomId)
      }
      return prev.map((m) =>
        m.roomId === roomId ? { roomId, mode: "units", unitIds: nextUnits } : m,
      )
    })
  }

  function setAllExtraMountUnitsInRoom(roomId: string, unitIds: string[]) {
    setExtraMountDraft((prev) => {
      if (unitIds.length === 0 && roomId === STANDALONE_ROOM_KEY) {
        return prev.filter((m) => m.roomId !== roomId)
      }
      const exists = prev.some((m) => m.roomId === roomId)
      if (!exists) return [...prev, { roomId, mode: "units", unitIds }]
      return prev.map((m) => (m.roomId === roomId ? { roomId, mode: "units", unitIds } : m))
    })
  }

  async function handleSaveExtraMounts() {
    if (!extraMountTarget || !activeVenue) return
    setError(null)
    setNotice(null)
    setSavingExtraMounts(true)

    const cleanedMounts = extraMountDraft.filter(
      (m) => m.mode === "room" || (m.unitIds && m.unitIds.length > 0),
    )
    const flattenedIds = flattenExtraMountIds(cleanedMounts)
    const prevCfg = extraConfigs[extraMountTarget.id]

    try {
      await saveExtraMutation.mutateAsync({
        id: extraMountTarget.id,
        values: {
          venue_id: activeVenue.id,
          name: extraMountTarget.name,
          description: extraMountTarget.description,
          price: extraMountTarget.price,
          billing_type: extraMountTarget.billing_type,
          scope: "selected_resources",
          is_active: extraMountTarget.is_active,
        },
        resourceIds: flattenedIds,
      })
      saveExtraConfigsState({
        ...extraConfigs,
        [extraMountTarget.id]: {
          totalStock: prevCfg?.totalStock ?? null,
          maxPerBooking: prevCfg?.maxPerBooking ?? 1,
          mounts: cleanedMounts,
        },
      })
      setNotice(
        cleanedMounts.length === 0
          ? `${extraMountTarget.name} unmounted from all rooms and units.`
          : `Mounted "${extraMountTarget.name}" (${formatExtraMountSummary(cleanedMounts, resourceMap)}).`,
      )
      setExtraMountTarget(null)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "mount_venue_extra" }))
    } finally {
      setSavingExtraMounts(false)
    }
  }

  async function confirmDeleteExtra() {
    if (!deleteExtraTarget) return
    setError(null)
    const removedId = deleteExtraTarget.id
    try {
      await deleteExtraMutation.mutateAsync(removedId)
      const nextConfigs = { ...extraConfigs }
      delete nextConfigs[removedId]
      saveExtraConfigsState(nextConfigs)
      setNotice(`Removed "${deleteExtraTarget.name}".`)
      setDeleteExtraTarget(null)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "delete_venue_extra" }))
    }
  }

  const isBusy =
    updateResourceMutation.isPending ||
    saveExtraMutation.isPending ||
    deleteExtraMutation.isPending

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <Tag className="size-5 text-[#a21c78]" />
            Pricing &amp; Add-Ons
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage discounts, peak-hour rates, bundles, and add-on extras for{" "}
            <strong>{activeVenue.name}</strong>.
          </p>
        </div>
        <BranchSelector />
      </div>

      {error ? (
        <ErrorAlert error={error} operation={error.operation} onDismiss={() => setError(null)} />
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

      {/* Single clean 4-item sub-tab bar + contextual CTA */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-full overflow-x-auto">
          <div
            role="tablist"
            aria-label="Pricing and add-on categories"
            className="inline-flex min-w-max items-center gap-1 rounded-xl border border-border bg-card p-1"
          >
            {PRICING_SUB_TABS.map((sub) => {
              const count = templates.filter((t) => t.type === sub.id).length
              const active = activeSectionTab === sub.id
              return (
                <button
                  key={sub.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveSectionTab(sub.id)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                    active
                      ? "bg-[#a21c78] text-white"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <span>{sub.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                      active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {count}
                  </span>
                </button>
              )
            })}

            <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border" />

            <button
              type="button"
              role="tab"
              aria-selected={activeSectionTab === "extras"}
              onClick={() => setActiveSectionTab("extras")}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                activeSectionTab === "extras"
                  ? "bg-[#a21c78] text-white"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <span>Add-On Extras</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                  activeSectionTab === "extras"
                    ? "bg-white/20 text-white"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {extras.length}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSectionTab === "extras" ? (
            <ExportMenu
              filename={`${activeVenue?.name ?? "venue"}-extras`}
              sheetName="Add-On Extras"
              rows={extras}
              columns={[
                { header: "Branch", value: () => activeVenue?.name ?? "" },
                { header: "Extra Name", value: (ex) => ex.name },
                { header: "Description", value: (ex) => ex.description ?? "" },
                { header: "Price (PKR)", value: (ex) => Number(ex.price ?? 0) },
                {
                  header: "Billing",
                  value: (ex) => (ex.billing_type === "per_hour" ? "Per hour" : "Per booking"),
                },
                { header: "Active", value: (ex) => ex.is_active },
                {
                  header: "Mounted Rooms / Units",
                  value: (ex) =>
                    ex.scope === "venue_wide"
                      ? "All Rooms"
                      : ex.resource_ids
                          .map((id) => resourceMap.get(id)?.name ?? id)
                          .join("; "),
                },
              ] satisfies ExportColumn<(typeof extras)[number]>[]}
              onExported={(format, count) =>
                setNotice(`Exported ${count} extra(s) as ${format.toUpperCase()}.`)
              }
              onError={(err) => setError(err)}
            />
          ) : (
            <ExportMenu
              filename={`${activeVenue?.name ?? "venue"}-${activeSectionTab}`}
              sheetName={activeSectionTab}
              rows={templates.filter((t) => t.type === activeSectionTab)}
              columns={[
                { header: "Branch", value: () => activeVenue?.name ?? "" },
                { header: "Rule Name", value: (t) => t.name },
                { header: "Type", value: (t) => t.type },
                { header: "Value", value: (t) => formatTemplateValueBadge(t) },
                { header: "Scope", value: (t) => t.scope },
                { header: "Days", value: (t) => t.days.join(", ") },
                {
                  header: "Time Window",
                  value: (t) =>
                    t.startTime && t.endTime ? `${t.startTime} - ${t.endTime}` : "All day",
                },
                { header: "Active", value: (t) => t.isActive },
                {
                  header: "Assigned Targets",
                  value: (t) =>
                    t.assignedIds
                      .filter((id) => resourceMap.has(id))
                      .map((id) => resourceMap.get(id)?.name ?? id)
                      .join("; "),
                },
              ] satisfies ExportColumn<(typeof templates)[number]>[]}
              onExported={(format, count) =>
                setNotice(`Exported ${count} rule(s) as ${format.toUpperCase()}.`)
              }
              onError={(err) => setError(err)}
            />
          )}
          {canManage ? (
            activeSectionTab === "extras" ? (
              <Button
                size="sm"
                className="w-fit shrink-0 bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                onClick={openNewExtra}
              >
                <PackagePlus className="size-4" />
                Add Extra
              </Button>
            ) : (
              <Button
                size="sm"
                className="w-fit shrink-0 bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                onClick={() => openNewRule(activeSectionTab)}
              >
                <Plus className="size-4" />
                {(PRICING_SUB_TABS.find((t) => t.id === activeSectionTab) ?? PRICING_SUB_TABS[0])
                  .ctaLabel}
              </Button>
            )
          ) : null}
        </div>
      </div>

      {activeSectionTab !== "extras" ? (
        (() => {
          const currentMeta =
            PRICING_SUB_TABS.find((t) => t.id === activeSectionTab) ?? PRICING_SUB_TABS[0]
          const filteredTemplates = templates.filter((t) => t.type === activeSectionTab)
          const filteredPresets = STARTER_RULE_PRESETS.filter(
            (preset) => preset.type === activeSectionTab,
          )

          if (filteredTemplates.length === 0) {
            return (
              <Card className="border-border bg-card text-foreground">
                <CardContent className="space-y-4 py-12 text-center">
                  <p className="text-sm text-muted-foreground">{currentMeta.emptyText}</p>
                  {canManage && filteredPresets.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                        <Sparkles className="size-3 text-[#a21c78]" />
                        Quick start:
                      </span>
                      {filteredPresets.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => openNewRuleWithPreset(preset)}
                          className="rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-[#a21c78] hover:text-[#a21c78]"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )
          }

          return (
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredTemplates.map((template) => {
                const isDiscount = template.type === "discount"
                const validIds = template.assignedIds.filter((id) => resourceMap.has(id))
                const mountGroups = buildMountGroupsFromResourceIds(validIds, resourceMap)
                const scopeNoun =
                  template.scope === "room"
                    ? validIds.length === 1
                      ? "room"
                      : "rooms"
                    : validIds.length === 1
                      ? "unit"
                      : "units"
                const badgeText = formatTemplateValueBadge(template)

                return (
                  <Card
                    key={template.id}
                    className="min-w-0 border-border bg-card text-foreground"
                  >
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <CardTitle className="truncate text-base">{template.name}</CardTitle>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                            <Layers className="size-3 shrink-0 text-[#a21c78]" />
                            <span className="truncate tabular-nums">
                              {validIds.length === 0
                                ? "Not assigned yet"
                                : `${validIds.length} ${scopeNoun} assigned`}
                            </span>
                          </p>
                        </div>
                        <Badge className="shrink-0 bg-[#a21c78]/12 px-2 py-0.5 text-xs font-bold tabular-nums text-[#a21c78] hover:bg-[#a21c78]/12 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]">
                          {badgeText}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          className={
                            isDiscount
                              ? "bg-[#a21c78] text-white hover:bg-[#a21c78]"
                              : template.type === "peak"
                                ? "bg-[#F97316] text-white hover:bg-[#F97316]"
                                : "bg-primary text-primary-foreground"
                          }
                        >
                          {isDiscount
                            ? template.discountMode === "percent"
                              ? "Percent Discount"
                              : "Fixed Discount"
                            : template.type === "peak"
                              ? "Peak / Weekend"
                              : "Bundle Deal"}
                        </Badge>
                        {hasRooms ? (
                          <Badge
                            variant="outline"
                            className="border-border bg-background text-[10px] font-medium"
                          >
                            {template.scope === "room" ? "Room" : "Unit"}
                          </Badge>
                        ) : null}
                        <Badge
                          className={
                            template.isActive
                              ? "bg-[#10B981]/15 text-emerald-700 hover:bg-[#10B981]/15 dark:text-emerald-400"
                              : "bg-muted text-muted-foreground"
                          }
                        >
                          {template.isActive ? "Active" : "Paused"}
                        </Badge>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {formatDaysSummary(template.days)} &middot;{" "}
                          {formatTime12Label(template.startTime)}&ndash;
                          {formatTime12Label(template.endTime)}
                        </span>
                      </div>

                      <MountBadges groups={mountGroups} />

                      {canManage ? (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-border/70 pt-2">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => openMountModal(template)}
                            className="border-[#a21c78]/35 bg-[#a21c78]/[0.06] text-xs font-semibold text-[#a21c78] hover:border-[#a21c78] hover:bg-[#a21c78]/12 dark:text-[#F0ABDC]"
                          >
                            <Layers className="size-3" />
                            Mount
                          </Button>
                          <div className="flex items-center gap-1">
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => void toggleRuleActive(template)}
                            >
                              {template.isActive ? "Pause" : "Activate"}
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => openEditRule(template)}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              className="text-destructive"
                              onClick={() => setDeleteRuleTarget(template)}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )
        })()
      ) : extras.length === 0 ? (
        <Card className="border-border bg-card text-foreground">
          <CardContent className="space-y-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">No add-on extras configured yet.</p>
            {canManage ? (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                  <Sparkles className="size-3 text-[#a21c78]" />
                  Quick add:
                </span>
                {STARTER_EXTRA_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => openNewExtraWithPreset(preset)}
                    className="rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-[#a21c78] hover:text-[#a21c78]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
              {extras.map((extra) => {
                const cfg = extraConfigs[extra.id]
                const mounts = deriveInitialExtraMounts(extra)
                const isLegacyVenueWide = extra.scope === "venue_wide" && mounts.length === 0
                const extraMountGroups = isLegacyVenueWide
                  ? []
                  : buildMountGroupsFromExtraMounts(mounts, resourceMap)
                const stockLabel =
                  cfg?.totalStock != null ? `Stock: ${cfg.totalStock}` : "Unlimited"
                const maxLabel = `Max ${cfg?.maxPerBooking ?? 1}/booking`

                return (
                  <Card key={extra.id} className="min-w-0 border-border bg-card text-foreground">
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <CardTitle className="truncate text-base">{extra.name}</CardTitle>
                          {extra.description ? (
                            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                              {extra.description}
                            </p>
                          ) : null}
                        </div>
                        <Badge className="shrink-0 bg-[#a21c78]/12 px-2 py-0.5 text-xs font-bold tabular-nums text-[#a21c78] hover:bg-[#a21c78]/12 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]">
                          {formatCurrency(extra.price)}
                          {extra.billing_type === "per_hour" ? "/hr" : " flat"}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          className={
                            extra.is_active
                              ? "bg-[#10B981]/15 text-emerald-700 hover:bg-[#10B981]/15 dark:text-emerald-400"
                              : "bg-muted text-muted-foreground"
                          }
                        >
                          {extra.is_active ? "Active" : "Paused"}
                        </Badge>
                        <Badge
                          variant="outline"
                          className="border-border bg-background text-[10px] font-medium tabular-nums"
                        >
                          {stockLabel}
                        </Badge>
                        <Badge
                          variant="outline"
                          className="border-border bg-background text-[10px] font-medium tabular-nums"
                        >
                          {maxLabel}
                        </Badge>
                      </div>

                      <MountBadges
                        groups={extraMountGroups}
                        legacyAllRoomsLabel={isLegacyVenueWide ? "All rooms" : undefined}
                      />

                      {canManage ? (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-border/70 pt-2">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => openExtraMountModal(extra)}
                            className="border-[#a21c78]/35 bg-[#a21c78]/[0.06] text-xs font-semibold text-[#a21c78] hover:border-[#a21c78] hover:bg-[#a21c78]/12 dark:text-[#F0ABDC]"
                          >
                            <Layers className="size-3" />
                            Mount
                          </Button>
                          <div className="flex items-center gap-1">
                            <Button size="xs" variant="ghost" onClick={() => openEditExtra(extra)}>
                              <Pencil className="size-3.5" />
                              Edit
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              className="text-destructive"
                              onClick={() => setDeleteExtraTarget(extra)}
                            >
                              <Trash2 className="size-3.5" />
                              Delete
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                )
              })}
            </div>
      )}

      {/* Dedicated Create / Edit Modal (Discount | Peak Rate | Bundle — no Rule Type dropdown or Base Rate) */}
      <Dialog
        open={ruleModalOpen}
        onOpenChange={(open) => {
          setRuleModalOpen(open)
          if (!open) setModalError(null)
        }}
      >
        <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto border-border bg-card text-foreground sm:max-w-lg">
          {(() => {
            const modalMeta =
              PRICING_SUB_TABS.find((t) => t.id === ruleType) ?? PRICING_SUB_TABS[0]
            return (
              <>
                <DialogHeader>
                  <DialogTitle>
                    {ruleId ? `Edit ${modalMeta.singularTitle}` : `New ${modalMeta.singularTitle}`}
                  </DialogTitle>
                  <DialogDescription>{modalMeta.description}</DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSaveRule} className="space-y-4">
                  {modalError ? (
                    <ErrorAlert
                      error={modalError}
                      operation={modalError.operation}
                      onDismiss={() => setModalError(null)}
                    />
                  ) : null}

                  <div className="space-y-1.5">
                    <Label htmlFor="rule-name">{modalMeta.nameLabel}</Label>
                    <Input
                      id="rule-name"
                      required
                      value={ruleName}
                      onChange={(e) => setRuleName(e.target.value)}
                      placeholder={modalMeta.namePlaceholder}
                      className="bg-background"
                    />
                  </div>

                  {ruleType === "discount" ? (
                    <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold">Discount Value Type</Label>
                        <div
                          role="group"
                          aria-label="Discount value type"
                          className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-background p-1"
                        >
                          <button
                            type="button"
                            aria-pressed={discountMode === "fixed"}
                            onClick={() => setDiscountMode("fixed")}
                            className={cn(
                              "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                              discountMode === "fixed"
                                ? "bg-[#a21c78] text-white"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            Fixed Amount (Rs)
                          </button>
                          <button
                            type="button"
                            aria-pressed={discountMode === "percent"}
                            onClick={() => setDiscountMode("percent")}
                            className={cn(
                              "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                              discountMode === "percent"
                                ? "bg-[#a21c78] text-white"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            Percentage (%)
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="rule-rate" className="text-xs">
                          {discountMode === "percent"
                            ? "Percentage Off (1–100%)"
                            : "Amount Off (Rs)"}
                        </Label>
                        <div className="relative">
                          {discountMode === "fixed" ? (
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                              Rs
                            </span>
                          ) : null}
                          <Input
                            id="rule-rate"
                            type="number"
                            min={1}
                            max={discountMode === "percent" ? 100 : undefined}
                            required
                            placeholder={discountMode === "percent" ? "10" : "50"}
                            value={ruleRate}
                            onChange={(e) => setRuleRate(e.target.value)}
                            className={cn(
                              "bg-background tabular-nums",
                              discountMode === "fixed" ? "pl-9" : "pr-8",
                            )}
                          />
                          {discountMode === "percent" ? (
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                              %
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {ruleRate && Number(ruleRate) > 0
                            ? discountMode === "percent"
                              ? `Preview badge: -${Math.round(Math.min(100, Number(ruleRate)))}% off`
                              : `Preview badge: -${formatCompactPkr(Number(ruleRate))} off`
                            : discountMode === "percent"
                              ? "Example: 10 → -10% off"
                              : "Example: 50 → -Rs 50 off"}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor="rule-rate">
                        {ruleType === "bundle"
                          ? "Fixed Package Price (PKR)"
                          : "Hourly Rate Override (PKR/hr)"}
                      </Label>
                      <Input
                        id="rule-rate"
                        type="number"
                        min={1}
                        required
                        placeholder={ruleType === "bundle" ? "1200" : "1500"}
                        value={ruleRate}
                        onChange={(e) => setRuleRate(e.target.value)}
                        className="bg-background tabular-nums"
                      />
                    </div>
                  )}

            {hasRooms ? (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">
                  Applies To <span className="text-[#a21c78]">*</span>
                </Label>
                <div
                  role="group"
                  aria-label="Rule scope"
                  className="grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    aria-pressed={ruleScope === "room"}
                    onClick={() => setRuleScope("room")}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                      ruleScope === "room"
                        ? "border-[#a21c78] bg-[#a21c78]/10 font-semibold text-[#a21c78] dark:text-[#F0ABDC]"
                        : "border-border bg-background text-muted-foreground hover:border-[#a21c78]/40",
                    )}
                  >
                    Room Discount
                    <span className="mt-0.5 block text-[10px] font-normal opacity-80">
                      Mount onto entire rooms
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={ruleScope === "unit"}
                    onClick={() => setRuleScope("unit")}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                      ruleScope === "unit"
                        ? "border-[#a21c78] bg-[#a21c78]/10 font-semibold text-[#a21c78] dark:text-[#F0ABDC]"
                        : "border-border bg-background text-muted-foreground hover:border-[#a21c78]/40",
                    )}
                  >
                    Unit Discount
                    <span className="mt-0.5 block text-[10px] font-normal opacity-80">
                      Mount onto individual units
                    </span>
                  </button>
                </div>
              </div>
            ) : null}

            <div className="rounded-xl border border-border bg-muted/20">
              <button
                type="button"
                aria-expanded={showAdvancedSchedule}
                onClick={() => setShowAdvancedSchedule((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-muted/40"
              >
                <span className="font-semibold text-foreground">Schedule &amp; Days (Advanced)</span>
                <span className="flex items-center gap-1.5 text-[11px] tabular-nums text-muted-foreground">
                  <span>
                    {formatDaysSummary(ruleDays)} &middot; {formatTime12Label(ruleStart)} &ndash;{" "}
                    {formatTime12Label(ruleEnd)}
                  </span>
                  {showAdvancedSchedule ? (
                    <ChevronUp className="size-3.5 text-[#a21c78]" />
                  ) : (
                    <ChevronDown className="size-3.5" />
                  )}
                </span>
              </button>

              {showAdvancedSchedule ? (
                <div className="space-y-3 border-t border-border p-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Start Time</Label>
                      <TimePicker
                        value={ruleStart}
                        align="start"
                        onChange={setRuleStart}
                        className="w-full"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">End Time</Label>
                      <TimePicker
                        value={ruleEnd}
                        align="end"
                        onChange={setRuleEnd}
                        className="w-full"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs">Applicable Days</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {DAYS.map((day) => {
                        const active = ruleDays.includes(day)
                        return (
                          <Button
                            key={day}
                            type="button"
                            size="xs"
                            variant={active ? "default" : "outline"}
                            className={cn(
                              active
                                ? "bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                                : "border-border bg-background",
                            )}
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
                </div>
              ) : null}
            </div>

                {(() => {
                  const editingTemplate = ruleId
                    ? (templates.find((t) => t.id === ruleId) ?? null)
                    : null
                  const effectiveScope: TemplateRuleScope = hasRooms ? ruleScope : "unit"
                  const scopeChanged = editingTemplate
                    ? editingTemplate.scope !== effectiveScope
                    : false
                  const previewIds =
                    editingTemplate && !scopeChanged
                      ? editingTemplate.assignedIds.filter((id) => resourceMap.has(id))
                      : []
                  const previewGroups = buildMountGroupsFromResourceIds(previewIds, resourceMap)
                  const ruleOverlaps = findPricingRuleOverlaps(
                    {
                      id: ruleId ?? "__draft__",
                      type: ruleType,
                      days: ruleDays,
                      startTime: ruleStart,
                      endTime: ruleEnd,
                      assignedIds: previewIds,
                    },
                    templates,
                    resourceMap,
                  )

                  return (
                    <div className="space-y-2.5">
                      <div className="rounded-xl border border-border bg-muted/20 p-3">
                        <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                          Affected rooms &amp; units
                        </p>
                        {scopeChanged ? (
                          <p className="text-[11px] text-muted-foreground">
                            Scope changed — existing mounts will clear on save until you re-mount.
                          </p>
                        ) : (
                          <MountBadges groups={previewGroups} />
                        )}
                      </div>

                      {ruleOverlaps.length > 0 ? (
                        <Notice
                          tone="warning"
                          title={
                            ruleOverlaps.length === 1
                              ? "Overlaps existing rule"
                              : `Overlaps ${ruleOverlaps.length} existing rules`
                          }
                        >
                          <div className="space-y-1 text-xs">
                            {ruleOverlaps.slice(0, 3).map((conflict) => (
                              <p key={conflict.ruleId}>
                                <strong className="font-semibold">{conflict.ruleName}</strong> (
                                {RULE_TYPE_LABELS[conflict.ruleType]} &middot;{" "}
                                {formatDaysSummary(conflict.sharedDays)} &middot;{" "}
                                {formatTime12Label(conflict.startTime)}&ndash;
                                {formatTime12Label(conflict.endTime)}) on{" "}
                                {conflict.sharedTargetNames.slice(0, 3).join(", ")}
                                {conflict.sharedTargetNames.length > 3
                                  ? ` +${conflict.sharedTargetNames.length - 3} more`
                                  : ""}
                              </p>
                            ))}
                            {ruleOverlaps.length > 3 ? (
                              <p className="opacity-80">
                                +{ruleOverlaps.length - 3} more overlapping rule(s).
                              </p>
                            ) : null}
                            <p className="pt-0.5 opacity-85">
                              You can adjust the schedule or save to stack them intentionally.
                            </p>
                          </div>
                        </Notice>
                      ) : null}
                    </div>
                  )
                })()}

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setRuleModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={isBusy}
                    className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                  >
                    {isBusy ? <LoaderCircle className="size-4 animate-spin" /> : null}
                    Save {modalMeta.singularTitle}
                  </Button>
                </DialogFooter>
              </form>
            </>
            )
          })()}
        </DialogContent>
      </Dialog>

      {/* Create / Edit Add-On Extra Modal (Decoupled from Mounting) */}
      <Dialog
        open={extraModalOpen}
        onOpenChange={(open) => {
          setExtraModalOpen(open)
          if (!open) setModalError(null)
        }}
      >
        <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{extraId ? "Edit Add-On Extra" : "Create Add-On Extra"}</DialogTitle>
            <DialogDescription>
              Create the extra once, then click <strong>Mount</strong> on its card to attach it to
              rooms or units.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveExtra} className="space-y-4">
            {modalError ? (
              <ErrorAlert
                error={modalError}
                operation={modalError.operation}
                onDismiss={() => setModalError(null)}
              />
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="ex-name">Name</Label>
              <Input
                id="ex-name"
                required
                value={extraName}
                onChange={(e) => setExtraName(e.target.value)}
                placeholder="e.g. Extra Controller"
                className="bg-background"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ex-desc">Short Note (optional)</Label>
              <Input
                id="ex-desc"
                value={extraDesc}
                onChange={(e) => setExtraDesc(e.target.value)}
                placeholder="Wireless DualSense controller"
                className="bg-background"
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
                  className="bg-background tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Pricing Mode</Label>
                <Select
                  value={extraBilling}
                  onValueChange={(v) => setExtraBilling(v === "per_hour" ? "per_hour" : "flat")}
                >
                  <SelectTrigger className="bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="per_hour">Per hour</SelectItem>
                    <SelectItem value="flat">Per booking</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ex-stock">Total Stock (optional)</Label>
              <Input
                id="ex-stock"
                type="number"
                min={1}
                placeholder="Leave blank for unlimited"
                value={extraTotalStock}
                onChange={(e) => setExtraTotalStock(e.target.value)}
                className="bg-background tabular-nums"
              />
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                When all units are booked during a time slot, this extra is hidden at checkout.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ex-max">Max per Booking</Label>
              <div className="flex h-9 w-36 items-center justify-between rounded-lg border border-border bg-background px-1">
                <button
                  type="button"
                  aria-label="Decrease max per booking"
                  onClick={() =>
                    setExtraMaxPerBooking((prev) => String(Math.max(1, Number(prev || 1) - 1)))
                  }
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-[#a21c78]"
                >
                  <Minus className="size-3.5" />
                </button>
                <input
                  id="ex-max"
                  type="number"
                  min={1}
                  step={1}
                  value={extraMaxPerBooking}
                  onChange={(e) => {
                    const raw = e.target.value
                    if (raw === "") {
                      setExtraMaxPerBooking("")
                      return
                    }
                    const parsed = Math.floor(Number(raw))
                    if (!Number.isFinite(parsed) || parsed < 0) return
                    const stockRaw = extraTotalStock.trim()
                    const stockCap = stockRaw ? Math.floor(Number(stockRaw)) : Infinity
                    const upper = Number.isFinite(stockCap) && stockCap >= 1 ? stockCap : 99
                    setExtraMaxPerBooking(String(Math.min(upper, parsed)))
                  }}
                  className="w-12 bg-transparent text-center text-sm font-semibold tabular-nums text-foreground focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="Increase max per booking"
                  onClick={() => {
                    const cap = extraTotalStock.trim() ? Number(extraTotalStock) : Infinity
                    setExtraMaxPerBooking((prev) =>
                      String(Math.min(Number.isFinite(cap) && cap >= 1 ? cap : 99, Number(prev || 1) + 1)),
                    )
                  }}
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-[#a21c78]"
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs">
              <Checkbox
                checked={extraActive}
                onCheckedChange={(checked) => setExtraActive(checked === true)}
                className="data-[state=checked]:border-[#a21c78] data-[state=checked]:bg-[#a21c78]"
              />
              <span>Active for checkout</span>
            </label>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setExtraModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isBusy}
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                {isBusy ? <LoaderCircle className="size-4 animate-spin" /> : null}
                Save Extra
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Two-Step Add-On Extra Mount Modal */}
      <Dialog
        open={extraMountTarget !== null}
        onOpenChange={(open) => {
          if (!open && !savingExtraMounts) setExtraMountTarget(null)
        }}
      >
        <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              Mount &ldquo;{extraMountTarget?.name}&rdquo;
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {hasRooms
                ? `Choose rooms in ${activeVenue.name}, then pick Whole room or Individual units.`
                : `Select the units / pitches in ${activeVenue.name} that offer this extra.`}
            </DialogDescription>
          </DialogHeader>

          {extraMountTarget ? (
            <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {hasRooms ? (
                <>
                  {rooms.map((room) => {
                    const entry = extraMountDraft.find((m) => m.roomId === room.id)
                    const isChecked = Boolean(entry)
                    const childUnits = unitsByRoom.get(room.id) ?? []
                    const selectedUnits = entry?.unitIds ?? []
                    const allRoomUnitsSelected =
                      childUnits.length > 0 &&
                      childUnits.every((u) => selectedUnits.includes(u.id))

                    return (
                      <div
                        key={room.id}
                        className={cn(
                          "rounded-xl border p-3 transition-colors",
                          isChecked
                            ? "border-[#a21c78]/45 bg-[#a21c78]/[0.04]"
                            : "border-border bg-background",
                        )}
                      >
                        <label className="group flex cursor-pointer items-center justify-between gap-2 text-xs">
                          <span className="flex items-center gap-2.5">
                            <CustomCheckbox
                              checked={isChecked}
                              onChange={() => toggleExtraMountRoom(room.id)}
                            />
                            <span className="font-semibold text-foreground">{room.name}</span>
                          </span>
                          <span className="text-[10px] tabular-nums text-muted-foreground">
                            {childUnits.length} {childUnits.length === 1 ? "unit" : "units"}
                          </span>
                        </label>

                        {isChecked && entry ? (
                          <div className="mt-2.5 space-y-2 border-t border-border/70 pt-2.5">
                            <div
                              role="group"
                              aria-label={`${room.name} mount mode`}
                              className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-card p-0.5 text-[11px] font-medium"
                            >
                              <button
                                type="button"
                                aria-pressed={entry.mode === "room"}
                                onClick={() => setExtraMountRoomMode(room.id, "room")}
                                className={cn(
                                  "rounded-md px-2 py-1 transition-colors",
                                  entry.mode === "room"
                                    ? "bg-[#a21c78] text-white"
                                    : "text-muted-foreground hover:text-foreground",
                                )}
                              >
                                Whole room
                              </button>
                              <button
                                type="button"
                                aria-pressed={entry.mode === "units"}
                                onClick={() => setExtraMountRoomMode(room.id, "units")}
                                className={cn(
                                  "rounded-md px-2 py-1 transition-colors",
                                  entry.mode === "units"
                                    ? "bg-[#a21c78] text-white"
                                    : "text-muted-foreground hover:text-foreground",
                                )}
                              >
                                Individual units
                              </button>
                            </div>

                            {entry.mode === "units" ? (
                              <div className="space-y-1.5">
                                {childUnits.length > 0 ? (
                                  <div className="flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setAllExtraMountUnitsInRoom(
                                          room.id,
                                          allRoomUnitsSelected ? [] : childUnits.map((u) => u.id),
                                        )
                                      }
                                      className="text-[11px] font-semibold text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
                                    >
                                      {allRoomUnitsSelected ? "Clear all" : "Select all"}
                                    </button>
                                  </div>
                                ) : null}
                                {childUnits.length === 0 ? (
                                  <p className="text-[11px] text-muted-foreground">
                                    No units inside this room yet.
                                  </p>
                                ) : (
                                  <div className="grid grid-cols-2 gap-1.5">
                                    {childUnits.map((unit) => {
                                      const unitChecked = selectedUnits.includes(unit.id)
                                      return (
                                        <label
                                          key={unit.id}
                                          className={cn(
                                            "group flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                                            unitChecked
                                              ? "border-[#a21c78]/50 bg-[#a21c78]/[0.08]"
                                              : "border-border bg-card hover:border-[#a21c78]/35",
                                          )}
                                        >
                                          <CustomCheckbox
                                            checked={unitChecked}
                                            onChange={() =>
                                              toggleExtraMountUnit(room.id, unit.id)
                                            }
                                          />
                                          <span className="truncate font-medium text-foreground">
                                            {unit.name}
                                          </span>
                                        </label>
                                      )
                                    })}
                                  </div>
                                )}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    )
                  })}

                  {standaloneUnits.length > 0 ? (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Standalone Units
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {standaloneUnits.map((unit) => {
                          const standaloneSelected =
                            extraMountDraft.find((m) => m.roomId === STANDALONE_ROOM_KEY)
                              ?.unitIds ?? []
                          const unitChecked = standaloneSelected.includes(unit.id)
                          return (
                            <label
                              key={unit.id}
                              className={cn(
                                "group flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                                unitChecked
                                  ? "border-[#a21c78]/50 bg-[#a21c78]/[0.08]"
                                  : "border-border bg-background hover:border-[#a21c78]/35",
                              )}
                            >
                              <CustomCheckbox
                                checked={unitChecked}
                                onChange={() =>
                                  toggleExtraMountUnit(STANDALONE_ROOM_KEY, unit.id)
                                }
                              />
                              <span className="truncate font-medium text-foreground">
                                {unit.name}
                              </span>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : allUnits.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                  No units / pitches created yet. Add them in Venue &rarr; Layout first.
                </p>
              ) : (
                (() => {
                  const selectedIds =
                    extraMountDraft.find((m) => m.roomId === STANDALONE_ROOM_KEY)?.unitIds ?? []
                  const allSelected = allUnits.every((u) => selectedIds.includes(u.id))
                  return (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="tabular-nums text-muted-foreground">
                          {selectedIds.length} of {allUnits.length} selected
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setAllExtraMountUnitsInRoom(
                              STANDALONE_ROOM_KEY,
                              allSelected ? [] : allUnits.map((u) => u.id),
                            )
                          }
                          className="font-semibold text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
                        >
                          {allSelected ? "Clear all" : "Select all"}
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {allUnits.map((unit) => {
                          const unitChecked = selectedIds.includes(unit.id)
                          return (
                            <label
                              key={unit.id}
                              className={cn(
                                "group flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors",
                                unitChecked
                                  ? "border-[#a21c78]/50 bg-[#a21c78]/[0.06]"
                                  : "border-border bg-background hover:border-[#a21c78]/35",
                              )}
                            >
                              <span className="flex items-center gap-2.5">
                                <CustomCheckbox
                                  checked={unitChecked}
                                  onChange={() =>
                                    toggleExtraMountUnit(STANDALONE_ROOM_KEY, unit.id)
                                  }
                                />
                                <span className="font-medium text-foreground">{unit.name}</span>
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                {unit.category ?? "Unit"}
                              </span>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  )
                })()
              )}
            </div>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={savingExtraMounts}
              onClick={() => setExtraMountTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={savingExtraMounts}
              onClick={() => void handleSaveExtraMounts()}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              {savingExtraMounts ? <LoaderCircle className="size-4 animate-spin" /> : null}
              Save Mounts
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={mountTarget !== null}
        onOpenChange={(open) => {
          if (!open && !syncingMounts) setMountTarget(null)
        }}
      >
        <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              Mount &ldquo;{mountTarget?.name}&rdquo;
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {mountTarget ? (
                <>
                  Select{" "}
                  {mountTarget.scope === "room" ? "rooms" : "units / pitches"} to apply{" "}
                  <span className="font-semibold text-[#a21c78] dark:text-[#F0ABDC]">
                    {formatTemplateValueBadge(mountTarget)}
                  </span>
                  .
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          {mountTarget ? (() => {
            const selectableIds =
              mountTarget.scope === "room"
                ? rooms.map((r) => r.id)
                : allUnits.map((u) => u.id)
            const allChecked =
              selectableIds.length > 0 &&
              selectableIds.every((id) => mountSelection.includes(id))

            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="tabular-nums text-muted-foreground">
                    {mountSelection.length} of {selectableIds.length} selected
                  </span>
                  {selectableIds.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setMountSelection(allChecked ? [] : selectableIds)}
                      className="font-semibold text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
                    >
                      {allChecked ? "Clear All" : "Select All"}
                    </button>
                  ) : null}
                </div>

                <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                  {selectableIds.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                      No {mountTarget.scope === "room" ? "rooms" : "units"} found yet. Create them
                      in Venue &rarr; Layout first.
                    </p>
                  ) : mountTarget.scope === "room" ? (
                    <div className="space-y-1.5">
                      {rooms.map((room) => {
                        const checked = mountSelection.includes(room.id)
                        const unitCount = unitsByRoom.get(room.id)?.length ?? 0
                        return (
                          <label
                            key={room.id}
                            className={cn(
                              "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs transition-colors",
                              checked
                                ? "border-[#a21c78]/50 bg-[#a21c78]/[0.06]"
                                : "border-border bg-background hover:border-[#a21c78]/30",
                            )}
                          >
                            <span className="flex items-center gap-2.5">
                              <Checkbox
                                checked={checked}
                                onCheckedChange={() => toggleMountId(room.id)}
                                className="data-[state=checked]:border-[#a21c78] data-[state=checked]:bg-[#a21c78]"
                              />
                              <span className="font-medium text-foreground">{room.name}</span>
                            </span>
                            <span className="text-[10px] tabular-nums text-muted-foreground">
                              {unitCount} {unitCount === 1 ? "unit" : "units"}
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  ) : hasRooms ? (
                    <>
                      {rooms.map((room) => {
                        const children = unitsByRoom.get(room.id) ?? []
                        if (children.length === 0) return null
                        return (
                          <div key={room.id} className="space-y-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                              {room.name}
                            </p>
                            {children.map((unit) => {
                              const checked = mountSelection.includes(unit.id)
                              return (
                                <label
                                  key={unit.id}
                                  className={cn(
                                    "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors",
                                    checked
                                      ? "border-[#a21c78]/50 bg-[#a21c78]/[0.06]"
                                      : "border-border bg-background hover:border-[#a21c78]/30",
                                  )}
                                >
                                  <span className="flex items-center gap-2.5">
                                    <Checkbox
                                      checked={checked}
                                      onCheckedChange={() => toggleMountId(unit.id)}
                                      className="data-[state=checked]:border-[#a21c78] data-[state=checked]:bg-[#a21c78]"
                                    />
                                    <span className="font-medium text-foreground">{unit.name}</span>
                                  </span>
                                  <span className="text-[10px] tabular-nums text-muted-foreground">
                                    {formatCompactPkr(unit.hourly_rate)}/hr
                                  </span>
                                </label>
                              )
                            })}
                          </div>
                        )
                      })}
                      {standaloneUnits.length > 0 ? (
                        <div className="space-y-1">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Standalone Units
                          </p>
                          {standaloneUnits.map((unit) => {
                            const checked = mountSelection.includes(unit.id)
                            return (
                              <label
                                key={unit.id}
                                className={cn(
                                  "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors",
                                  checked
                                    ? "border-[#a21c78]/50 bg-[#a21c78]/[0.06]"
                                    : "border-border bg-background hover:border-[#a21c78]/30",
                                )}
                              >
                                <span className="flex items-center gap-2.5">
                                  <Checkbox
                                    checked={checked}
                                    onCheckedChange={() => toggleMountId(unit.id)}
                                    className="data-[state=checked]:border-[#a21c78] data-[state=checked]:bg-[#a21c78]"
                                  />
                                  <span className="font-medium text-foreground">{unit.name}</span>
                                </span>
                                <span className="text-[10px] tabular-nums text-muted-foreground">
                                  {formatCompactPkr(unit.hourly_rate)}/hr
                                </span>
                              </label>
                            )
                          })}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="space-y-1.5">
                      {allUnits.map((unit) => {
                        const checked = mountSelection.includes(unit.id)
                        return (
                          <label
                            key={unit.id}
                            className={cn(
                              "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors",
                              checked
                                ? "border-[#a21c78]/50 bg-[#a21c78]/[0.06]"
                                : "border-border bg-background hover:border-[#a21c78]/30",
                            )}
                          >
                            <span className="flex items-center gap-2.5">
                              <Checkbox
                                checked={checked}
                                onCheckedChange={() => toggleMountId(unit.id)}
                                className="data-[state=checked]:border-[#a21c78] data-[state=checked]:bg-[#a21c78]"
                              />
                              <span className="font-medium text-foreground">{unit.name}</span>
                            </span>
                            <span className="text-[10px] tabular-nums text-muted-foreground">
                              {formatCompactPkr(unit.hourly_rate)}/hr
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            )
          })() : null}

          {mountTarget ? (() => {
            const selectedValidIds = mountSelection.filter((id) => resourceMap.has(id))
            const mountPreviewGroups = buildMountGroupsFromResourceIds(
              selectedValidIds,
              resourceMap,
            )
            const mountOverlaps = findPricingRuleOverlaps(
              {
                id: mountTarget.id,
                type: mountTarget.type,
                days: mountTarget.days,
                startTime: mountTarget.startTime,
                endTime: mountTarget.endTime,
                assignedIds: selectedValidIds,
              },
              templates,
              resourceMap,
            )

            return (
              <div className="space-y-2.5 pt-1">
                <div className="rounded-xl border border-border bg-muted/20 p-2.5">
                  <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                    Selected scope preview
                  </p>
                  <MountBadges groups={mountPreviewGroups} />
                </div>

                {mountOverlaps.length > 0 ? (
                  <Notice
                    tone="warning"
                    title={
                      mountOverlaps.length === 1
                        ? "Overlaps existing rule"
                        : `Overlaps ${mountOverlaps.length} existing rules`
                    }
                  >
                    <div className="space-y-1 text-xs">
                      {mountOverlaps.slice(0, 3).map((conflict) => (
                        <p key={conflict.ruleId}>
                          <strong className="font-semibold">{conflict.ruleName}</strong> (
                          {RULE_TYPE_LABELS[conflict.ruleType]} &middot;{" "}
                          {formatDaysSummary(conflict.sharedDays)} &middot;{" "}
                          {formatTime12Label(conflict.startTime)}&ndash;
                          {formatTime12Label(conflict.endTime)}) on{" "}
                          {conflict.sharedTargetNames.slice(0, 3).join(", ")}
                          {conflict.sharedTargetNames.length > 3
                            ? ` +${conflict.sharedTargetNames.length - 3} more`
                            : ""}
                        </p>
                      ))}
                      {mountOverlaps.length > 3 ? (
                        <p className="opacity-80">
                          +{mountOverlaps.length - 3} more overlapping rule(s).
                        </p>
                      ) : null}
                      <p className="pt-0.5 opacity-85">
                        Saving is allowed if you want these rules to stack.
                      </p>
                    </div>
                  </Notice>
                ) : null}
              </div>
            )
          })() : null}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={syncingMounts}
              onClick={() => setMountTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={syncingMounts}
              onClick={() => void handleSaveMounts()}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              {syncingMounts ? <LoaderCircle className="size-4 animate-spin" /> : null}
              Save Assignments
            </Button>
          </DialogFooter>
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
