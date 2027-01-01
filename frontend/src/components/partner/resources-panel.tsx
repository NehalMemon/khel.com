"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Copy,
  CopyPlus,
  Gamepad2,
  Layers,
  LoaderCircle,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  Trophy,
  Wrench,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { InfoHint } from "@/components/ui/info-hint"
import {
  ResourceInspectorDrawer,
  getRoomModeLabel,
  readResourceMeta,
  readRoomBookingMode,
  type RoomBookingMode,
} from "@/components/partner/resource-inspector-drawer"
import { DuplicateRoomModal } from "@/components/partner/duplicate-room-modal"
import {
  ResourceLayoutEditor,
  parseLayoutPosition,
  type LayoutPosition,
  type LayoutUpdateItem,
} from "@/components/partner/resource-layout-editor"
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
import { ErrorAlert } from "@/components/app/error-alert"
import { ExportMenu } from "@/components/app/export-menu"
import { Notice } from "@/components/app/notice"
import type { ExportColumn } from "@/lib/export-data"
import { BranchSelector } from "@/components/partner/branch-selector"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import {
  useCreateResourceMutation,
  useDeleteResourceMutation,
  useSaveVenueExtraMutation,
  useUpcomingVenueBookings,
  useUpdateResourceMutation,
  useVenueExtras,
} from "@/hooks/use-partner-data"
import type { Json, ResourceRow } from "@/lib/database.types"
import { AppError, normalizeError } from "@/lib/errors"
import {
  findExtensionOverlapBooking,
  findNextBookingForResource,
  formatEndsAtLabel,
  getRemainingMinutes,
  makeOccupancyKey,
  restoreOccupancySession,
  useOccupancyStore,
  type WalkInDuration,
} from "@/lib/partner-occupancy"
import {
  formatCompactPkr,
  getEffectiveUnitPrice,
  getExtrasForResource,
  getRoomWideDiscountBadge,
  readAllPricingRules,
  readExtraConfigs,
  readPricingRulesFromResource,
  readPricingTemplates,
  writeExtraConfigs,
  writePricingTemplates,
} from "@/lib/partner-pricing"
import {
  appendClonesToPricingTemplates,
  buildCleanClonedMetadata,
  buildClonedPricingRulesForResource,
  computeClonedExtraMounts,
  detectRoomNameWarnings,
  findDuplicateRoomSlot,
  type RoomCloneMapping,
} from "@/lib/partner-room-duplication"
import { readVenueSettings } from "@/lib/partner-settings"
import { formatCurrency } from "@/lib/utils"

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
  bookingMode: RoomBookingMode
  operationalStatus: "operational" | "maintenance"
  name: string
  category: string
  hourlyRate: string
  parentId: string
  capacity: string
  notes: string
}

type BulkAddState = {
  enabled: boolean
  prefix: string
  start: string
  end: string
  zeroPad: boolean
}

const MAX_BULK_UNITS = 100

function buildBulkUnitNames(bulk: BulkAddState): { names: string[]; error: string | null } {
  const prefix = bulk.prefix
  const start = Number.parseInt(bulk.start, 10)
  const end = Number.parseInt(bulk.end, 10)

  if (!prefix.trim()) {
    return { names: [], error: "Enter a prefix (for example, PC-)." }
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
    return { names: [], error: "End # must be a valid integer greater than or equal to Start #." }
  }
  const count = end - start + 1
  if (count > MAX_BULK_UNITS) {
    return {
      names: [],
      error: `You can create at most ${MAX_BULK_UNITS} units per batch (requested ${count}).`,
    }
  }
  const padWidth = bulk.zeroPad ? Math.max(2, String(end).length) : 0
  const names: string[] = []
  for (let i = start; i <= end; i++) {
    const num = padWidth > 0 ? String(i).padStart(padWidth, "0") : String(i)
    names.push(`${prefix}${num}`)
  }
  return { names, error: null }
}

