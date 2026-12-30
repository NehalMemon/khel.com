import type { Json, ResourceRow } from "@/lib/database.types"
import type { LayoutPosition } from "@/components/partner/resource-layout-editor"
import {
  readPricingRulesFromResource,
  type ExtraMetaConfig,
  type ExtraMountTarget,
  type PricingRuleRecord,
  type PricingRuleTemplate,
} from "@/lib/partner-pricing"

const GRID_SIZE = 20

function snapToGrid(value: number): number {
  return Math.round(value / GRID_SIZE) * GRID_SIZE
}

export function normalizeRoomName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

function compactRoomName(name: string): string {
  return normalizeRoomName(name).replace(/\s+/g, "")
}

function splitTrailingNumber(normalized: string): { base: string; num: string } | null {
  const match = normalized.match(/^(.*?)\s*(\d+)$/)
  if (!match) return null
  const base = match[1].trim()
  if (!base) return null
  return { base, num: match[2] }
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length

  const prev = new Array<number>(b.length + 1)
  const curr = new Array<number>(b.length + 1)
  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j]
    }
  }

  return prev[b.length]
}

export function generateDuplicateRoomNames(
  sourceName: string,
  count: number,
  existingNames: string[],
): string[] {
  const safeCount = Math.max(1, Math.min(20, Math.floor(count) || 1))
  const trimmed = sourceName.trim() || "Room"
  const taken = new Set(existingNames.map(normalizeRoomName).filter(Boolean))
  taken.add(normalizeRoomName(trimmed))

  const trailingMatch = trimmed.match(/^(.*?)(\d+)$/)
  let prefix: string
  let nextNum: number
  let padWidth: number

  if (trailingMatch && trailingMatch[1].trim().length > 0) {
    prefix = trailingMatch[1]
    const rawNum = trailingMatch[2]
    nextNum = Number.parseInt(rawNum, 10) + 1
    padWidth = rawNum.length > 1 && rawNum.startsWith("0") ? rawNum.length : 0
  } else {
    prefix = `${trimmed} `
    nextNum = 2
    padWidth = 0
  }

  const generated: string[] = []
  while (generated.length < safeCount) {
    const numStr = padWidth > 0 ? String(nextNum).padStart(padWidth, "0") : String(nextNum)
    const candidate = `${prefix}${numStr}`
    const normalized = normalizeRoomName(candidate)
    if (!taken.has(normalized)) {
      generated.push(candidate)
      taken.add(normalized)
    }
    nextNum += 1
  }

  return generated
}

export type RoomNameWarningSeverity = "duplicate" | "similar"

export interface RoomNameConflict {
  id: string
  name: string
  severity: RoomNameWarningSeverity
}

export interface RoomNameWarning {
  severity: RoomNameWarningSeverity
  conflicts: RoomNameConflict[]
  badgeLabel: string
  detailLabel: string
}

export function detectRoomNameWarnings(rooms: ResourceRow[]): Map<string, RoomNameWarning> {
  const warningsById = new Map<string, RoomNameWarning>()
  const entries = rooms.map((room) => {
    const norm = normalizeRoomName(room.name)
    const compact = compactRoomName(room.name)
    const parts = splitTrailingNumber(norm)
    return { room, norm, compact, parts }
  })

  for (let i = 0; i < entries.length; i += 1) {
    const a = entries[i]
    if (!a.norm) continue

    const conflicts: RoomNameConflict[] = []

    for (let j = 0; j < entries.length; j += 1) {
      if (i === j) continue
      const b = entries[j]
      if (!b.norm) continue

      if (a.norm === b.norm || a.compact === b.compact) {
        conflicts.push({ id: b.room.id, name: b.room.name, severity: "duplicate" })
        continue
      }

      if (a.parts && b.parts && a.parts.base === b.parts.base && a.parts.num !== b.parts.num) {
        continue
      }
      if (
        (a.parts && a.parts.base === b.norm) ||
        (b.parts && b.parts.base === a.norm)
      ) {
        continue
      }

      const minLen = Math.min(a.norm.length, b.norm.length)
      const normDist = minLen >= 4 ? levenshteinDistance(a.norm, b.norm) : Number.POSITIVE_INFINITY
      const compactMinLen = Math.min(a.compact.length, b.compact.length)
      const compactDist =
        compactMinLen >= 4 ? levenshteinDistance(a.compact, b.compact) : Number.POSITIVE_INFINITY

      if (normDist <= 2 || compactDist <= 1) {
        conflicts.push({ id: b.room.id, name: b.room.name, severity: "similar" })
      }
    }

    if (conflicts.length === 0) continue

    const hasDuplicate = conflicts.some((c) => c.severity === "duplicate")
    const severity: RoomNameWarningSeverity = hasDuplicate ? "duplicate" : "similar"
    const primaryNames = conflicts
      .filter((c) => c.severity === severity)
      .map((c) => `'${c.name}'`)
    const uniqueNames = Array.from(new Set(primaryNames))
    const badgeLabel =
      severity === "duplicate" ? "Duplicate name" : `Similar to ${uniqueNames[0]}`
    const detailLabel =
      severity === "duplicate"
        ? `Matches ${uniqueNames.join(", ")}`
        : `Very similar to ${uniqueNames.join(", ")}`

    warningsById.set(a.room.id, {
      severity,
      conflicts,
      badgeLabel,
      detailLabel,
    })
  }

  return warningsById
}

