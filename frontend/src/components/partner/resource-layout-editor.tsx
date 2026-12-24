"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Grid3X3, Layers, LoaderCircle, Move, Plus, Save, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { Json, ResourceRow } from "@/lib/database.types"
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
const COLLISION_GAP = GRID_SIZE
const DEFAULT_CANVAS_WIDTH = 960
const MIN_CANVAS_HEIGHT = 560
const DEFAULT_ROOM_W = 320
const DEFAULT_ROOM_H = 220
const DEFAULT_UNIT_W = 180
const DEFAULT_UNIT_H = 80
const UNIT_W = 132
const UNIT_H = 64
const MIN_ROOM_W = Math.ceil(DEFAULT_ROOM_W / 1.5 / GRID_SIZE) * GRID_SIZE
const MAX_ROOM_W = Math.floor((DEFAULT_ROOM_W * 1.5) / GRID_SIZE) * GRID_SIZE
const MIN_ROOM_H = Math.ceil(DEFAULT_ROOM_H / 1.5 / GRID_SIZE) * GRID_SIZE
const MAX_ROOM_H = Math.floor((DEFAULT_ROOM_H * 1.5) / GRID_SIZE) * GRID_SIZE
const MIN_UNIT_W = 110
const MIN_UNIT_H = 56

