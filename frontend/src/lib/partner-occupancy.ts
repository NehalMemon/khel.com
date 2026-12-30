"use client"

import { useCallback, useEffect, useState, useSyncExternalStore } from "react"

export const WALK_IN_GRACE_MINUTES = 10

export type WalkInDuration = 30 | 60 | 90 | 120
export type OccupancyStatus = "available" | "occupied"
export type OccupancySource = "walk_in" | "reserved"
export type WalkInLifecyclePhase = "available" | "active" | "grace" | "expired"

export interface OccupancySession {
  branchId: string
  unitId: string
  status: OccupancyStatus
  source: OccupancySource
  durationMinutes: WalkInDuration | number
  startedAt: string
  endsAt: string
  playerLabel: string
}

export interface RemainingTimeInfo {
  minutesLeft: number
  isOverdue: boolean
  overdueMinutes: number
  isInGrace: boolean
  graceMinutesLeft: number
  isExpired: boolean
  phase: WalkInLifecyclePhase
  badgeLabel: string
  graceLabel: string | null
}

export interface ReleasedWalkInInfo {
  key: string
  branchId: string
  unitId: string
  playerLabel: string
}

export interface SweepExpiredResult {
  active: Record<string, OccupancySession>
  releasedCount: number
  releasedUnits: ReleasedWalkInInfo[]
}

const STORAGE_KEY = "khel:unit-occupancy:v1"
const CHANGE_EVENT = "khel:unit-occupancy-change"

const EMPTY_STORE: Record<string, OccupancySession> = {}
let cachedRaw: string | null = null
let cachedStore: Record<string, OccupancySession> = EMPTY_STORE

export function makeOccupancyKey(branchId: string, unitId: string): string {
  return `${branchId}:${unitId}`
}

export function readOccupancyStore(): Record<string, OccupancySession> {
  if (typeof window === "undefined") return EMPTY_STORE
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === cachedRaw) return cachedStore
    cachedRaw = raw
    if (!raw) {
      cachedStore = EMPTY_STORE
      return cachedStore
    }
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      cachedStore = EMPTY_STORE
      return cachedStore
    }
    cachedStore = parsed as Record<string, OccupancySession>
    return cachedStore
  } catch {
    return EMPTY_STORE
  }
}

