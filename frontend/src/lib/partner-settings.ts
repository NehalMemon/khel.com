export type PrivateRoomOutOfServicePolicy = "downgrade_to_hybrid" | "keep_unbookable"

export interface VenueOperationalSettings {
  privateRoomOutOfServicePolicy: PrivateRoomOutOfServicePolicy
}

const DEFAULT_SETTINGS: VenueOperationalSettings = {
  privateRoomOutOfServicePolicy: "downgrade_to_hybrid",
}

const STORAGE_PREFIX = "khel:venue-settings:"

function isValidPolicy(value: unknown): value is PrivateRoomOutOfServicePolicy {
  return value === "downgrade_to_hybrid" || value === "keep_unbookable"
}

export function readVenueSettings(venueId: string | null | undefined): VenueOperationalSettings {
  if (!venueId || typeof window === "undefined") {
    return { ...DEFAULT_SETTINGS }
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${venueId}`)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<VenueOperationalSettings>
    return {
      privateRoomOutOfServicePolicy: isValidPolicy(parsed.privateRoomOutOfServicePolicy)
        ? parsed.privateRoomOutOfServicePolicy
        : DEFAULT_SETTINGS.privateRoomOutOfServicePolicy,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveVenueSettings(
  venueId: string,
  patch: Partial<VenueOperationalSettings>,
): VenueOperationalSettings {
  const current = readVenueSettings(venueId)
  const next: VenueOperationalSettings = {
    privateRoomOutOfServicePolicy: isValidPolicy(patch.privateRoomOutOfServicePolicy)
      ? patch.privateRoomOutOfServicePolicy
      : current.privateRoomOutOfServicePolicy,
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${venueId}`, JSON.stringify(next))
    } catch {
      // Ignore storage quota or private-browsing errors.
    }
  }
  return next
}

export function getPrivateRoomPolicyLabel(policy: PrivateRoomOutOfServicePolicy): string {
  return policy === "keep_unbookable"
    ? "Keep room unbookable"
    : "Switch room to Hybrid mode"
}
