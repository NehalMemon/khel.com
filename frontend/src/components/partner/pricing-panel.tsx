"use client"

import { useMemo, useState, type FormEvent } from "react"
import {
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  LoaderCircle,
  PackagePlus,
  Pencil,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  X,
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TimePicker, formatTime12Label } from "@/components/ui/time-picker"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { BranchSelector } from "@/components/partner/branch-selector"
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
  formatCompactPkr,
  formatPricingRuleTargetLabel,
  getRulePricePreview,
  isDiscountRule,
  readAllPricingRules,
  readPricingRulesFromResource,
  STANDALONE_ROOM_KEY,
  type PricingRuleRecord,
  type PricingRuleType,
} from "@/lib/partner-pricing"
import type { VenueExtraWithResources } from "@/lib/queries/partner"
import { cn, formatCurrency } from "@/lib/utils"

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const
const ENTIRE_ROOM_VALUE = "__entire_room__"

const STARTER_RULE_PRESETS: ReadonlyArray<{
  label: string
  name: string
  type: PricingRuleType
  rate: string
  days: string[]
  startTime: string
  endTime: string
}> = [
  {
    label: "Weekday Rs 200 Off",
    name: "Weekday Off-Peak Discount",
    type: "discount",
    rate: "200",
    days: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    startTime: "12:00",
    endTime: "17:00",
  },
  {
    label: "Weekend Peak",
    name: "Weekend Peak Rate",
    type: "peak",
    rate: "1500",
    days: ["Fri", "Sat", "Sun"],
    startTime: "18:00",
    endTime: "23:00",
  },
  {
    label: "2-Hr Bundle",
    name: "2-Hour Bundle Rate",
    type: "bundle",
    rate: "1200",
    days: [...DAYS],
    startTime: "10:00",
    endTime: "22:00",
  },
]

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

function formatDaysSummary(days: string[]): string {
  if (days.length === 7) return "Every day"
  if (days.length === 0) return "No days selected"
  const key = [...days].join(",")
  if (key === "Mon,Tue,Wed,Thu,Fri") return "Mon–Fri"
  if (key === "Sat,Sun") return "Sat–Sun"
  if (key === "Fri,Sat,Sun") return "Fri–Sun"
  return days.join(", ")
}

type DropdownOption = {
  value: string
  label: string
  subtitle?: string
}

