import type { ResourceRow } from "@/lib/database.types"
import { hasConfiguredOperatingHours } from "@/lib/partner-branches"
import {
  findPricingRuleOverlaps,
  readAllPricingRules,
  type PricingRuleTemplate,
} from "@/lib/partner-pricing"
import { detectRoomNameWarnings } from "@/lib/partner-room-duplication"
import type { VenueWithResources } from "@/lib/queries/partner"

export type ReadinessCheckStatus = "pass" | "blocker" | "warning"
export type ReadinessTargetTab = "details" | "hours" | "layout" | "pricing"

export interface ReadinessCheckItem {
  id: string
  label: string
  detail: string
  status: ReadinessCheckStatus
  targetTab: ReadinessTargetTab
  actionLabel: string
}

export interface BranchReadinessReport {
  canPublish: boolean
  status: "ready" | "ready_with_warnings" | "blocked"
  badgeLabel: "Ready" | "Needs attention"
  blockingChecks: ReadinessCheckItem[]
  failedBlockers: ReadinessCheckItem[]
  warnings: ReadinessCheckItem[]
  completedBlockingCount: number
  totalBlockingCount: number
}

export function evaluateBranchReadiness(
  venue: Pick<VenueWithResources, "address" | "operating_hours" | "resources">,
  pricingTemplates: readonly PricingRuleTemplate[] = [],
): BranchReadinessReport {
  const resources = venue.resources ?? []
  const rooms = resources.filter((r) => r.is_zone)
  const units = resources.filter((r) => !r.is_zone)
  const resourceMap = new Map<string, ResourceRow>(resources.map((r) => [r.id, r]))

  const blockingChecks: ReadinessCheckItem[] = []
  const warnings: ReadinessCheckItem[] = []

  const hasAddress = Boolean(venue.address && venue.address.trim().length >= 5)
  blockingChecks.push({
    id: "address",
    label: "Street address completed",
    detail: hasAddress
      ? "Branch address is set."
      : "Add a complete street address before going live.",
    status: hasAddress ? "pass" : "blocker",
    targetTab: "details",
    actionLabel: "Open Details",
  })

  const hasHours = hasConfiguredOperatingHours(venue.operating_hours)
  blockingChecks.push({
    id: "operating_hours",
    label: "Operating hours configured",
    detail: hasHours
      ? "At least one open operating day is configured."
      : "Set at least one open operating day so customers can book.",
    status: hasHours ? "pass" : "blocker",
    targetTab: "hours",
    actionLabel: "Open Hours",
  })

  const roomsWithUnits = rooms.filter((room) =>
    units.some((unit) => unit.parent_id === room.id),
  )
  const hasRoomWithUnit = roomsWithUnits.length > 0
  blockingChecks.push({
    id: "room_and_unit",
    label: "At least 1 room with 1 unit",
    detail: hasRoomWithUnit
      ? `${roomsWithUnits.length} ${roomsWithUnits.length === 1 ? "room has" : "rooms have"} configured units.`
      : "Create at least one room and add at least one unit inside it.",
    status: hasRoomWithUnit ? "pass" : "blocker",
    targetTab: "layout",
    actionLabel: "Open Layout",
  })

  const roomNameWarnings = detectRoomNameWarnings(rooms)
  const duplicateRooms = rooms.filter(
    (room) => roomNameWarnings.get(room.id)?.severity === "duplicate",
  )
  const hasDuplicateNames = duplicateRooms.length > 0
  blockingChecks.push({
    id: "duplicate_room_names",
    label: "No duplicate room names",
    detail: hasDuplicateNames
      ? `Exact duplicate names found: ${duplicateRooms.map((r) => `"${r.name}"`).slice(0, 4).join(", ")}${duplicateRooms.length > 4 ? ` +${duplicateRooms.length - 4} more` : ""}.`
      : "All room names are distinct.",
    status: hasDuplicateNames ? "blocker" : "pass",
    targetTab: "layout",
    actionLabel: "Open Layout",
  })

  const similarRooms = rooms.filter(
    (room) => roomNameWarnings.get(room.id)?.severity === "similar",
  )
  if (similarRooms.length > 0) {
    warnings.push({
      id: "similar_room_names",
      label: "Similar room names detected",
      detail: `Review similar names: ${similarRooms.map((r) => `"${r.name}"`).slice(0, 4).join(", ")}${similarRooms.length > 4 ? ` +${similarRooms.length - 4} more` : ""}.`,
      status: "warning",
      targetTab: "layout",
      actionLabel: "Open Layout",
    })
  }

  const allRules = readAllPricingRules(resources)
  const activeTemplateMounts = new Set<string>()
  for (const tpl of pricingTemplates) {
    if (!tpl.isActive) continue
    for (const id of tpl.assignedIds) {
      activeTemplateMounts.add(id)
    }
  }
  const activeRuleTargets = new Set<string>()
  for (const rule of allRules) {
    if (!rule.isActive) continue
    activeRuleTargets.add(rule.resourceId)
    if (rule.roomId && rule.targetScope === "entire_room") {
      activeRuleTargets.add(rule.roomId)
    }
  }

  const unpricedRooms = rooms.filter((room) => {
    if (activeTemplateMounts.has(room.id) || activeRuleTargets.has(room.id)) return false
    const childUnits = units.filter((u) => u.parent_id === room.id)
    const anyUnitMounted = childUnits.some(
      (u) => activeTemplateMounts.has(u.id) || activeRuleTargets.has(u.id),
    )
    return !anyUnitMounted
  })
  if (unpricedRooms.length > 0) {
    warnings.push({
      id: "unpriced_rooms",
      label: `${unpricedRooms.length} ${unpricedRooms.length === 1 ? "room has" : "rooms have"} no pricing rules mounted`,
      detail: `Rooms using base rate only: ${unpricedRooms.map((r) => `"${r.name}"`).slice(0, 4).join(", ")}${unpricedRooms.length > 4 ? ` +${unpricedRooms.length - 4} more` : ""}.`,
      status: "warning",
      targetTab: "pricing",
      actionLabel: "Open Pricing & Add-Ons",
    })
  }

  const seenOverlapPairs = new Set<string>()
  let overlapCount = 0
  for (const template of pricingTemplates) {
    if (!template.isActive || template.assignedIds.length === 0) continue
    const conflicts = findPricingRuleOverlaps(template, pricingTemplates, resourceMap)
    for (const conflict of conflicts) {
      const pairKey = [template.id, conflict.ruleId].sort().join("::")
      if (seenOverlapPairs.has(pairKey)) continue
      seenOverlapPairs.add(pairKey)
      overlapCount += 1
    }
  }
  if (overlapCount > 0) {
    warnings.push({
      id: "overlapping_rules",
      label: `${overlapCount} overlapping pricing ${overlapCount === 1 ? "rule pair" : "rule pairs"}`,
      detail: "Multiple active rules of the same kind share days, times, and rooms/units.",
      status: "warning",
      targetTab: "pricing",
      actionLabel: "Open Pricing & Add-Ons",
    })
  }

  const failedBlockers = blockingChecks.filter((c) => c.status === "blocker")
  const completedBlockingCount = blockingChecks.length - failedBlockers.length
  const canPublish = failedBlockers.length === 0
  const status: BranchReadinessReport["status"] = !canPublish
    ? "blocked"
    : warnings.length > 0
      ? "ready_with_warnings"
      : "ready"
  const badgeLabel: BranchReadinessReport["badgeLabel"] =
    status === "ready" ? "Ready" : "Needs attention"

  return {
    canPublish,
    status,
    badgeLabel,
    blockingChecks,
    failedBlockers,
    warnings,
    completedBlockingCount,
    totalBlockingCount: blockingChecks.length,
  }
}
