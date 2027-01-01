"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { AlertTriangle, Copy, Grid3X3, Layers, LoaderCircle, Move, Plus, Save, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { Json, ResourceRow } from "@/lib/database.types"
import {
  getRemainingMinutes,
  makeOccupancyKey,
  type OccupancySession,
} from "@/lib/partner-occupancy"
import {
  formatCompactPkr,
  getEffectiveUnitPrice,
  getRoomWideDiscountBadge,
  type PricingRuleRecord,
} from "@/lib/partner-pricing"
import type { RoomNameWarning } from "@/lib/partner-room-duplication"
import { formatCurrency } from "@/lib/utils"

export interface LayoutPosition {
  x: number
  y: number
  w: number
  h: number
  rotation?: number
}

export interface LayoutUpdateItem {
  id: string
  layout_position: LayoutPosition
  parent_id?: string | null
}

const GRID_SIZE = 20
const DEFAULT_CANVAS_WIDTH = 960
const MIN_CANVAS_HEIGHT = 600
const CANVAS_BOTTOM_MARGIN = GRID_SIZE * 2
const DEFAULT_ROOM_W = 340
const DEFAULT_ROOM_H = 240
const DEFAULT_UNIT_W = 180
const DEFAULT_UNIT_H = 84
const BAY_MIN_W = 84
const BAY_H = 60
const MIN_ROOM_W = 200
const MAX_ROOM_W = 800
const MIN_ROOM_H = 160
const MAX_ROOM_H = 680
const MIN_UNIT_W = 110
const MIN_UNIT_H = 56
const DRAG_CLICK_THRESHOLD_PX = 5
const MAX_CLICK_DURATION_MS = 250

function snap(value: number): number {
  return Math.round(value / GRID_SIZE) * GRID_SIZE
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function readModeBadge(room: ResourceRow): string {
  if (room.container_booking_mode === "bundle_only") return "Full Buyout"
  const m = room.metadata
  if (m && typeof m === "object" && !Array.isArray(m)) {
    const mode = (m as Record<string, Json | undefined>).booking_mode
    if (mode === "open_lobby") return "Open Lobby"
  }
  return "Hybrid"
}

function rectsOverlap(a: LayoutPosition, b: LayoutPosition, padding = 12): boolean {
  return !(
    a.x + a.w + padding <= b.x ||
    b.x + b.w + padding <= a.x ||
    a.y + a.h + padding <= b.y ||
    b.y + b.h + padding <= a.y
  )
}

function findFreeSlot(
  w: number,
  h: number,
  placed: LayoutPosition[],
  canvasWidth: number,
): { x: number; y: number } {
  const stepX = 20
  const stepY = 20
  const maxX = Math.max(20, canvasWidth - w - 20)
  for (let y = 20; y < 4000; y += stepY) {
    for (let x = 20; x <= maxX; x += stepX) {
      const candidate: LayoutPosition = { x, y, w, h }
      if (!placed.some((existing) => rectsOverlap(candidate, existing))) {
        return { x, y }
      }
    }
  }
  const maxBottom = placed.reduce((max, rect) => Math.max(max, rect.y + rect.h), 0)
  return { x: 20, y: snap(maxBottom + 20) }
}

export function parseLayoutPosition(raw: Json | null | undefined): LayoutPosition | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const obj = raw as Record<string, Json | undefined>
  const x = typeof obj.x === "number" && Number.isFinite(obj.x) ? obj.x : null
  const y = typeof obj.y === "number" && Number.isFinite(obj.y) ? obj.y : null
  const w = typeof obj.w === "number" && Number.isFinite(obj.w) ? obj.w : null
  const h = typeof obj.h === "number" && Number.isFinite(obj.h) ? obj.h : null
  if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0) {
    return null
  }
  const rotation =
    typeof obj.rotation === "number" && Number.isFinite(obj.rotation) ? obj.rotation : 0
  return { x, y, w, h, rotation }
}

