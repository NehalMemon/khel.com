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
        error: "Only Google Maps links (maps.app.goo.gl, goo.gl/maps, google.com/maps) are allowed.",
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
  } catch {
    return NextResponse.json(
      { error: SHORT_MAPS_FALLBACK_HINT, code: "RESOLVE_FAILED" },
      { status: 502 },
    )
  }
}