function rectsOverlap(a: LayoutPosition, b: LayoutPosition, padding = 20): boolean {
  return !(
    a.x + a.w + padding <= b.x ||
    b.x + b.w + padding <= a.x ||
    a.y + a.h + padding <= b.y ||
    b.y + b.h + padding <= a.y
  )
}

export function findDuplicateRoomSlot(
  sourcePos: LayoutPosition,
  placed: LayoutPosition[],
  canvasWidth = 960,
): LayoutPosition {
  const w = snapToGrid(Math.max(200, sourcePos.w))
  const h = snapToGrid(Math.max(160, sourcePos.h))
  const maxX = Math.max(20, canvasWidth - w - 20)

  const candidates: Array<{ x: number; y: number }> = [
    { x: snapToGrid(sourcePos.x + w + 20), y: snapToGrid(sourcePos.y) },
    { x: snapToGrid(sourcePos.x), y: snapToGrid(sourcePos.y + h + 20) },
  ]

  for (const c of candidates) {
    if (c.x >= 0 && c.x <= maxX && c.y >= 0) {
      const rect: LayoutPosition = { x: c.x, y: c.y, w, h, rotation: 0 }
      if (!placed.some((existing) => rectsOverlap(rect, existing))) {
        return rect
      }
    }
  }

  for (let y = 20; y < 8000; y += GRID_SIZE) {
    for (let x = 20; x <= maxX; x += GRID_SIZE) {
      const rect: LayoutPosition = { x, y, w, h, rotation: 0 }
      if (!placed.some((existing) => rectsOverlap(rect, existing))) {
        return rect
      }
    }
  }

  const maxBottom = placed.reduce((max, rect) => Math.max(max, rect.y + rect.h), 0)
  return { x: 20, y: Math.ceil(maxBottom / GRID_SIZE) * GRID_SIZE + 20, w, h, rotation: 0 }
}