function buildAutoPositions(
  resources: ResourceRow[],
  parentMap: Map<string, string | null>,
  canvasWidth: number,
  preserveExisting: boolean,
): Record<string, LayoutPosition> {
  const result: Record<string, LayoutPosition> = {}
  const placed: LayoutPosition[] = []
  const rooms = resources.filter((r) => r.is_zone)
  const standaloneUnits = resources.filter(
    (r) => !r.is_zone && (parentMap.get(r.id) ?? null) === null,
  )

  if (preserveExisting) {
    for (const r of [...rooms, ...standaloneUnits]) {
      const existing = parseLayoutPosition(r.layout_position)
      if (!existing) continue
      const w = r.is_zone
        ? clamp(existing.w, MIN_ROOM_W, MAX_ROOM_W)
        : Math.max(MIN_UNIT_W, existing.w)
      const h = r.is_zone
        ? clamp(existing.h, MIN_ROOM_H, MAX_ROOM_H)
        : Math.max(MIN_UNIT_H, existing.h)
      const pos: LayoutPosition = {
        x: Math.max(0, snap(existing.x)),
        y: Math.max(0, snap(existing.y)),
        w,
        h,
        rotation: 0,
      }
      result[r.id] = pos
      placed.push(pos)
    }
  }

  for (const room of rooms) {
    if (result[room.id]) continue
    const w = Math.min(DEFAULT_ROOM_W, Math.max(MIN_ROOM_W, canvasWidth - 40))
    const h = DEFAULT_ROOM_H
    const slot = findFreeSlot(w, h, placed, canvasWidth)
    const pos: LayoutPosition = { x: slot.x, y: slot.y, w, h, rotation: 0 }
    result[room.id] = pos
    placed.push(pos)
  }

  for (const unit of standaloneUnits) {
    if (result[unit.id]) continue
    const w = Math.min(DEFAULT_UNIT_W, Math.max(MIN_UNIT_W, canvasWidth - 40))
    const h = DEFAULT_UNIT_H
    const slot = findFreeSlot(w, h, placed, canvasWidth)
    const pos: LayoutPosition = { x: slot.x, y: slot.y, w, h, rotation: 0 }
    result[unit.id] = pos
    placed.push(pos)
  }

  return result
}

type PointerStartState = {
  x: number
  y: number
  timestamp: number
  didDrag: boolean
}

type DragState = {
  id: string
  isZone: boolean
  mode: "move" | "resize"
  startX: number
  startY: number
  orig: LayoutPosition
  basePositions: Record<string, LayoutPosition>
  preDragDirtyIds: Set<string>
  moved: boolean
}

