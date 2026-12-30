import { Layers } from "lucide-react"
import type { ResourceRow } from "@/lib/database.types"
import { STANDALONE_ROOM_KEY, type ExtraMountTarget } from "@/lib/partner-pricing"

export interface MountBadgeGroup {
  key: string
  roomName: string
  mode: "whole_room" | "units" | "standalone"
  units?: string[]
}

export interface MountBadgesProps {
  groups: MountBadgeGroup[]
  legacyAllRoomsLabel?: string
  maxVisibleUnits?: number
  maxVisibleRooms?: number
}

export function buildMountGroupsFromExtraMounts(
  mounts: ExtraMountTarget[],
  resourceMap: Map<string, ResourceRow>,
): MountBadgeGroup[] {
  const groups: MountBadgeGroup[] = []

  for (const mount of mounts) {
    if (mount.roomId === STANDALONE_ROOM_KEY) {
      const units = (mount.unitIds ?? [])
        .map((id) => resourceMap.get(id)?.name)
        .filter((name): name is string => Boolean(name))
      if (units.length > 0) {
        groups.push({
          key: `standalone-${groups.length}`,
          roomName: "Standalone",
          mode: "standalone",
          units,
        })
      }
      continue
    }

    const room = resourceMap.get(mount.roomId)
    if (!room) continue

    if (mount.mode === "room") {
      groups.push({
        key: `room-${room.id}`,
        roomName: room.name,
        mode: "whole_room",
      })
    } else {
      const units = (mount.unitIds ?? [])
        .map((id) => resourceMap.get(id)?.name)
        .filter((name): name is string => Boolean(name))
      if (units.length > 0) {
        groups.push({
          key: `units-${room.id}`,
          roomName: room.name,
          mode: "units",
          units,
        })
      }
    }
  }

  return groups
}

export function buildMountGroupsFromResourceIds(
  resourceIds: string[],
  resourceMap: Map<string, ResourceRow>,
): MountBadgeGroup[] {
  const groups: MountBadgeGroup[] = []
  const unitsByRoom = new Map<string, { roomName: string; units: string[] }>()
  const standaloneUnits: string[] = []
  const seenWholeRooms = new Set<string>()

  for (const id of resourceIds) {
    const res = resourceMap.get(id)
    if (!res) continue

    if (res.is_zone) {
      if (!seenWholeRooms.has(res.id)) {
        seenWholeRooms.add(res.id)
        groups.push({
          key: `room-${res.id}`,
          roomName: res.name,
          mode: "whole_room",
        })
      }
      continue
    }

    if (res.parent_id) {
      const parent = resourceMap.get(res.parent_id)
      const roomKey = parent?.id ?? res.parent_id
      const roomName = parent?.name ?? "Room"
      const existing = unitsByRoom.get(roomKey)
      if (existing) {
        existing.units.push(res.name)
      } else {
        unitsByRoom.set(roomKey, { roomName, units: [res.name] })
      }
    } else {
      standaloneUnits.push(res.name)
    }
  }

  for (const [roomKey, entry] of unitsByRoom.entries()) {
    groups.push({
      key: `units-${roomKey}`,
      roomName: entry.roomName,
      mode: "units",
      units: entry.units,
    })
  }

  if (standaloneUnits.length > 0) {
    groups.push({
      key: "standalone",
      roomName: "Standalone",
      mode: "standalone",
      units: standaloneUnits,
    })
  }

  return groups
}

export function MountBadges({
  groups,
  legacyAllRoomsLabel,
  maxVisibleUnits = 4,
  maxVisibleRooms = 4,
}: MountBadgesProps) {
  if (legacyAllRoomsLabel) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-[#a21c78]/25 bg-[#a21c78]/[0.08] px-2.5 py-0.5 text-xs font-medium text-[#a21c78] dark:border-[#a21c78]/40 dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]">
          <Layers className="size-3 shrink-0" />
          {legacyAllRoomsLabel}
        </span>
      </div>
    )
  }

  if (groups.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
          Not mounted yet
        </span>
      </div>
    )
  }

  const visibleGroups = groups.slice(0, maxVisibleRooms)
  const hiddenGroups = groups.slice(maxVisibleRooms)
  const hiddenGroupTooltip = hiddenGroups
    .map((g) =>
      g.mode === "whole_room"
        ? `${g.roomName} · Whole room`
        : `${g.roomName}: ${(g.units ?? []).join(", ")}`,
    )
    .join(" | ")

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visibleGroups.map((group) => {
        if (group.mode === "whole_room") {
          return (
            <span
              key={group.key}
              title={`${group.roomName} · Whole room`}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#a21c78]/25 bg-[#a21c78]/[0.08] px-2.5 py-0.5 text-xs font-medium text-[#a21c78] dark:border-[#a21c78]/40 dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]"
            >
              <Layers className="size-3 shrink-0" />
              <span className="truncate">{group.roomName}</span>
              <span className="shrink-0 opacity-75">· Whole room</span>
            </span>
          )
        }

        const allUnits = group.units ?? []
        const visibleUnits = allUnits.slice(0, maxVisibleUnits)
        const overflowCount = Math.max(0, allUnits.length - visibleUnits.length)
        const allUnitsTooltip = `${group.roomName}: ${allUnits.join(", ")}`

        return (
          <div key={group.key} className="inline-flex max-w-full flex-wrap items-center gap-1">
            {group.mode === "units" ? (
              <span
                title={allUnitsTooltip}
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#a21c78]/25 bg-[#a21c78]/[0.08] px-2.5 py-0.5 text-xs font-medium text-[#a21c78] dark:border-[#a21c78]/40 dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]"
              >
                <Layers className="size-3 shrink-0" />
                <span className="truncate">{group.roomName}</span>
              </span>
            ) : null}
            {visibleUnits.map((unitName, idx) => (
              <span
                key={`${group.key}-${unitName}-${idx}`}
                className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-xs font-medium tabular-nums text-foreground"
              >
                {unitName}
              </span>
            ))}
            {overflowCount > 0 ? (
              <span
                title={allUnitsTooltip}
                className="inline-flex items-center rounded-full border border-[#a21c78]/30 bg-[#a21c78]/[0.05] px-2 py-0.5 text-xs font-medium tabular-nums text-[#a21c78] dark:border-[#a21c78]/40 dark:text-[#F0ABDC]"
              >
                +{overflowCount} more
              </span>
            ) : null}
          </div>
        )
      })}
      {hiddenGroups.length > 0 ? (
        <span
          title={hiddenGroupTooltip}
          className="inline-flex items-center rounded-full border border-[#a21c78]/30 bg-[#a21c78]/[0.05] px-2 py-0.5 text-xs font-medium tabular-nums text-[#a21c78] dark:border-[#a21c78]/40 dark:text-[#F0ABDC]"
        >
          +{hiddenGroups.length} more
        </span>
      ) : null}
    </div>
  )
}