function writeOccupancyStore(next: Record<string, OccupancySession>): void {
  if (typeof window === "undefined") return
  const serialized = JSON.stringify(next)
  window.localStorage.setItem(STORAGE_KEY, serialized)
  cachedRaw = serialized
  cachedStore = next
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

export function startWalkIn(
  branchId: string,
  unitId: string,
  durationMinutes: WalkInDuration,
  playerLabel?: string,
): OccupancySession {
  const [session] = startWalkInBatch(branchId, [unitId], durationMinutes, playerLabel)
  return session
}

export function startWalkInBatch(
  branchId: string,
  unitIds: string[],
  durationMinutes: WalkInDuration,
  playerLabel?: string,
): OccupancySession[] {
  const uniqueUnitIds = Array.from(new Set(unitIds.filter(Boolean)))
  if (uniqueUnitIds.length === 0) return []

  const now = new Date()
  const startedAt = now.toISOString()
  const endsAt = new Date(now.getTime() + durationMinutes * 60_000).toISOString()
  const normalizedLabel = playerLabel?.trim() || "Walk-in"

  const current = readOccupancyStore()
  const next: Record<string, OccupancySession> = { ...current }
  const created: OccupancySession[] = []

  for (const unitId of uniqueUnitIds) {
    const session: OccupancySession = {
      branchId,
      unitId,
      status: "occupied",
      source: "walk_in",
      durationMinutes,
      startedAt,
      endsAt,
      playerLabel: normalizedLabel,
    }
    next[makeOccupancyKey(branchId, unitId)] = session
    created.push(session)
  }

  writeOccupancyStore(next)
  return created
}

export function extendWalkIn(
  branchId: string,
  unitId: string,
  extraMinutes: number,
): OccupancySession | null {
  const key = makeOccupancyKey(branchId, unitId)
  const current = readOccupancyStore()
  const existing = current[key]
  if (!existing || existing.status !== "occupied") return null

  const nowMs = Date.now()
  const currentEndMs = Date.parse(existing.endsAt)
  const baseMs = Number.isFinite(currentEndMs) ? Math.max(nowMs, currentEndMs) : nowMs
  const nextEndsAt = new Date(baseMs + Math.max(1, extraMinutes) * 60_000)

  const updated: OccupancySession = {
    ...existing,
    durationMinutes: existing.durationMinutes + Math.max(1, extraMinutes),
    endsAt: nextEndsAt.toISOString(),
  }
  writeOccupancyStore({
    ...current,
    [key]: updated,
  })
  return updated
}

export function releaseUnit(branchId: string, unitId: string): void {
  const key = makeOccupancyKey(branchId, unitId)
  const current = readOccupancyStore()
  if (!(key in current)) return
  const next = { ...current }
  delete next[key]
  writeOccupancyStore(next)
}

export function sweepExpiredWalkIns(
  sessions: Record<string, OccupancySession>,
  now: number | Date = Date.now(),
): SweepExpiredResult {
  const nowMs = typeof now === "number" ? now : now.getTime()
  const graceMs = WALK_IN_GRACE_MINUTES * 60_000
  const active: Record<string, OccupancySession> = {}
  const releasedUnits: ReleasedWalkInInfo[] = []

  for (const [key, session] of Object.entries(sessions)) {
    if (!session || session.status !== "occupied") continue
    const endMs = Date.parse(session.endsAt)
    if (!Number.isFinite(endMs) || nowMs > endMs + graceMs) {
      releasedUnits.push({
        key,
        branchId: session.branchId,
        unitId: session.unitId,
        playerLabel: session.playerLabel || "Walk-in",
      })
    } else {
      active[key] = session
    }
  }

  return {
    active,
    releasedCount: releasedUnits.length,
    releasedUnits,
  }
}

export function getRemainingMinutes(
  session: OccupancySession | null | undefined,
  now: number | Date = Date.now(),
): RemainingTimeInfo {
  if (!session || session.status !== "occupied") {
    return {
      minutesLeft: 0,
      isOverdue: false,
      overdueMinutes: 0,
      isInGrace: false,
      graceMinutesLeft: 0,
      isExpired: false,
      phase: "available",
      badgeLabel: "Available",
      graceLabel: null,
    }
  }
  const nowMs = typeof now === "number" ? now : now.getTime()
  const endMs = Date.parse(session.endsAt)
  const graceMs = WALK_IN_GRACE_MINUTES * 60_000
  if (!Number.isFinite(endMs)) {
    return {
      minutesLeft: 0,
      isOverdue: true,
      overdueMinutes: 0,
      isInGrace: false,
      graceMinutesLeft: 0,
      isExpired: true,
      phase: "expired",
      badgeLabel: "Expired",
      graceLabel: null,
    }
  }
  const diffMs = endMs - nowMs
  if (diffMs < 0) {
    const overdueMs = Math.abs(diffMs)
    const graceEndMs = endMs + graceMs
    if (nowMs > graceEndMs) {
      const overdueMinutes = Math.max(1, Math.floor(overdueMs / 60_000))
      return {
        minutesLeft: 0,
        isOverdue: true,
        overdueMinutes,
        isInGrace: false,
        graceMinutesLeft: 0,
        isExpired: true,
        phase: "expired",
        badgeLabel: "Expired",
        graceLabel: null,
      }
    }
    const overdueMinutes = Math.max(0, Math.floor(overdueMs / 60_000))
    const graceRemainingMs = graceEndMs - nowMs
    const graceMinutesLeft = Math.max(0, Math.ceil(graceRemainingMs / 60_000))
    return {
      minutesLeft: 0,
      isOverdue: true,
      overdueMinutes,
      isInGrace: true,
      graceMinutesLeft,
      isExpired: false,
      phase: "grace",
      badgeLabel: graceMinutesLeft > 0 ? `Grace: ${graceMinutesLeft}m left` : "Grace: <1m left",
      graceLabel:
        overdueMinutes > 0
          ? `Overdue ${overdueMinutes}m · auto-releases in ${graceMinutesLeft}m`
          : `Auto-releases in ${graceMinutesLeft}m`,
    }
  }
  const minutesLeft = diffMs === 0 ? 0 : Math.max(1, Math.ceil(diffMs / 60_000))
  return {
    minutesLeft,
    isOverdue: false,
    overdueMinutes: 0,
    isInGrace: false,
    graceMinutesLeft: WALK_IN_GRACE_MINUTES,
    isExpired: false,
    phase: "active",
    badgeLabel: minutesLeft > 0 ? `${minutesLeft}m left` : "Ending now",
    graceLabel: null,
  }
}

export function formatEndsAtLabel(isoString: string): string {
  const parsed = new Date(isoString)
  if (Number.isNaN(parsed.getTime())) return "—"
  return parsed.toLocaleTimeString("en-PK", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
}

function subscribeOccupancy(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {}
  window.addEventListener(CHANGE_EVENT, onStoreChange)
  window.addEventListener("storage", onStoreChange)
  return () => {
    window.removeEventListener(CHANGE_EVENT, onStoreChange)
    window.removeEventListener("storage", onStoreChange)
  }
}

export function useOccupancyStore() {
  const sessions = useSyncExternalStore(
    subscribeOccupancy,
    readOccupancyStore,
    () => EMPTY_STORE,
  )
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [lastAutoRelease, setLastAutoRelease] = useState<ReleasedWalkInInfo[] | null>(null)

  const runSweep = useCallback((tickMs: number) => {
    const current = readOccupancyStore()
    if (Object.keys(current).length === 0) return
    const result = sweepExpiredWalkIns(current, tickMs)
    if (result.releasedCount === 0) return
    try {
      writeOccupancyStore(result.active)
    } catch {
      cachedRaw = null
      cachedStore = result.active
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(CHANGE_EVENT))
      }
    }
    setLastAutoRelease(result.releasedUnits)
  }, [])

  useEffect(() => {
    const bootTimer = window.setTimeout(() => {
      const tick = Date.now()
      setNowMs(tick)
      runSweep(tick)
    }, 0)
    const id = window.setInterval(() => {
      const tick = Date.now()
      setNowMs(tick)
      runSweep(tick)
    }, 30_000)
    return () => {
      window.clearTimeout(bootTimer)
      window.clearInterval(id)
    }
  }, [runSweep])

  const clearLastAutoRelease = useCallback(() => {
    setLastAutoRelease(null)
  }, [])

  const start = useCallback(
    (branchId: string, unitId: string, duration: WalkInDuration, label?: string) => {
      const session = startWalkIn(branchId, unitId, duration, label)
      setNowMs(Date.now())
      return session
    },
    [],
  )

  const startBatch = useCallback(
    (branchId: string, unitIds: string[], duration: WalkInDuration, label?: string) => {
      const created = startWalkInBatch(branchId, unitIds, duration, label)
      setNowMs(Date.now())
      return created
    },
    [],
  )

  const extend = useCallback((branchId: string, unitId: string, extraMinutes: number) => {
    const session = extendWalkIn(branchId, unitId, extraMinutes)
    setNowMs(Date.now())
    return session
  }, [])

  const release = useCallback((branchId: string, unitId: string) => {
    releaseUnit(branchId, unitId)
    setNowMs(Date.now())
  }, [])

  return {
    sessions,
    nowMs,
    lastAutoRelease,
    clearLastAutoRelease,
    startWalkIn: start,
    startWalkInBatch: startBatch,
    extendWalkIn: extend,
    releaseUnit: release,
  }
}