function CustomDropdown({
  id,
  value,
  placeholder,
  options,
  disabled = false,
  onChange,
}: {
  id: string
  value: string
  placeholder: string
  options: DropdownOption[]
  disabled?: boolean
  onChange: (nextValue: string) => void
}) {
  const [open, setOpen] = useState(false)
  const selected = options.find((o) => o.value === value) ?? null

  return (
    <Popover open={open && !disabled} onOpenChange={(next) => !disabled && setOpen(next)}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-expanded={open}
          aria-haspopup="listbox"
          className={cn(
            "flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 text-left text-xs font-medium text-foreground transition-colors hover:border-[#a21c78]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/30 disabled:cursor-not-allowed disabled:opacity-50",
            open && "border-[#a21c78] ring-2 ring-[#a21c78]/20",
          )}
        >
          <span className={cn("truncate", !selected && "text-muted-foreground")}>
            {selected ? selected.label : placeholder}
          </span>
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
              open && "rotate-180 text-[#a21c78]",
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={16}
        avoidCollisions
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setOpen(false)
        }}
        className="pointer-events-auto z-[70] w-[var(--radix-popover-trigger-width)] min-w-[220px] border-border bg-card p-1 text-foreground shadow-xl"
      >
        <div
          role="listbox"
          className="max-h-60 space-y-0.5 overflow-y-auto overscroll-contain p-0.5"
        >
          {options.length === 0 ? (
            <p className="px-2.5 py-3 text-center text-xs text-muted-foreground">
              No options available.
            </p>
          ) : (
            options.map((opt) => {
              const isSelected = opt.value === value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onPointerDown={(event) => {
                    event.stopPropagation()
                  }}
                  onMouseDown={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                  }}
                  onClick={(event) => {
                    event.stopPropagation()
                    onChange(opt.value)
                    setOpen(false)
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]",
                    isSelected
                      ? "bg-[#a21c78]/12 font-semibold text-[#a21c78] dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]"
                      : "font-medium text-foreground hover:bg-[#a21c78]/8 hover:text-[#a21c78] dark:hover:text-[#F0ABDC]",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{opt.label}</span>
                    {opt.subtitle ? (
                      <span className="block truncate text-[10px] font-normal text-muted-foreground">
                        {opt.subtitle}
                      </span>
                    ) : null}
                  </span>
                  {isSelected ? <Check className="size-3.5 shrink-0 text-[#a21c78]" /> : null}
                </button>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export default function PartnerPricingPage() {
  const { activeVenue, isCombinedView, isMultiBranch, isLocalBranch, can } = useVenuePermissions()
  const updateResourceMutation = useUpdateResourceMutation()
  const extrasQuery = useVenueExtras(
    !isCombinedView && activeVenue && !isLocalBranch(activeVenue.id) ? activeVenue.id : null,
  )
  const saveExtraMutation = useSaveVenueExtraMutation()
  const deleteExtraMutation = useDeleteVenueExtraMutation()

  const canManage = can("apply_manual_discount") || can("manage_zones")

  const [ruleModalOpen, setRuleModalOpen] = useState(false)
  const [ruleId, setRuleId] = useState<string | null>(null)
  const [originalResourceId, setOriginalResourceId] = useState<string | null>(null)
  const [selectedRoomId, setSelectedRoomId] = useState("")
  const [selectedUnitValue, setSelectedUnitValue] = useState(ENTIRE_ROOM_VALUE)
  const [ruleName, setRuleName] = useState("")
  const [ruleType, setRuleType] = useState<PricingRuleType>("discount")
  const [ruleRate, setRuleRate] = useState("")
  const [ruleDays, setRuleDays] = useState<string[]>(["Mon", "Tue", "Wed", "Thu", "Fri"])
  const [ruleStart, setRuleStart] = useState("18:00")
  const [ruleEnd, setRuleEnd] = useState("23:00")
  const [showAdvancedSchedule, setShowAdvancedSchedule] = useState(false)

  const [extraModalOpen, setExtraModalOpen] = useState(false)
  const [extraId, setExtraId] = useState<string | null>(null)
  const [extraName, setExtraName] = useState("")
  const [extraDesc, setExtraDesc] = useState("")
  const [extraPrice, setExtraPrice] = useState("")
  const [extraBilling, setExtraBilling] = useState<"flat" | "per_hour">("flat")
  const [extraScope, setExtraScope] = useState<"venue_wide" | "selected_resources">("venue_wide")
  const [extraResourceIds, setExtraResourceIds] = useState<string[]>([])
  const [extraActive, setExtraActive] = useState(true)

  const [deleteRuleTarget, setDeleteRuleTarget] = useState<PricingRuleRecord | null>(null)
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

  const roomOptions = useMemo<DropdownOption[]>(() => {
    const opts: DropdownOption[] = rooms.map((room) => {
      const count = unitsByRoom.get(room.id)?.length ?? 0
      return {
        value: room.id,
        label: room.name,
        subtitle: count === 1 ? "1 unit" : `${count} units`,
      }
    })
    if (standaloneUnits.length > 0) {
      opts.push({
        value: STANDALONE_ROOM_KEY,
        label: "Standalone Units",
        subtitle:
          standaloneUnits.length === 1 ? "1 unit" : `${standaloneUnits.length} units`,
      })
    }
    return opts
  }, [rooms, unitsByRoom, standaloneUnits])

  const unitOptions = useMemo<DropdownOption[]>(() => {
    if (!selectedRoomId) return []
    if (selectedRoomId === STANDALONE_ROOM_KEY) {
      return standaloneUnits.map((u) => ({
        value: u.id,
        label: u.name,
        subtitle: `${formatCompactPkr(u.hourly_rate)}/hr`,
      }))
    }
    const childUnits = unitsByRoom.get(selectedRoomId) ?? []
    const room = resourceMap.get(selectedRoomId)
    return [
      {
        value: ENTIRE_ROOM_VALUE,
        label: "Entire Room (All Units)",
        subtitle: room ? `Applies to all units in ${room.name}` : "Applies to whole room",
      },
      ...childUnits.map((u) => ({
        value: u.id,
        label: u.name,
        subtitle: `${formatCompactPkr(u.hourly_rate)}/hr`,
      })),
    ]
  }, [selectedRoomId, standaloneUnits, unitsByRoom, resourceMap])

  const allExtraTargetIds = useMemo(
    () => [...rooms.map((r) => r.id), ...standaloneUnits.map((u) => u.id)],
    [rooms, standaloneUnits],
  )

  const allRules = useMemo(() => readAllPricingRules(resources), [resources])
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

  function handleRoomChange(nextRoomId: string) {
    setSelectedRoomId(nextRoomId)
    if (nextRoomId === STANDALONE_ROOM_KEY) {
      setSelectedUnitValue(standaloneUnits[0]?.id ?? "")
    } else {
      setSelectedUnitValue(ENTIRE_ROOM_VALUE)
    }
  }

  function toggleExtraResource(resourceId: string) {
    setExtraResourceIds((prev) =>
      prev.includes(resourceId) ? prev.filter((id) => id !== resourceId) : [...prev, resourceId],
    )
  }

  function openNewRule() {
    setError(null)
    setModalError(null)
    setRuleId(null)
    setOriginalResourceId(null)
    const defaultRoom = rooms[0]?.id ?? (standaloneUnits.length > 0 ? STANDALONE_ROOM_KEY : "")
    setSelectedRoomId(defaultRoom)
    setSelectedUnitValue(
      defaultRoom === STANDALONE_ROOM_KEY ? (standaloneUnits[0]?.id ?? "") : ENTIRE_ROOM_VALUE,
    )
    setRuleName("")
    setRuleType("discount")
    setRuleRate("")
    setRuleDays(["Mon", "Tue", "Wed", "Thu", "Fri"])
    setRuleStart("18:00")
    setRuleEnd("23:00")
    setShowAdvancedSchedule(false)
    setRuleModalOpen(true)
  }

  function openNewRuleWithPreset(preset: (typeof STARTER_RULE_PRESETS)[number]) {
    setError(null)
    setModalError(null)
    setRuleId(null)
    setOriginalResourceId(null)
    const defaultRoom = rooms[0]?.id ?? (standaloneUnits.length > 0 ? STANDALONE_ROOM_KEY : "")
    setSelectedRoomId(defaultRoom)
    setSelectedUnitValue(
      defaultRoom === STANDALONE_ROOM_KEY ? (standaloneUnits[0]?.id ?? "") : ENTIRE_ROOM_VALUE,
    )
    setRuleName(preset.name)
    setRuleType(preset.type)
    setRuleRate(preset.rate)
    setRuleDays([...preset.days])
    setRuleStart(preset.startTime)
    setRuleEnd(preset.endTime)
    setShowAdvancedSchedule(false)
    setRuleModalOpen(true)
  }

  function openEditRule(rule: PricingRuleRecord) {
    setError(null)
    setModalError(null)
    setRuleId(rule.id)
    setOriginalResourceId(rule.resourceId)
    const target = resourceMap.get(rule.resourceId)
    if (target?.is_zone || rule.targetScope === "entire_room") {
      setSelectedRoomId(rule.roomId ?? target?.id ?? "")
      setSelectedUnitValue(ENTIRE_ROOM_VALUE)
    } else if (target?.parent_id) {
      setSelectedRoomId(target.parent_id)
      setSelectedUnitValue(target.id)
    } else {
      setSelectedRoomId(STANDALONE_ROOM_KEY)
      setSelectedUnitValue(target?.id ?? "")
    }
    setRuleName(rule.name)
    setRuleType(rule.type)
    setRuleRate(String(rule.rate))
    setRuleDays(rule.days)
    setRuleStart(rule.startTime)
    setRuleEnd(rule.endTime)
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

  async function handleSaveRule(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setModalError(null)
    setError(null)
    setNotice(null)

    if (!selectedRoomId) {
      setModalError(
        normalizeError("Select a room first.", {
          source: "ui",
          operation: "validate_pricing_rule",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    const isEntireRoom =
      selectedRoomId !== STANDALONE_ROOM_KEY && selectedUnitValue === ENTIRE_ROOM_VALUE
    const targetResourceId = isEntireRoom ? selectedRoomId : selectedUnitValue
    const target = resourceMap.get(targetResourceId)
    const rateNum = Number(ruleRate)

    if (!target) {
      setModalError(
        normalizeError("Select a valid room or unit target.", {
          source: "ui",
          operation: "validate_pricing_rule",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (!ruleName.trim() || !Number.isFinite(rateNum) || rateNum <= 0) {
      setModalError(
        normalizeError(
          ruleType === "discount"
            ? "Enter a rule name and a positive flat discount amount (Rs off)."
            : "Enter a rule name and a positive hourly rate (PKR).",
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
    if (ruleEnd <= ruleStart) {
      setModalError(
        normalizeError("End time must be after start time.", {
          source: "ui",
          operation: "validate_pricing_rule",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    const currentRules = readPricingRulesFromResource(target)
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
        setModalError(
          normalizeError(`Overlaps with existing peak rule "${overlap.name}".`, {
            source: "ui",
            operation: "validate_pricing_rule",
            httpStatus: 409,
            log: false,
          }),
        )
        return
      }
    }

    const nextRule: PricingRuleRecord = {
      id: ruleId ?? crypto.randomUUID(),
      resourceId: target.id,
      roomId: selectedRoomId,
      targetScope: isEntireRoom ? "entire_room" : "unit",
      name: ruleName.trim(),
      type: ruleType,
      rate: rateNum,
      adjustmentType: ruleType === "discount" ? "flat_discount" : "rate",
      days: ruleDays,
      startTime: ruleStart,
      endTime: ruleEnd,
      isActive: true,
    }

    try {
      if (ruleId && originalResourceId && originalResourceId !== target.id) {
        const oldTarget = resourceMap.get(originalResourceId)
        if (oldTarget) {
          const prunedOld = readPricingRulesFromResource(oldTarget).filter((r) => r.id !== ruleId)
          await persistResourceRules(oldTarget, prunedOld)
        }
      }

      const targetWithoutCurrent = currentRules.filter((r) => r.id !== nextRule.id)
      await persistResourceRules(target, [...targetWithoutCurrent, nextRule])
      const previewUnits = target.is_zone
        ? (unitsByRoom.get(target.id) ?? [])
        : [target]
      const sampleBase = previewUnits[0]?.hourly_rate ?? target.hourly_rate
      if (Number.isFinite(sampleBase) && sampleBase > 0) {
        const effective =
          nextRule.type === "discount"
            ? Math.max(0, sampleBase - nextRule.rate)
            : nextRule.rate
        setNotice(`Saved. Players now see ${formatCompactPkr(effective)}/hr.`)
      } else {
        setNotice(`Saved. "${nextRule.name}" is now active.`)
      }
      setRuleModalOpen(false)
    } catch (err) {
      setModalError(
        normalizeError(err, { source: "supabase_db", operation: "save_pricing_rule" }),
      )
    }
  }

  async function toggleRuleActive(rule: PricingRuleRecord) {
    const target = resourceMap.get(rule.resourceId)
    if (!target) return
    setError(null)
    const nextRules = readPricingRulesFromResource(target).map((r) =>
      r.id === rule.id ? { ...r, isActive: !r.isActive } : r,
    )
    try {
      await persistResourceRules(target, nextRules)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "toggle_pricing_rule" }))
    }
  }

  async function confirmDeleteRule() {
    if (!deleteRuleTarget) return
    const target = resourceMap.get(deleteRuleTarget.resourceId)
    if (!target) return
    setError(null)
    const nextRules = readPricingRulesFromResource(target).filter(
      (r) => r.id !== deleteRuleTarget.id,
    )
    try {
      await persistResourceRules(target, nextRules)
      setNotice(`Removed "${deleteRuleTarget.name}".`)
      setDeleteRuleTarget(null)
    } catch (err) {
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
    setExtraScope("venue_wide")
    setExtraResourceIds([])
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
    setExtraScope("venue_wide")
    setExtraResourceIds([])
    setExtraActive(true)
    setExtraModalOpen(true)
  }

  function openEditExtra(extra: VenueExtraWithResources) {
    setError(null)
    setModalError(null)
    setExtraId(extra.id)
    setExtraName(extra.name)
    setExtraDesc(extra.description ?? "")
    setExtraPrice(String(extra.price))
    setExtraBilling(extra.billing_type === "per_hour" ? "per_hour" : "flat")
    setExtraScope(
      extra.scope === "selected_resources" ? "selected_resources" : "venue_wide",
    )
    setExtraResourceIds(extra.resource_ids ?? [])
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
    if (extraScope === "selected_resources" && extraResourceIds.length === 0) {
      setModalError(
        normalizeError("Select at least one room or unit for this extra, or choose All Rooms.", {
          source: "ui",
          operation: "validate_venue_extra",
          httpStatus: 400,
          log: false,
        }),
      )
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
          scope: extraScope,
          is_active: extraActive,
        },
        resourceIds: extraScope === "selected_resources" ? extraResourceIds : [],
      })
      setNotice(
        `Saved. "${extraName.trim()}" is now ${formatCompactPkr(priceNum)}${extraBilling === "per_hour" ? "/hr" : " flat"}.`,
      )
      setExtraModalOpen(false)
    } catch (err) {
      setModalError(normalizeError(err, { source: "supabase_db", operation: "save_venue_extra" }))
    }
  }

  async function confirmDeleteExtra() {
    if (!deleteExtraTarget) return
    setError(null)
    try {
      await deleteExtraMutation.mutateAsync(deleteExtraTarget.id)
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

      <Tabs defaultValue="rules">
        <TabsList>
          <TabsTrigger value="rules">Rate Rules &amp; Bundles ({allRules.length})</TabsTrigger>
          <TabsTrigger value="extras">Add-On Extras ({extras.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {canManage ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                  <Sparkles className="size-3 text-[#a21c78]" />
                  Quick start:
                </span>
                {STARTER_RULE_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={resources.length === 0}
                    onClick={() => openNewRuleWithPreset(preset)}
                    className="rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-[#a21c78] hover:text-[#a21c78] disabled:opacity-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            ) : (
              <div />
            )}
            {canManage ? (
              <Button
                size="sm"
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                disabled={resources.length === 0}
                onClick={openNewRule}
              >
                <Plus className="size-4" />
                Add Pricing Rule
              </Button>
            ) : null}
          </div>

          {allRules.length === 0 ? (
            <Card className="border-border bg-card text-foreground">
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                No custom pricing rules yet. Base hourly rates from your Venue Layout apply.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {allRules.map((rule) => {
                const discount = isDiscountRule(rule)
                const scopeLabel = formatPricingRuleTargetLabel(rule, resourceMap)
                const preview = getRulePricePreview(rule, resourceMap, unitsByRoom)
                return (
                  <Card key={rule.id} className="border-border bg-card text-foreground">
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <CardTitle className="truncate text-base">{rule.name}</CardTitle>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                            <Layers className="size-3 shrink-0 text-[#a21c78]" />
                            <span className="truncate">{scopeLabel}</span>
                          </p>
                        </div>
                        <span className="shrink-0 font-bold tabular-nums text-[#a21c78] dark:text-[#F0ABDC]">
                          {discount
                            ? `-${formatCompactPkr(rule.rate)} off`
                            : `${formatCompactPkr(rule.rate)}/hr`}
                        </span>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {preview ? (
                        <div className="inline-flex items-center rounded-md border border-[#a21c78]/20 bg-[#a21c78]/[0.06] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#a21c78] dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]">
                          {preview}
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          className={
                            discount
                              ? "bg-[#a21c78] text-white hover:bg-[#a21c78]"
                              : rule.type === "peak"
                                ? "bg-[#F97316] text-white hover:bg-[#F97316]"
                                : rule.type === "bundle"
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-foreground"
                          }
                        >
                          {discount
                            ? "Flat Discount"
                            : rule.type === "peak"
                              ? "Peak / Weekend"
                              : rule.type === "bundle"
                                ? "Bundle"
                                : "Base Rate"}
                        </Badge>
                        <Badge
                          className={
                            rule.isActive
                              ? "bg-[#10B981]/15 text-emerald-700 hover:bg-[#10B981]/15 dark:text-emerald-400"
                              : "bg-muted text-muted-foreground"
                          }
                        >
                          {rule.isActive ? "Active" : "Paused"}
                        </Badge>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {rule.days.join(", ")} · {rule.startTime}–{rule.endTime}
                        </span>
                      </div>

                      {canManage ? (
                        <div className="flex justify-end gap-1.5 border-t border-border/70 pt-2">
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            {canManage ? (
              <div className="flex flex-wrap items-center gap-1.5">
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
            ) : (
              <div />
            )}
            {canManage ? (
              <Button
                size="sm"
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                onClick={openNewExtra}
              >
                <PackagePlus className="size-4" />
                Add Extra
              </Button>
            ) : null}
          </div>

          {extras.length === 0 ? (
            <Card className="border-border bg-card text-foreground">
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                No add-on extras configured yet.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {extras.map((extra) => {
                const linkedNames =
                  extra.scope === "selected_resources"
                    ? extra.resource_ids
                        .map((id) => resourceMap.get(id)?.name)
                        .filter((name): name is string => Boolean(name))
                    : []
                const visibleNames = linkedNames.slice(0, 3)
                const overflowCount = Math.max(0, linkedNames.length - visibleNames.length)

                return (
                  <Card key={extra.id} className="border-border bg-card text-foreground">
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <CardTitle className="truncate text-base">{extra.name}</CardTitle>
                          {extra.description ? (
                            <p className="text-xs text-muted-foreground">{extra.description}</p>
                          ) : null}
                        </div>
                        <span className="shrink-0 font-bold tabular-nums text-[#a21c78] dark:text-[#F0ABDC]">
                          {formatCurrency(extra.price)}
                          <span className="text-xs font-normal text-muted-foreground">
                            {extra.billing_type === "per_hour" ? "/hr" : " flat"}
                          </span>
                        </span>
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
                        {extra.scope === "venue_wide" ? (
                          <Badge
                            variant="outline"
                            className="border-[#a21c78]/30 bg-[#a21c78]/[0.06] text-[10px] font-medium text-[#a21c78] dark:text-[#F0ABDC]"
                          >
                            All Rooms
                          </Badge>
                        ) : visibleNames.length > 0 ? (
                          <>
                            {visibleNames.map((name) => (
                              <Badge
                                key={name}
                                variant="outline"
                                className="border-border bg-background text-[10px] font-medium"
                              >
                                {name}
                              </Badge>
                            ))}
                            {overflowCount > 0 ? (
                              <Badge
                                variant="outline"
                                className="border-[#a21c78]/30 text-[10px] font-medium tabular-nums text-[#a21c78] dark:text-[#F0ABDC]"
                              >
                                +{overflowCount} more
                              </Badge>
                            ) : null}
                          </>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-muted-foreground">
                            No rooms linked
                          </Badge>
                        )}
                      </div>

                      {canManage ? (
                        <div className="flex justify-end gap-1.5 border-t border-border/70 pt-2">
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
                )
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Create / Edit Pricing Rule Modal */}
      <Dialog
        open={ruleModalOpen}
        onOpenChange={(open) => {
          setRuleModalOpen(open)
          if (!open) setModalError(null)
        }}
      >
        <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto border-border bg-card text-foreground sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{ruleId ? "Edit Pricing Rule" : "Create Pricing Rule"}</DialogTitle>
            <DialogDescription>
              Pick a room first, then apply the rule to the entire room or a specific unit.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveRule} className="space-y-4">
            {modalError ? (
              <ErrorAlert
                error={modalError}
                operation={modalError.operation}
                onDismiss={() => setModalError(null)}
              />
            ) : null}

            <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rule-room" className="text-xs font-semibold">
                  1. Room <span className="text-[#a21c78]">*</span>
                </Label>
                <CustomDropdown
                  id="rule-room"
                  value={selectedRoomId}
                  placeholder="Select a room"
                  options={roomOptions}
                  onChange={handleRoomChange}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rule-unit" className="text-xs font-semibold">
                  2. Unit / Scope
                </Label>
                <CustomDropdown
                  id="rule-unit"
                  value={selectedUnitValue}
                  placeholder={selectedRoomId ? "Select scope" : "Pick a room first"}
                  options={unitOptions}
                  disabled={!selectedRoomId}
                  onChange={setSelectedUnitValue}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rule-name">Rule Name</Label>
                <Input
                  id="rule-name"
                  required
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder={ruleType === "discount" ? "Weekday Rs 200 Off" : "Friday Night Peak"}
                  className="bg-background"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rule-type">Rule Type</Label>
                <CustomDropdown
                  id="rule-type"
                  value={ruleType}
                  placeholder="Select type"
                  options={[
                    { value: "discount", label: "Flat Discount (Rs off)", subtitle: "Deduct fixed PKR amount" },
                    { value: "peak", label: "Peak / Weekend", subtitle: "Override hourly rate" },
                    { value: "bundle", label: "Bundle", subtitle: "Special bundle rate" },
                    { value: "base", label: "Base Rate", subtitle: "Default hourly rate" },
                  ]}
                  onChange={(v) => setRuleType(v as PricingRuleType)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rule-rate">
                {ruleType === "discount" ? "Discount (Rs off)" : "Rate (PKR/hr)"}
              </Label>
              <Input
                id="rule-rate"
                type="number"
                min={1}
                required
                placeholder={ruleType === "discount" ? "200" : "1500"}
                value={ruleRate}
                onChange={(e) => setRuleRate(e.target.value)}
                className="bg-background tabular-nums"
              />
            </div>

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
                Save Rule
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Add-On Extra Modal with Multi-Room Attachment */}
      <Dialog
        open={extraModalOpen}
        onOpenChange={(open) => {
          setExtraModalOpen(open)
          if (!open) setModalError(null)
        }}
      >
        <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto border-border bg-card text-foreground sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{extraId ? "Edit Add-On Extra" : "Create Add-On Extra"}</DialogTitle>
            <DialogDescription>
              Attach this add-on to all rooms or pick specific rooms/units in {activeVenue.name}.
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
              <Label htmlFor="ex-desc">Description (optional)</Label>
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
                    <SelectItem value="flat">Flat per booking</SelectItem>
                    <SelectItem value="per_hour">Per hour</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Applies To (All Rooms vs Selected Rooms / Units) */}
            <div className="space-y-2.5">
              <Label>Applies To</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setExtraScope("venue_wide")}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                    extraScope === "venue_wide"
                      ? "border-[#a21c78] bg-[#a21c78]/10 font-semibold text-[#a21c78] dark:text-[#F0ABDC]"
                      : "border-border bg-background text-muted-foreground hover:border-[#a21c78]/40",
                  )}
                >
                  All Rooms
                  <span className="mt-0.5 block text-[10px] font-normal opacity-80">
                    {isMultiBranch ? "Available branch-wide" : "Available venue-wide"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setExtraScope("selected_resources")}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                    extraScope === "selected_resources"
                      ? "border-[#a21c78] bg-[#a21c78]/10 font-semibold text-[#a21c78] dark:text-[#F0ABDC]"
                      : "border-border bg-background text-muted-foreground hover:border-[#a21c78]/40",
                  )}
                >
                  Selected Rooms / Units
                  <span className="mt-0.5 block text-[10px] font-normal opacity-80">
                    Pick 1 or more targets
                  </span>
                </button>
              </div>

              {extraScope === "selected_resources" ? (
                <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-muted-foreground tabular-nums">
                      {extraResourceIds.length} selected
                    </span>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setExtraResourceIds(allExtraTargetIds)}
                        className="font-semibold text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={() => setExtraResourceIds([])}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  {extraResourceIds.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {extraResourceIds.map((id) => {
                        const r = resourceMap.get(id)
                        if (!r) return null
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => toggleExtraResource(id)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#a21c78]/30 bg-[#a21c78]/10 px-2 py-0.5 text-[10px] font-medium text-[#a21c78] hover:bg-[#a21c78]/20 dark:text-[#F0ABDC]"
                          >
                            <span>{r.name}</span>
                            <X className="size-2.5" />
                          </button>
                        )
                      })}
                    </div>
                  ) : null}

                  <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                    {rooms.length > 0 ? (
                      <div className="space-y-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Rooms
                        </p>
                        {rooms.map((room) => {
                          const checked = extraResourceIds.includes(room.id)
                          const unitCount = unitsByRoom.get(room.id)?.length ?? 0
                          return (
                            <label
                              key={room.id}
                              className={cn(
                                "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                                checked
                                  ? "border-[#a21c78]/50 bg-[#a21c78]/[0.06]"
                                  : "border-border bg-card hover:border-[#a21c78]/30",
                              )}
                            >
                              <span className="flex items-center gap-2">
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() => toggleExtraResource(room.id)}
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
                    ) : null}

                    {standaloneUnits.length > 0 ? (
                      <div className="space-y-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Standalone Units / Courts
                        </p>
                        {standaloneUnits.map((unit) => {
                          const checked = extraResourceIds.includes(unit.id)
                          return (
                            <label
                              key={unit.id}
                              className={cn(
                                "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                                checked
                                  ? "border-[#a21c78]/50 bg-[#a21c78]/[0.06]"
                                  : "border-border bg-card hover:border-[#a21c78]/30",
                              )}
                            >
                              <span className="flex items-center gap-2">
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() => toggleExtraResource(unit.id)}
                                  className="data-[state=checked]:border-[#a21c78] data-[state=checked]:bg-[#a21c78]"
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
                    ) : null}

                    {rooms.length === 0 && standaloneUnits.length === 0 ? (
                      <p className="py-3 text-center text-xs text-muted-foreground">
                        Create rooms or units in Venue Layout first.
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <Checkbox
                checked={extraActive}
                onCheckedChange={(checked) => setExtraActive(checked === true)}
                className="data-[state=checked]:border-[#a21c78] data-[state=checked]:bg-[#a21c78]"
              />
              <span>Active for customer checkout</span>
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
