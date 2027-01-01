export interface MapCoordinates {
  lat: number
  lng: number
}

export const SHORT_MAPS_FALLBACK_HINT =
  "Couldn't read coordinates from that short link. Open it in a browser and copy the full URL containing @lat,lng, or tap Use Current Location."

export function isValidCoordPair(
  lat: number | null | undefined,
  lng: number | null | undefined,
): lat is number {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  )
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`
}

function validateLatLng(latStr: string, lngStr: string): MapCoordinates | null {
  const lat = Number(latStr)
  const lng = Number(lngStr)
  if (!isValidCoordPair(lat, lng)) return null
  return { lat, lng }
}

export function parseGoogleMapsCoords(raw: string): MapCoordinates | null {
  const input = raw.trim()
  if (!input) return null

  const atMatch = /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/.exec(input)
  if (atMatch) return validateLatLng(atMatch[1], atMatch[2])

  const pathMatch =
    /\/maps\/(?:search|place)\/(-?\d+(?:\.\d+)?),(?:\+|%20|\s)*(-?\d+(?:\.\d+)?)/i.exec(input)
  if (pathMatch) return validateLatLng(pathMatch[1], pathMatch[2])

  const bangMatch = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(input)
  if (bangMatch) return validateLatLng(bangMatch[1], bangMatch[2])

  const queryMatch =
    /[?&](?:q|query|ll|center)=(-?\d+(?:\.\d+)?)(?:%2C|,)(?:\+|%20|\s)*(-?\d+(?:\.\d+)?)/i.exec(
      input,
    )
  if (queryMatch) return validateLatLng(queryMatch[1], queryMatch[2])

  const pairMatch = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(input)
  if (pairMatch) return validateLatLng(pairMatch[1], pairMatch[2])

  return null
}

function isShortGoogleMapsHost(host: string, path: string): boolean {
  if (host === "maps.app.goo.gl") return true
  if (host === "goo.gl" && path.startsWith("/maps")) return true
  return false
}

export function isShortGoogleMapsLink(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false
    return isShortGoogleMapsHost(parsed.hostname.toLowerCase(), parsed.pathname.toLowerCase())
  } catch {
    return false
  }
}

export function parseAllowedGoogleMapsUrl(raw: string): URL | null {
  let parsed: URL
  try {
    parsed = new URL(raw.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null
  const host = parsed.hostname.toLowerCase()
  const path = parsed.pathname.toLowerCase()

  if (isShortGoogleMapsHost(host, path)) {
    if (parsed.protocol === "http:") {
      parsed.protocol = "https:"
    }
    return parsed
  }

  if (parsed.protocol !== "https:") return null
  if (host === "maps.google.com") return parsed
  if ((host === "google.com" || host === "www.google.com") && path.startsWith("/maps")) {
    return parsed
  }
  if (host === "consent.google.com") return parsed
  return null
}

export interface ResolveMapLinkResult {
  ok: true
  latitude: number
  longitude: number
  resolvedUrl: string
}

export interface ResolveMapLinkFailure {
  ok: false
  message: string
}

export async function resolveShortMapLink(
  url: string,
): Promise<ResolveMapLinkResult | ResolveMapLinkFailure> {
  try {
    const response = await fetch("/api/resolve-map-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url.trim() }),
    })
    const payload = (await response.json().catch(() => null)) as {
      latitude?: unknown
      longitude?: unknown
      resolvedUrl?: unknown
      error?: unknown
    } | null

    if (
      response.ok &&
      payload &&
      typeof payload.latitude === "number" &&
      typeof payload.longitude === "number" &&
      isValidCoordPair(payload.latitude, payload.longitude)
    ) {
      return {
        ok: true,
        latitude: payload.latitude,
        longitude: payload.longitude,
        resolvedUrl: typeof payload.resolvedUrl === "string" ? payload.resolvedUrl : url,
      }
    }

    return { ok: false, message: SHORT_MAPS_FALLBACK_HINT }
  } catch {
    return { ok: false, message: SHORT_MAPS_FALLBACK_HINT }
  }
}