export const EXTENSION_DURATIONS = [15, 30, 60] as const
export type ExtensionDuration = (typeof EXTENSION_DURATIONS)[number]

export interface UpcomingBookingRef {
  id: string
  venue_id: string
  resource_id: string
  status: string
  start_time: string | null
  end_time: string | null
}

export interface NextBookingInfo {
  bookingId: string
  startTime: string
  endTime: string
  startMs: number
  isSoon: boolean
  overlapsActive: boolean
}

function isBlockingBookingStatus(status: string): boolean {
  return status === "confirmed" || status === "pending"
}

export function restoreOccupancySession(
  branchId: string,
  unitId: string,
  snapshot: OccupancySession | null,
): void {
  const key = makeOccupancyKey(branchId, unitId)
  const current = readOccupancyStore()
  const next: Record<string, OccupancySession> = { ...current }
  if (snapshot) {
    next[key] = snapshot
  } else {
    delete next[key]
  }
  try {
    writeOccupancyStore(next)
  } catch {
    cachedRaw = null
    cachedStore = next
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(CHANGE_EVENT))
    }
  }
}

export function findNextBookingForResource(
  bookings: readonly UpcomingBookingRef[],
  venueId: string,
  unitId: string,
  parentRoomId: string | null,
  activeSession: OccupancySession | null,
  nowMs: number = Date.now(),
): NextBookingInfo | null {
  const targetIds = new Set<string>([unitId])
  if (parentRoomId) targetIds.add(parentRoomId)

  const activeEndMs =
    activeSession && activeSession.status === "occupied"
      ? Date.parse(activeSession.endsAt)
      : Number.NaN

  let earliest: NextBookingInfo | null = null
  for (const booking of bookings) {
    if (booking.venue_id !== venueId) continue
    if (!targetIds.has(booking.resource_id)) continue
    if (!isBlockingBookingStatus(booking.status)) continue
    if (!booking.start_time || !booking.end_time) continue

    const startMs = Date.parse(booking.start_time)
    const endMs = Date.parse(booking.end_time)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= nowMs) continue

    if (earliest && startMs >= earliest.startMs) continue

    const minutesUntilStart = (startMs - nowMs) / 60_000
    const overlapsActive =
      Number.isFinite(activeEndMs) && startMs < activeEndMs && endMs > nowMs

    earliest = {
      bookingId: booking.id,
      startTime: booking.start_time,
      endTime: booking.end_time,
      startMs,
      isSoon: overlapsActive || minutesUntilStart <= 30,
      overlapsActive,
    }
  }

  return earliest
}

