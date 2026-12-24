"use client"

import { useEffect, useRef, useState } from "react"
import { Crosshair, LoaderCircle, MapPin, Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

const KARACHI_CENTER: [number, number] = [24.8607, 67.0011]

export function VenueMapPicker({
  latitude,
  longitude,
  onChange,
  readOnly = false,
}: {
  latitude: number | null
  longitude: number | null
  onChange?: (coords: { latitude: number; longitude: number }) => void
  readOnly?: boolean
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<import("leaflet").Map | null>(null)
  const markerRef = useRef<import("leaflet").Marker | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [searching, setSearching] = useState(false)
  const [locating, setLocating] = useState(false)
  const [geoError, setGeoError] = useState<string | null>(null)

  const lat = latitude ?? KARACHI_CENTER[0]
  const lng = longitude ?? KARACHI_CENTER[1]

  useEffect(() => {
    let cancelled = false

    async function initMap() {
      if (!containerRef.current || mapRef.current) return
      const L = (await import("leaflet")).default
      if (cancelled || !containerRef.current) return

      const map = L.map(containerRef.current, {
        center: [lat, lng],
        zoom: 13,
        zoomControl: true,
      })

      const tileUrl =
        process.env.NEXT_PUBLIC_MAP_TILE_URL ||
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      const tileAttribution =
        process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ||
        "&copy; OpenStreetMap contributors"

      L.tileLayer(tileUrl, {
        attribution: tileAttribution,
        maxZoom: 19,
      }).addTo(map)

      const pinIcon = L.divIcon({
        className: "khel-map-pin",
        html: `<div style="width:20px;height:20px;border-radius:9999px;background:#10b981;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.6);"></div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      })

      const marker = L.marker([lat, lng], {
        draggable: !readOnly,
        icon: pinIcon,
      }).addTo(map)

      if (!readOnly) {
        marker.on("dragend", () => {
          const pos = marker.getLatLng()
          onChange?.({
            latitude: Number(pos.lat.toFixed(6)),
            longitude: Number(pos.lng.toFixed(6)),
          })
        })

        map.on("click", (e: import("leaflet").LeafletMouseEvent) => {
          marker.setLatLng(e.latlng)
          onChange?.({
            latitude: Number(e.latlng.lat.toFixed(6)),
            longitude: Number(e.latlng.lng.toFixed(6)),
          })
        })
      }

      mapRef.current = map
      markerRef.current = marker
    }

    void initMap()

    return () => {
      cancelled = true
      if (mapRef.current) {
        mapRef.current.remove()
        mapRef.current = null
        markerRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly])

  useEffect(() => {
    if (mapRef.current && markerRef.current && latitude !== null && longitude !== null) {
      markerRef.current.setLatLng([latitude, longitude])
      mapRef.current.setView([latitude, longitude], mapRef.current.getZoom())
    }
  }, [latitude, longitude])

  async function handleSearch() {
    if (!searchQuery.trim() || readOnly) return
    setSearching(true)
    setGeoError(null)
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
          `${searchQuery.trim()}, Pakistan`,
        )}`,
      )
      const data = (await res.json()) as Array<{ lat?: string; lon?: string }>
      const hit = data[0]
      if (!hit?.lat || !hit?.lon) {
        setGeoError("Location not found. Try a nearby landmark or area name.")
        return
      }
      const nextLat = Number(Number(hit.lat).toFixed(6))
      const nextLng = Number(Number(hit.lon).toFixed(6))
      onChange?.({ latitude: nextLat, longitude: nextLng })
    } catch {
      setGeoError("Could not search location right now.")
    } finally {
      setSearching(false)
    }
  }

  function handleUseCurrentLocation() {
    if (readOnly || !navigator.geolocation) {
      setGeoError("Geolocation is not supported in this browser.")
      return
    }
    setLocating(true)
    setGeoError(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false)
        onChange?.({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        })
      },
      () => {
        setLocating(false)
        setGeoError("Could not access your current location.")
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  return (
    <div className="space-y-2.5">
      <link
        rel="stylesheet"
        href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
        crossOrigin=""
      />

      {!readOnly ? (
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Jump to area (e.g. Clifton, DHA Phase 6)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  void handleSearch()
                }
              }}
              className="h-9 pl-8 text-xs"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={searching}
            onClick={() => void handleSearch()}
          >
            {searching ? <LoaderCircle className="size-3.5 animate-spin" /> : "Find"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={locating}
            onClick={handleUseCurrentLocation}
          >
            {locating ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <Crosshair className="size-3.5" />
            )}
            Use Current Location
          </Button>
        </div>
      ) : null}

      {geoError ? <p className="text-xs text-amber-400">{geoError}</p> : null}

      <div
        ref={containerRef}
        className="h-56 w-full overflow-hidden rounded-xl border border-border bg-[#121212]"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <MapPin className="size-3.5 text-primary" />
          {readOnly ? "Submitted venue pin" : "Click map or drag pin to fine-tune"}
        </span>
        <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
          {lat.toFixed(5)}, {lng.toFixed(5)}
        </Badge>
      </div>
    </div>
  )
}