export default function PartnerResourcesPage() {
  const {
    venues,
    activeVenue,
    isCombinedView,
    isLocalBranch,
    setSelectedBranchId,
    can,
  } = useVenuePermissions()
  const createMutation = useCreateResourceMutation()
  const updateMutation = useUpdateResourceMutation()
  const deleteMutation = useDeleteResourceMutation()
  const saveExtraMutation = useSaveVenueExtraMutation()
  const occupancy = useOccupancyStore()
  const extrasQuery = useVenueExtras(
    !isCombinedView && activeVenue && !isLocalBranch(activeVenue.id) ? activeVenue.id : null,
  )
  const upcomingBookingsQuery = useUpcomingVenueBookings(
    !isCombinedView && activeVenue && !isLocalBranch(activeVenue.id) ? activeVenue.id : null,
  )
  const upcomingBookings = useMemo(
    () => upcomingBookingsQuery.data ?? [],
    [upcomingBookingsQuery.data],
  )

  const canManage = can("manage_zones")
  const canToggleMaint = can("toggle_maintenance") || canManage

  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null)
  const [openUnitMenuId, setOpenUnitMenuId] = useState<string | null>(null)
  const hoverOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [selectedResourceId, setSelectedResourceId] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (hoverOpenTimerRef.current) clearTimeout(hoverOpenTimerRef.current)
      if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current)
    }
  }, [])

  function clearHoverTimers() {
    if (hoverOpenTimerRef.current) {
      clearTimeout(hoverOpenTimerRef.current)
      hoverOpenTimerRef.current = null
    }
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
  }

  function handleRoomMouseEnter(zoneId: string) {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
    if (hoveredRoomId === zoneId) return
    if (hoverOpenTimerRef.current) clearTimeout(hoverOpenTimerRef.current)
    hoverOpenTimerRef.current = setTimeout(() => {
      setHoveredRoomId(zoneId)
      hoverOpenTimerRef.current = null
    }, 120)
  }

  function handleRoomMouseLeave(zoneId: string, childIds: string[]) {
    if (hoverOpenTimerRef.current) {
      clearTimeout(hoverOpenTimerRef.current)
      hoverOpenTimerRef.current = null
    }
    if (openUnitMenuId && childIds.includes(openUnitMenuId)) return
    if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current)
    hoverCloseTimerRef.current = setTimeout(() => {
      setHoveredRoomId((prev) => (prev === zoneId ? null : prev))
      hoverCloseTimerRef.current = null
    }, 140)
  }
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<ResourceFormState>({
    id: null,
    isZone: false,
    bookingMode: "hybrid",
    operationalStatus: "operational",
    name: "",
    category: "Futsal",
    hourlyRate: "1500",
    parentId: "",
    capacity: "1",
    notes: "",
  })
  const [bulk, setBulk] = useState<BulkAddState>({
    enabled: false,
    prefix: "PC-",
    start: "1",
    end: "10",
    zeroPad: true,
  })
  const [templateBusy, setTemplateBusy] = useState<string | null>(null)
  const [bulkCreating, setBulkCreating] = useState(false)
  const [savingLayout, setSavingLayout] = useState(false)
  const [viewMode, setViewMode] = useState<"list" | "layout">("list")
  const [modalError, setModalError] = useState<AppError | null>(null)

  const [maintTarget, setMaintTarget] = useState<ResourceRow | null>(null)
  const [maintReason, setMaintReason] = useState("")
  const [deleteTarget, setDeleteTarget] = useState<ResourceRow | null>(null)
  const [duplicateTarget, setDuplicateTarget] = useState<ResourceRow | null>(null)
  const [duplicatingRoom, setDuplicatingRoom] = useState(false)
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false)
  const [saveConfirmApplyAll, setSaveConfirmApplyAll] = useState(false)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [warningNotice, setWarningNotice] = useState<string | null>(null)
  const { lastAutoRelease, clearLastAutoRelease } = occupancy

  useEffect(() => {
    if (!lastAutoRelease || lastAutoRelease.length === 0) return
    const timer = window.setTimeout(() => {
      if (lastAutoRelease.length === 1) {
        const entry = lastAutoRelease[0]
        const unitName = activeVenue?.resources?.find((r) => r.id === entry.unitId)?.name
        setNotice(
          unitName
            ? `${unitName} auto-released after 10m grace period.`
            : "1 expired walk-in session auto-released after 10m grace period.",
        )
      } else {
        setNotice(`${lastAutoRelease.length} expired walk-in sessions auto-released.`)
      }
      clearLastAutoRelease()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [lastAutoRelease, clearLastAutoRelease, activeVenue])
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [initialSnapshot, setInitialSnapshot] = useState("")

  const draftKey = useMemo(() => {
    if (!activeVenue) return null
    const mode = form.id ? `edit-${form.id}` : form.isZone ? "create-room" : "create-unit"
    return `khel:layout-draft:${activeVenue.id}:${mode}`
  }, [activeVenue, form.id, form.isZone])

  const currentSnapshot = useMemo(
    () => JSON.stringify({ form, bulk }),
    [form, bulk],
  )
  const isModalDirty = modalOpen && currentSnapshot !== initialSnapshot

  useEffect(() => {
    if (!modalOpen || !draftKey || form.id) return
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({ form, bulk }))
    } catch {
      // Ignore storage quota errors.
    }
  }, [modalOpen, draftKey, form, bulk])

  function clearDraft(key: string | null) {
    if (!key) return
    try {
      sessionStorage.removeItem(key)
    } catch {
      // Ignore storage errors.
    }
  }

  function requestCloseModal() {
    if (isBusy) return
    if (isModalDirty && !confirmDiscard) {
      setConfirmDiscard(true)
      return
    }
    setConfirmDiscard(false)
    if (!form.id) clearDraft(draftKey)
    setModalOpen(false)
  }

  const resources = useMemo(() => activeVenue?.resources ?? [], [activeVenue])
  const allPricingRules = useMemo(() => readAllPricingRules(resources), [resources])
  const branchExtras = useMemo(() => extrasQuery.data ?? [], [extrasQuery.data])

  const resourceById = useMemo(() => {
    const map = new Map<string, ResourceRow>()
    for (const r of resources) map.set(r.id, r)
    return map
  }, [resources])

  const selectedResource = selectedResourceId
    ? resourceById.get(selectedResourceId) ?? null
    : null

  const [renderedInspectorResource, setRenderedInspectorResource] = useState<ResourceRow | null>(null)
  if (selectedResource && selectedResource !== renderedInspectorResource) {
    setRenderedInspectorResource(selectedResource)
  }

  useEffect(() => {
    if (selectedResource || !renderedInspectorResource) return
    const timer = window.setTimeout(() => {
      setRenderedInspectorResource(null)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [selectedResource, renderedInspectorResource])

  useEffect(() => {
    if (!selectedResourceId) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      if (modalOpen || maintTarget !== null || deleteTarget !== null || duplicateTarget !== null) return
      setSelectedResourceId(null)
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (modalOpen || maintTarget !== null || deleteTarget !== null || duplicateTarget !== null) return
      const target = event.target
      if (!(target instanceof Element)) return
      if (
        target.closest(
          "[data-room-card], [data-resource-card], [data-inspector-drawer], [data-slot='dialog-content'], [data-slot='select-content'], [data-slot='popover-content'], [data-slot='dropdown-menu-content'], [data-radix-popper-content-wrapper], [role='dialog'], [role='listbox'], [role='menu'], header, nav, aside",
        )
      ) {
        return
      }
      setSelectedResourceId(null)
    }
    window.addEventListener("keydown", handleKeyDown)
    document.addEventListener("pointerdown", handlePointerDown)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      document.removeEventListener("pointerdown", handlePointerDown)
    }
  }, [selectedResourceId, modalOpen, maintTarget, deleteTarget, duplicateTarget])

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

  const bulkPreview = useMemo(() => buildBulkUnitNames(bulk), [bulk])
  const roomNameWarnings = useMemo(() => detectRoomNameWarnings(zones), [zones])

  const duplicateModalMeta = useMemo(() => {
    if (!duplicateTarget) {
      return { unitCount: 0, ruleCount: 0, extraCount: 0 }
    }
    const sourceUnits = childrenByZone.get(duplicateTarget.id) ?? []
    const sourceUnitIdSet = new Set(sourceUnits.map((u) => u.id))
    const ruleCount =
      readPricingRulesFromResource(duplicateTarget).length +
      sourceUnits.reduce((sum, u) => sum + readPricingRulesFromResource(u).length, 0)
    const extraConfigs = activeVenue ? readExtraConfigs(activeVenue.id) : {}
    const extraCount = branchExtras.filter((extra) => {
      if (extra.scope === "venue_wide") return false
      if (extra.resource_ids.includes(duplicateTarget.id)) return true
      if (extra.resource_ids.some((id) => sourceUnitIdSet.has(id))) return true
      const cfg = extraConfigs[extra.id]
      if (!cfg) return false
      return cfg.mounts.some(
        (m) =>
          m.roomId === duplicateTarget.id ||
          (m.unitIds ?? []).some((id) => sourceUnitIdSet.has(id)),
      )
    }).length
    return { unitCount: sourceUnits.length, ruleCount, extraCount }
  }, [duplicateTarget, childrenByZone, activeVenue, branchExtras])

  if (isCombinedView) {
    return (
      <div className="w-full max-w-none space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
              <Layers className="size-5 text-primary" />
              <span>Venue Layout</span>
            </h1>
            <p className="text-sm text-muted-foreground">
              Read-only layout summary across {venues.length} branches. Select a single branch to edit rooms or units.
            </p>
          </div>
          <BranchSelector />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {venues.map((branch) => {
            const list = branch.resources ?? []
            const roomCount = list.filter((r) => r.is_zone).length
            const units = list.filter((r) => !r.is_zone)
            const activeUnits = units.filter((u) => u.operational_status !== "maintenance").length
            const maintUnits = units.length - activeUnits
            return (
              <Card key={branch.id} className="border-border bg-card text-foreground">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base">{branch.name}</CardTitle>
                    <Badge
                      className={
                        branch.status === "published"
                          ? "bg-emerald-500/15 text-[10px] font-medium text-emerald-700 capitalize hover:bg-emerald-500/15 dark:text-emerald-400"
                          : "bg-amber-500/15 text-[10px] font-medium text-amber-700 capitalize hover:bg-amber-500/15 dark:text-amber-400"
                      }
                    >
                      {branch.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg border border-border bg-background p-2">
                      <p className="text-lg font-bold tabular-nums">{roomCount}</p>
                      <p className="text-[10px] text-muted-foreground">Rooms</p>
                    </div>
                    <div className="rounded-lg border border-border bg-background p-2">
                      <p className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {activeUnits}
                      </p>
                      <p className="text-[10px] text-muted-foreground">Active</p>
                    </div>
                    <div className="rounded-lg border border-border bg-background p-2">
                      <p className="text-lg font-bold tabular-nums text-amber-600 dark:text-amber-400">
                        {maintUnits}
                      </p>
                      <p className="text-[10px] text-muted-foreground">Offline</p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full border-border bg-card hover:border-[#a21c78] hover:text-[#a21c78]"
                    onClick={() => setSelectedBranchId(branch.id)}
                  >
                    Open Layout
                  </Button>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </div>
    )
  }

  if (!activeVenue) return null

  if (isLocalBranch(activeVenue.id)) {
    return (
      <div className="w-full max-w-none space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
              <Layers className="size-5 text-primary" />
              <span>Venue Layout</span>
            </h1>
            <p className="text-sm text-muted-foreground">
              Rooms, Units / Courts, and availability for <strong>{activeVenue.name}</strong>.
            </p>
          </div>
          <BranchSelector />
        </div>
        <Card className="border-border bg-card text-foreground">
          <CardContent className="space-y-2 py-12 text-center text-sm text-muted-foreground">
            <Layers className="mx-auto size-9 text-[#a21c78]" />
            <p className="font-semibold text-foreground">
              Branch stored locally pending backend sync
            </p>
            <p className="mx-auto max-w-md text-xs">
              <strong>{activeVenue.name}</strong> is saved in your browser while backend branch
              provisioning is wired. Select a synced branch above to create or edit live rooms and
              bookable units.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  function openCreate(
    isZone: boolean,
    parentId = "",
    preset?: Partial<ResourceFormState> & { bulk?: Partial<BulkAddState> },
  ) {
    setError(null)
    setModalError(null)
    setConfirmDiscard(false)

    let nextForm: ResourceFormState = {
      id: null,
      isZone,
      bookingMode: preset?.bookingMode ?? "hybrid",
      operationalStatus: "operational",
      name: preset?.name ?? "",
      category: preset?.category ?? (isZone ? "PC" : "Futsal"),
      hourlyRate: preset?.hourlyRate ?? (isZone ? "0" : "1500"),
      parentId: preset?.parentId ?? parentId,
      capacity: preset?.capacity ?? "1",
      notes: preset?.notes ?? "",
    }
    let nextBulk: BulkAddState = {
      enabled: preset?.bulk?.enabled ?? false,
      prefix: preset?.bulk?.prefix ?? "PC-",
      start: preset?.bulk?.start ?? "1",
      end: preset?.bulk?.end ?? "10",
      zeroPad: preset?.bulk?.zeroPad ?? true,
    }

    if (activeVenue && !preset) {
      const key = `khel:layout-draft:${activeVenue.id}:${isZone ? "create-room" : "create-unit"}`
      try {
        const raw = sessionStorage.getItem(key)
        if (raw) {
          const saved = JSON.parse(raw) as {
            form?: Partial<ResourceFormState>
            bulk?: Partial<BulkAddState>
          }
          if (saved.form) {
            nextForm = {
              ...nextForm,
              ...saved.form,
              id: null,
              isZone,
              parentId: parentId || saved.form.parentId || "",
            }
          }
          if (saved.bulk) {
            nextBulk = { ...nextBulk, ...saved.bulk }
          }
        }
      } catch {
        // Ignore malformed drafts.
      }
    }

    setInitialSnapshot(JSON.stringify({ form: nextForm, bulk: nextBulk }))
    setForm(nextForm)
    setBulk(nextBulk)
    setModalOpen(true)
  }

  function openEdit(resource: ResourceRow) {
    setError(null)
    setModalError(null)
    setConfirmDiscard(false)
    const meta = readResourceMeta(resource)
    const nextForm: ResourceFormState = {
      id: resource.id,
      isZone: resource.is_zone,
      bookingMode: readRoomBookingMode(resource),
      operationalStatus:
        resource.operational_status === "maintenance" ? "maintenance" : "operational",
      name: resource.name,
      category: resource.category ?? "Other",
      hourlyRate: String(resource.hourly_rate),
      parentId: resource.parent_id ?? "",
      capacity: meta.capacity ? String(meta.capacity) : "1",
      notes: meta.notes ?? "",
    }
    const nextBulk: BulkAddState = { ...bulk, enabled: false }
    setInitialSnapshot(JSON.stringify({ form: nextForm, bulk: nextBulk }))
    setForm(nextForm)
    setBulk(nextBulk)
    setModalOpen(true)
  }

  async function applyStarterTemplate(template: "gaming" | "padel" | "turf") {
    if (!activeVenue) return
    setError(null)
    setNotice(null)
    setTemplateBusy(template)
    try {
      if (template === "gaming") {
        const zone = await createMutation.mutateAsync({
          venue_id: activeVenue.id,
          is_zone: true,
          container_booking_mode: "hybrid",
          name: "Standard PC Area",
          category: "PC",
          hourly_rate: 0,
          parent_id: null,
          metadata: { capacity: 10 },
        })
        setNotice('Created "Standard PC Area". Configure your PCs below.')
        openCreate(false, zone.id, {
          category: "PC",
          hourlyRate: "500",
          capacity: "1",
          bulk: { enabled: true, prefix: "PC-", start: "1", end: "10", zeroPad: true },
        })
      } else if (template === "padel") {
        await createMutation.mutateAsync({
          venue_id: activeVenue.id,
          is_zone: false,
          name: "Court 1",
          category: "Padel",
          hourly_rate: 4000,
          parent_id: null,
          metadata: { capacity: 4 },
        })
        await createMutation.mutateAsync({
          venue_id: activeVenue.id,
          is_zone: false,
          name: "Court 2",
          category: "Padel",
          hourly_rate: 4000,
          parent_id: null,
          metadata: { capacity: 4 },
        })
        setNotice('Created standalone "Court 1" and "Court 2".')
      } else {
        await createMutation.mutateAsync({
          venue_id: activeVenue.id,
          is_zone: false,
          name: "Turf A",
          category: "Futsal",
          hourly_rate: 5000,
          parent_id: null,
          metadata: { capacity: 10 },
        })
        setNotice('Created standalone "Turf A".')
      }
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "apply_starter_template" }))
    } finally {
      setTemplateBusy(null)
    }
  }

  async function handleSaveResource(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!activeVenue) return
    setError(null)
    setModalError(null)
    setNotice(null)

    const rate = form.isZone ? 0 : Number(form.hourlyRate)
    const cap = Number(form.capacity)
    const isBulkCreate = !form.id && !form.isZone && bulk.enabled

    if (!form.isZone && (!Number.isFinite(rate) || rate <= 0)) {
      setModalError(
        normalizeError("Enter a valid positive hourly rate.", {
          source: "ui",
          operation: "validate_resource_form",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    const metadata: Json = {
      ...(Number.isFinite(cap) && cap > 0 ? { capacity: cap } : {}),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
    }

    if (isBulkCreate) {
      const { names, error: bulkErr } = buildBulkUnitNames(bulk)
      if (bulkErr || names.length === 0) {
        setModalError(
          normalizeError(bulkErr ?? "Enter valid bulk unit settings.", {
            source: "ui",
            operation: "validate_bulk_units",
            httpStatus: 400,
            log: false,
          }),
        )
        return
      }
      setBulkCreating(true)
      let createdCount = 0
      try {
        for (const name of names) {
          await createMutation.mutateAsync({
            venue_id: activeVenue.id,
            is_zone: false,
            name,
            category: form.category,
            hourly_rate: rate,
            parent_id: form.parentId || null,
            metadata,
          })
          createdCount += 1
        }
        setNotice(`Created ${createdCount} units (${names[0]} – ${names[names.length - 1]}).`)
        clearDraft(draftKey)
        setConfirmDiscard(false)
        setModalOpen(false)
      } catch (err) {
        const normalized = normalizeError(err, {
          source: "supabase_db",
          operation: "bulk_create_units",
        })
        setModalError(
          new AppError({
            code: normalized.code,
            source: normalized.source,
            operation: normalized.operation,
            httpStatus: normalized.httpStatus,
            providerCode: normalized.providerCode,
            requestId: normalized.requestId,
            userMessage: `Created ${createdCount} of ${names.length} units before stopping: ${normalized.userMessage}`,
            devMessage: normalized.devMessage,
            retryable: normalized.retryable,
            cause: normalized,
          }),
        )
      } finally {
        setBulkCreating(false)
      }
      return
    }

    if (!form.name.trim()) {
      setModalError(
        normalizeError("Resource name is required.", {
          source: "ui",
          operation: "validate_resource_form",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    if (form.id && !form.isZone && form.parentId) {
      const siblingCount = resources.filter(
        (r) => !r.is_zone && r.parent_id === form.parentId && r.id !== form.id,
      ).length
      if (siblingCount > 0) {
        setSaveConfirmApplyAll(false)
        setSaveConfirmOpen(true)
        return
      }
    }

    await executeSaveResource(false)
  }

  async function executeSaveResource(applyToAllSiblings: boolean) {
    if (!activeVenue) return
    setError(null)
    setModalError(null)
    setNotice(null)

    const rate = form.isZone ? 0 : Number(form.hourlyRate)
    const cap = Number(form.capacity)
    const metadata: Json = {
      ...(Number.isFinite(cap) && cap > 0 ? { capacity: cap } : { capacity: 1 }),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
    }

    try {
      const dbBookingMode =
        form.bookingMode === "bundle_only" ? "bundle_only" : "hybrid"
      const finalMetadata: Json = form.isZone
        ? { ...metadata, booking_mode: form.bookingMode }
        : metadata

      if (form.id) {
        await updateMutation.mutateAsync({
          resourceId: form.id,
          values: {
            name: form.name.trim(),
            category: form.category,
            hourly_rate: rate,
            parent_id: form.isZone ? null : form.parentId || null,
            operational_status: form.operationalStatus,
            ...(form.isZone ? { container_booking_mode: dbBookingMode } : {}),
            metadata: finalMetadata,
          },
        })

        if (!form.isZone && form.parentId && applyToAllSiblings) {
          const siblings = resources.filter(
            (r) => !r.is_zone && r.parent_id === form.parentId && r.id !== form.id,
          )
          for (const sibling of siblings) {
            const existingMeta =
              sibling.metadata &&
              typeof sibling.metadata === "object" &&
              !Array.isArray(sibling.metadata)
                ? { ...(sibling.metadata as Record<string, Json>) }
                : {}
            const mergedMeta: Json = { ...existingMeta }
            if (form.notes.trim()) {
              mergedMeta.notes = form.notes.trim()
            } else {
              delete mergedMeta.notes
            }
            await updateMutation.mutateAsync({
              resourceId: sibling.id,
              values: {
                category: form.category,
                hourly_rate: rate,
                operational_status: form.operationalStatus,
                metadata: mergedMeta,
              },
            })
          }
          const parentRoomName =
            zones.find((z) => z.id === form.parentId)?.name ?? "this Room"
          const totalCount = siblings.length + 1
          setNotice(
            `Updated all ${totalCount} ${totalCount === 1 ? "unit" : "units"} in "${parentRoomName}".`,
          )
        } else {
          setNotice(`Updated "${form.name.trim()}".`)
        }
      } else {
        await createMutation.mutateAsync({
          venue_id: activeVenue.id,
          is_zone: form.isZone,
          ...(form.isZone ? { container_booking_mode: dbBookingMode } : {}),
          name: form.name.trim(),
          category: form.category,
          hourly_rate: rate,
          parent_id: form.isZone ? null : form.parentId || null,
          metadata: finalMetadata,
        })
        setNotice(`Created "${form.name.trim()}".`)
      }
      clearDraft(draftKey)
      setConfirmDiscard(false)
      setSaveConfirmOpen(false)
      setModalOpen(false)
    } catch (err) {
      setSaveConfirmOpen(false)
      setModalError(normalizeError(err, { source: "supabase_db", operation: form.id ? "update_resource" : "create_resource" }))
    }
  }

  async function confirmToggleMaintenance() {
    if (!maintTarget || !activeVenue) return
    setError(null)
    setNotice(null)
    const nextStatus =
      maintTarget.operational_status === "maintenance" ? "operational" : "maintenance"
    const meta = readResourceMeta(maintTarget)
    const parentRoom =
      !maintTarget.is_zone && maintTarget.parent_id
        ? zones.find((z) => z.id === maintTarget.parent_id) ?? null
        : null
    const parentMode = parentRoom ? readRoomBookingMode(parentRoom) : null
    const policy = readVenueSettings(activeVenue.id).privateRoomOutOfServicePolicy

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

      let feedback =
        nextStatus === "maintenance"
          ? `"${maintTarget.name}" placed in Maintenance Mode.`
          : `"${maintTarget.name}" restored to Active.`

      if (parentRoom && nextStatus === "maintenance" && parentMode === "bundle_only") {
        const roomMeta =
          parentRoom.metadata &&
          typeof parentRoom.metadata === "object" &&
          !Array.isArray(parentRoom.metadata)
            ? { ...(parentRoom.metadata as Record<string, Json>) }
            : {}

        if (policy === "downgrade_to_hybrid") {
          await updateMutation.mutateAsync({
            resourceId: parentRoom.id,
            values: {
              container_booking_mode: "hybrid",
              metadata: {
                ...roomMeta,
                booking_mode: "hybrid",
                downgraded_from_buyout: true,
              },
            },
          })
          feedback = `"${maintTarget.name}" marked Out of Service. Policy applied: "${parentRoom.name}" switched from Private Buyout to Hybrid so remaining units stay bookable individually (will not auto-revert when restored).`
        } else {
          await updateMutation.mutateAsync({
            resourceId: parentRoom.id,
            values: {
              operational_status: "maintenance",
              metadata: {
                ...roomMeta,
                buyout_locked_by_maintenance: true,
              },
            },
          })
          feedback = `"${maintTarget.name}" marked Out of Service. Policy applied: "${parentRoom.name}" stays locked/unbookable in Private Buyout mode until all units are Active and you choose to restore it.`
        }
      } else if (parentRoom && nextStatus === "operational") {
        const otherMaintCount = resources.filter(
          (r) =>
            !r.is_zone &&
            r.parent_id === parentRoom.id &&
            r.id !== maintTarget.id &&
            r.operational_status === "maintenance",
        ).length
        const roomMeta =
          parentRoom.metadata &&
          typeof parentRoom.metadata === "object" &&
          !Array.isArray(parentRoom.metadata)
            ? (parentRoom.metadata as Record<string, Json>)
            : {}
        const wasDowngraded = roomMeta.downgraded_from_buyout === true
        const wasLocked =
          roomMeta.buyout_locked_by_maintenance === true ||
          parentRoom.operational_status === "maintenance"

        if (otherMaintCount === 0 && (wasDowngraded || wasLocked)) {
          feedback = `"${maintTarget.name}" restored to Active. All units in "${parentRoom.name}" are Active — it was not auto-reverted. Restore Private Buyout or Active status manually when ready.`
        }
      }

      setNotice(feedback)
      setMaintTarget(null)
      setMaintReason("")
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "toggle_resource_maintenance" }))
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return
    setError(null)
    setNotice(null)
    const deletedId = deleteTarget.id
    try {
      await deleteMutation.mutateAsync(deletedId)
      if (selectedResourceId === deletedId) {
        setSelectedResourceId(null)
      }
      setNotice(`Removed "${deleteTarget.name}".`)
      setDeleteTarget(null)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "delete_resource" }))
    }
  }

  const isBusy =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending ||
    saveExtraMutation.isPending ||
    bulkCreating ||
    savingLayout ||
    duplicatingRoom ||
    templateBusy !== null

  async function handleConfirmDuplicateRoom(options: {
    count: number
    attachRulesAndExtras: boolean
    names: string[]
  }) {
    if (!duplicateTarget || !activeVenue) return
    setError(null)
    setNotice(null)
    setDuplicatingRoom(true)

    const sourceRoom = duplicateTarget
    const sourceUnits = [...(childrenByZone.get(sourceRoom.id) ?? [])].sort((a, b) =>
      a.sort_order !== b.sort_order ? a.sort_order - b.sort_order : a.name.localeCompare(b.name),
    )
    const sourceBookingMode = readRoomBookingMode(sourceRoom)
    const dbBookingMode = sourceBookingMode === "bundle_only" ? "bundle_only" : "hybrid"
    const placedPositions: LayoutPosition[] = []
    for (const r of [...zones, ...standaloneUnits]) {
      const parsed = parseLayoutPosition(r.layout_position)
      if (parsed) placedPositions.push(parsed)
    }
    const baseSourcePos: LayoutPosition = parseLayoutPosition(sourceRoom.layout_position) ?? {
      x: 20,
      y: 20,
      w: 340,
      h: 240,
      rotation: 0,
    }

    const mappings: RoomCloneMapping[] = []
    const createdNames: string[] = []
    const templateIds = new Set(readPricingTemplates(activeVenue.id).map((t) => t.id))

    try {
      for (const nextName of options.names) {
        const slot = findDuplicateRoomSlot(baseSourcePos, placedPositions)
        placedPositions.push(slot)

        const roomMeta = buildCleanClonedMetadata(sourceRoom, sourceBookingMode, null)
        const createdRoom = await createMutation.mutateAsync({
          venue_id: activeVenue.id,
          is_zone: true,
          container_booking_mode: dbBookingMode,
          name: nextName,
          category: sourceRoom.category,
          hourly_rate: sourceRoom.hourly_rate,
          parent_id: null,
          operational_status: "operational",
          metadata: roomMeta,
          layout_position: slot as unknown as Json,
        })

        if (options.attachRulesAndExtras) {
          const clonedRoomRules = buildClonedPricingRulesForResource(
            sourceRoom,
            createdRoom.id,
            createdRoom.id,
            templateIds,
          )
          if (clonedRoomRules.length > 0) {
            await updateMutation.mutateAsync({
              resourceId: createdRoom.id,
              values: {
                metadata: buildCleanClonedMetadata(
                  sourceRoom,
                  sourceBookingMode,
                  clonedRoomRules,
                ),
              },
            })
          }
        }

        const unitIdMap = new Map<string, string>()
        for (const sourceUnit of sourceUnits) {
          const unitMeta = buildCleanClonedMetadata(sourceUnit, null, null)
          const createdUnit = await createMutation.mutateAsync({
            venue_id: activeVenue.id,
            is_zone: false,
            name: sourceUnit.name,
            category: sourceUnit.category,
            hourly_rate: sourceUnit.hourly_rate,
            parent_id: createdRoom.id,
            sort_order: sourceUnit.sort_order,
            operational_status: "operational",
            metadata: unitMeta,
          })
          unitIdMap.set(sourceUnit.id, createdUnit.id)

          if (options.attachRulesAndExtras) {
            const clonedUnitRules = buildClonedPricingRulesForResource(
              sourceUnit,
              createdUnit.id,
              createdRoom.id,
              templateIds,
            )
            if (clonedUnitRules.length > 0) {
              await updateMutation.mutateAsync({
                resourceId: createdUnit.id,
                values: {
                  metadata: buildCleanClonedMetadata(sourceUnit, null, clonedUnitRules),
                },
              })
            }
          }
        }

        mappings.push({
          sourceRoomId: sourceRoom.id,
          newRoomId: createdRoom.id,
          unitIdMap,
        })
        createdNames.push(nextName)
      }

      if (options.attachRulesAndExtras && mappings.length > 0) {
        const templates = readPricingTemplates(activeVenue.id)
        if (templates.length > 0) {
          const updatedTemplates = appendClonesToPricingTemplates(templates, mappings)
          if (updatedTemplates.changed) {
            writePricingTemplates(activeVenue.id, updatedTemplates.next)
          }
        }

        const extraConfigs = readExtraConfigs(activeVenue.id)
        let extraConfigsChanged = false
        const nextExtraConfigs = { ...extraConfigs }

        for (const extra of branchExtras) {
          if (extra.scope !== "selected_resources") continue
          const result = computeClonedExtraMounts(
            extraConfigs[extra.id],
            extra.resource_ids,
            mappings,
          )
          if (!result.changed) continue

          nextExtraConfigs[extra.id] = {
            totalStock: extraConfigs[extra.id]?.totalStock ?? null,
            maxPerBooking: extraConfigs[extra.id]?.maxPerBooking ?? 1,
            mounts: result.nextMounts,
          }
          extraConfigsChanged = true

          await saveExtraMutation.mutateAsync({
            id: extra.id,
            values: {
              name: extra.name,
              description: extra.description,
              price: extra.price,
              billing_type: extra.billing_type,
              scope: extra.scope,
              is_active: extra.is_active,
            },
            resourceIds: result.nextResourceIds,
          })
        }

        if (extraConfigsChanged) {
          writeExtraConfigs(activeVenue.id, nextExtraConfigs)
        }
      }

      if (mappings[0]) {
        setSelectedResourceId(mappings[0].newRoomId)
      }
      setDuplicateTarget(null)
      setNotice(
        createdNames.length === 1
          ? `Created "${createdNames[0]}".`
          : `Created ${createdNames.length} copies of ${sourceRoom.name}.`,
      )
    } catch (err) {
      setDuplicateTarget(null)
      setError(
        normalizeError(err, {
          source: "supabase_db",
          operation: "duplicate_room",
        }),
      )
    } finally {
      setDuplicatingRoom(false)
    }
  }

  async function handleSaveLayoutPositions(updates: LayoutUpdateItem[]) {
    setError(null)
    setNotice(null)
    setSavingLayout(true)
    try {
      for (const item of updates) {
        await updateMutation.mutateAsync({
          resourceId: item.id,
          values: {
            layout_position: {
              x: item.layout_position.x,
              y: item.layout_position.y,
              w: item.layout_position.w,
              h: item.layout_position.h,
              rotation: item.layout_position.rotation ?? 0,
            },
            ...(item.parent_id !== undefined ? { parent_id: item.parent_id } : {}),
          },
        })
      }
      setNotice(`Saved floor plan layout for ${updates.length} item(s).`)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "save_layout_positions" }))
      throw err
    } finally {
      setSavingLayout(false)
    }
  }

  async function handleChangeRoomMode(room: ResourceRow, nextMode: RoomBookingMode) {
    setError(null)
    setNotice(null)
    const dbBookingMode = nextMode === "bundle_only" ? "bundle_only" : "hybrid"
    const existingMeta =
      room.metadata && typeof room.metadata === "object" && !Array.isArray(room.metadata)
        ? { ...(room.metadata as Record<string, Json>) }
        : {}
    try {
      await updateMutation.mutateAsync({
        resourceId: room.id,
        values: {
          container_booking_mode: dbBookingMode,
          metadata: { ...existingMeta, booking_mode: nextMode },
        },
      })
      setNotice(`"${room.name}" set to ${getRoomModeLabel(nextMode)}.`)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "change_room_booking_mode" }))
    }
  }

  async function handleAssignParent(unitId: string, nextRoomId: string | null) {
    const unit = resourceById.get(unitId)
    if (!unit || unit.is_zone) return
    if ((unit.parent_id ?? null) === nextRoomId) return
    setError(null)
    setNotice(null)
    try {
      await updateMutation.mutateAsync({
        resourceId: unitId,
        values: { parent_id: nextRoomId },
      })
      const roomName = nextRoomId
        ? zones.find((z) => z.id === nextRoomId)?.name ?? "Room"
        : "Standalone"
      setNotice(`Moved "${unit.name}" to ${roomName}.`)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "assign_unit_room" }))
    }
  }

  function handleBackgroundClick(event: React.MouseEvent<HTMLDivElement>) {
    if (!selectedResourceId) return
    const target = event.target
    if (!(target instanceof Element)) return
    if (
      target.closest(
        "[data-room-card], [data-resource-card], [data-inspector-drawer], [data-slot='dialog-content'], [data-slot='select-content'], [data-slot='popover-content'], [data-slot='dropdown-menu-content'], [data-radix-popper-content-wrapper], [role='dialog'], [role='listbox'], [role='menu'], button, a, input, textarea, select, label",
      )
    ) {
      return
    }
    setSelectedResourceId(null)
  }

  return (
    <div onClick={handleBackgroundClick} className="w-full max-w-none space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <Layers className="size-5 text-primary" />
            <span>Venue Layout</span>
            <InfoHint
              title="Resource Setup"
              description="Organize your venue using Rooms for grouped setups or standalone Units / Courts."
              learnMoreHref="/partner/docs/resources#quick-start"
            />
          </h1>
          <p className="text-sm text-muted-foreground">
            Organize Rooms, Units / Courts, and availability for{" "}
            <strong>{activeVenue.name}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <BranchSelector />
          <ExportMenu
            filename={`${activeVenue.name}-rooms-and-units`}
            sheetName="Rooms & Units"
            rows={resources}
            columns={[
              { header: "Branch", value: () => activeVenue.name },
              { header: "Room / Unit Name", value: (r) => r.name },
              { header: "Type", value: (r) => (r.is_zone ? "Room" : "Unit") },
              {
                header: "Parent Room",
                value: (r) => (r.parent_id ? resourceById.get(r.parent_id)?.name ?? "" : ""),
              },
              {
                header: "Status",
                value: (r) =>
                  r.operational_status === "maintenance"
                    ? "Out of Service"
                    : r.is_active === false
                      ? "Inactive"
                      : "Active",
              },
              { header: "Base Rate (PKR/hr)", value: (r) => Number(r.hourly_rate ?? 0) },
              {
                header: "Pricing Rules Summary",
                value: (r) =>
                  allPricingRules
                    .filter(
                      (rule) =>
                        rule.isActive &&
                        (rule.resourceId === r.id ||
                          (rule.roomId === r.id && rule.targetScope === "entire_room") ||
                          (r.parent_id &&
                            rule.roomId === r.parent_id &&
                            rule.targetScope === "entire_room")),
                    )
                    .map((rule) => rule.name)
                    .join("; "),
              },
              {
                header: "Extras Summary",
                value: (r) =>
                  getExtrasForResource(
                    r,
                    r.parent_id ? (resourceById.get(r.parent_id) ?? null) : null,
                    branchExtras,
                  )
                    .map((ex) => ex.name)
                    .join("; "),
              },
            ] satisfies ExportColumn<ResourceRow>[]}
            onExported={(format, count) =>
              setNotice(`Exported ${count} room/unit row(s) as ${format.toUpperCase()}.`)
            }
            onError={(err) => setError(err)}
          />
          {canManage ? (
            <>
              <div className="inline-flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-border bg-card text-foreground"
                  onClick={() => openCreate(true)}
                >
                  <Plus className="size-4" />
                  New Room
                </Button>
                <InfoHint
                  title="Room"
                  description="Groups related PCs or pods (e.g., VIP Room or Main Floor) and enables optional whole-room exclusivity."
                  learnMoreHref="/partner/docs/resources#parent-zones"
                />
              </div>
              <div className="inline-flex items-center gap-1">
                <Button
                  size="sm"
                  className="bg-primary text-primary-foreground hover:bg-primary/90"
                  onClick={() => openCreate(false)}
                >
                  <Plus className="size-4" />
                  Add Unit
                </Button>
                <InfoHint
                  title="Unit / Court"
                  description="An individual court, turf, PC, or PS5 pod that customers can reserve directly."
                  learnMoreHref="/partner/docs/resources#bookable-units"
                />
              </div>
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
      {warningNotice ? (
        <Notice
          tone="warning"
          title="Booking overlap"
          autoDismissMs={6000}
          onDismiss={() => setWarningNotice(null)}
        >
          {warningNotice}
        </Notice>
      ) : null}
      {notice ? <Notice tone="success" title="Updated" autoDismissMs={5000} onDismiss={() => setNotice(null)}>{notice}</Notice> : null}

      {resources.length > 0 ? (
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-border bg-card p-1">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={
                viewMode === "list"
                  ? "rounded-md bg-foreground px-3 py-1.5 text-xs font-semibold text-background"
                  : "rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
              }
            >
              List / Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode("layout")}
              className={
                viewMode === "layout"
                  ? "rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                  : "rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
              }
            >
              Visual Layout
            </button>
          </div>
          {!selectedResource ? (
            <p className="hidden text-xs text-muted-foreground sm:block">
              Click any room or unit to open the inspector.
            </p>
          ) : null}
        </div>
      ) : null}

      {resources.length === 0 ? (
        <Card className="border-border bg-card text-foreground">
          <CardContent className="py-10">
            <div className="text-center">
              <Layers className="mx-auto size-10 text-muted-foreground/80" />
              <h2 className="mt-3 text-lg font-semibold">No resources yet</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Start with a 1-click template below or create a custom resource.{" "}
                <Link
                  href="/partner/docs/resources#quick-start"
                  className="font-medium text-primary hover:underline"
                >
                  Read the quick start guide &rarr;
                </Link>
              </p>
              {canManage ? (
                <Button
                  className="mt-5 bg-primary text-primary-foreground hover:bg-primary/90"
                  disabled={isBusy}
                  onClick={() => openCreate(false)}
                >
                  <Plus className="size-4" />
                  Add First Resource
                </Button>
              ) : null}
            </div>

            {canManage ? (
              <div className="mt-8 grid gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void applyStarterTemplate("gaming")}
                  className="rounded-xl border border-border bg-background p-4 text-left transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-60"
                >
                  <div className="flex items-center justify-between">
                    <Gamepad2 className="size-5 text-primary" />
                    {templateBusy === "gaming" ? (
                      <LoaderCircle className="size-4 animate-spin text-primary" />
                    ) : (
                      <Badge className="bg-primary/10 text-primary hover:bg-primary/10">
                        Template
                      </Badge>
                    )}
                  </div>
                  <p className="mt-2.5 text-sm font-semibold text-foreground">Gaming Zone</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Creates &ldquo;Standard PC Area&rdquo; and opens Bulk Add pre-filled with PC-01
                    &ndash; PC-10.
                  </p>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void applyStarterTemplate("padel")}
                  className="rounded-xl border border-border bg-background p-4 text-left transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-60"
                >
                  <div className="flex items-center justify-between">
                    <Trophy className="size-5 text-[#10B981]" />
                    {templateBusy === "padel" ? (
                      <LoaderCircle className="size-4 animate-spin text-primary" />
                    ) : (
                      <Badge className="bg-[#10B981]/15 text-emerald-700 dark:text-emerald-400 hover:bg-[#10B981]/15">
                        Template
                      </Badge>
                    )}
                  </div>
                  <p className="mt-2.5 text-sm font-semibold text-foreground">Padel / Badminton</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Creates standalone &ldquo;Court 1&rdquo; and &ldquo;Court 2&rdquo; with no
                    standalone.
                  </p>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void applyStarterTemplate("turf")}
                  className="rounded-xl border border-border bg-background p-4 text-left transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-60"
                >
                  <div className="flex items-center justify-between">
                    <Layers className="size-5 text-[#F97316]" />
                    {templateBusy === "turf" ? (
                      <LoaderCircle className="size-4 animate-spin text-primary" />
                    ) : (
                      <Badge className="bg-[#F97316]/15 text-orange-700 dark:text-orange-400 hover:bg-[#F97316]/15">
                        Template
                      </Badge>
                    )}
                  </div>
                  <p className="mt-2.5 text-sm font-semibold text-foreground">Indoor Turf</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Creates standalone &ldquo;Turf A&rdquo; ready for pricing and hourly slots.
                  </p>
                </button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="w-full max-w-none">
          <div className="min-w-0 w-full">
            {viewMode === "layout" ? (
              <ResourceLayoutEditor
                resources={resources}
                pricingRules={allPricingRules}
                roomNameWarnings={roomNameWarnings}
                branchId={activeVenue.id}
                occupancySessions={occupancy.sessions}
                nowMs={occupancy.nowMs}
                readOnly={!canManage}
                isSaving={savingLayout}
                selectedId={selectedResourceId}
                onSelectedIdChange={setSelectedResourceId}
                onSavePositions={handleSaveLayoutPositions}
                onDuplicateRoom={canManage ? setDuplicateTarget : undefined}
                onDeleteResource={canManage ? setDeleteTarget : undefined}
                onCreateRoom={canManage ? () => openCreate(true) : undefined}
                onCreateUnit={
                  canManage
                    ? (parentId, openBulk) =>
                        openCreate(false, parentId ?? "", {
                          bulk: openBulk ? { enabled: true } : { enabled: false },
                        })
                    : undefined
                }
              />
            ) : (
              <div className="space-y-6">
                {zones.length > 0 ? (
                  <div className="grid grid-cols-1 gap-4 overflow-visible md:grid-cols-2 xl:grid-cols-3">
                    {zones.map((zone) => {
                      const children = childrenByZone.get(zone.id) ?? []
                      const childIds = children.map((c) => c.id)
                      const isPinnedExpanded = expanded[zone.id] ?? false
                      const hasOpenUnitMenu =
                        openUnitMenuId !== null && childIds.includes(openUnitMenuId)
                      const isPanelOpen =
                        isPinnedExpanded || hoveredRoomId === zone.id || hasOpenUnitMenu
                      const zoneMaint = zone.operational_status === "maintenance"
                      const roomMode = readRoomBookingMode(zone)
                      const roomDiscountBadge = getRoomWideDiscountBadge(zone, allPricingRules)
                      const nameWarning = roomNameWarnings.get(zone.id) ?? null
                      const isSelected = selectedResourceId === zone.id

                      return (
                        <div
                          key={zone.id}
                          data-room-card="true"
                          onClick={() => setSelectedResourceId(zone.id)}
                          onMouseEnter={() => handleRoomMouseEnter(zone.id)}
                          onMouseLeave={() => handleRoomMouseLeave(zone.id, childIds)}
                          className={`relative cursor-pointer ${isPanelOpen ? "z-30" : "z-10"}`}
                        >
                          <Card
                            data-resource-card="true"
                            className={`flex h-full cursor-pointer flex-col overflow-visible transition-colors ${
                              isPanelOpen
                                ? "rounded-b-none border-primary bg-card text-foreground shadow-md"
                                : isSelected
                                  ? "border-primary bg-primary/[0.03] text-foreground ring-2 ring-primary/25"
                                  : zoneMaint
                                    ? "border-[#F97316]/50 bg-amber-500/10 text-foreground"
                                    : "border-border bg-card text-foreground hover:border-primary/45 hover:shadow-sm"
                            }`}
                          >
                            <CardHeader className="space-y-2.5 pb-4">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                                  <button
                                    type="button"
                                    aria-label={
                                      isPinnedExpanded
                                        ? `Collapse ${zone.name}`
                                        : `Expand ${zone.name}`
                                    }
                                    aria-expanded={isPanelOpen}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      clearHoverTimers()
                                      const nextPinned = !isPinnedExpanded
                                      setExpanded((p) => ({ ...p, [zone.id]: nextPinned }))
                                      if (!nextPinned) {
                                        setHoveredRoomId((prev) =>
                                          prev === zone.id ? null : prev,
                                        )
                                      }
                                    }}
                                    className="shrink-0 rounded p-0.5 text-muted-foreground/80 transition-colors hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35"
                                  >
                                    {isPanelOpen ? (
                                      <ChevronDown className="size-4 text-primary" />
                                    ) : (
                                      <ChevronRight className="size-4" />
                                    )}
                                  </button>
                                  <CardTitle
                                    title={nameWarning ? nameWarning.detailLabel : zone.name}
                                    className={`truncate text-base ${
                                      nameWarning?.severity === "duplicate"
                                        ? "text-destructive"
                                        : nameWarning?.severity === "similar"
                                          ? "text-amber-700 dark:text-amber-400"
                                          : ""
                                    }`}
                                  >
                                    {zone.name}
                                  </CardTitle>
                                  {nameWarning ? (
                                    <span
                                      title={nameWarning.detailLabel}
                                      className={`inline-flex shrink-0 ${
                                        nameWarning.severity === "duplicate"
                                          ? "text-destructive"
                                          : "text-amber-600 dark:text-amber-400"
                                      }`}
                                    >
                                      <AlertTriangle className="size-3.5" />
                                    </span>
                                  ) : null}
                                </div>

                                <div className="flex shrink-0 items-center gap-1">
                                  {canManage ? (
                                    <button
                                      type="button"
                                      aria-label={`Duplicate ${zone.name}`}
                                      title="Duplicate room"
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        setDuplicateTarget(zone)
                                      }}
                                      className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[#a21c78]/10 hover:text-[#a21c78]"
                                    >
                                      <Copy className="size-3.5" />
                                    </button>
                                  ) : null}
                                  <Badge
                                    className={
                                      zoneMaint
                                        ? "bg-[#F97316] text-[10px] text-white"
                                        : "bg-[#10B981]/15 text-[10px] text-emerald-700 dark:text-emerald-400"
                                    }
                                  >
                                    {zoneMaint ? "Out of Service" : "Active"}
                                  </Badge>
                                  <span onClick={(e) => e.stopPropagation()} className="inline-flex">
                                    <InfoHint
                                      title="Status"
                                      description="Switch between Active and Out of Service without deleting booking history."
                                      learnMoreHref="/partner/docs/resources#maintenance-status"
                                    />
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                <Badge variant="outline" className="border-border text-[10px]">
                                  {zone.category ?? "Room"}
                                </Badge>
                                <Badge
                                  className={
                                    roomMode === "bundle_only"
                                      ? "bg-primary/10 text-[10px] text-primary hover:bg-primary/10"
                                      : roomMode === "open_lobby"
                                        ? "bg-muted text-[10px] text-foreground/80 hover:bg-muted"
                                        : "bg-sky-500/10 text-[10px] text-sky-600 dark:text-sky-400 hover:bg-sky-500/10"
                                  }
                                >
                                  {getRoomModeLabel(roomMode)}
                                </Badge>
                                <span className="font-medium tabular-nums text-foreground">
                                  {children.length} {children.length === 1 ? "unit" : "units"}
                                </span>
                                {(() => {
                                  const operationalUnits = children.filter(
                                    (u) => !zoneMaint && u.operational_status !== "maintenance",
                                  )
                                  const occupiedUnits = operationalUnits.filter((u) => {
                                    const session =
                                      occupancy.sessions[makeOccupancyKey(activeVenue.id, u.id)]
                                    if (!session || session.status !== "occupied") return false
                                    return !getRemainingMinutes(session, occupancy.nowMs).isExpired
                                  }).length
                                  return (
                                    <Badge
                                      className={
                                        occupiedUnits > 0
                                          ? "bg-[#a21c78]/15 text-[10px] font-semibold tabular-nums text-[#a21c78] hover:bg-[#a21c78]/15 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]"
                                          : "bg-muted text-[10px] font-medium tabular-nums text-muted-foreground hover:bg-muted"
                                      }
                                    >
                                      {occupiedUnits}/{operationalUnits.length} occupied
                                    </Badge>
                                  )
                                })()}
                                {roomDiscountBadge ? (
                                  <Badge
                                    title={roomDiscountBadge.title}
                                    className="bg-[#a21c78] text-[10px] font-semibold tabular-nums text-white hover:bg-[#a21c78]"
                                  >
                                    {roomDiscountBadge.label}
                                  </Badge>
                                ) : null}
                              </div>
                            </CardHeader>
                          </Card>

                          {isPanelOpen ? (
                            <div
                              data-room-card="true"
                              data-resource-card="true"
                              onMouseEnter={() => {
                                if (hoverCloseTimerRef.current) {
                                  clearTimeout(hoverCloseTimerRef.current)
                                  hoverCloseTimerRef.current = null
                                }
                              }}
                              className="absolute left-0 right-0 top-full z-30 max-h-80 cursor-pointer overflow-y-auto rounded-b-xl border border-t-0 border-primary bg-card p-3 shadow-xl"
                            >
                              {children.length === 0 ? (
                                <p className="rounded-lg border border-dashed border-border bg-background py-3 text-center text-xs text-muted-foreground">
                                  No units in this Room yet.
                                </p>
                              ) : (
                                <div className="grid grid-cols-2 gap-2">
                                  {children.map((unit) => {
                                    const unitMaint =
                                      unit.operational_status === "maintenance" || zoneMaint
                                    const unitSelected = selectedResourceId === unit.id
                                    const menuOpen = openUnitMenuId === unit.id
                                    const unitPrice = getEffectiveUnitPrice(unit, zone, allPricingRules)
                                    const isPriceAdjusted =
                                      unitPrice.effectiveRate !== unitPrice.baseRate
                                    const unitSession =
                                      occupancy.sessions[makeOccupancyKey(activeVenue.id, unit.id)] ??
                                      null
                                    const isOccupied = Boolean(
                                      unitSession &&
                                        unitSession.status === "occupied" &&
                                        !unitMaint,
                                    )
                                    const remaining = isOccupied
                                      ? getRemainingMinutes(unitSession, occupancy.nowMs)
                                      : null
                                    return (
                                      <div
                                        key={unit.id}
                                        data-resource-card="true"
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          setSelectedResourceId(unit.id)
                                        }}
                                        className={`flex cursor-pointer flex-col justify-between gap-2 rounded-lg border p-2.5 text-xs transition-colors ${
                                          unitSelected
                                            ? "border-primary bg-primary-soft/60 ring-2 ring-primary/30"
                                            : unitMaint
                                              ? "border-[#F97316]/50 bg-amber-500/10"
                                              : remaining?.isOverdue
                                                ? "border-destructive/60 bg-destructive/10"
                                                : isOccupied
                                                  ? "border-[#a21c78]/50 bg-[#a21c78]/[0.05]"
                                                  : "border-border bg-background hover:border-primary/45"
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-1.5">
                                          <div className="flex min-w-0 items-center gap-1.5">
                                            <span
                                              title={
                                                zoneMaint &&
                                                unit.operational_status !== "maintenance"
                                                  ? "Out of Service (Room)"
                                                  : unit.operational_status === "maintenance"
                                                    ? "Out of Service"
                                                    : remaining
                                                      ? `Occupied · ${remaining.badgeLabel}`
                                                      : "Available"
                                              }
                                              className={`size-2 shrink-0 rounded-full ${
                                                unitMaint
                                                  ? "bg-[#F97316]"
                                                  : remaining?.isOverdue
                                                    ? "bg-destructive"
                                                    : isOccupied
                                                      ? "bg-[#a21c78]"
                                                      : "bg-[#10B981]"
                                              }`}
                                            />
                                            <span className="truncate font-semibold text-foreground">
                                              {unit.name}
                                            </span>
                                          </div>

                                          {canManage || canToggleMaint ? (
                                            <DropdownMenu
                                              modal={false}
                                              open={menuOpen}
                                              onOpenChange={(open) => {
                                                setOpenUnitMenuId((prev) => {
                                                  if (open) {
                                                    if (hoverCloseTimerRef.current) {
                                                      clearTimeout(hoverCloseTimerRef.current)
                                                      hoverCloseTimerRef.current = null
                                                    }
                                                    setHoveredRoomId(zone.id)
                                                    return unit.id
                                                  }
                                                  return prev === unit.id ? null : prev
                                                })
                                              }}
                                            >
                                              <DropdownMenuTrigger asChild>
                                                <button
                                                  type="button"
                                                  aria-label={`Actions for ${unit.name}`}
                                                  onClick={(e) => e.stopPropagation()}
                                                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35"
                                                >
                                                  <MoreVertical className="size-3.5" />
                                                </button>
                                              </DropdownMenuTrigger>
                                              <DropdownMenuContent
                                                align="end"
                                                className="z-50 w-44 rounded-xl border border-border bg-card p-1 text-foreground shadow-lg"
                                                onClick={(e) => e.stopPropagation()}
                                              >
                                                {canManage ? (
                                                  <DropdownMenuItem
                                                    onSelect={() => {
                                                      setOpenUnitMenuId(null)
                                                      openEdit(unit)
                                                    }}
                                                    className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium focus:bg-primary-soft focus:text-primary"
                                                  >
                                                    <Pencil className="size-3.5" />
                                                    Edit Unit
                                                  </DropdownMenuItem>
                                                ) : null}
                                                {canToggleMaint ? (
                                                  <DropdownMenuItem
                                                    onSelect={() => {
                                                      setOpenUnitMenuId(null)
                                                      setMaintReason("")
                                                      setMaintTarget(unit)
                                                    }}
                                                    className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium focus:bg-primary-soft focus:text-primary"
                                                  >
                                                    <Wrench className="size-3.5" />
                                                    {unit.operational_status === "maintenance"
                                                      ? "Set Active"
                                                      : "Mark Out of Service"}
                                                  </DropdownMenuItem>
                                                ) : null}
                                                {canManage ? (
                                                  <>
                                                    <DropdownMenuSeparator className="my-1 bg-muted" />
                                                    <DropdownMenuItem
                                                      variant="destructive"
                                                      onSelect={() => {
                                                        setOpenUnitMenuId(null)
                                                        setDeleteTarget(unit)
                                                      }}
                                                      className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-medium"
                                                    >
                                                      <Trash2 className="size-3.5" />
                                                      Delete Unit
                                                    </DropdownMenuItem>
                                                  </>
                                                ) : null}
                                              </DropdownMenuContent>
                                            </DropdownMenu>
                                          ) : null}
                                        </div>

                                        <div className="flex flex-wrap items-center justify-between gap-1">
                                          <div className="flex flex-wrap items-baseline gap-1">
                                            {isPriceAdjusted ? (
                                              <>
                                                <span className="whitespace-nowrap text-[11px] font-bold tabular-nums text-[#a21c78] dark:text-[#F0ABDC]">
                                                  {formatCompactPkr(unitPrice.effectiveRate)}
                                                </span>
                                                <span className="whitespace-nowrap text-[10px] font-normal tabular-nums text-muted-foreground line-through">
                                                  {formatCompactPkr(unitPrice.baseRate)}
                                                </span>
                                                <span className="text-[9px] text-muted-foreground">/hr</span>
                                              </>
                                            ) : (
                                              <span className="whitespace-nowrap text-[11px] font-semibold tabular-nums text-primary">
                                                {formatCurrency(unit.hourly_rate)}/hr
                                              </span>
                                            )}
                                          </div>
                                          {remaining ? (
                                            <span
                                              className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none tabular-nums text-white ${
                                                remaining.isOverdue ? "bg-destructive" : "bg-[#a21c78]"
                                              }`}
                                            >
                                              {remaining.badgeLabel}
                                            </span>
                                          ) : null}
                                        </div>
                                      </div>
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                ) : null}

                {standaloneUnits.length > 0 ? (
                  <Card className="border-border bg-card text-foreground">
                    <CardHeader className="border-b border-border/70 pb-3">
                      <CardTitle className="text-base">Standalone Units / Courts</CardTitle>
                    </CardHeader>
                    <CardContent className="pt-3">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                        {standaloneUnits.map((unit) => {
                          const unitMaint = unit.operational_status === "maintenance"
                          const unitSelected = selectedResourceId === unit.id
                          const unitPrice = getEffectiveUnitPrice(unit, null, allPricingRules)
                          const isPriceAdjusted = unitPrice.effectiveRate !== unitPrice.baseRate
                          const unitSession =
                            occupancy.sessions[makeOccupancyKey(activeVenue.id, unit.id)] ?? null
                          const isOccupied = Boolean(
                            unitSession && unitSession.status === "occupied" && !unitMaint,
                          )
                          const remaining = isOccupied
                            ? getRemainingMinutes(unitSession, occupancy.nowMs)
                            : null
                          return (
                            <div
                              key={unit.id}
                              data-resource-card="true"
                              onClick={(e) => {
                                e.stopPropagation()
                                setSelectedResourceId(unit.id)
                              }}
                              className={`group/unit flex cursor-pointer flex-col justify-between gap-2 rounded-xl border p-3 text-xs transition-colors ${
                                unitSelected
                                  ? "border-primary bg-card ring-2 ring-primary/35"
                                  : unitMaint
                                    ? "border-[#F97316]/50 bg-amber-500/10"
                                    : remaining?.isOverdue
                                      ? "border-destructive/60 bg-destructive/10"
                                      : isOccupied
                                        ? "border-[#a21c78]/50 bg-[#a21c78]/[0.05]"
                                        : "border-border bg-background hover:border-primary/40"
                              }`}
                            >
                              <div className="space-y-1">
                                <div className="flex items-start justify-between gap-1">
                                  <span className="truncate font-semibold text-foreground">
                                    {unit.name}
                                  </span>
                                  <span
                                    title={
                                      unitMaint
                                        ? "Out of Service"
                                        : remaining
                                          ? `Occupied · ${remaining.badgeLabel}`
                                          : "Available"
                                    }
                                    className={`mt-1 size-2 shrink-0 rounded-full ${
                                      unitMaint
                                        ? "bg-[#F97316]"
                                        : remaining?.isOverdue
                                          ? "bg-destructive"
                                          : isOccupied
                                            ? "bg-[#a21c78]"
                                            : "bg-[#10B981]"
                                    }`}
                                  />
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                                  <Badge variant="outline" className="border-border text-[10px]">
                                    {unit.category ?? "Unit"}
                                  </Badge>
                                  {remaining ? (
                                    <span
                                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none tabular-nums text-white ${
                                        remaining.isOverdue ? "bg-destructive" : "bg-[#a21c78]"
                                      }`}
                                    >
                                      {remaining.badgeLabel}
                                    </span>
                                  ) : null}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-1 border-t border-border pt-2">
                                {isPriceAdjusted ? (
                                  <span className="flex flex-wrap items-baseline gap-1 tabular-nums">
                                    <span className="font-bold text-[#a21c78] dark:text-[#F0ABDC]">
                                      {formatCompactPkr(unitPrice.effectiveRate)}
                                    </span>
                                    <span className="text-[10px] font-normal text-muted-foreground line-through">
                                      {formatCompactPkr(unitPrice.baseRate)}
                                    </span>
                                    <span className="text-[9px] text-muted-foreground">/hr</span>
                                  </span>
                                ) : (
                                  <span className="font-semibold tabular-nums text-primary">
                                    {formatCurrency(unit.hourly_rate)}/hr
                                  </span>
                                )}
                                <div className="flex items-center gap-0.5">
                                  {canToggleMaint ? (
                                    <button
                                      type="button"
                                      aria-label={`Toggle status for ${unit.name}`}
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        setMaintReason("")
                                        setMaintTarget(unit)
                                      }}
                                      className="rounded p-1 text-muted-foreground hover:bg-card hover:text-[#F97316]"
                                    >
                                      <Wrench className="size-3" />
                                    </button>
                                  ) : null}
                                  {canManage ? (
                                    <>
                                      <button
                                        type="button"
                                        aria-label={`Edit ${unit.name}`}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          openEdit(unit)
                                        }}
                                        className="rounded p-1 text-muted-foreground hover:bg-card hover:text-foreground"
                                      >
                                        <Pencil className="size-3" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Delete ${unit.name}`}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          setDeleteTarget(unit)
                                        }}
                                        className="rounded p-1 text-muted-foreground/80 hover:bg-destructive/10 hover:text-destructive"
                                      >
                                        <Trash2 className="size-3" />
                                      </button>
                                    </>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </CardContent>
                  </Card>
                ) : null}
              </div>
            )}
          </div>

          <ResourceInspectorDrawer
            open={Boolean(selectedResource)}
            selectedResource={selectedResource ?? renderedInspectorResource}
            resources={resources}
            rooms={zones}
            childrenByRoom={childrenByZone}
            effectiveParentId={(selectedResource ?? renderedInspectorResource)?.parent_id ?? null}
            pricingRules={allPricingRules}
            roomNameWarning={
              (selectedResource ?? renderedInspectorResource)?.is_zone
                ? (roomNameWarnings.get((selectedResource ?? renderedInspectorResource)!.id) ?? null)
                : null
            }
            extras={branchExtras}
            occupancySession={
              (selectedResource ?? renderedInspectorResource) &&
              !(selectedResource ?? renderedInspectorResource)!.is_zone
                ? (occupancy.sessions[
                    makeOccupancyKey(
                      activeVenue.id,
                      (selectedResource ?? renderedInspectorResource)!.id,
                    )
                  ] ?? null)
                : null
            }
            nextBooking={(() => {
              const target = selectedResource ?? renderedInspectorResource
              if (!target || target.is_zone) return null
              const session =
                occupancy.sessions[makeOccupancyKey(activeVenue.id, target.id)] ?? null
              return findNextBookingForResource(
                upcomingBookings,
                activeVenue.id,
                target.id,
                target.parent_id ?? null,
                session,
                occupancy.nowMs,
              )
            })()}
            nowMs={occupancy.nowMs}
            onStartWalkIn={(unit: ResourceRow, duration: WalkInDuration, label?: string) => {
              setError(null)
              setWarningNotice(null)
              try {
                const session = occupancy.startWalkIn(activeVenue.id, unit.id, duration, label)
                setNotice(`${unit.name} occupied until ${formatEndsAtLabel(session.endsAt)}.`)
              } catch (err) {
                setError(normalizeError(err, { source: "ui", operation: "start_walk_in_session" }))
              }
            }}
            onExtendWalkIn={(unit: ResourceRow, extraMinutes: number) => {
              const key = makeOccupancyKey(activeVenue.id, unit.id)
              const snapshot = occupancy.sessions[key] ?? null
              if (!snapshot) return
              const overlap = findExtensionOverlapBooking(
                upcomingBookings,
                activeVenue.id,
                unit.id,
                unit.parent_id ?? null,
                snapshot.endsAt,
                extraMinutes,
                occupancy.nowMs,
              )
              setError(null)
              try {
                const session = occupancy.extendWalkIn(activeVenue.id, unit.id, extraMinutes)
                if (session) {
                  setNotice(
                    `${unit.name} extended by ${extraMinutes}m until ${formatEndsAtLabel(session.endsAt)}.`,
                  )
                  if (overlap) {
                    setWarningNotice(
                      `${unit.name} now overlaps an upcoming booking starting at ${formatEndsAtLabel(overlap.startTime)}.`,
                    )
                  } else {
                    setWarningNotice(null)
                  }
                }
              } catch (err) {
                restoreOccupancySession(activeVenue.id, unit.id, snapshot)
                setError(normalizeError(err, { source: "ui", operation: "extend_walk_in_session" }))
              }
            }}
            onReleaseUnit={(unit: ResourceRow) => {
              const key = makeOccupancyKey(activeVenue.id, unit.id)
              const snapshot = occupancy.sessions[key] ?? null
              setError(null)
              try {
                occupancy.releaseUnit(activeVenue.id, unit.id)
                setWarningNotice(null)
                setNotice(`${unit.name} ended and is now available.`)
              } catch (err) {
                restoreOccupancySession(activeVenue.id, unit.id, snapshot)
                setError(normalizeError(err, { source: "ui", operation: "end_walk_in_session" }))
              }
            }}
            onClose={() => setSelectedResourceId(null)}
            onSelectResourceId={setSelectedResourceId}
            onAssignParent={
              canManage
                ? (unitId, nextRoomId) => void handleAssignParent(unitId, nextRoomId)
                : undefined
            }
            onCreateUnit={
              canManage
                ? (parentId, openBulk) =>
                    openCreate(false, parentId ?? "", {
                      bulk: openBulk ? { enabled: true } : { enabled: false },
                    })
                : undefined
            }
            onDuplicateRoom={canManage && selectedResource?.is_zone ? setDuplicateTarget : undefined}
            onEditResource={canManage ? openEdit : undefined}
            onToggleMaintenance={
              canToggleMaint
                ? (res) => {
                    setMaintReason("")
                    setMaintTarget(res)
                  }
                : undefined
            }
            onDeleteResource={canManage ? setDeleteTarget : undefined}
            onChangeRoomMode={
              canManage ? (room, mode) => void handleChangeRoomMode(room, mode) : undefined
            }
          />
        </div>
      )}

      <Dialog
        open={modalOpen}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            setModalOpen(true)
          } else {
            requestCloseModal()
          }
        }}
      >
        <DialogContent
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            if (isModalDirty || isBusy) {
              e.preventDefault()
              if (!isBusy) setConfirmDiscard(true)
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {form.id
                ? `Edit ${form.isZone ? "Room" : "Unit / Court"}`
                : form.isZone
                  ? "Create Room"
                  : "Create Unit / Court"}
            </DialogTitle>
            <DialogDescription>
              Configure details for {activeVenue.name}. Drafts are auto-saved while editing.
            </DialogDescription>
          </DialogHeader>
          {confirmDiscard ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F97316]/40 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
              <span>You have unsaved changes. Discard this draft?</span>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setConfirmDiscard(false)}
                >
                  Keep Editing
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="destructive"
                  onClick={() => {
                    setConfirmDiscard(false)
                    if (!form.id) clearDraft(draftKey)
                    setModalOpen(false)
                  }}
                >
                  Discard
                </Button>
              </div>
            </div>
          ) : null}
          <form onSubmit={handleSaveResource} className="space-y-4">
            {modalError ? (
              <ErrorAlert
                error={modalError}
                operation={modalError.operation}
                onDismiss={() => setModalError(null)}
              />
            ) : null}

            {!form.id && !form.isZone ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label>Creation Mode</Label>
                  <InfoHint
                    title="Bulk Add"
                    description="Generate numbered identical units like PC-01 to PC-15 in a single click (capped at 100 per batch)."
                    learnMoreHref="/partner/docs/resources#bulk-add"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-background p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setModalError(null)
                      setBulk((p) => ({ ...p, enabled: false }))
                    }}
                    className={
                      !bulk.enabled
                        ? "rounded-md bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs"
                        : "rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                    }
                  >
                    Single Unit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalError(null)
                      setBulk((p) => ({ ...p, enabled: true }))
                    }}
                    className={
                      bulk.enabled
                        ? "inline-flex items-center justify-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                        : "inline-flex items-center justify-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                    }
                  >
                    <CopyPlus className="size-3.5" />
                    Multiple Units (Bulk Add)
                  </button>
                </div>
              </div>
            ) : null}

            {!form.id && !form.isZone && bulk.enabled ? (
              <div className="space-y-3 rounded-xl border border-border bg-background p-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="bulk-prefix">Prefix</Label>
                    <Input
                      id="bulk-prefix"
                      value={bulk.prefix}
                      onChange={(e) => setBulk((p) => ({ ...p, prefix: e.target.value }))}
                      placeholder="PC-"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="bulk-start">Start #</Label>
                    <Input
                      id="bulk-start"
                      type="number"
                      min={0}
                      value={bulk.start}
                      onChange={(e) => setBulk((p) => ({ ...p, start: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="bulk-end">End #</Label>
                    <Input
                      id="bulk-end"
                      type="number"
                      min={0}
                      value={bulk.end}
                      onChange={(e) => setBulk((p) => ({ ...p, end: e.target.value }))}
                    />
                  </div>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox
                    checked={bulk.zeroPad}
                    onCheckedChange={(checked) =>
                      setBulk((p) => ({ ...p, zeroPad: checked === true }))
                    }
                    className="data-[state=checked]:border-[#a21c78] data-[state=checked]:bg-[#a21c78]"
                  />
                  <span>Zero-pad numbers (e.g., PC-01 instead of PC-1)</span>
                </label>
                {bulkPreview.error ? (
                  <p className="text-xs font-medium text-destructive">{bulkPreview.error}</p>
                ) : (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Will create:{" "}
                    <strong className="text-foreground">
                      {bulkPreview.names.slice(0, 3).join(", ")}
                      {bulkPreview.names.length > 3
                        ? `, ... ${bulkPreview.names[bulkPreview.names.length - 1]}`
                        : ""}
                    </strong>{" "}
                    ({bulkPreview.names.length} units)
                  </p>
                )}
              </div>
            ) : (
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
            )}

            {form.isZone ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label>Room Booking Mode</Label>
                  <InfoHint
                    title="Booking Modes"
                    description="Open Lobby books units individually only; Hybrid allows both individual units and full-room buyout; Full Buyout restricts to whole-room reservations."
                    learnMoreHref="/partner/docs/resources#private-buyout"
                  />
                </div>
                <Select
                  value={form.bookingMode}
                  onValueChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      bookingMode:
                        v === "bundle_only"
                          ? "bundle_only"
                          : v === "open_lobby"
                            ? "open_lobby"
                            : "hybrid",
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="open_lobby">Open Lobby (Individual Units Only)</SelectItem>
                    <SelectItem value="hybrid">Hybrid (Whole Room or Individual Units)</SelectItem>
                    <SelectItem value="bundle_only">Full Buyout (Whole Room Only)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}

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

            {!form.isZone ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="res-rate">Hourly Rate (PKR)</Label>
                  <Input
                    id="res-rate"
                    type="text"
                    inputMode="decimal"
                    required
                    value={form.hourlyRate}
                    onChange={(e) => {
                      const val = e.target.value
                      if (val === "" || /^\d*\.?\d*$/.test(val)) {
                        setForm((p) => ({ ...p, hourlyRate: val }))
                      }
                    }}
                    placeholder="e.g. 500"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Assigned Room (optional)</Label>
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
              <div className="flex items-center gap-1.5">
                <Label htmlFor="res-notes">Specs / Notes (optional)</Label>
                <InfoHint
                  title="Specs & Metadata"
                  description="Add PC hardware specs (CPU, GPU, Hz) or court details (surface, roof, floodlights) for players."
                  learnMoreHref="/partner/docs/resources#specs-metadata"
                />
              </div>
              <Textarea
                id="res-notes"
                rows={2}
                value={form.notes}
                onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Surface specs, equipment details..."
              />
            </div>

            {form.id && !form.isZone && form.parentId ? (
              <div className="space-y-1.5 rounded-xl border border-border bg-background p-3">
                <Label>Status</Label>
                <Select
                  value={form.operationalStatus}
                  onValueChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      operationalStatus: v === "maintenance" ? "maintenance" : "operational",
                    }))
                  }
                >
                  <SelectTrigger className="bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="operational">Active</SelectItem>
                    <SelectItem value="maintenance">Out of Service</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" disabled={isBusy} onClick={requestCloseModal}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isBusy}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {isBusy ? <LoaderCircle className="size-4 animate-spin" /> : null}
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={saveConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !updateMutation.isPending) {
            setSaveConfirmOpen(false)
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Save changes to &ldquo;{form.name.trim()}&rdquo;?</DialogTitle>
            <DialogDescription>
              Confirm whether to update only this unit or apply shared settings to the whole Room.
            </DialogDescription>
          </DialogHeader>
          {(() => {
            const roomName =
              zones.find((z) => z.id === form.parentId)?.name ?? "this Room"
            const count = resources.filter(
              (r) => !r.is_zone && r.parent_id === form.parentId,
            ).length
            return (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-background p-3 text-xs text-foreground">
                <Checkbox
                  checked={saveConfirmApplyAll}
                  onCheckedChange={(checked) => setSaveConfirmApplyAll(checked === true)}
                  className="mt-0.5 data-[state=checked]:border-[#a21c78] data-[state=checked]:bg-[#a21c78]"
                />
                <span>
                  Apply to all units in <strong>{roomName}</strong>{" "}
                  <span className="tabular-nums text-muted-foreground">({count} units)</span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    Updates Category, Price, Specs &amp; Status — individual names stay unchanged.
                  </span>
                </span>
              </label>
            )
          })()}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={updateMutation.isPending}
              onClick={() => setSaveConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={updateMutation.isPending}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => void executeSaveResource(saveConfirmApplyAll)}
            >
              {updateMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : null}
              Confirm Save
            </Button>
          </DialogFooter>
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
                ? "Customers will be able to book this resource again. Rooms will not auto-revert to Private Buyout."
                : "New holds and bookings will be blocked while in maintenance."}
            </DialogDescription>
          </DialogHeader>
          {(() => {
            if (!maintTarget || maintTarget.is_zone || !maintTarget.parent_id) return null
            if (maintTarget.operational_status === "maintenance") return null
            const parent = zones.find((z) => z.id === maintTarget.parent_id)
            if (!parent || readRoomBookingMode(parent) !== "bundle_only") return null
            const policy = readVenueSettings(activeVenue.id).privateRoomOutOfServicePolicy
            return (
              <p className="rounded-lg border border-primary/25 bg-primary-soft px-3 py-2 text-xs text-foreground">
                <strong>Private Buyout policy:</strong>{" "}
                {policy === "downgrade_to_hybrid"
                  ? `"${parent.name}" will switch to Hybrid so remaining units stay bookable individually.`
                  : `"${parent.name}" will remain locked/unbookable until you restore it.`}
              </p>
            )
          })()}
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

      <DuplicateRoomModal
        key={duplicateTarget?.id ?? "closed"}
        open={duplicateTarget !== null}
        sourceRoom={duplicateTarget}
        existingRoomNames={zones.map((z) => z.name)}
        sourceUnitCount={duplicateModalMeta.unitCount}
        attachedRuleCount={duplicateModalMeta.ruleCount}
        attachedExtraCount={duplicateModalMeta.extraCount}
        isBusy={duplicatingRoom}
        onClose={() => setDuplicateTarget(null)}
        onConfirm={(options) => void handleConfirmDuplicateRoom(options)}
      />

      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && !deleteMutation.isPending && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Delete {deleteTarget?.is_zone ? "Room" : "Unit / Court"} &ldquo;{deleteTarget?.name}&rdquo;?
            </DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Type: <strong className="text-foreground">{deleteTarget?.is_zone ? "Room" : "Unit / Court"}</strong>.
                  This action cannot be undone, and items with bookings in the next 24 hours cannot be deleted.
                </p>
                {deleteTarget?.is_zone && (childrenByZone.get(deleteTarget.id)?.length ?? 0) > 0 ? (
                  <p className="rounded-lg border border-[#F97316]/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-orange-700 dark:text-orange-400">
                    Warning: this Room currently contains{" "}
                    <strong className="tabular-nums">
                      {childrenByZone.get(deleteTarget.id)?.length ?? 0}
                    </strong>{" "}
                    child unit(s). Deleting the Room will also cascade-delete those child units.
                  </p>
                ) : null}
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => void confirmDelete()}
            >
              {deleteMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
