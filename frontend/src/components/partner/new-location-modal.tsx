"use client"

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { Check, LoaderCircle, LocateFixed, MapPin, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import {
  buildGoogleMapsUrl,
  isShortGoogleMapsLink,
  parseGoogleMapsCoords,
  resolveShortMapLink,
} from "@/lib/maps-location"
import { slugifyBranchName } from "@/lib/partner-branches"

type NewLocationModalContextValue = {
  openNewLocationModal: () => void
}

const NewLocationModalContext = createContext<NewLocationModalContextValue | null>(null)

export function useNewLocationModal(): NewLocationModalContextValue {
  const ctx = useContext(NewLocationModalContext)
  if (!ctx) {
    throw new Error("useNewLocationModal must be used inside NewLocationModalProvider")
  }
  return ctx
}

export function NewLocationModalProvider({ children }: { children: ReactNode }) {
  const { venues, areaLabels, setBranchAreaLabel, isOwner, brandProfile, createBranch } =
    useVenuePermissions()

  const existingSingleVenue = venues.length === 1 ? venues[0] : null
  const isExpandingFirstBranch = existingSingleVenue !== null
  const baseVenueName = venues[0]?.name || brandProfile.brandName || "Venue"

  const [open, setOpen] = useState(false)
  const [existingAreaLabel, setExistingAreaLabel] = useState("")
  const [newAreaLabel, setNewAreaLabel] = useState("")
  const [address, setAddress] = useState("")
  const [city, setCity] = useState("")
  const [showPinMap, setShowPinMap] = useState(false)
  const [mapsLink, setMapsLink] = useState("")
  const [lat, setLat] = useState("")
  const [lng, setLng] = useState("")
  const [locating, setLocating] = useState(false)
  const [resolvingLink, setResolvingLink] = useState(false)
  const [linkHint, setLinkHint] = useState<string | null>(null)
  const [createError, setCreateError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const openNewLocationModal = useCallback(() => {
    if (!isOwner) return
    setCreateError(null)
    if (venues.length === 1) {
      setExistingAreaLabel(areaLabels[venues[0].id] ?? "")
    }
    setCity((prev) => prev || brandProfile.headquartersCity || "")
    setShowPinMap(false)
    setMapsLink("")
    setLinkHint(null)
    setResolvingLink(false)
    setLat("")
    setLng("")
    setOpen(true)
  }, [isOwner, venues, areaLabels, brandProfile.headquartersCity])

  function resetForm() {
    setExistingAreaLabel("")
    setNewAreaLabel("")
    setAddress("")
    setCity("")
    setShowPinMap(false)
    setMapsLink("")
    setLinkHint(null)
    setResolvingLink(false)
    setLat("")
    setLng("")
    setCreateError(null)
  }

  function handleMapsLinkChange(value: string) {
    setMapsLink(value)
    setLinkHint(null)
    const parsed = parseGoogleMapsCoords(value)
    if (parsed) {
      setLat(String(parsed.lat))
      setLng(String(parsed.lng))
    }
  }

  async function tryResolveShortLink(rawUrl: string) {
    if (!isShortGoogleMapsLink(rawUrl)) return
    setResolvingLink(true)
    setLinkHint(null)
    const result = await resolveShortMapLink(rawUrl)
    setResolvingLink(false)
    if (result.ok) {
      setLat(String(result.latitude))
      setLng(String(result.longitude))
    } else {
      setLinkHint(result.message)
    }
  }

  function handleUseCurrentLocation() {
    setCreateError(null)
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setCreateError(
        normalizeError("Location access is not supported in this browser.", {
          source: "ui",
          operation: "geolocation_unsupported",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const parsedLat = Number(pos.coords.latitude.toFixed(6))
        const parsedLng = Number(pos.coords.longitude.toFixed(6))
        setLat(String(parsedLat))
        setLng(String(parsedLng))
        setMapsLink(buildGoogleMapsUrl(parsedLat, parsedLng))
        setLocating(false)
      },
      () => {
        setLocating(false)
        setCreateError(
          normalizeError("Could not detect current location. Paste a Google Maps link instead.", {
            source: "ui",
            operation: "geolocation_error",
            httpStatus: 400,
            log: false,
          }),
        )
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreateError(null)

    if (isExpandingFirstBranch && !existingAreaLabel.trim()) {
      setCreateError(
        normalizeError(
          `Add an area label for your existing "${existingSingleVenue.name}" location first.`,
          {
            source: "ui",
            operation: "validate_existing_area_label",
            httpStatus: 400,
            log: false,
          },
        ),
      )
      return
    }

    if (!newAreaLabel.trim() || !address.trim() || !city.trim()) {
      setCreateError(
        normalizeError("Area / branch label, street address, and city are required.", {
          source: "ui",
          operation: "validate_create_branch",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    const latVal = lat.trim() ? Number(lat) : null
    const lngVal = lng.trim() ? Number(lng) : null
    if (
      (latVal !== null && (!Number.isFinite(latVal) || latVal < -90 || latVal > 90)) ||
      (lngVal !== null && (!Number.isFinite(lngVal) || lngVal < -180 || lngVal > 180))
    ) {
      setCreateError(
        normalizeError("Enter valid coordinates or a full Google Maps link.", {
          source: "ui",
          operation: "validate_create_branch_coords",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    const formattedAddress = address.toLowerCase().includes(city.trim().toLowerCase())
      ? address.trim()
      : `${address.trim()}, ${city.trim()}`

    try {
      if (isExpandingFirstBranch && existingSingleVenue) {
        setBranchAreaLabel(existingSingleVenue.id, existingAreaLabel.trim())
      }

      const created = createBranch({
        name: baseVenueName,
        areaLabel: newAreaLabel.trim(),
        city: city.trim(),
        slug: slugifyBranchName(`${baseVenueName}-${newAreaLabel}`),
        address: formattedAddress,
        businessEmail: brandProfile.supportEmail,
        businessPhone: brandProfile.supportPhone,
        latitude: latVal,
        longitude: lngVal,
        status: "draft",
      })
      setOpen(false)
      resetForm()
      setNotice(
        isExpandingFirstBranch
          ? `Added ${newAreaLabel.trim()} branch. Multi-branch mode is now unlocked.`
          : `Added ${newAreaLabel.trim()} branch (${created.name}).`,
      )
    } catch (err) {
      setCreateError(normalizeError(err, { source: "ui", operation: "create_branch" }))
    }
  }

  return (
    <NewLocationModalContext.Provider value={{ openNewLocationModal }}>
      {notice ? (
        <div className="mb-4">
          <Notice
            tone="success"
            title="Saved"
            autoDismissMs={5000}
            onDismiss={() => setNotice(null)}
          >
            {notice}
          </Notice>
        </div>
      ) : null}

      {children}

      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen)
          if (!nextOpen) setCreateError(null)
        }}
      >
        <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto bg-card text-foreground sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{isExpandingFirstBranch ? "Add Another Branch" : "New Branch"}</DialogTitle>
            <DialogDescription>
              {isExpandingFirstBranch
                ? "Label your current location and add your new branch details."
                : `Create a new Draft branch for ${baseVenueName}.`}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            {createError ? (
              <ErrorAlert
                error={createError}
                operation={createError.operation}
                onDismiss={() => setCreateError(null)}
              />
            ) : null}

            {isExpandingFirstBranch && existingSingleVenue ? (
              <div className="space-y-2.5 rounded-xl border border-[#a21c78]/25 bg-[#a21c78]/[0.05] p-4">
                <p className="text-xs font-semibold text-foreground">
                  1. Label your existing location ({existingSingleVenue.name})
                </p>
                <div className="space-y-1.5">
                  <Label htmlFor="existing-area-label" className="text-xs">
                    Area / Branch Label <span className="text-[#a21c78]">*</span>
                  </Label>
                  <Input
                    id="existing-area-label"
                    required
                    value={existingAreaLabel}
                    onChange={(e) => setExistingAreaLabel(e.target.value)}
                    placeholder="e.g., Bahadurabad"
                    className="bg-background"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Since you&rsquo;re expanding, give your current location an area label so
                    players can tell them apart.
                  </p>
                </div>
              </div>
            ) : null}

            <div className="space-y-3 rounded-xl border border-border bg-background/50 p-4">
              {isExpandingFirstBranch ? (
                <p className="text-xs font-semibold text-foreground">2. Add your new location</p>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="new-branch-area" className="text-xs">
                    Area / Branch Label <span className="text-[#a21c78]">*</span>
                  </Label>
                  <Input
                    id="new-branch-area"
                    required
                    value={newAreaLabel}
                    onChange={(e) => setNewAreaLabel(e.target.value)}
                    placeholder="e.g., Clifton"
                    className="bg-background"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-branch-city" className="text-xs">
                    City <span className="text-[#a21c78]">*</span>
                  </Label>
                  <Input
                    id="new-branch-city"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g., Karachi"
                    className="bg-background"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-branch-address" className="text-xs">
                  Street Address <span className="text-[#a21c78]">*</span>
                </Label>
                <Input
                  id="new-branch-address"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Plot 4, Block 2, Clifton"
                  className="bg-background"
                />
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowPinMap((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
                >
                  <MapPin className="size-3.5" />
                  {showPinMap ? "Hide map pin" : "Pin Location on Map (optional)"}
                </button>

                {showPinMap ? (
                  <div className="mt-2.5 space-y-2.5 rounded-lg border border-border bg-card p-3">
                    <Input
                      value={mapsLink}
                      onChange={(e) => handleMapsLinkChange(e.target.value)}
                      onBlur={() => {
                        if (mapsLink.trim() && !parseGoogleMapsCoords(mapsLink) && isShortGoogleMapsLink(mapsLink)) {
                          void tryResolveShortLink(mapsLink)
                        }
                      }}
                      placeholder="Paste Google Maps link (short or full URL)"
                      className="bg-background text-xs"
                    />
                    {resolvingLink ? (
                      <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#a21c78] dark:text-[#F0ABDC]">
                        <LoaderCircle className="size-3 animate-spin" />
                        <span>Resolving link...</span>
                      </p>
                    ) : linkHint ? (
                      <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                        {linkHint}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={locating}
                        onClick={handleUseCurrentLocation}
                        className="border-border bg-background text-xs hover:border-[#a21c78] hover:text-[#a21c78]"
                      >
                        <LocateFixed className="size-3 text-[#a21c78]" />
                        {locating ? "Locating..." : "Use Current Location"}
                      </Button>
                      {lat && lng && parseGoogleMapsCoords(`${lat},${lng}`) ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          <Check className="size-3" />
                          Pin ready
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90">
                <Plus className="size-4" />
                {isExpandingFirstBranch ? "Save & Add Branch" : "Create Branch"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </NewLocationModalContext.Provider>
  )
}