export function findExtensionOverlapBooking(
  bookings: readonly UpcomingBookingRef[],
  venueId: string,
  unitId: string,
  parentRoomId: string | null,
  currentEndsAtIso: string,
  extraMinutes: number,
  nowMs: number = Date.now(),
): NextBookingInfo | null {
  const currentEndMs = Date.parse(currentEndsAtIso)
  const baseMs = Number.isFinite(currentEndMs) ? Math.max(nowMs, currentEndMs) : nowMs
  const extendedEndMs = baseMs + Math.max(1, extraMinutes) * 60_000

  const targetIds = new Set<string>([unitId])
  if (parentRoomId) targetIds.add(parentRoomId)

  let conflict: NextBookingInfo | null = null
  for (const booking of bookings) {
    if (booking.venue_id !== venueId) continue
    if (!targetIds.has(booking.resource_id)) continue
    if (!isBlockingBookingStatus(booking.status)) continue
    if (!booking.start_time || !booking.end_time) continue

    const startMs = Date.parse(booking.start_time)
    const endMs = Date.parse(booking.end_time)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue

    if (startMs < extendedEndMs && endMs > nowMs) {
      if (!conflict || startMs < conflict.startMs) {
        conflict = {
          bookingId: booking.id,
          startTime: booking.start_time,
          endTime: booking.end_time,
          startMs,
          isSoon: true,
          overlapsActive: true,
        }
      }
    }
  }

  return conflict
}