export function ResourceLayoutEditor({
  resources,
  pricingRules = [],
  roomNameWarnings,
  branchId = null,
  occupancySessions = {},
  occupiedCounts,
  nowMs,
  readOnly = false,
  isSaving = false,
  selectedId: controlledSelectedId,
  onSelectedIdChange,
  onSavePositions,
  onSelectResource,
  onDuplicateRoom,
  onDeleteResource,
  onCreateRoom,
  onCreateUnit,
}: {
  resources: ResourceRow[]
  pricingRules?: PricingRuleRecord[]
  roomNameWarnings?: Map<string, RoomNameWarning>
  branchId?: string | null
  occupancySessions?: Record<string, OccupancySession>
  occupiedCounts?: Record<string, number>
  nowMs?: number
  readOnly?: boolean
  isSaving?: boolean
  selectedId?: string | null
  onSelectedIdChange?: (id: string | null) => void
  onSavePositions?: (updates: LayoutUpdateItem[]) => Promise<void>
  onSelectResource?: (resource: ResourceRow) => void
  onDuplicateRoom?: (room: ResourceRow) => void
  onDeleteResource?: (resource: ResourceRow) => void
  onCreateRoom?: () => void
  onCreateUnit?: (parentId?: string, openBulk?: boolean) => void
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const roomRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const dragRef = useRef<DragState | null>(null)
  const pointerDownRef = useRef<PointerStartState | null>(null)
  const suppressClickRef = useRef(false)

  const [canvasWidth, setCanvasWidth] = useState(DEFAULT_CANVAS_WIDTH)
  const [draftPositions, setDraftPositions] = useState<Record<string, LayoutPosition>>({})
  const [draftParents, setDraftParents] = useState<
    Record<string, { value: string | null; baseParentId: string | null }>
  >({})
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(() => new Set())
  const [uncontrolledSelectedId, setUncontrolledSelectedId] = useState<string | null>(null)
  const [dropTargetRoomId, setDropTargetRoomId] = useState<string | null>(null)
  const [activeDragId, setActiveDragId] = useState<string | null>(null)
  const [dragGhost, setDragGhost] = useState<{
    name: string
    x: number
    y: number
    sourceRoomId: string | null
    targetRoomId: string | null
  } | null>(null)

  const selectedId =
    controlledSelectedId !== undefined ? controlledSelectedId : uncontrolledSelectedId
  const setSelectedId = (id: string | null) => {
    if (controlledSelectedId === undefined) {
      setUncontrolledSelectedId(id)
    }
    onSelectedIdChange?.(id)
  }

  useEffect(() => {
    const node = containerRef.current
    if (!node) return
    const updateWidth = () => {
      const next = Math.max(320, Math.floor(node.clientWidth))
      setCanvasWidth((prev) => (prev === next ? prev : next))
    }
    updateWidth()
    const observer = new ResizeObserver(updateWidth)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const resourceIds = useMemo(() => new Set(resources.map((r) => r.id)), [resources])
  const resourceById = useMemo(() => {
    const map = new Map<string, ResourceRow>()
    for (const r of resources) map.set(r.id, r)
    return map
  }, [resources])

  const effectiveParentMap = useMemo(() => {
    const map = new Map<string, string | null>()
    for (const r of resources) {
      if (r.is_zone) {
        map.set(r.id, null)
        continue
      }
      const draft = draftParents[r.id]
      if (draft && draft.baseParentId === (r.parent_id ?? null)) {
        const nextParent = draft.value
        map.set(r.id, nextParent && resourceIds.has(nextParent) ? nextParent : null)
      } else {
        map.set(r.id, r.parent_id && resourceIds.has(r.parent_id) ? r.parent_id : null)
      }
    }
    return map
  }, [resources, draftParents, resourceIds])

  const { rooms, standaloneUnits, childrenByRoom } = useMemo(() => {
    const rList: ResourceRow[] = []
    const sList: ResourceRow[] = []
    const map = new Map<string, ResourceRow[]>()

    for (const r of resources) {
      if (r.is_zone) {
        rList.push(r)
      } else {
        const pid = effectiveParentMap.get(r.id) ?? null
        if (pid) {
          const list = map.get(pid) ?? []
          list.push(r)
          map.set(pid, list)
        } else {
          sList.push(r)
        }
      }
    }
    return { rooms: rList, standaloneUnits: sList, childrenByRoom: map }
  }, [resources, effectiveParentMap])

  const initialPositions = useMemo(
    () => buildAutoPositions(resources, effectiveParentMap, canvasWidth, true),
    [resources, effectiveParentMap, canvasWidth],
  )

  const positions = useMemo(() => {
    const merged: Record<string, LayoutPosition> = { ...initialPositions }
    for (const [id, pos] of Object.entries(draftPositions)) {
      if (resourceIds.has(id)) {
        merged[id] = pos
      }
    }
    return merged
  }, [initialPositions, draftPositions, resourceIds])

  const activeDirtyCount = useMemo(() => {
    let count = 0
    for (const id of dirtyIds) {
      if (resourceIds.has(id)) count += 1
    }
    return count
  }, [dirtyIds, resourceIds])

  const { effectiveCanvasWidth, effectiveCanvasHeight } = useMemo(() => {
    let maxRight = canvasWidth
    let maxBottom = 0
    for (const r of [...rooms, ...standaloneUnits]) {
      const pos = positions[r.id]
      if (!pos) continue
      const renderedW = r.is_zone ? clamp(pos.w, MIN_ROOM_W, MAX_ROOM_W) : pos.w
      const renderedH = r.is_zone ? clamp(pos.h, MIN_ROOM_H, MAX_ROOM_H) : pos.h
      maxRight = Math.max(maxRight, pos.x + renderedW + 80)
      maxBottom = Math.max(maxBottom, pos.y + renderedH)
    }
    const snappedBottom = Math.ceil(maxBottom / GRID_SIZE) * GRID_SIZE
    return {
      effectiveCanvasWidth: maxRight,
      effectiveCanvasHeight: Math.max(MIN_CANVAS_HEIGHT, snappedBottom + CANVAS_BOTTOM_MARGIN),
    }
  }, [rooms, standaloneUnits, positions, canvasWidth])

  const warnedRooms = useMemo(() => {
    if (!roomNameWarnings || roomNameWarnings.size === 0) return []
    return rooms
      .map((room) => {
        const warning = roomNameWarnings.get(room.id)
        return warning ? { room, warning } : null
      })
      .filter((entry): entry is { room: ResourceRow; warning: RoomNameWarning } => entry !== null)
  }, [rooms, roomNameWarnings])

  function findHoveredRoom(clientX: number, clientY: number): string | null {
    for (const room of rooms) {
      const el = roomRefs.current[room.id]
      if (!el) continue
      const rect = el.getBoundingClientRect()
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        return room.id
      }
    }
    return null
  }

  function handlePointerDown(
    event: React.PointerEvent<HTMLElement>,
    resource: ResourceRow,
    mode: "move" | "resize",
  ) {
    if (readOnly) return
    event.stopPropagation()
    suppressClickRef.current = false
    pointerDownRef.current = {
      x: event.clientX,
      y: event.clientY,
      timestamp: event.timeStamp,
      didDrag: false,
    }
    const currentParent = effectiveParentMap.get(resource.id) ?? null
    const orig =
      positions[resource.id] ?? {
        x: 20,
        y: 20,
        w: resource.is_zone ? DEFAULT_ROOM_W : DEFAULT_UNIT_W,
        h: resource.is_zone ? DEFAULT_ROOM_H : DEFAULT_UNIT_H,
        rotation: 0,
      }
    const basePositions: Record<string, LayoutPosition> = {}
    for (const r of resources) {
      if (positions[r.id]) {
        basePositions[r.id] = { ...positions[r.id] }
      }
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      id: resource.id,
      isZone: resource.is_zone,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      orig: currentParent ? { ...orig } : orig,
      basePositions,
      preDragDirtyIds: new Set(dirtyIds),
      moved: false,
    }
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag || readOnly) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.hypot(dx, dy) > DRAG_CLICK_THRESHOLD_PX) {
      drag.moved = true
      if (pointerDownRef.current) pointerDownRef.current.didDrag = true
    }
    if (!drag.moved) return
    if (activeDragId !== drag.id) setActiveDragId(drag.id)

    const sourceRoomId = effectiveParentMap.get(drag.id) ?? null
    const isChild = sourceRoomId !== null
    if (!drag.isZone && drag.mode === "move") {
      const hoveredRoomId = findHoveredRoom(event.clientX, event.clientY)
      setDropTargetRoomId(hoveredRoomId)
      if (isChild) {
        const canvasRect = canvasRef.current?.getBoundingClientRect()
        const draggedUnit = resourceById.get(drag.id)
        if (canvasRect && draggedUnit) {
          setDragGhost({
            name: draggedUnit.name,
            x: event.clientX - canvasRect.left + 12,
            y: event.clientY - canvasRect.top - 16,
            sourceRoomId,
            targetRoomId: hoveredRoomId,
          })
        }
        return
      }
    }

    let next: LayoutPosition
    if (drag.mode === "move") {
      next = {
        ...drag.orig,
        x: Math.max(0, snap(drag.orig.x + dx)),
        y: Math.max(0, snap(drag.orig.y + dy)),
      }
    } else {
      const minW = drag.isZone ? MIN_ROOM_W : MIN_UNIT_W
      const minH = drag.isZone ? MIN_ROOM_H : MIN_UNIT_H
      const maxW = drag.isZone ? MAX_ROOM_W : 600
      const maxH = drag.isZone ? MAX_ROOM_H : 400
      next = {
        ...drag.orig,
        w: clamp(snap(drag.orig.w + dx), minW, maxW),
        h: clamp(snap(drag.orig.h + dy), minH, maxH),
      }
    }

    setDraftPositions((prev) => ({ ...prev, [drag.id]: next }))
    setDirtyIds((prev) => {
      const updated = new Set(prev)
      updated.add(drag.id)
      return updated
    })
  }

  function handlePointerCancel(event: React.PointerEvent<HTMLElement>) {
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore if capture was already released.
    }
    suppressClickRef.current = true
    pointerDownRef.current = null
    dragRef.current = null
    setDropTargetRoomId(null)
    setActiveDragId(null)
    setDragGhost(null)
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag) return
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore if capture was already released.
    }

    const startState = pointerDownRef.current
    const didDrag = Boolean(drag.moved || startState?.didDrag)
    const elapsedMs = startState ? event.timeStamp - startState.timestamp : 0
    const isLongPress = elapsedMs > MAX_CLICK_DURATION_MS
    const shouldSuppressClick = didDrag || isLongPress
    suppressClickRef.current = shouldSuppressClick

    const targetRoomId =
      !drag.isZone && drag.mode === "move" && didDrag
        ? findHoveredRoom(event.clientX, event.clientY)
        : null

    pointerDownRef.current = null
    dragRef.current = null
    setDropTargetRoomId(null)
    setActiveDragId(null)
    setDragGhost(null)

    if (!shouldSuppressClick) {
      setSelectedId(drag.id)
      const resource = resourceById.get(drag.id)
      if (resource) onSelectResource?.(resource)
      return
    }

    if (!drag.isZone && drag.mode === "move") {
      const prevParent = effectiveParentMap.get(drag.id) ?? null
      if (targetRoomId !== prevParent) {
        const baseParentId = resourceById.get(drag.id)?.parent_id ?? null
        setDraftParents((prev) => ({
          ...prev,
          [drag.id]: { value: targetRoomId, baseParentId },
        }))
        setDirtyIds((prev) => {
          const next = new Set(prev)
          next.add(drag.id)
          return next
        })
      }
    }
  }

  function handleAutoArrange() {
    if (readOnly) return
    const nextMap = buildAutoPositions(resources, effectiveParentMap, canvasWidth, false)
    const nextDirty = new Set(resources.map((r) => r.id))
    setDraftPositions(nextMap)
    setDirtyIds(nextDirty)
  }

  async function handleSave() {
    if (!onSavePositions || activeDirtyCount === 0) return
    const updates: LayoutUpdateItem[] = Array.from(dirtyIds)
      .filter((id) => resourceIds.has(id) && Boolean(positions[id]))
      .map((id) => {
        const item: LayoutUpdateItem = {
          id,
          layout_position: positions[id],
        }
        const resource = resourceById.get(id)
        const draftParent = draftParents[id]
        if (
          resource &&
          !resource.is_zone &&
          draftParent &&
          draftParent.baseParentId === (resource.parent_id ?? null)
        ) {
          item.parent_id = effectiveParentMap.get(id) ?? null
        }
        return item
      })
    try {
      await onSavePositions(updates)
      setDirtyIds(new Set())
      setDraftPositions({})
      setDraftParents({})
    } catch {
      // Preserve unsaved draft positions and dirtyIds so the user can retry.
    }
  }

  function handleCanvasBackgroundClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      setSelectedId(null)
    }
  }

  return (
    <div className="w-full max-w-none space-y-3">
      {!readOnly ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Move className="size-4 text-[#a21c78]" />
            <span>
              Freeform floor plan ({GRID_SIZE}px snap grid). Drag room headers anywhere or drop
              units across zones.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeDirtyCount > 0 ? (
              <Badge className="bg-[#F97316]/15 text-orange-700 tabular-nums hover:bg-[#F97316]/15 dark:text-orange-400">
                {activeDirtyCount} unsaved
              </Badge>
            ) : null}
            {onCreateRoom ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSaving}
                onClick={onCreateRoom}
                className="border-[#a21c78]/35 text-[#a21c78] hover:border-[#a21c78] hover:bg-[#a21c78]/10 dark:text-[#F0ABDC]"
              >
                <Plus className="size-3.5" />
                Add Room
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isSaving || resources.length === 0}
              onClick={handleAutoArrange}
              className="border-border"
            >
              <Grid3X3 className="size-3.5" />
              Auto-Arrange
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isSaving || activeDirtyCount === 0}
              onClick={() => void handleSave()}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              {isSaving ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              Save Layout
            </Button>
          </div>
        </div>
      ) : null}

      {warnedRooms.length > 0 ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-foreground"
        >
          <AlertTriangle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="font-medium">
            {warnedRooms.some((entry) => entry.warning.severity === "duplicate")
              ? "Duplicate or similar room names:"
              : "Similar room names detected:"}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {warnedRooms.map(({ room, warning }) => (
              <button
                key={room.id}
                type="button"
                title={warning.detailLabel}
                onClick={() => {
                  setSelectedId(room.id)
                  onSelectResource?.(room)
                }}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  warning.severity === "duplicate"
                    ? "border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive/15"
                    : "border-amber-500/50 bg-card text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
                }`}
              >
                {room.name}
                <span className="font-normal opacity-80">· {warning.badgeLabel}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div
        ref={containerRef}
        className="w-full max-w-none overflow-auto rounded-2xl border border-border bg-background p-2 sm:p-3"
      >
        <div
          ref={canvasRef}
          onClick={handleCanvasBackgroundClick}
          className="relative rounded-xl border border-border/80 bg-card/60"
          style={{
            width: effectiveCanvasWidth,
            height: effectiveCanvasHeight,
            backgroundImage:
              "radial-gradient(color-mix(in srgb, var(--foreground) 14%, transparent) 1px, transparent 1px)",
            backgroundSize: `${GRID_SIZE}px ${GRID_SIZE}px`,
          }}
        >
          {rooms.map((room) => {
            const pos = positions[room.id]
            if (!pos) return null
            const children = childrenByRoom.get(room.id) ?? []
            const operationalChildren = children.filter(
              (u) => u.operational_status !== "maintenance" && room.operational_status !== "maintenance",
            )
            const activeCount = operationalChildren.length
            const occupiedCount =
              occupiedCounts && room.id in occupiedCounts
                ? occupiedCounts[room.id]
                : branchId
                  ? operationalChildren.filter((u) => {
                      const session = occupancySessions[makeOccupancyKey(branchId, u.id)]
                      if (!session || session.status !== "occupied") return false
                      return !getRemainingMinutes(session, nowMs).isExpired
                    }).length
                  : 0
            const width = clamp(pos.w, MIN_ROOM_W, MAX_ROOM_W)
            const height = clamp(pos.h, MIN_ROOM_H, MAX_ROOM_H)
            const isMaint = room.operational_status === "maintenance"
            const isSelected = selectedId === room.id
            const isDragging = activeDragId === room.id
            const isDropTarget = dropTargetRoomId === room.id
            const roomBadge = getRoomWideDiscountBadge(room, pricingRules)
            const nameWarning = roomNameWarnings?.get(room.id) ?? null

            return (
              <div
                key={room.id}
                data-resource-card="true"
                ref={(el) => {
                  roomRefs.current[room.id] = el
                }}
                onPointerDown={(e) => {
                  suppressClickRef.current = false
                  pointerDownRef.current = {
                    x: e.clientX,
                    y: e.clientY,
                    timestamp: e.timeStamp,
                    didDrag: false,
                  }
                }}
                onPointerMove={(e) => {
                  const start = pointerDownRef.current
                  if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_CLICK_THRESHOLD_PX) {
                    start.didDrag = true
                  }
                }}
                onPointerCancel={() => {
                  pointerDownRef.current = null
                  suppressClickRef.current = true
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  const start = pointerDownRef.current
                  const shouldIgnore =
                    suppressClickRef.current ||
                    Boolean(start?.didDrag) ||
                    Boolean(start && e.timeStamp - start.timestamp > MAX_CLICK_DURATION_MS)
                  suppressClickRef.current = false
                  pointerDownRef.current = null
                  if (shouldIgnore) return
                  setSelectedId(room.id)
                  onSelectResource?.(room)
                }}
                style={{
                  left: pos.x,
                  top: pos.y,
                  width,
                  height,
                }}
                className={`group absolute flex select-none flex-col rounded-2xl border-2 p-3 transition-[box-shadow,border-color,background-color] ${
                  isDragging
                    ? "z-30 shadow-xl ring-2 ring-[#a21c78]/50"
                    : isSelected
                      ? "z-20 shadow-md"
                      : "z-10 shadow-sm"
                } ${
                  isDropTarget
                    ? "border-[#a21c78] bg-[#a21c78]/12 ring-2 ring-[#a21c78]/40"
                    : isSelected
                      ? "border-[#a21c78] bg-card ring-2 ring-[#a21c78]/30"
                      : isMaint
                        ? "border-[#F97316] bg-amber-500/[0.08]"
                        : "border-[#a21c78]/35 bg-card/95 backdrop-blur-xs"
                }`}
              >
                {/* Zone Floor-Plan Header (drag handle) */}
                <div
                  onPointerDown={(e) => handlePointerDown(e, room, "move")}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerCancel}
                  style={{ touchAction: readOnly ? "auto" : "none" }}
                  className={`mb-2.5 flex items-start justify-between gap-2 border-b border-border/80 pb-2 ${
                    readOnly ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Layers className="size-3.5 shrink-0 text-[#a21c78]" />
                      <span
                        title={nameWarning ? nameWarning.detailLabel : room.name}
                        className={`truncate text-xs font-bold tracking-tight ${
                          nameWarning?.severity === "duplicate"
                            ? "text-destructive"
                            : nameWarning?.severity === "similar"
                              ? "text-amber-700 dark:text-amber-400"
                              : "text-foreground"
                        }`}
                      >
                        {room.name}
                      </span>
                      {nameWarning ? (
                        <span
                          title={nameWarning.detailLabel}
                          className={`inline-flex shrink-0 ${
                            nameWarning.severity === "duplicate"
                              ? "text-destructive"
                              : "text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          <AlertTriangle className="size-3" />
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <Badge className="h-4 bg-muted px-1.5 text-[9px] font-medium text-foreground hover:bg-muted">
                        {readModeBadge(room)}
                      </Badge>
                      <Badge
                        className={`h-4 px-1.5 text-[9px] font-semibold tabular-nums ${
                          occupiedCount > 0
                            ? "bg-[#a21c78]/15 text-[#a21c78] hover:bg-[#a21c78]/15 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]"
                            : "bg-muted text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {occupiedCount}/{activeCount} occupied
                      </Badge>
                      <Badge
                        variant="outline"
                        className="h-4 border-border px-1.5 text-[9px] font-medium tabular-nums text-muted-foreground"
                      >
                        {activeCount}/{children.length} active
                      </Badge>
                      {nameWarning ? (
                        <Badge
                          title={nameWarning.detailLabel}
                          className={`h-4 px-1.5 text-[9px] font-semibold ${
                            nameWarning.severity === "duplicate"
                              ? "bg-destructive/15 text-destructive hover:bg-destructive/15"
                              : "bg-amber-500/20 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                          }`}
                        >
                          {nameWarning.badgeLabel}
                        </Badge>
                      ) : null}
                      {roomBadge ? (
                        <Badge
                          title={roomBadge.title}
                          className="h-4 bg-[#a21c78] px-1.5 text-[9px] font-semibold tabular-nums text-white hover:bg-[#a21c78]"
                        >
                          {roomBadge.label}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!readOnly && onDuplicateRoom ? (
                      <button
                        type="button"
                        aria-label={`Duplicate ${room.name}`}
                        title="Duplicate room"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          onDuplicateRoom(room)
                        }}
                        className="inline-flex size-5 items-center justify-center rounded text-muted-foreground opacity-100 transition-colors hover:bg-[#a21c78]/10 hover:text-[#a21c78] focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                      >
                        <Copy className="size-3.5" />
                      </button>
                    ) : null}
                    {!readOnly && onDeleteResource ? (
                      <button
                        type="button"
                        aria-label={`Delete ${room.name}`}
                        title="Delete Room"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          onDeleteResource(room)
                        }}
                        className="inline-flex size-5 items-center justify-center rounded text-muted-foreground opacity-100 transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    ) : null}
                    <span
                      title={isMaint ? "Out of Service" : "Active"}
                      className={`size-2 shrink-0 rounded-full ${
                        isMaint ? "bg-[#F97316]" : "bg-[#10B981]"
                      }`}
                    />
                  </div>
                </div>

                {/* Spatial Bay / Seat Grid + Prominent + Add Unit Slot */}
                <div className="grid flex-1 grid-cols-3 content-start gap-2 overflow-y-auto pr-0.5">
                  {children.map((unit) => {
                    const unitMaint = unit.operational_status === "maintenance" || isMaint
                    const unitSelected = selectedId === unit.id
                    const unitPrice = getEffectiveUnitPrice(unit, room, pricingRules)
                    const session = branchId
                      ? (occupancySessions[makeOccupancyKey(branchId, unit.id)] ?? null)
                      : null
                    const isOccupied = Boolean(session && session.status === "occupied" && !unitMaint)
                    const remaining = isOccupied ? getRemainingMinutes(session, nowMs) : null
                    const priceText =
                      unitPrice.effectiveRate !== unitPrice.baseRate
                        ? `${formatCompactPkr(unitPrice.effectiveRate)} (was ${formatCompactPkr(unitPrice.baseRate)})/hr`
                        : `${formatCurrency(unit.hourly_rate)}/hr`

                    return (
                      <div
                        key={unit.id}
                        data-resource-card="true"
                        title={`${unit.name} · ${unit.category ?? "Unit"} · ${priceText}${unitMaint ? " · Out of Service" : remaining ? ` · Occupied (${remaining.badgeLabel})` : " · Available"}`}
                        onPointerDown={(e) => handlePointerDown(e, unit, "move")}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={handlePointerCancel}
                        onClick={(e) => {
                          e.stopPropagation()
                          suppressClickRef.current = false
                        }}
                        style={{
                          minWidth: BAY_MIN_W - 12,
                          height: BAY_H + 8,
                          touchAction: readOnly ? "auto" : "none",
                        }}
                        className={`group/unit relative flex select-none flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1 text-center shadow-2xs transition-colors ${
                          readOnly ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
                        } ${
                          unitSelected
                            ? "border-[#a21c78] bg-[#a21c78]/10 ring-2 ring-[#a21c78]/35"
                            : unitMaint
                              ? "border-[#F97316]/70 bg-amber-500/10"
                              : remaining?.isOverdue
                                ? "border-destructive/70 bg-destructive/10"
                                : isOccupied
                                  ? "border-[#a21c78]/60 bg-[#a21c78]/[0.07]"
                                  : "border-border bg-background hover:border-[#a21c78]/50 hover:bg-[#a21c78]/[0.04]"
                        }`}
                      >
                        <span
                          className={`absolute right-1.5 top-1.5 size-1.5 rounded-full ${
                            unitMaint
                              ? "bg-[#F97316]"
                              : remaining?.isOverdue
                                ? "bg-destructive"
                                : isOccupied
                                  ? "bg-[#a21c78]"
                                  : "bg-[#10B981]"
                          }`}
                        />
                        <span className="max-w-full truncate text-[11px] font-bold leading-tight text-foreground">
                          {unit.name}
                        </span>
                        <span
                          className={`text-[9px] font-semibold tabular-nums ${
                            unitPrice.effectiveRate !== unitPrice.baseRate
                              ? "text-[#a21c78] dark:text-[#F0ABDC]"
                              : "text-muted-foreground"
                          }`}
                        >
                          {formatCompactPkr(unitPrice.effectiveRate)}/hr
                        </span>
                        {remaining ? (
                          <span
                            className={`rounded-full px-1.5 text-[8px] font-bold leading-tight tabular-nums text-white ${
                              remaining.isOverdue ? "bg-destructive" : "bg-[#a21c78]"
                            }`}
                          >
                            {remaining.badgeLabel}
                          </span>
                        ) : null}
                      </div>
                    )
                  })}

                  {!readOnly && onCreateUnit ? (
                    <button
                      type="button"
                      data-resource-card="true"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        onCreateUnit(room.id, false)
                      }}
                      style={{ height: BAY_H + 8 }}
                      className="flex flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-dashed border-[#a21c78]/35 bg-[#a21c78]/[0.03] px-1.5 py-1 text-[#a21c78] transition-colors hover:border-[#a21c78] hover:bg-[#a21c78]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78] dark:text-[#F0ABDC]"
                    >
                      <Plus className="size-4 stroke-[2.5]" />
                      <span className="text-[10px] font-semibold leading-none">Add Unit</span>
                    </button>
                  ) : null}
                </div>

                {!readOnly ? (
                  <div
                    onPointerDown={(e) => handlePointerDown(e, room, "resize")}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerCancel}
                    onClick={(e) => {
                      e.stopPropagation()
                      suppressClickRef.current = false
                    }}
                    title="Resize Room"
                    className="absolute bottom-1.5 right-1.5 size-3 cursor-nwse-resize rounded-sm border-b-2 border-r-2 border-[#a21c78]/70"
                  />
                ) : null}
              </div>
            )
          })}

          {standaloneUnits.map((unit) => {
            const pos = positions[unit.id]
            if (!pos) return null
            const isMaint = unit.operational_status === "maintenance"
            const isSelected = selectedId === unit.id
            const unitPrice = getEffectiveUnitPrice(unit, null, pricingRules)
            const session = branchId
              ? (occupancySessions[makeOccupancyKey(branchId, unit.id)] ?? null)
              : null
            const isOccupied = Boolean(session && session.status === "occupied" && !isMaint)
            const remaining = isOccupied ? getRemainingMinutes(session, nowMs) : null
            return (
              <div
                key={unit.id}
                data-resource-card="true"
                onPointerDown={(e) => handlePointerDown(e, unit, "move")}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onClick={(e) => {
                  e.stopPropagation()
                  suppressClickRef.current = false
                }}
                style={{
                  left: pos.x,
                  top: pos.y,
                  width: pos.w,
                  height: pos.h,
                  touchAction: readOnly ? "auto" : "none",
                }}
                className={`group absolute flex select-none flex-col justify-between rounded-xl border-2 p-2.5 transition-[box-shadow,border-color,background-color] ${
                  activeDragId === unit.id
                    ? "z-30 shadow-xl ring-2 ring-[#a21c78]/50"
                    : isSelected
                      ? "z-20 shadow-md"
                      : "z-10 shadow-sm"
                } ${
                  readOnly
                    ? "cursor-pointer hover:ring-2 hover:ring-[#a21c78]/40"
                    : "cursor-grab active:cursor-grabbing"
                } ${
                  isSelected
                    ? "border-[#a21c78] bg-card ring-2 ring-[#a21c78]/35"
                    : isMaint
                      ? "border-[#F97316] bg-amber-500/10 text-foreground"
                      : remaining?.isOverdue
                        ? "border-destructive bg-destructive/10 text-foreground"
                        : isOccupied
                          ? "border-[#a21c78]/70 bg-[#a21c78]/[0.06] text-foreground"
                          : "border-[#10B981]/60 bg-card text-foreground"
                }`}
              >
                <div className="flex items-start justify-between gap-1">
                  <span className="truncate text-xs font-bold leading-tight">{unit.name}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {!readOnly && onDeleteResource ? (
                      <button
                        type="button"
                        aria-label={`Delete ${unit.name}`}
                        title="Delete Unit / Court"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          onDeleteResource(unit)
                        }}
                        className="inline-flex size-5 items-center justify-center rounded text-muted-foreground opacity-100 transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    ) : null}
                    <span
                      className={`size-2 shrink-0 rounded-full ${
                        isMaint
                          ? "bg-[#F97316]"
                          : remaining?.isOverdue
                            ? "bg-destructive"
                            : isOccupied
                              ? "bg-[#a21c78]"
                              : "bg-[#10B981]"
                      }`}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
                  {remaining ? (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold tabular-nums text-white ${
                        remaining.isOverdue ? "bg-destructive" : "bg-[#a21c78]"
                      }`}
                    >
                      {remaining.badgeLabel}
                    </span>
                  ) : (
                    <span className="truncate">{unit.category ?? "Unit / Court"}</span>
                  )}
                  <span
                    className={`shrink-0 font-semibold tabular-nums ${
                      unitPrice.effectiveRate !== unitPrice.baseRate
                        ? "text-[#a21c78] dark:text-[#F0ABDC]"
                        : "text-foreground"
                    }`}
                  >
                    {formatCompactPkr(unitPrice.effectiveRate)}/hr
                  </span>
                </div>
                {!readOnly ? (
                  <div
                    onPointerDown={(e) => handlePointerDown(e, unit, "resize")}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerCancel}
                    onClick={(e) => {
                      e.stopPropagation()
                      suppressClickRef.current = false
                    }}
                    title="Resize"
                    className="absolute bottom-1 right-1 size-3 cursor-nwse-resize rounded-sm border-b-2 border-r-2 border-[#a21c78]/70"
                  />
                ) : null}
              </div>
            )
          })}

          {dragGhost ? (
            <div
              style={{ left: dragGhost.x, top: dragGhost.y }}
              className="pointer-events-none absolute z-50 flex items-center gap-1.5 rounded-lg border border-[#a21c78] bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground shadow-lg ring-2 ring-[#a21c78]/25"
            >
              <Move className="size-3 shrink-0 text-[#a21c78]" />
              <span>{dragGhost.name}</span>
              <span className="text-[10px] font-medium text-[#a21c78] dark:text-[#F0ABDC]">
                {dragGhost.targetRoomId === dragGhost.sourceRoomId
                  ? "· Drop on another room"
                  : dragGhost.targetRoomId
                    ? `→ ${resourceById.get(dragGhost.targetRoomId)?.name ?? "Room"}`
                    : "→ Standalone"}
              </span>
            </div>
          ) : null}

        </div>
      </div>
    </div>
  )
}
