"use client"

import Link from "next/link"
import { useState } from "react"
import {
  AlertTriangle,
  Clock,
  Copy,
  CopyPlus,
  ExternalLink,
  PackagePlus,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Tag,
  Trash2,
  Wrench,
  X,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { Json, ResourceRow } from "@/lib/database.types"
import {
  EXTENSION_DURATIONS,
  formatEndsAtLabel,
  getRemainingMinutes,
  type NextBookingInfo,
  type OccupancySession,
  type WalkInDuration,
} from "@/lib/partner-occupancy"
import {
  formatCompactPkr,
  getEffectiveUnitPrice,
  getExtrasForResource,
  getRoomActiveRules,
  isDiscountRule,
  type PricingRuleRecord,
} from "@/lib/partner-pricing"
import type { VenueExtraWithResources } from "@/lib/queries/partner"
import type { RoomNameWarning } from "@/lib/partner-room-duplication"
import { cn, formatCurrency } from "@/lib/utils"

export type RoomBookingMode = "open_lobby" | "hybrid" | "bundle_only"

export function readRoomBookingMode(resource: ResourceRow): RoomBookingMode {
  if (resource.container_booking_mode === "bundle_only") return "bundle_only"
  const m = resource.metadata
  if (m && typeof m === "object" && !Array.isArray(m)) {
    const mode = (m as Record<string, Json | undefined>).booking_mode
    if (mode === "open_lobby") return "open_lobby"
  }
  return "hybrid"
}

export function getRoomModeLabel(mode: RoomBookingMode): string {
  if (mode === "open_lobby") return "Open Lobby"
  if (mode === "bundle_only") return "Private Buyout"
  return "Hybrid"
}

export function readResourceMeta(resource: ResourceRow): { capacity?: number; notes?: string } {
  const m = resource.metadata
  if (!m || typeof m !== "object" || Array.isArray(m)) return {}
  const bag = m as Record<string, Json | undefined>
  return {
    capacity: typeof bag.capacity === "number" ? bag.capacity : undefined,
    notes: typeof bag.notes === "string" ? bag.notes : undefined,
  }
}

const WALK_IN_DURATIONS: readonly WalkInDuration[] = [30, 60, 90, 120]

export interface ResourceInspectorDrawerProps {
  open?: boolean
  selectedResource: ResourceRow | null
  resources: ResourceRow[]
  rooms: ResourceRow[]
  childrenByRoom: Map<string, ResourceRow[]>
  effectiveParentId: string | null
  pricingRules?: PricingRuleRecord[]
  roomNameWarning?: RoomNameWarning | null
  extras?: VenueExtraWithResources[]
  occupancySession?: OccupancySession | null
  nextBooking?: NextBookingInfo | null
  nowMs?: number
  onStartWalkIn?: (unit: ResourceRow, durationMinutes: WalkInDuration, playerLabel?: string) => void
  onExtendWalkIn?: (unit: ResourceRow, extraMinutes: number) => void
  onReleaseUnit?: (unit: ResourceRow) => void
  onClose: () => void
  onSelectResourceId: (id: string) => void
  onAssignParent?: (unitId: string, nextRoomId: string | null) => void
  onCreateUnit?: (parentId?: string, openBulk?: boolean) => void
  onDuplicateRoom?: (room: ResourceRow) => void
  onEditResource?: (resource: ResourceRow) => void
  onToggleMaintenance?: (resource: ResourceRow) => void
  onDeleteResource?: (resource: ResourceRow) => void
  onChangeRoomMode?: (resource: ResourceRow, mode: RoomBookingMode) => void
}

export function ResourceInspectorDrawer({
  open = true,
  selectedResource,
  rooms,
  childrenByRoom,
  effectiveParentId,
  pricingRules = [],
  roomNameWarning = null,
  extras = [],
  occupancySession = null,
  nextBooking = null,
  nowMs,
  onStartWalkIn,
  onExtendWalkIn,
  onReleaseUnit,
  onClose,
  onSelectResourceId,
  onAssignParent,
  onCreateUnit,
  onDuplicateRoom,
  onEditResource,
  onToggleMaintenance,
  onDeleteResource,
  onChangeRoomMode,
}: ResourceInspectorDrawerProps) {
  const [walkInDuration, setWalkInDuration] = useState<WalkInDuration>(60)
  const [guestNote, setGuestNote] = useState("")

  const parentId = selectedResource ? (effectiveParentId ?? selectedResource.parent_id) : null
  const parentRoom = parentId ? (rooms.find((r) => r.id === parentId) ?? null) : null
  const meta = selectedResource ? readResourceMeta(selectedResource) : {}
  const isOccupied = Boolean(occupancySession && occupancySession.status === "occupied")
  const remaining = isOccupied ? getRemainingMinutes(occupancySession, nowMs) : null

  const roomRules =
    selectedResource && selectedResource.is_zone
      ? getRoomActiveRules(selectedResource, pricingRules)
      : []
  const unitPrice =
    selectedResource && !selectedResource.is_zone
      ? getEffectiveUnitPrice(selectedResource, parentRoom, pricingRules)
      : null
  const availableExtras = selectedResource
    ? getExtrasForResource(
        selectedResource,
        selectedResource.is_zone ? null : parentRoom,
        extras,
      )
    : []

  return (
    <>
      <div
        aria-hidden="true"
        onClick={open ? onClose : undefined}
        className={cn(
          "fixed bottom-0 left-0 right-0 top-16 z-30 bg-black/10 transition-opacity duration-200 motion-reduce:transition-none lg:left-14",
          open ? "pointer-events-auto opacity-100 ease-out" : "pointer-events-none opacity-0 ease-in",
        )}
      />

      <aside
        data-inspector-drawer="true"
        aria-hidden={!open}
        aria-label={
          selectedResource?.is_zone ? "Room Inspector" : "Unit / Court Inspector"
        }
        className={cn(
          "fixed bottom-0 right-0 top-16 z-40 flex w-[340px] max-w-[90vw] flex-col overflow-y-auto border-l border-border bg-card p-5 text-foreground shadow-2xl will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          open
            ? "pointer-events-auto translate-x-0"
            : "pointer-events-none translate-x-full",
        )}
      >
        {selectedResource ? (
          <div>
            <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {selectedResource.is_zone ? "Room Inspector" : "Unit / Court Inspector"}
          </p>
          <h2
            className={cn(
              "mt-0.5 truncate text-base font-bold",
              selectedResource.is_zone && roomNameWarning?.severity === "duplicate"
                ? "text-destructive"
                : selectedResource.is_zone && roomNameWarning?.severity === "similar"
                  ? "text-amber-700 dark:text-amber-400"
                  : undefined,
            )}
          >
            {selectedResource.name}
          </h2>
        </div>
        <button
          type="button"
          aria-label="Close inspector"
          onClick={onClose}
          className="shrink-0 rounded-md p-1 text-muted-foreground/80 hover:bg-muted hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>

      {selectedResource.is_zone && roomNameWarning ? (
        <div
          className={cn(
            "mt-3 flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-[11px]",
            roomNameWarning.severity === "duplicate"
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
          )}
        >
          <div className="flex items-start gap-1.5 min-w-0">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold">{roomNameWarning.badgeLabel}</p>
              <p className="opacity-90">{roomNameWarning.detailLabel}</p>
            </div>
          </div>
          {onEditResource ? (
            <button
              type="button"
              onClick={() => onEditResource(selectedResource)}
              className="shrink-0 rounded-md border border-current/25 px-2 py-0.5 text-[10px] font-semibold hover:bg-current/10"
            >
              Rename
            </button>
          ) : null}
        </div>
      ) : null}

      {selectedResource.is_zone ? (
        <div className="mt-4 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Status</span>
            <Badge
              className={
                selectedResource.operational_status === "maintenance"
                  ? "bg-[#F97316] text-white"
                  : "bg-[#10B981]/15 text-emerald-700 dark:text-emerald-400"
              }
            >
              {selectedResource.operational_status === "maintenance" ? "Out of Service" : "Active"}
            </Badge>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Booking Mode</Label>
            {onChangeRoomMode ? (
              <Select
                value={readRoomBookingMode(selectedResource)}
                onValueChange={(value) =>
                  onChangeRoomMode(
                    selectedResource,
                    value === "bundle_only"
                      ? "bundle_only"
                      : value === "open_lobby"
                        ? "open_lobby"
                        : "hybrid",
                  )
                }
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="open_lobby">Open Lobby</SelectItem>
                  <SelectItem value="hybrid">Hybrid</SelectItem>
                  <SelectItem value="bundle_only">Full Buyout</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <Badge variant="outline" className="text-[11px]">
                {getRoomModeLabel(readRoomBookingMode(selectedResource))}
              </Badge>
            )}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Total Units / Courts</span>
            <span className="font-semibold tabular-nums">
              {childrenByRoom.get(selectedResource.id)?.length ?? 0}
            </span>
          </div>

          {/* Active Pricing Rules (Room-wide) */}
          <div className="space-y-2 border-t border-border/70 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <Tag className="size-3.5 text-[#a21c78]" />
                Active Pricing Rules
              </span>
              <Link
                href="/partner/dashboard/pricing"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
              >
                Manage
                <ExternalLink className="size-3" />
              </Link>
            </div>
            {roomRules.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                No room-wide rules or discounts active.
              </p>
            ) : (
              <div className="space-y-1.5">
                {roomRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{rule.name}</p>
                      <p className="text-[10px] text-muted-foreground">Direct · Entire Room</p>
                    </div>
                    <Badge className="shrink-0 bg-[#a21c78]/12 text-[10px] font-semibold tabular-nums text-[#a21c78] hover:bg-[#a21c78]/12 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]">
                      {isDiscountRule(rule)
                        ? `-${formatCompactPkr(rule.rate)}`
                        : `${formatCompactPkr(rule.rate)}/hr`}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Available Extras attached to this Room */}
          <div className="space-y-2 border-t border-border/70 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <PackagePlus className="size-3.5 text-[#a21c78]" />
                Available Extras
              </span>
              <Link
                href="/partner/dashboard/pricing"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
              >
                Edit
                <ExternalLink className="size-3" />
              </Link>
            </div>
            {availableExtras.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                No add-ons attached to this room yet.
              </p>
            ) : (
              <div className="space-y-1.5">
                {availableExtras.map((extra) => (
                  <div
                    key={extra.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{extra.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {extra.scope === "venue_wide" ? "All Rooms" : "Linked to Room"}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold tabular-nums text-foreground">
                      {formatCurrency(extra.price)}
                      <span className="text-[10px] font-normal text-muted-foreground">
                        {extra.billing_type === "per_hour" ? "/hr" : " flat"}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-border/70 pt-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">Units in this Room</span>
              {onCreateUnit ? (
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => onCreateUnit(selectedResource.id, false)}
                  >
                    <Plus className="size-3" />
                    Add Unit
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => onCreateUnit(selectedResource.id, true)}
                  >
                    <CopyPlus className="size-3" />
                    Bulk
                  </Button>
                </div>
              ) : null}
            </div>
            {(childrenByRoom.get(selectedResource.id) ?? []).length === 0 ? (
              <p className="py-2 text-muted-foreground">No units in this Room yet.</p>
            ) : (
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {(childrenByRoom.get(selectedResource.id) ?? []).map((child) => (
                  <div
                    key={child.id}
                    className="flex items-center justify-between rounded-lg border border-border bg-background px-2.5 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectResourceId(child.id)}
                      className="truncate text-left font-medium text-foreground hover:text-primary"
                    >
                      {child.name}
                    </button>
                    {onDeleteResource ? (
                      <button
                        type="button"
                        aria-label={`Delete ${child.name}`}
                        onClick={() => onDeleteResource(child)}
                        className="rounded p-1 text-muted-foreground/80 hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 border-t border-border/70 pt-3">
            {onDuplicateRoom ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                title="Duplicate room"
                className="w-full border-[#a21c78]/35 text-[#a21c78] hover:border-[#a21c78] hover:bg-[#a21c78]/10 hover:text-[#a21c78] dark:text-[#F0ABDC]"
                onClick={() => onDuplicateRoom(selectedResource)}
              >
                <Copy className="size-3.5" />
                Duplicate Room
              </Button>
            ) : null}
            {onEditResource ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => onEditResource(selectedResource)}
              >
                <Pencil className="size-3.5" />
                Edit
              </Button>
            ) : null}
            {onToggleMaintenance ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => onToggleMaintenance(selectedResource)}
              >
                <Wrench className="size-3.5" />
                {selectedResource.operational_status === "maintenance"
                  ? "Restore"
                  : "Out of Service"}
              </Button>
            ) : null}
            {onDeleteResource ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="w-full"
                onClick={() => onDeleteResource(selectedResource)}
              >
                <Trash2 className="size-3.5" />
                Delete Room
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-3 text-xs">
          {/* Quick Walk-In / Active Occupancy Controls */}
          {onStartWalkIn && selectedResource.operational_status !== "maintenance" ? (
            isOccupied && occupancySession && remaining ? (
              <div
                className={cn(
                  "space-y-3 rounded-xl border p-3",
                  remaining.isOverdue
                    ? "border-destructive/50 bg-destructive/10"
                    : "border-[#a21c78]/35 bg-[#a21c78]/[0.06]",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Occupied · {occupancySession.source === "walk_in" ? "Walk-In" : "Reserved"}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-bold text-foreground">
                      {occupancySession.playerLabel || "Walk-in"}
                    </p>
                  </div>
                  <Badge
                    className={cn(
                      "shrink-0 text-[10px] font-semibold tabular-nums text-white",
                      remaining.isOverdue
                        ? "bg-destructive hover:bg-destructive"
                        : "bg-[#a21c78] hover:bg-[#a21c78]",
                    )}
                  >
                    {remaining.badgeLabel}
                  </Badge>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <Clock className="size-3.5 text-[#a21c78]" />
                  <span>
                    Ends at{" "}
                    <strong className="tabular-nums text-foreground">
                      {formatEndsAtLabel(occupancySession.endsAt)}
                    </strong>
                  </span>
                </div>

                {remaining.isInGrace && remaining.graceLabel ? (
                  <div className="flex items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] font-medium text-destructive">
                    <Clock className="size-3.5 shrink-0" />
                    <span className="tabular-nums">{remaining.graceLabel}</span>
                  </div>
                ) : null}

                {nextBooking ? (
                  <div
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px]",
                      nextBooking.overlapsActive || nextBooking.isSoon
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                        : "border-border bg-background text-muted-foreground",
                    )}
                  >
                    <AlertTriangle className="size-3.5 shrink-0" />
                    <span className="truncate">
                      {nextBooking.overlapsActive
                        ? `Overlaps booking at ${formatEndsAtLabel(nextBooking.startTime)}`
                        : `Next up: ${formatEndsAtLabel(nextBooking.startTime)}`}
                    </span>
                  </div>
                ) : null}

                <div className="space-y-2">
                  {onExtendWalkIn ? (
                    <div className="grid grid-cols-3 gap-1.5">
                      {EXTENSION_DURATIONS.map((mins) => (
                        <Button
                          key={mins}
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onExtendWalkIn(selectedResource, mins)}
                          className="h-8 border-border bg-card px-2 text-xs font-semibold tabular-nums hover:border-[#a21c78] hover:text-[#a21c78]"
                        >
                          <Plus className="size-3" />
                          {mins}m
                        </Button>
                      ))}
                    </div>
                  ) : null}
                  {onReleaseUnit ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => onReleaseUnit(selectedResource)}
                      className="h-8 w-full bg-foreground text-xs font-semibold text-background hover:bg-foreground/90"
                    >
                      <RotateCcw className="size-3.5" />
                      End Session
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-border bg-muted/25 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-foreground">
                    Quick Walk-In
                  </p>
                  <Badge className="bg-emerald-500/15 text-[10px] font-medium text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400">
                    Available
                  </Badge>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {WALK_IN_DURATIONS.map((mins) => {
                    const active = walkInDuration === mins
                    return (
                      <button
                        key={mins}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setWalkInDuration(mins)}
                        className={cn(
                          "h-8 rounded-full border text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]",
                          active
                            ? "border-[#a21c78] bg-[#a21c78] text-white"
                            : "border-border bg-card text-foreground hover:border-[#a21c78]/50 hover:text-[#a21c78]",
                        )}
                      >
                        {mins}m
                      </button>
                    )
                  })}
                </div>

                <Input
                  value={guestNote}
                  onChange={(e) => setGuestNote(e.target.value)}
                  placeholder="Walk-in"
                  aria-label="Guest note"
                  className="h-8 bg-card text-xs"
                />

                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    onStartWalkIn(selectedResource, walkInDuration, guestNote.trim() || "Walk-in")
                    setGuestNote("")
                  }}
                  className="h-8 w-full bg-[#a21c78] text-xs font-semibold text-white hover:bg-[#a21c78]/90"
                >
                  <Play className="size-3.5" />
                  Mark Occupied
                </Button>
              </div>
            )
          ) : null}

          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Status</span>
            <Badge
              className={
                selectedResource.operational_status === "maintenance"
                  ? "bg-[#F97316] text-white"
                  : "bg-[#10B981]/15 text-emerald-700 dark:text-emerald-400"
              }
            >
              {selectedResource.operational_status === "maintenance" ? "Out of Service" : "Active"}
            </Badge>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Category</span>
            <Badge variant="outline">{selectedResource.category ?? "Unit"}</Badge>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Hourly Rate</span>
            {unitPrice && unitPrice.effectiveRate !== unitPrice.baseRate ? (
              <span className="flex items-center gap-1.5 font-semibold tabular-nums">
                <span className="text-[#a21c78] dark:text-[#F0ABDC]">
                  {formatCompactPkr(unitPrice.effectiveRate)}
                </span>
                <span className="text-[11px] font-normal text-muted-foreground line-through">
                  {formatCompactPkr(unitPrice.baseRate)}
                </span>
                <span className="text-[10px] font-normal text-muted-foreground">/hr</span>
              </span>
            ) : (
              <span className="font-semibold tabular-nums text-primary">
                {formatCurrency(selectedResource.hourly_rate)}/hr
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Assigned Room</Label>
            {onAssignParent ? (
              <Select
                value={effectiveParentId ?? "__none__"}
                onValueChange={(value) =>
                  onAssignParent(selectedResource.id, value === "__none__" ? null : value)
                }
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Standalone (No Room)</SelectItem>
                  {rooms.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Badge variant="outline" className="text-[11px]">
                {parentRoom?.name ?? "Standalone (No Room)"}
              </Badge>
            )}
          </div>

          {/* Active Pricing Rules (Unit + Inherited Room rules) */}
          <div className="space-y-2 border-t border-border/70 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <Tag className="size-3.5 text-[#a21c78]" />
                Active Pricing Rules
              </span>
              <Link
                href="/partner/dashboard/pricing"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
              >
                Manage
                <ExternalLink className="size-3" />
              </Link>
            </div>
            {!unitPrice || unitPrice.appliedRules.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                Base hourly rate applies. No discounts or overrides active.
              </p>
            ) : (
              <div className="space-y-1.5">
                {unitPrice.appliedRules.map(({ rule, source }) => (
                  <div
                    key={`${rule.id}-${source}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{rule.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {source === "room" && parentRoom
                          ? `Inherited from ${parentRoom.name}`
                          : "Direct on this unit"}
                      </p>
                    </div>
                    <Badge className="shrink-0 bg-[#a21c78]/12 text-[10px] font-semibold tabular-nums text-[#a21c78] hover:bg-[#a21c78]/12 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]">
                      {isDiscountRule(rule)
                        ? `-${formatCompactPkr(rule.rate)}`
                        : `${formatCompactPkr(rule.rate)}/hr`}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Available Extras */}
          {availableExtras.length > 0 ? (
            <div className="space-y-2 border-t border-border/70 pt-3">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <PackagePlus className="size-3.5 text-[#a21c78]" />
                Available Extras
              </div>
              <div className="space-y-1.5">
                {availableExtras.map((extra) => (
                  <div
                    key={extra.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5"
                  >
                    <span className="truncate font-medium text-foreground">{extra.name}</span>
                    <span className="shrink-0 text-[11px] font-semibold tabular-nums">
                      {formatCurrency(extra.price)}
                      <span className="text-[10px] font-normal text-muted-foreground">
                        {extra.billing_type === "per_hour" ? "/hr" : " flat"}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {meta.notes ? (
            <div className="rounded-lg border border-border bg-background p-2.5 text-muted-foreground">
              <p className="mb-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                Specs / Notes
              </p>
              <p>{meta.notes}</p>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2 border-t border-border/70 pt-3">
            {onDuplicateRoom ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                title="Duplicate room"
                className="w-full border-[#a21c78]/35 text-[#a21c78] hover:border-[#a21c78] hover:bg-[#a21c78]/10 hover:text-[#a21c78] dark:text-[#F0ABDC]"
                onClick={() => onDuplicateRoom(selectedResource)}
              >
                <Copy className="size-3.5" />
                Duplicate Room
              </Button>
            ) : null}
            {onEditResource ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => onEditResource(selectedResource)}
              >
                <Pencil className="size-3.5" />
                Edit
              </Button>
            ) : null}
            {onToggleMaintenance ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => onToggleMaintenance(selectedResource)}
              >
                <Wrench className="size-3.5" />
                {selectedResource.operational_status === "maintenance"
                  ? "Restore"
                  : "Out of Service"}
              </Button>
            ) : null}
            {onDeleteResource ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="w-full"
                onClick={() => onDeleteResource(selectedResource)}
              >
                <Trash2 className="size-3.5" />
                Delete Unit / Court
              </Button>
            ) : null}
          </div>
        </div>
      )}
          </div>
        ) : null}
      </aside>
    </>
  )
}