function snap(value: number): number {
  return Math.round(value / GRID_SIZE) * GRID_SIZE
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

function rectsOverlap(a: LayoutPosition, b: LayoutPosition, padding = 12): boolean {
  return !(
    a.x + a.w + padding <= b.x ||
    b.x + b.w + padding <= a.x ||
    a.y + a.h + padding <= b.y ||
    b.y + b.h + padding <= a.y
  )
}

function resolveRoomCollisions(
  anchorId: string,
  anchorPos: LayoutPosition,
  roomIds: string[],
  basePositions: Record<string, LayoutPosition>,
  canvasWidth: number,
  gap = COLLISION_GAP,
): Record<string, LayoutPosition> {
  const nextMap: Record<string, LayoutPosition> = {}
  for (const id of roomIds) {
    if (basePositions[id]) nextMap[id] = { ...basePositions[id] }
  }
  nextMap[anchorId] = { ...anchorPos }

  const queue: string[] = [anchorId]
  const maxIterations = Math.max(60, roomIds.length * roomIds.length * 4)
  let iterations = 0

  while (queue.length > 0 && iterations < maxIterations) {
    iterations += 1
    const moverId = queue.shift()!
    const mover = nextMap[moverId]
    if (!mover) continue

    const sortedOthers = roomIds
      .filter((id) => id !== moverId && id !== anchorId && Boolean(nextMap[id]))
      .sort((a, b) => {
        const pa = nextMap[a]
        const pb = nextMap[b]
        if (pa.y !== pb.y) return pa.y - pb.y
        if (pa.x !== pb.x) return pa.x - pb.x
        return a.localeCompare(b)
      })

    for (const otherId of sortedOthers) {
      const other = nextMap[otherId]
      if (!other || !rectsOverlap(mover, other, gap)) continue

      const overlapRight = mover.x + mover.w + gap - other.x
      const overlapDown = mover.y + mover.h + gap - other.y
      const pushRightX = snap(mover.x + mover.w + gap)
      const pushDownY = snap(mover.y + mover.h + gap)
      const canPushRight = pushRightX + other.w <= canvasWidth

      let pushed: LayoutPosition
      if (other.y > mover.y && overlapDown <= overlapRight) {
        pushed = { ...other, y: Math.max(other.y, pushDownY) }
      } else if (canPushRight) {
        pushed = { ...other, x: pushRightX }
      } else {
        pushed = { ...other, y: Math.max(other.y, pushDownY) }
      }

      if (pushed.x !== other.x || pushed.y !== other.y) {
        nextMap[otherId] = pushed
        queue.push(otherId)
      }
    }
  }

  return nextMap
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
        x: clamp(existing.x, 0, Math.max(0, canvasWidth - w)),
        y: Math.max(0, existing.y),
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
  readOnly = false,
  isSaving = false,
  selectedId: controlledSelectedId,
  onSelectedIdChange,
  onSavePositions,
  onSelectResource,
  onDeleteResource,
  onCreateRoom,
  onCreateUnit,
}: {
  resources: ResourceRow[]
  readOnly?: boolean
  isSaving?: boolean
  selectedId?: string | null
  onSelectedIdChange?: (id: string | null) => void
  onSavePositions?: (updates: LayoutUpdateItem[]) => Promise<void>
  onSelectResource?: (resource: ResourceRow) => void
  onDeleteResource?: (resource: ResourceRow) => void
  onCreateRoom?: () => void
  onCreateUnit?: (parentId?: string, openBulk?: boolean) => void
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const roomRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const dragRef = useRef<DragState | null>(null)

  const [canvasWidth, setCanvasWidth] = useState(DEFAULT_CANVAS_WIDTH)
  const [draftPositions, setDraftPositions] = useState<Record<string, LayoutPosition>>({})
  const [draftParents, setDraftParents] = useState<
    Record<string, { value: string | null; baseParentId: string | null }>
  >({})
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(() => new Set())
  const [uncontrolledSelectedId, setUncontrolledSelectedId] = useState<string | null>(null)
  const [dropTargetRoomId, setDropTargetRoomId] = useState<string | null>(null)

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

    const active = readOnly
      ? resources.filter((r) => parseLayoutPosition(r.layout_position) !== null)
      : resources

    for (const r of active) {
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
  }, [resources, effectiveParentMap, readOnly])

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

  const effectiveCanvasHeight = useMemo(() => {
    let maxBottom = MIN_CANVAS_HEIGHT
    for (const r of [...rooms, ...standaloneUnits]) {
      const pos = positions[r.id]
      if (pos) maxBottom = Math.max(maxBottom, pos.y + pos.h + 40)
    }
    return maxBottom
  }, [rooms, standaloneUnits, positions])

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
    const currentParent = effectiveParentMap.get(resource.id) ?? null
    const orig =
      positions[resource.id] ?? {
        x: 20,
        y: 20,
        w: resource.is_zone ? 280 : 180,
        h: resource.is_zone ? 160 : 80,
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
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true
    }
    if (!drag.moved) return

    if (!drag.isZone && drag.mode === "move") {
      setDropTargetRoomId(findHoveredRoom(event.clientX, event.clientY))
    }

    const isChild = (effectiveParentMap.get(drag.id) ?? null) !== null
    if (isChild && drag.mode === "move") {
      return
    }

    let next: LayoutPosition
    if (drag.mode === "move") {
      const maxX = Math.max(0, snap(canvasWidth - drag.orig.w))
      const maxY = Math.max(0, snap(effectiveCanvasHeight - drag.orig.h + 120))
      next = {
        ...drag.orig,
        x: clamp(snap(drag.orig.x + dx), 0, maxX),
        y: clamp(snap(drag.orig.y + dy), 0, maxY),
      }
    } else {
      const minW = drag.isZone ? MIN_ROOM_W : MIN_UNIT_W
      const minH = drag.isZone ? MIN_ROOM_H : MIN_UNIT_H
      const maxW = drag.isZone
        ? Math.min(MAX_ROOM_W, Math.max(minW, Math.floor((canvasWidth - drag.orig.x) / GRID_SIZE) * GRID_SIZE))
        : Math.max(minW, Math.floor((canvasWidth - drag.orig.x) / GRID_SIZE) * GRID_SIZE)
      const maxH = drag.isZone ? MAX_ROOM_H : Math.max(minH, 400)
      next = {
        ...drag.orig,
        w: clamp(snap(drag.orig.w + dx), minW, maxW),
        h: clamp(snap(drag.orig.h + dy), minH, maxH),
      }
    }

    if (drag.isZone) {
      const roomIds = rooms.map((r) => r.id)
      const resolved = resolveRoomCollisions(
        drag.id,
        next,
        roomIds,
        drag.basePositions,
        canvasWidth,
        COLLISION_GAP,
      )
      setDraftPositions((prev) => ({ ...prev, ...resolved }))
      const nextDirty = new Set(drag.preDragDirtyIds)
      for (const id of roomIds) {
        const before = drag.basePositions[id]
        const after = resolved[id]
        if (
          after &&
          (!before ||
            before.x !== after.x ||
            before.y !== after.y ||
            before.w !== after.w ||
            before.h !== after.h)
        ) {
          nextDirty.add(id)
        }
      }
      setDirtyIds(nextDirty)
      return
    }

    setDraftPositions((prev) => ({ ...prev, [drag.id]: next }))
    setDirtyIds((prev) => {
      const updated = new Set(prev)
      updated.add(drag.id)
      return updated
    })
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag) return
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore if capture was already released.
    }

    const wasClick = !drag.moved
    const targetRoomId = !drag.isZone && drag.mode === "move" && drag.moved
      ? findHoveredRoom(event.clientX, event.clientY)
      : null

    dragRef.current = null
    setDropTargetRoomId(null)

    if (wasClick) {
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
    await onSavePositions(updates)
    setDirtyIds(new Set())
    setDraftPositions({})
    setDraftParents({})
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
            <Move className="size-4 text-primary" />
            <span>
              Drag Rooms or Units ({GRID_SIZE}px grid). Drop a Unit inside a Room to assign it, or
              outside to make it standalone.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeDirtyCount > 0 ? (
              <Badge className="bg-[#F97316]/15 text-orange-700 dark:text-orange-400 hover:bg-[#F97316]/15 tabular-nums">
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
                className="border-border bg-card"
              >
                <Plus className="size-3.5" />
                New Room
              </Button>
            ) : null}
            {onCreateUnit ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSaving}
                onClick={() => onCreateUnit(undefined, false)}
                className="border-border bg-card"
              >
                <Plus className="size-3.5" />
                Add Unit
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
              className="bg-primary text-primary-foreground hover:bg-primary/90"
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

      <div
        ref={containerRef}
        className="w-full max-w-none overflow-x-auto rounded-2xl border border-border bg-background p-2 sm:p-3"
      >
          <div
            ref={canvasRef}
            onClick={handleCanvasBackgroundClick}
            className="relative w-full max-w-none rounded-xl border border-border bg-card"
            style={{
              minWidth: "100%",
              height: effectiveCanvasHeight,
              backgroundImage:
                "linear-gradient(to right, color-mix(in srgb, var(--border) 65%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, var(--border) 65%, transparent) 1px, transparent 1px)",
              backgroundSize: `${GRID_SIZE}px ${GRID_SIZE}px`,
            }}
          >
            {rooms.map((room) => {
              const pos = positions[room.id]
              if (!pos) return null
              const children = childrenByRoom.get(room.id) ?? []
              const width = Math.min(clamp(pos.w, MIN_ROOM_W, MAX_ROOM_W), canvasWidth)
              const height = clamp(pos.h, MIN_ROOM_H, MAX_ROOM_H)
              const isMaint = room.operational_status === "maintenance"
              const isSelected = selectedId === room.id
              const isDropTarget = dropTargetRoomId === room.id

              return (
                <div
                  key={room.id}
                  data-resource-card="true"
                  ref={(el) => {
                    roomRefs.current[room.id] = el
                  }}
                  onPointerDown={(e) => handlePointerDown(e, room, "move")}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    left: Math.min(pos.x, Math.max(0, canvasWidth - width)),
                    top: pos.y,
                    width,
                    height,
                    touchAction: readOnly ? "auto" : "none",
                  }}
                  className={`group absolute flex select-none flex-col rounded-2xl border-2 p-2.5 shadow-xs transition-all ${
                    readOnly
                      ? "cursor-pointer hover:ring-2 hover:ring-primary/40"
                      : "cursor-grab active:cursor-grabbing"
                  } ${
                    isDropTarget
                      ? "border-primary bg-primary/10 ring-2 ring-primary/40"
                      : isSelected
                        ? "border-primary bg-primary/5 ring-2 ring-primary/30"
                        : isMaint
                          ? "border-[#F97316] bg-amber-500/10"
                          : "border-primary/45 bg-primary-soft/60"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2 border-b border-primary/15 pb-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Layers className="size-3.5 shrink-0 text-primary" />
                      <span className="truncate text-xs font-semibold text-foreground">
                        {room.name}
                      </span>
                      <Badge className="h-4 bg-primary/10 px-1.5 text-[10px] text-primary hover:bg-primary/10 tabular-nums">
                        {children.length}
                      </Badge>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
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
                        className={`size-2 shrink-0 rounded-full ${
                          isMaint ? "bg-[#F97316]" : "bg-[#10B981]"
                        }`}
                      />
                    </div>
                  </div>

                  {children.length === 0 ? (
                    <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-primary/25 text-[11px] text-muted-foreground">
                      Drop Units here or use + Add Unit
                    </div>
                  ) : (
                    <div className="flex flex-1 flex-wrap content-start gap-2 overflow-y-auto pr-0.5">
                      {children.map((unit) => {
                        const unitMaint = unit.operational_status === "maintenance" || isMaint
                        const unitSelected = selectedId === unit.id
                        return (
                          <div
                            key={unit.id}
                            data-resource-card="true"
                            onPointerDown={(e) => handlePointerDown(e, unit, "move")}
                            onPointerMove={handlePointerMove}
                            onPointerUp={handlePointerUp}
                            style={{ width: UNIT_W, minHeight: UNIT_H, touchAction: readOnly ? "auto" : "none" }}
                            className={`group/unit flex select-none flex-col justify-between rounded-xl border p-2 text-left shadow-xs ${
                              readOnly ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
                            } ${
                              unitSelected
                                ? "border-primary bg-card ring-2 ring-primary/35"
                                : unitMaint
                                  ? "border-[#F97316] bg-amber-500/10"
                                  : "border-[#10B981]/60 bg-card"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1">
                              <span className="truncate text-[11px] font-semibold text-foreground">
                                {unit.name}
                              </span>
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
                                    className="inline-flex size-4 items-center justify-center rounded text-muted-foreground/80 opacity-100 hover:bg-destructive/10 hover:text-destructive sm:opacity-0 sm:group-hover/unit:opacity-100"
                                  >
                                    <Trash2 className="size-3" />
                                  </button>
                                ) : null}
                                <span
                                  className={`size-1.5 rounded-full ${
                                    unitMaint ? "bg-[#F97316]" : "bg-[#10B981]"
                                  }`}
                                />
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
                              <span className="truncate">{unit.category ?? "Unit"}</span>
                              <span className="shrink-0 font-semibold tabular-nums text-primary">
                                {formatCurrency(unit.hourly_rate)}/hr
                              </span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {!readOnly ? (
                    <div
                      onPointerDown={(e) => handlePointerDown(e, room, "resize")}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      title="Resize Room"
                      className="absolute bottom-1.5 right-1.5 size-3 cursor-nwse-resize rounded-sm border-b-2 border-r-2 border-primary/70"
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
              return (
                <div
                  key={unit.id}
                  data-resource-card="true"
                  onPointerDown={(e) => handlePointerDown(e, unit, "move")}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    left: Math.min(pos.x, Math.max(0, canvasWidth - pos.w)),
                    top: pos.y,
                    width: Math.min(pos.w, canvasWidth),
                    height: pos.h,
                    touchAction: readOnly ? "auto" : "none",
                  }}
                  className={`group absolute flex select-none flex-col justify-between rounded-xl border p-2.5 shadow-xs transition-shadow ${
                    readOnly
                      ? "cursor-pointer hover:ring-2 hover:ring-primary/40"
                      : "cursor-grab active:cursor-grabbing active:shadow-md"
                  } ${
                    isSelected
                      ? "border-primary bg-card ring-2 ring-primary/35"
                      : isMaint
                        ? "border-[#F97316] bg-amber-500/10 text-foreground"
                        : "border-[#10B981]/60 bg-emerald-500/10 text-foreground"
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className="truncate text-xs font-semibold leading-tight">{unit.name}</span>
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
                          isMaint ? "bg-[#F97316]" : "bg-[#10B981]"
                        }`}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
                    <span className="truncate">{unit.category ?? "Unit / Court"}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-primary">
                      {formatCurrency(unit.hourly_rate)}/hr
                    </span>
                  </div>
                  {!readOnly ? (
                    <div
                      onPointerDown={(e) => handlePointerDown(e, unit, "resize")}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      title="Resize"
                      className="absolute bottom-1 right-1 size-3 cursor-nwse-resize rounded-sm border-b-2 border-r-2 border-primary/70"
                    />
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
    </div>
  )
}
