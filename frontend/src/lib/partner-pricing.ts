import type { Json, ResourceRow } from "@/lib/database.types"
import type { VenueExtraWithResources } from "@/lib/queries/partner"

export const STANDALONE_ROOM_KEY = "__standalone__"

export type PricingRuleType = "base" | "peak" | "bundle" | "discount"
export type PricingTargetScope = "entire_room" | "unit"
export type DiscountMode = "fixed" | "percent"
export type TemplateRuleScope = "room" | "unit"

export interface PricingRuleRecord {
  id: string
  resourceId: string
  roomId?: string
  targetScope?: PricingTargetScope
  name: string
  type: PricingRuleType
  rate: number
  adjustmentType?: "rate" | "flat_discount" | "percent_discount"
  days: string[]
  startTime: string
  endTime: string
  isActive: boolean
}

export interface PricingRuleTemplate {
  id: string
  venueId: string
  name: string
  type: PricingRuleType
  discountMode: DiscountMode
  value: number
  scope: TemplateRuleScope
  assignedIds: string[]
  days: string[]
  startTime: string
  endTime: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface AppliedPricingRule {
  rule: PricingRuleRecord
  source: "direct" | "room"
}

export interface EffectiveUnitPrice {
  baseRate: number
  effectiveRate: number
  hasDiscount: boolean
  hasRateOverride: boolean
  discountAmount: number
  appliedRules: AppliedPricingRule[]
}

const TEMPLATE_STORAGE_PREFIX = "khel:pricing-rule-templates:"

export function isDiscountRule(rule: PricingRuleRecord): boolean {
  return (
    rule.type === "discount" ||
    rule.adjustmentType === "flat_discount" ||
    rule.adjustmentType === "percent_discount"
  )
}

export function isPercentDiscountRule(rule: PricingRuleRecord): boolean {
  return rule.adjustmentType === "percent_discount"
}

export function formatCompactPkr(amount: number): string {
  const rounded = Math.round(amount)
  return `Rs ${rounded.toLocaleString("en-PK")}`
}

export function formatRuleValueBadge(rule: PricingRuleRecord): string {
  if (isPercentDiscountRule(rule)) {
    return `-${Math.round(rule.rate)}% off`
  }
  if (isDiscountRule(rule)) {
    return `-${formatCompactPkr(rule.rate)} off`
  }
  return `${formatCompactPkr(rule.rate)}/hr`
}

export function formatTemplateValueBadge(template: PricingRuleTemplate): string {
  if (template.type === "discount") {
    return template.discountMode === "percent"
      ? `-${Math.round(template.value)}% off`
      : `-${formatCompactPkr(template.value)} off`
  }
  if (template.type === "bundle") {
    return `${formatCompactPkr(template.value)} pkg`
  }
  return `${formatCompactPkr(template.value)}/hr`
}

export function toPricingRuleRecord(
  template: PricingRuleTemplate,
  resourceId: string,
  roomId?: string,
): PricingRuleRecord {
  const adjustmentType: PricingRuleRecord["adjustmentType"] =
    template.type === "discount"
      ? template.discountMode === "percent"
        ? "percent_discount"
        : "flat_discount"
      : "rate"

  return {
    id: template.id,
    resourceId,
    roomId: template.scope === "room" ? resourceId : (roomId ?? STANDALONE_ROOM_KEY),
    targetScope: template.scope === "room" ? "entire_room" : "unit",
    name: template.name,
    type: template.type,
    rate: template.value,
    adjustmentType,
    days: template.days,
    startTime: template.startTime,
    endTime: template.endTime,
    isActive: template.isActive,
  }
}

export function readPricingTemplates(venueId: string | null | undefined): PricingRuleTemplate[] {
  if (!venueId || typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(`${TEMPLATE_STORAGE_PREFIX}${venueId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === "object" && !Array.isArray(item)),
      )
      .map((item): PricingRuleTemplate => {
        const type: PricingRuleType =
          item.type === "peak" || item.type === "bundle" || item.type === "base"
            ? item.type
            : "discount"
        const discountMode: DiscountMode = item.discountMode === "percent" ? "percent" : "fixed"
        const scope: TemplateRuleScope = item.scope === "room" ? "room" : "unit"
        return {
          id: String(item.id ?? ""),
          venueId: String(item.venueId ?? venueId),
          name: String(item.name ?? "Discount"),
          type,
          discountMode,
          value: Number(item.value ?? 0),
          scope,
          assignedIds: Array.isArray(item.assignedIds)
            ? item.assignedIds.map(String).filter(Boolean)
            : [],
          days: Array.isArray(item.days)
            ? item.days.map(String)
            : ["Mon", "Tue", "Wed", "Thu", "Fri"],
          startTime: String(item.startTime ?? "18:00"),
          endTime: String(item.endTime ?? "23:00"),
          isActive: item.isActive !== false,
          createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
          updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : new Date().toISOString(),
        }
      })
      .filter((t) => Boolean(t.id))
  } catch {
    return []
  }
}

export function writePricingTemplates(venueId: string, templates: PricingRuleTemplate[]): void {
  if (typeof window === "undefined" || !venueId) return
  try {
    window.localStorage.setItem(`${TEMPLATE_STORAGE_PREFIX}${venueId}`, JSON.stringify(templates))
  } catch {
    // Ignore storage quota errors.
  }
}

export function readPricingRulesFromResource(resource: ResourceRow): PricingRuleRecord[] {
  const m = resource.metadata
  if (!m || typeof m !== "object" || Array.isArray(m)) return []
  const raw = (m as Record<string, Json | undefined>).pricing_rules
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, Json> =>
      Boolean(item && typeof item === "object" && !Array.isArray(item)),
    )
    .map((item): PricingRuleRecord => {
      const ruleType: PricingRuleType =
        item.type === "peak" || item.type === "bundle" || item.type === "discount"
          ? item.type
          : "base"
      const inferredRoomId = resource.is_zone
        ? resource.id
        : (resource.parent_id ?? STANDALONE_ROOM_KEY)
      const inferredScope: PricingTargetScope = resource.is_zone ? "entire_room" : "unit"
      const adjustmentType: PricingRuleRecord["adjustmentType"] =
        item.adjustmentType === "percent_discount"
          ? "percent_discount"
          : item.adjustmentType === "flat_discount" || ruleType === "discount"
            ? "flat_discount"
            : "rate"
      return {
        id: String(item.id ?? ""),
        resourceId: resource.id,
        roomId: typeof item.roomId === "string" && item.roomId ? item.roomId : inferredRoomId,
        targetScope:
          item.targetScope === "entire_room" || item.targetScope === "unit"
            ? item.targetScope
            : inferredScope,
        name: String(item.name ?? "Rate Rule"),
        type: ruleType,
        rate: Number(item.rate ?? 0),
        adjustmentType,
        days: Array.isArray(item.days)
          ? item.days.map(String)
          : ["Mon", "Tue", "Wed", "Thu", "Fri"],
        startTime: String(item.startTime ?? "09:00"),
        endTime: String(item.endTime ?? "23:00"),
        isActive: item.isActive !== false,
      }
    })
    .filter((r) => Boolean(r.id))
}

export function readAllPricingRules(resources: ResourceRow[]): PricingRuleRecord[] {
  return resources.flatMap((r) => readPricingRulesFromResource(r))
}

export function formatPricingRuleTargetLabel(
  rule: PricingRuleRecord,
  resourceMap: Map<string, ResourceRow>,
): string {
  const target = resourceMap.get(rule.resourceId)
  if (!target) return "Resource"
  if (target.is_zone || rule.targetScope === "entire_room") {
    const room = resourceMap.get(rule.roomId ?? target.id) ?? target
    return `${room.name} · Entire Room`
  }
  if (target.parent_id) {
    const parent = resourceMap.get(target.parent_id)
    if (parent) return `${parent.name} · ${target.name}`
  }
  return `Standalone · ${target.name}`
}

export function getRoomActiveRules(
  room: ResourceRow,
  rules: PricingRuleRecord[],
): PricingRuleRecord[] {
  return rules.filter(
    (r) =>
      r.isActive &&
      (r.resourceId === room.id ||
        (r.roomId === room.id && r.targetScope === "entire_room")),
  )
}

export function getRoomWideDiscountBadge(
  room: ResourceRow,
  rules: PricingRuleRecord[],
): { label: string; title: string; isDiscount: boolean } | null {
  const roomRules = getRoomActiveRules(room, rules)
  if (roomRules.length === 0) return null

  const discountRules = roomRules.filter(isDiscountRule)
  if (discountRules.length > 0) {
    const percentRule = discountRules.find(isPercentDiscountRule)
    if (percentRule && discountRules.length === 1) {
      return {
        label: `-${Math.round(percentRule.rate)}%`,
        title: percentRule.name,
        isDiscount: true,
      }
    }
    const fixedOnly = discountRules.filter((r) => !isPercentDiscountRule(r))
    const totalOff = fixedOnly.reduce((sum, r) => sum + Math.max(0, r.rate), 0)
    const label = percentRule
      ? `${discountRules.length} discounts`
      : `-${formatCompactPkr(totalOff)}`
    return {
      label,
      title: discountRules.map((r) => `${r.name} (${formatRuleValueBadge(r)})`).join(", "),
      isDiscount: true,
    }
  }

  const first = roomRules[0]
  return {
    label: first.name,
    title: `${first.name} (${formatCompactPkr(first.rate)}/hr)`,
    isDiscount: false,
  }
}

const JS_DAY_TO_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const

function isRuleActiveAt(rule: PricingRuleRecord, at: Date): boolean {
  if (!rule.isActive) return false
  if (rule.days.length === 0) return false

  const todayShort = JS_DAY_TO_SHORT[at.getDay()]
  const yesterdayShort = JS_DAY_TO_SHORT[(at.getDay() + 6) % 7]
  const nowMinutes = at.getHours() * 60 + at.getMinutes()
  const segments = toMinuteSegments(rule.startTime, rule.endTime)

  if (segments.length === 0) {
    return rule.days.includes(todayShort)
  }

  if (segments.length === 2) {
    const [eveningSeg, morningSeg] = segments
    return (
      (rule.days.includes(todayShort) &&
        nowMinutes >= eveningSeg[0] &&
        nowMinutes < eveningSeg[1]) ||
      (rule.days.includes(yesterdayShort) &&
        nowMinutes >= morningSeg[0] &&
        nowMinutes < morningSeg[1])
    )
  }

  const [segStart, segEnd] = segments[0]
  return rule.days.includes(todayShort) && nowMinutes >= segStart && nowMinutes < segEnd
}

export function getEffectiveUnitPrice(
  unit: ResourceRow,
  room: ResourceRow | null,
  rules: PricingRuleRecord[],
  at: Date = new Date(),
): EffectiveUnitPrice {
  const baseRate = Math.max(0, Number(unit.hourly_rate ?? 0))
  const appliedRules: AppliedPricingRule[] = []

  for (const rule of rules) {
    if (!isRuleActiveAt(rule, at)) continue
    if (rule.resourceId === unit.id) {
      appliedRules.push({ rule, source: "direct" })
    } else if (
      room !== null &&
      (rule.resourceId === room.id ||
        (rule.roomId === room.id && rule.targetScope === "entire_room"))
    ) {
      appliedRules.push({ rule, source: "room" })
    }
  }

  if (appliedRules.length === 0) {
    return {
      baseRate,
      effectiveRate: baseRate,
      hasDiscount: false,
      hasRateOverride: false,
      discountAmount: 0,
      appliedRules: [],
    }
  }

  const rateOverrides = appliedRules.filter((a) => !isDiscountRule(a.rule))
  const directOverride = rateOverrides.find((a) => a.source === "direct")
  const chosenOverride = directOverride ?? rateOverrides[0] ?? null

  const startingRate = chosenOverride ? Math.max(0, chosenOverride.rule.rate) : baseRate
  let effectiveRate = startingRate
  const discounts = appliedRules.filter((a) => isDiscountRule(a.rule))

  for (const entry of discounts) {
    if (isPercentDiscountRule(entry.rule)) {
      const pct = Math.min(100, Math.max(0, entry.rule.rate))
      effectiveRate = Math.max(0, Math.round(effectiveRate * (1 - pct / 100)))
    } else {
      effectiveRate = Math.max(0, effectiveRate - Math.max(0, entry.rule.rate))
    }
  }

  return {
    baseRate,
    effectiveRate,
    hasDiscount: discounts.length > 0 && effectiveRate < startingRate,
    hasRateOverride: chosenOverride !== null,
    discountAmount: Math.max(0, baseRate - effectiveRate),
    appliedRules,
  }
}

export function getRulePricePreview(
  rule: PricingRuleRecord,
  resourceMap: Map<string, ResourceRow>,
  childrenByRoom: Map<string, ResourceRow[]>,
): string | null {
  const target = resourceMap.get(rule.resourceId)
  if (!target) return null

  const sampleUnit =
    target.is_zone || rule.targetScope === "entire_room"
      ? (childrenByRoom.get(target.id)?.[0] ?? null)
      : target

  if (!sampleUnit) {
    return isDiscountRule(rule)
      ? `${formatRuleValueBadge(rule)} on room bookings`
      : `${formatCompactPkr(rule.rate)}/hr`
  }

  const base = Math.max(0, Number(sampleUnit.hourly_rate ?? 0))
  const next = isPercentDiscountRule(rule)
    ? Math.max(0, Math.round(base * (1 - Math.min(100, Math.max(0, rule.rate)) / 100)))
    : isDiscountRule(rule)
      ? Math.max(0, base - rule.rate)
      : Math.max(0, rule.rate)
  const prefix = target.is_zone || rule.targetScope === "entire_room" ? "e.g. " : ""
  return `${prefix}${formatCompactPkr(base)} → ${formatCompactPkr(next)}/hr`
}

export function getExtrasForResource(
  resource: ResourceRow,
  parentRoom: ResourceRow | null,
  extras: VenueExtraWithResources[],
): VenueExtraWithResources[] {
  return extras.filter((extra) => {
    if (!extra.is_active) return false
    if (extra.scope === "venue_wide") return true
    if (extra.resource_ids.includes(resource.id)) return true
    if (parentRoom && extra.resource_ids.includes(parentRoom.id)) return true
    return false
  })
}

export interface ExtraMountTarget {
  roomId: string
  mode: "room" | "units"
  unitIds?: string[]
}

export interface ExtraMetaConfig {
  totalStock: number | null
  maxPerBooking: number
  mounts: ExtraMountTarget[]
}

const EXTRA_CONFIG_PREFIX = "khel:extra-config:"

export function getAvailableExtraStock(
  extra: { totalStock?: number | null },
  overlappingBookingsCount: number,
): number {
  if (extra.totalStock === null || extra.totalStock === undefined) {
    return Number.POSITIVE_INFINITY
  }
  if (!Number.isFinite(extra.totalStock) || extra.totalStock < 0) return 0
  const used = Math.max(0, Math.floor(overlappingBookingsCount || 0))
  return Math.max(0, Math.floor(extra.totalStock) - used)
}

export function readExtraConfigs(
  venueId: string | null | undefined,
): Record<string, ExtraMetaConfig> {
  if (!venueId || typeof window === "undefined") return {}
  try {
    const raw = window.localStorage.getItem(`${EXTRA_CONFIG_PREFIX}${venueId}`)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    const out: Record<string, ExtraMetaConfig> = {}
    for (const [extraId, value] of Object.entries(parsed)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue
      const entry = value as Record<string, unknown>
      const totalStock =
        typeof entry.totalStock === "number" &&
        Number.isFinite(entry.totalStock) &&
        entry.totalStock >= 1
          ? Math.floor(entry.totalStock)
          : null
      const maxPerBooking =
        typeof entry.maxPerBooking === "number" &&
        Number.isFinite(entry.maxPerBooking) &&
        entry.maxPerBooking >= 1
          ? Math.floor(entry.maxPerBooking)
          : 1
      const mounts: ExtraMountTarget[] = Array.isArray(entry.mounts)
        ? entry.mounts
            .filter((m): m is Record<string, unknown> =>
              Boolean(m && typeof m === "object" && !Array.isArray(m)),
            )
            .map((m): ExtraMountTarget => ({
              roomId: String(m.roomId ?? ""),
              mode: m.mode === "units" ? "units" : "room",
              unitIds: Array.isArray(m.unitIds)
                ? m.unitIds.map(String).filter(Boolean)
                : undefined,
            }))
            .filter((m) => Boolean(m.roomId))
        : []
      out[extraId] = { totalStock, maxPerBooking, mounts }
    }
    return out
  } catch {
    return {}
  }
}

export function writeExtraConfigs(
  venueId: string,
  configs: Record<string, ExtraMetaConfig>,
): void {
  if (typeof window === "undefined" || !venueId) return
  try {
    window.localStorage.setItem(`${EXTRA_CONFIG_PREFIX}${venueId}`, JSON.stringify(configs))
  } catch {
    // Ignore storage quota errors.
  }
}

export function flattenExtraMountIds(mounts: ExtraMountTarget[]): string[] {
  const ids = new Set<string>()
  for (const mount of mounts) {
    if (mount.roomId === STANDALONE_ROOM_KEY || mount.mode === "units") {
      for (const unitId of mount.unitIds ?? []) {
        if (unitId) ids.add(unitId)
      }
    } else if (mount.roomId) {
      ids.add(mount.roomId)
    }
  }
  return Array.from(ids)
}

export function formatExtraMountSummary(
  mounts: ExtraMountTarget[],
  resourceMap: Map<string, ResourceRow>,
): string {
  if (mounts.length === 0) return "Not mounted yet"
  const parts: string[] = []
  for (const mount of mounts) {
    if (mount.roomId === STANDALONE_ROOM_KEY) {
      const names = (mount.unitIds ?? [])
        .map((id) => resourceMap.get(id)?.name)
        .filter((name): name is string => Boolean(name))
      if (names.length > 0) parts.push(names.join(", "))
      continue
    }
    const roomName = resourceMap.get(mount.roomId)?.name
    if (!roomName) continue
    if (mount.mode === "room") {
      parts.push(`${roomName} (Whole room)`)
    } else {
      const names = (mount.unitIds ?? [])
        .map((id) => resourceMap.get(id)?.name)
        .filter((name): name is string => Boolean(name))
      if (names.length > 0) parts.push(`${roomName} · ${names.join(", ")}`)
    }
  }
  return parts.length > 0 ? parts.join(" · ") : "Not mounted yet"
}

export interface PricingRuleOverlap {
  ruleId: string
  ruleName: string
  ruleType: PricingRuleType
  sharedDays: string[]
  sharedTargetIds: string[]
  sharedTargetNames: string[]
  startTime: string
  endTime: string
  isActive: boolean
}

function parseTimeToMinutes(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hours = Number.parseInt(match[1], 10)
  const minutes = Number.parseInt(match[2], 10)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return hours * 60 + minutes
}

function toMinuteSegments(startTime: string, endTime: string): Array<[number, number]> {
  const start = parseTimeToMinutes(startTime)
  const end = parseTimeToMinutes(endTime)
  if (start === null || end === null) return []
  if (start === end) return [[0, 1440]]
  if (end > start) return [[start, end]]
  return [
    [start, 1440],
    [0, end],
  ]
}

export function timeWindowsOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  const segsA = toMinuteSegments(startA, endA)
  const segsB = toMinuteSegments(startB, endB)
  for (const [a1, a2] of segsA) {
    for (const [b1, b2] of segsB) {
      if (a1 < b2 && b1 < a2) return true
    }
  }
  return false
}

function resolveSharedTargetIds(
  idsA: readonly string[],
  idsB: readonly string[],
  resourceMap: Map<string, ResourceRow>,
): string[] {
  const setA = new Set(idsA)
  const setB = new Set(idsB)
  const shared = new Set<string>()

  for (const id of setA) {
    if (setB.has(id)) {
      shared.add(id)
      continue
    }
    const res = resourceMap.get(id)
    if (res && !res.is_zone && res.parent_id && setB.has(res.parent_id)) {
      shared.add(id)
    }
  }

  for (const id of setB) {
    if (setA.has(id)) continue
    const res = resourceMap.get(id)
    if (res && !res.is_zone && res.parent_id && setA.has(res.parent_id)) {
      shared.add(id)
    }
  }

  return Array.from(shared)
}

export function findPricingRuleOverlaps(
  candidate: Pick<
    PricingRuleTemplate,
    "id" | "type" | "days" | "startTime" | "endTime" | "assignedIds"
  >,
  existingTemplates: readonly PricingRuleTemplate[],
  resourceMap: Map<string, ResourceRow>,
): PricingRuleOverlap[] {
  if (candidate.assignedIds.length === 0 || candidate.days.length === 0) return []

  const candidateDays = new Set(candidate.days)
  const overlaps: PricingRuleOverlap[] = []

  for (const other of existingTemplates) {
    if (other.id === candidate.id) continue
    if (!other.isActive) continue
    if (other.assignedIds.length === 0 || other.days.length === 0) continue

    const sharedDays = other.days.filter((day) => candidateDays.has(day))
    if (sharedDays.length === 0) continue

    if (
      !timeWindowsOverlap(candidate.startTime, candidate.endTime, other.startTime, other.endTime)
    ) {
      continue
    }

    const sharedTargetIds = resolveSharedTargetIds(
      candidate.assignedIds,
      other.assignedIds,
      resourceMap,
    )
    if (sharedTargetIds.length === 0) continue

    const sharedTargetNames = sharedTargetIds
      .map((id) => resourceMap.get(id)?.name)
      .filter((name): name is string => Boolean(name))

    overlaps.push({
      ruleId: other.id,
      ruleName: other.name,
      ruleType: other.type,
      sharedDays,
      sharedTargetIds,
      sharedTargetNames,
      startTime: other.startTime,
      endTime: other.endTime,
      isActive: other.isActive,
    })
  }

  return overlaps
}
