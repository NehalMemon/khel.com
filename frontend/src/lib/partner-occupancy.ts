"use client"

import { useCallback, useEffect, useState, useSyncExternalStore } from "react"

export type WalkInDuration = 30 | 60 | 90 | 120
export type OccupancyStatus = "available" | "occupied"
export type OccupancySource = "walk_in" | "reserved"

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
  badgeLabel: string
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

export function getRemainingMinutes(
  session: OccupancySession | null | undefined,
  now: number | Date = Date.now(),
): RemainingTimeInfo {
  if (!session || session.status !== "occupied") {
    return { minutesLeft: 0, isOverdue: false, overdueMinutes: 0, badgeLabel: "Available" }
  }
  const nowMs = typeof now === "number" ? now : now.getTime()
  const endMs = Date.parse(session.endsAt)
  if (!Number.isFinite(endMs)) {
    return { minutesLeft: 0, isOverdue: true, overdueMinutes: 0, badgeLabel: "Overdue" }
  }
  const diffMs = endMs - nowMs
  if (diffMs <= 0) {
    const overdueMinutes = Math.max(0, Math.floor(Math.abs(diffMs) / 60_000))
    return {
      minutesLeft: 0,
      isOverdue: true,
      overdueMinutes,
      badgeLabel: overdueMinutes > 0 ? `Overdue ${overdueMinutes}m` : "Overdue",
    }
  }
  const minutesLeft = Math.max(1, Math.ceil(diffMs / 60_000))
  return {
    minutesLeft,
    isOverdue: false,
    overdueMinutes: 0,
    badgeLabel: `${minutesLeft}m left`,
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

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now())
    }, 30_000)
    return () => window.clearInterval(id)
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
    startWalkIn: start,
    startWalkInBatch: startBatch,
    extendWalkIn: extend,
    releaseUnit: release,
  }
}
