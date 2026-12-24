import type { Json, ResourceRow } from "@/lib/database.types"
import type { VenueExtraWithResources } from "@/lib/queries/partner"

export const STANDALONE_ROOM_KEY = "__standalone__"

export type PricingRuleType = "base" | "peak" | "bundle" | "discount"
export type PricingTargetScope = "entire_room" | "unit"

export interface PricingRuleRecord {
  id: string
  resourceId: string
  roomId?: string
  targetScope?: PricingTargetScope
  name: string
  type: PricingRuleType
  rate: number
  adjustmentType?: "rate" | "flat_discount"
  days: string[]
  startTime: string
  endTime: string
  isActive: boolean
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

export function isDiscountRule(rule: PricingRuleRecord): boolean {
  return rule.type === "discount" || rule.adjustmentType === "flat_discount"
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
        adjustmentType:
          item.adjustmentType === "flat_discount" || ruleType === "discount"
            ? "flat_discount"
            : "rate",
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

export function formatCompactPkr(amount: number): string {
  const rounded = Math.round(amount)
  return `Rs ${rounded.toLocaleString("en-PK")}`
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
    const totalOff = discountRules.reduce((sum, r) => sum + Math.max(0, r.rate), 0)
    return {
      label: `-${formatCompactPkr(totalOff)}`,
      title: discountRules.map((r) => r.name).join(", "),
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

export function getEffectiveUnitPrice(
  unit: ResourceRow,
  room: ResourceRow | null,
  rules: PricingRuleRecord[],
): EffectiveUnitPrice {
  const baseRate = Math.max(0, Number(unit.hourly_rate ?? 0))
  const appliedRules: AppliedPricingRule[] = []

  for (const rule of rules) {
    if (!rule.isActive) continue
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

  let effectiveRate = chosenOverride ? Math.max(0, chosenOverride.rule.rate) : baseRate
  const discounts = appliedRules.filter((a) => isDiscountRule(a.rule))
  const totalDiscount = discounts.reduce((sum, a) => sum + Math.max(0, a.rule.rate), 0)

  if (totalDiscount > 0) {
    effectiveRate = Math.max(0, effectiveRate - totalDiscount)
  }

  return {
    baseRate,
    effectiveRate,
    hasDiscount: totalDiscount > 0 && effectiveRate < (chosenOverride?.rule.rate ?? baseRate),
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
      ? `-${formatCompactPkr(rule.rate)} off room bookings`
      : `${formatCompactPkr(rule.rate)}/hr`
  }

  const base = Math.max(0, Number(sampleUnit.hourly_rate ?? 0))
  const next = isDiscountRule(rule) ? Math.max(0, base - rule.rate) : Math.max(0, rule.rate)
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