function makeClonedRuleId(sourceId: string): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${sourceId}-dup-${Date.now().toString(36)}-${rand}`
}

export function buildClonedPricingRulesForResource(
  sourceResource: ResourceRow,
  newResourceId: string,
  newRoomId: string,
  templateIds?: ReadonlySet<string>,
): PricingRuleRecord[] {
  const rules = readPricingRulesFromResource(sourceResource)
  return rules.map((rule) => ({
    ...rule,
    id: templateIds?.has(rule.id) ? rule.id : makeClonedRuleId(rule.id),
    resourceId: newResourceId,
    roomId: newRoomId,
    targetScope: sourceResource.is_zone ? "entire_room" : "unit",
  }))
}

export function buildCleanClonedMetadata(
  sourceResource: ResourceRow,
  bookingMode: string | null,
  clonedRules: PricingRuleRecord[] | null,
): Json {
  const sourceMeta =
    sourceResource.metadata &&
    typeof sourceResource.metadata === "object" &&
    !Array.isArray(sourceResource.metadata)
      ? { ...(sourceResource.metadata as Record<string, Json>) }
      : {}

  delete sourceMeta.maintenance_reason
  delete sourceMeta.pricing_rules

  if (sourceResource.is_zone && bookingMode) {
    sourceMeta.booking_mode = bookingMode
  }

  if (clonedRules && clonedRules.length > 0) {
    sourceMeta.pricing_rules = clonedRules as unknown as Json
  }

  return sourceMeta
}

export interface RoomCloneMapping {
  sourceRoomId: string
  newRoomId: string
  unitIdMap: Map<string, string>
}

export function appendClonesToPricingTemplates(
  templates: PricingRuleTemplate[],
  mappings: RoomCloneMapping[],
): { next: PricingRuleTemplate[]; changed: boolean } {
  let changed = false
  const next = templates.map((template) => {
    const addedIds = new Set<string>(template.assignedIds)
    const beforeSize = addedIds.size

    if (template.scope === "room") {
      for (const mapping of mappings) {
        if (template.assignedIds.includes(mapping.sourceRoomId)) {
          addedIds.add(mapping.newRoomId)
        }
      }
    } else {
      for (const mapping of mappings) {
        for (const [sourceUnitId, newUnitId] of mapping.unitIdMap.entries()) {
          if (template.assignedIds.includes(sourceUnitId)) {
            addedIds.add(newUnitId)
          }
        }
      }
    }

    if (addedIds.size === beforeSize) return template
    changed = true
    return {
      ...template,
      assignedIds: Array.from(addedIds),
      updatedAt: new Date().toISOString(),
    }
  })

  return { next, changed }
}

export function computeClonedExtraMounts(
  sourceConfig: ExtraMetaConfig | undefined,
  existingResourceIds: string[],
  mappings: RoomCloneMapping[],
): { nextMounts: ExtraMountTarget[]; nextResourceIds: string[]; changed: boolean } {
  const nextResourceSet = new Set(existingResourceIds)
  const existingMounts = sourceConfig?.mounts ?? []
  const nextMounts: ExtraMountTarget[] = existingMounts.map((m) => ({
    ...m,
    unitIds: m.unitIds ? [...m.unitIds] : undefined,
  }))
  let changed = false

  for (const mapping of mappings) {
    const hasWholeRoomMount =
      existingMounts.some((m) => m.roomId === mapping.sourceRoomId && m.mode === "room") ||
      existingResourceIds.includes(mapping.sourceRoomId)

    if (hasWholeRoomMount) {
      if (!nextResourceSet.has(mapping.newRoomId)) {
        nextResourceSet.add(mapping.newRoomId)
        changed = true
      }
      if (!nextMounts.some((m) => m.roomId === mapping.newRoomId && m.mode === "room")) {
        nextMounts.push({ roomId: mapping.newRoomId, mode: "room" })
        changed = true
      }
      continue
    }

    const matchingSourceUnitIds: string[] = []
    const roomUnitMount = existingMounts.find(
      (m) => m.roomId === mapping.sourceRoomId && m.mode === "units",
    )
    if (roomUnitMount?.unitIds) {
      for (const id of roomUnitMount.unitIds) {
        if (mapping.unitIdMap.has(id)) matchingSourceUnitIds.push(id)
      }
    }
    for (const id of existingResourceIds) {
      if (mapping.unitIdMap.has(id) && !matchingSourceUnitIds.includes(id)) {
        matchingSourceUnitIds.push(id)
      }
    }

    if (matchingSourceUnitIds.length > 0) {
      const clonedUnitIds = matchingSourceUnitIds
        .map((id) => mapping.unitIdMap.get(id))
        .filter((id): id is string => Boolean(id))

      for (const clonedId of clonedUnitIds) {
        if (!nextResourceSet.has(clonedId)) {
          nextResourceSet.add(clonedId)
          changed = true
        }
      }

      if (!nextMounts.some((m) => m.roomId === mapping.newRoomId && m.mode === "units")) {
        nextMounts.push({
          roomId: mapping.newRoomId,
          mode: "units",
          unitIds: clonedUnitIds,
        })
        changed = true
      }
    }
  }

  return {
    nextMounts,
    nextResourceIds: Array.from(nextResourceSet),
    changed,
  }
}
