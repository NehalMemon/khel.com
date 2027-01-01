import { NextResponse } from "next/server"
import { z } from "zod"
import {
  parseAllowedGoogleMapsUrl,
  parseGoogleMapsCoords,
  SHORT_MAPS_FALLBACK_HINT,
} from "@/lib/maps-location"

const requestSchema = z.object({
  url: z.string().trim().min(1).max(2048),
})

const MAX_REDIRECT_HOPS = 6
const FETCH_TIMEOUT_MS = 6000
const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX_REQUESTS = 20
const RATE_LIMIT_MAX_BUCKETS = 1000

const requestLogByIp = new Map<string, number[]>()

function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for")
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim()
    if (firstIp) return firstIp
  }
  const realIp = request.headers.get("x-real-ip")?.trim()
  if (realIp) return realIp
  return "unknown"
}

function pruneRateLimitBuckets(now: number): void {
  const cutoff = now - RATE_LIMIT_WINDOW_MS
  for (const [ip, timestamps] of requestLogByIp) {
    const active = timestamps.filter((ts) => ts > cutoff)
    if (active.length === 0) {
      requestLogByIp.delete(ip)
    } else if (active.length !== timestamps.length) {
      requestLogByIp.set(ip, active)
    }
  }

  while (requestLogByIp.size >= RATE_LIMIT_MAX_BUCKETS) {
    const oldestKey = requestLogByIp.keys().next().value
    if (oldestKey === undefined) break
    requestLogByIp.delete(oldestKey)
  }
}

function checkRateLimit(
  ip: string,
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const now = Date.now()
  const cutoff = now - RATE_LIMIT_WINDOW_MS
  const existing = (requestLogByIp.get(ip) ?? []).filter((ts) => ts > cutoff)

  if (existing.length >= RATE_LIMIT_MAX_REQUESTS) {
    requestLogByIp.delete(ip)
    requestLogByIp.set(ip, existing)
    const oldestInWindow = existing[0] ?? now
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldestInWindow + RATE_LIMIT_WINDOW_MS - now) / 1000),
    )
    return { allowed: false, retryAfterSeconds }
  }

  if (requestLogByIp.has(ip)) {
    requestLogByIp.delete(ip)
  } else if (requestLogByIp.size >= RATE_LIMIT_MAX_BUCKETS) {
    pruneRateLimitBuckets(now)
  }

  existing.push(now)
  requestLogByIp.set(ip, existing)
  return { allowed: true }
}

function extractCoordsFromResolvedUrl(resolvedUrl: string): { lat: number; lng: number } | null {
  const direct = parseGoogleMapsCoords(resolvedUrl)
  if (direct) return direct

  try {
    const parsed = new URL(resolvedUrl)
    const nested = parsed.searchParams.get("continue") ?? parsed.searchParams.get("q")
    if (nested) {
      const fromNested = parseGoogleMapsCoords(decodeURIComponent(nested))
      if (fromNested) return fromNested
    }
  } catch {
    return null
  }
  return null
}

function isAllowedInitialMapsUrl(raw: string): URL | null {
  const parsed = parseAllowedGoogleMapsUrl(raw)
  if (!parsed) return null
  if (parsed.hostname.toLowerCase() === "consent.google.com") return null
  return parsed
}

export async function POST(request: Request) {
  const rateLimit = checkRateLimit(getClientIp(request))
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: "Too many map link resolution requests. Please try again shortly.",
        code: "RATE_LIMITED",
      },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      },
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body.", code: "INVALID_REQUEST" },
      { status: 400 },
    )
  }

  const parsedBody = requestSchema.safeParse(body)
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Provide a valid Google Maps URL.", code: "INVALID_URL" },
      { status: 400 },
    )
  }

  const initialUrl = isAllowedInitialMapsUrl(parsedBody.data.url)
  if (!initialUrl) {
    return NextResponse.json(
      {
        error:
          "Only Google Maps links (maps.app.goo.gl, goo.gl/maps, https://google.com/maps) are allowed.",
        code: "DISALLOWED_HOST",
      },
      { status: 400 },
    )
  }

  const direct = extractCoordsFromResolvedUrl(initialUrl.toString())
  if (direct) {
    return NextResponse.json({
      latitude: direct.lat,
      longitude: direct.lng,
      resolvedUrl: initialUrl.toString(),
    })
  }

  try {
    let currentUrl = initialUrl

    for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop += 1) {
      const response = await fetch(currentUrl.toString(), {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          "User-Agent": "KhelMapLinkResolver/1.0",
        },
      })

      const locationHeader = response.headers.get("location")
      if (response.status >= 300 && response.status < 400 && locationHeader) {
        let nextUrl: URL
        try {
          nextUrl = new URL(locationHeader, currentUrl)
        } catch {
          break
        }

        const coordsInLocation = extractCoordsFromResolvedUrl(nextUrl.toString())
        if (coordsInLocation) {
          return NextResponse.json({
            latitude: coordsInLocation.lat,
            longitude: coordsInLocation.lng,
            resolvedUrl: nextUrl.toString(),
          })
        }

        const allowedNext = parseAllowedGoogleMapsUrl(nextUrl.toString())
        if (!allowedNext) {
          return NextResponse.json(
            { error: SHORT_MAPS_FALLBACK_HINT, code: "DISALLOWED_REDIRECT" },
            { status: 422 },
          )
        }
        currentUrl = allowedNext
        continue
      }

      const finalCoords = extractCoordsFromResolvedUrl(response.url || currentUrl.toString())
      if (finalCoords) {
        return NextResponse.json({
          latitude: finalCoords.lat,
          longitude: finalCoords.lng,
          resolvedUrl: response.url || currentUrl.toString(),
        })
      }

      const htmlSnippet = (await response.text()).slice(0, 60000)
      const ogMatch =
        /https?:\/\/(?:www\.)?google\.com\/maps[^"'\s<>]*?(@-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?|!3d-?\d+(?:\.\d+)?!4d-?\d+(?:\.\d+)?|[?&](?:q|ll|center)=-?\d+(?:\.\d+)?(?:%2C|,)-?\d+(?:\.\d+)?)/i.exec(
          htmlSnippet,
        )
      if (ogMatch) {
        const fromHtml = parseGoogleMapsCoords(ogMatch[0])
        if (fromHtml) {
          return NextResponse.json({
            latitude: fromHtml.lat,
            longitude: fromHtml.lng,
            resolvedUrl: currentUrl.toString(),
          })
        }
      }

      break
    }

    return NextResponse.json(
      { error: SHORT_MAPS_FALLBACK_HINT, code: "COORDS_NOT_FOUND" },
      { status: 422 },
    )
  } catch (error: unknown) {
    console.error("[KHEL_API][resolve-map-link]", {
      host: initialUrl.hostname,
      error: error instanceof Error ? error.message : String(error),
    })
    return NextResponse.json(
      { error: SHORT_MAPS_FALLBACK_HINT, code: "RESOLVE_FAILED" },
      { status: 502 },
    )
  }
}
