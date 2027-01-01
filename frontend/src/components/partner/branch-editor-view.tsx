"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState, useSyncExternalStore } from "react"
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Pencil,
  Plus,
  QrCode,
  Send,
  Trash2,
  X,
} from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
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
import { Textarea } from "@/components/ui/textarea"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { BranchMediaManager } from "@/components/partner/branch-media-manager"
import { BranchReadinessModal } from "@/components/partner/branch-readiness-modal"
import { DualSidebarShell } from "@/components/partner/dual-sidebar-shell"
import { VenueQrModal } from "@/components/partner/venue-qr-modal"
import {
  getVenueSecondaryNavConfig,
  isVenueWorkspaceTab,
  type VenueWorkspaceTab,
} from "@/lib/partner-nav-config"
import PartnerHoursPanel from "@/components/partner/hours-panel"
import PartnerPricingPanel from "@/components/partner/pricing-panel"
import { PartnerFeedPanel } from "@/components/partner/partner-feed-panel"
import { PartnerReviewsPanel } from "@/components/partner/partner-reviews-panel"
import PartnerResourcesPanel from "@/components/partner/resources-panel"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import {
  buildGoogleMapsUrl,
  isShortGoogleMapsLink,
  isValidCoordPair,
  parseGoogleMapsCoords,
  resolveShortMapLink,
  SHORT_MAPS_FALLBACK_HINT,
} from "@/lib/maps-location"
import { isLocalBranchId } from "@/lib/partner-branches"
import { readPricingTemplates } from "@/lib/partner-pricing"
import { evaluateBranchReadiness } from "@/lib/partner-readiness"
import type { Json, TablesUpdate } from "@/lib/database.types"
import type { VenueWithResources } from "@/lib/queries/partner"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"
import { cn } from "@/lib/utils"

const AMENITY_FLAGS = [
  { key: "parking", label: "Parking" },
  { key: "wifi", label: "Wi-Fi" },
  { key: "air_conditioning", label: "Air Conditioning" },
  { key: "cafeteria", label: "Cafeteria / Snacks" },
  { key: "washrooms", label: "Washrooms" },
  { key: "prayer_area", label: "Prayer Area" },
] as const

type EditorSection = "identity" | "contact" | "amenities"

type BranchDraft = {
  name: string
  slug: string
  address: string
  description: string
  latitude: string
  longitude: string
  businessEmail: string
  businessPhone: string
  businessWhatsapp: string
  flags: Record<string, boolean>
}

function readAmenityFlags(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const src = raw as Record<string, unknown>
  const out: Record<string, boolean> = {}
  for (const flag of AMENITY_FLAGS) {
    out[flag.key] = src[flag.key] === true
  }
  return out
}

function buildBranchDraft(venue: VenueWithResources): BranchDraft {
  return {
    name: venue.name ?? "",
    slug: venue.slug ?? "",
    address: venue.address ?? "",
    description: venue.description ?? "",
    latitude:
      typeof venue.latitude === "number" && Number.isFinite(venue.latitude)
        ? String(venue.latitude)
        : "",
    longitude:
      typeof venue.longitude === "number" && Number.isFinite(venue.longitude)
        ? String(venue.longitude)
        : "",
    businessEmail: venue.business_email ?? "",
    businessPhone: venue.business_phone ?? "",
    businessWhatsapp: venue.business_whatsapp ?? "",
    flags: readAmenityFlags(venue.amenities),
  }
}

function isSectionDirty(section: EditorSection, draft: BranchDraft, base: BranchDraft): boolean {
  if (section === "identity") {
    return (
      draft.name !== base.name ||
      draft.slug !== base.slug ||
      draft.address !== base.address ||
      draft.description !== base.description ||
      draft.latitude !== base.latitude ||
      draft.longitude !== base.longitude
    )
  }
  if (section === "contact") {
    return (
      draft.businessEmail !== base.businessEmail ||
      draft.businessPhone !== base.businessPhone ||
      draft.businessWhatsapp !== base.businessWhatsapp
    )
  }
  return AMENITY_FLAGS.some(
    (flag) => Boolean(draft.flags[flag.key]) !== Boolean(base.flags[flag.key]),
  )
}

export type { VenueWorkspaceTab }

function VenueTabQuerySync({ onSelect }: { onSelect: (tab: VenueWorkspaceTab) => void }) {
  const searchParams = useSearchParams()
  const raw = searchParams.get("tab")

  useEffect(() => {
    if (isVenueWorkspaceTab(raw)) {
      onSelect(raw)
    }
  }, [raw, onSelect])

  return null
}

export interface BranchEditorViewProps {
  branch: VenueWithResources
  singleVenueMode?: boolean
  onRequestAddLocation?: () => void
  onRequestDeleteLocal?: (branch: VenueWithResources) => void
}

export function BranchEditorView({
  branch,
  singleVenueMode = false,
  onRequestAddLocation,
  onRequestDeleteLocal,
}: BranchEditorViewProps) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const {
    branchesById,
    can,
    isOwner,
    isLocalBranch,
    setSelectedBranchId,
    updateLocalBranch,
  } = useVenuePermissions()
  const canEdit = isOwner || can("edit_venue_profile")

  const baseline = buildBranchDraft(branch)
  const isHydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )
  const isLocal = isLocalBranchId(branch.id)
  const summary = branchesById[branch.id]
  const noun = singleVenueMode ? "Venue" : "Branch"

  const [activeTab, setActiveTab] = useState<VenueWorkspaceTab>("details")
  const [qrModalOpen, setQrModalOpen] = useState(false)
  const [readinessOpen, setReadinessOpen] = useState(false)
  const [optimisticStatus, setOptimisticStatus] = useState<"draft" | "published" | null>(null)
  const pricingTemplates = isHydrated ? readPricingTemplates(branch.id) : []
  const readinessReport = evaluateBranchReadiness(branch, pricingTemplates)
  const displayStatus = optimisticStatus ?? branch.status
  const [activeEditSection, setActiveEditSection] = useState<EditorSection | null>(null)
  const [draft, setDraft] = useState<BranchDraft | null>(null)
  const [locationModalOpen, setLocationModalOpen] = useState(false)
  const [mapsLinkInput, setMapsLinkInput] = useState("")
  const [locationLat, setLocationLat] = useState("")
  const [locationLng, setLocationLng] = useState("")
  const [showManualCoords, setShowManualCoords] = useState(false)
  const [locating, setLocating] = useState(false)
  const [resolvingLink, setResolvingLink] = useState(false)
  const [linkHint, setLinkHint] = useState<string | null>(null)
  const [savingLocation, setSavingLocation] = useState(false)
  const [locationError, setLocationError] = useState<AppError | null>(null)
  const [savingSection, setSavingSection] = useState<EditorSection | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const hasMapCoords =
    isValidCoordPair(branch.latitude, branch.longitude) && typeof branch.longitude === "number"
  const googleMapsUrl =
    hasMapCoords && typeof branch.latitude === "number" && typeof branch.longitude === "number"
      ? buildGoogleMapsUrl(branch.latitude, branch.longitude)
      : null
  const draftLatNum = draft?.latitude.trim() ? Number(draft.latitude) : null
  const draftLngNum = draft?.longitude.trim() ? Number(draft.longitude) : null
  const draftMapsUrl =
    isValidCoordPair(draftLatNum, draftLngNum) && typeof draftLngNum === "number"
      ? buildGoogleMapsUrl(draftLatNum, draftLngNum)
      : null

  function openLocationModal() {
    if (!canEdit || activeEditSection !== "identity") return
    setLocationError(null)
    setLinkHint(null)
    setResolvingLink(false)
    setMapsLinkInput("")
    setLocationLat(draft?.latitude ?? "")
    setLocationLng(draft?.longitude ?? "")
    setShowManualCoords(false)
    setLocationModalOpen(true)
  }

  function handleMapsLinkChange(value: string) {
    setMapsLinkInput(value)
    setLocationError(null)
    setLinkHint(null)
    const parsed = parseGoogleMapsCoords(value)
    if (parsed) {
      setLocationLat(String(parsed.lat))
      setLocationLng(String(parsed.lng))
    }
  }

  async function tryResolveShortLink(rawUrl: string): Promise<{ lat: number; lng: number } | null> {
    if (!isShortGoogleMapsLink(rawUrl)) return null
    setResolvingLink(true)
    setLinkHint(null)
    const result = await resolveShortMapLink(rawUrl)
    setResolvingLink(false)
    if (result.ok) {
      setLocationLat(String(result.latitude))
      setLocationLng(String(result.longitude))
      return { lat: result.latitude, lng: result.longitude }
    }
    setLinkHint(result.message)
    return null
  }

  function handleUseCurrentLocation() {
    setLocationError(null)
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setLocationError(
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
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6))
        const lng = Number(position.coords.longitude.toFixed(6))
        setLocationLat(String(lat))
        setLocationLng(String(lng))
        setMapsLinkInput(buildGoogleMapsUrl(lat, lng))
        setLocating(false)
      },
      (geoErr) => {
        setLocating(false)
        const message =
          geoErr.code === geoErr.PERMISSION_DENIED
            ? "Location permission denied. Allow access in your browser or paste a Google Maps link instead."
            : geoErr.code === geoErr.TIMEOUT
              ? "Timed out while finding your location. Try again or paste a Google Maps link."
              : "Could not detect your current location. Paste a Google Maps link instead."
        setLocationError(
          normalizeError(message, {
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

  async function handleSaveLocation() {
    if (!canEdit || activeEditSection !== "identity") return
    setLocationError(null)
    setLinkHint(null)

    let nextLatStr = locationLat.trim()
    let nextLngStr = locationLng.trim()

    if (mapsLinkInput.trim()) {
      const parsed = parseGoogleMapsCoords(mapsLinkInput)
      if (parsed) {
        nextLatStr = String(parsed.lat)
        nextLngStr = String(parsed.lng)
      } else if (isShortGoogleMapsLink(mapsLinkInput)) {
        const resolved = await tryResolveShortLink(mapsLinkInput)
        if (!resolved) {
          setLinkHint(SHORT_MAPS_FALLBACK_HINT)
          return
        }
        nextLatStr = String(resolved.lat)
        nextLngStr = String(resolved.lng)
      } else if (!nextLatStr || !nextLngStr) {
        setLinkHint(SHORT_MAPS_FALLBACK_HINT)
        return
      }
    }

    const latVal = nextLatStr ? Number(nextLatStr) : null
    const lngVal = nextLngStr ? Number(nextLngStr) : null

    if (latVal === null || lngVal === null) {
      setLinkHint("Paste a Google Maps link, use your current location, or enter coordinates manually.")
      return
    }
    if (!Number.isFinite(latVal) || latVal < -90 || latVal > 90 || !Number.isFinite(lngVal) || lngVal < -180 || lngVal > 180) {
      setLocationError(
        normalizeError("Enter valid coordinates: latitude -90 to 90 and longitude -180 to 180.", {
          source: "ui",
          operation: "validate_branch_coordinates",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    setSavingLocation(true)
    try {
      setDraft((prev) =>
        prev ? { ...prev, latitude: String(latVal), longitude: String(lngVal) } : prev,
      )
      setLocationModalOpen(false)
      setNotice("Location applied to draft. Click Save to finish.")
    } finally {
      setSavingLocation(false)
    }
  }

  function handleTabChange(nextTab: VenueWorkspaceTab) {
    setSelectedBranchId(branch.id)
    setActiveTab(nextTab)
    const basePath = singleVenueMode
      ? "/partner/dashboard/venues"
      : `/partner/dashboard/venues/${encodeURIComponent(branch.id)}`
    router.replace(nextTab === "details" ? basePath : `${basePath}?tab=${nextTab}`, {
      scroll: false,
    })
  }

  const publicBaseUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    (typeof window !== "undefined" ? window.location.origin : "")
  ).replace(/\/+$/, "")
  const shareableUrl = publicBaseUrl
    ? `${publicBaseUrl}/venues/${branch.slug}`
    : `/venues/${branch.slug}`

  async function handleCopyShareLink() {
    setError(null)
    try {
      await navigator.clipboard.writeText(shareableUrl)
      setNotice("Link copied.")
    } catch {
      setError(
        normalizeError("Could not copy the link. Please copy it manually.", {
          source: "ui",
          operation: "copy_share_link",
          httpStatus: 400,
          log: false,
        }),
      )
    }
  }

  function startSectionEdit(section: EditorSection) {
    setError(null)
    setDraft(buildBranchDraft(branch))
    setActiveEditSection(section)
  }

  function cancelSectionEdit() {
    setError(null)
    setLocationModalOpen(false)
    setLocationError(null)
    setDraft(null)
    setActiveEditSection(null)
  }

  async function handleSaveSection(section: EditorSection) {
    if (!draft || !canEdit) return
    setError(null)
    setNotice(null)

    const payload: Pick<
      TablesUpdate<"venues">,
      | "name"
      | "address"
      | "description"
      | "latitude"
      | "longitude"
      | "business_email"
      | "business_phone"
      | "business_whatsapp"
      | "amenities"
    > = {}

    if (section === "identity") {
      if (!draft.name.trim() || !draft.address.trim()) {
        setError(
          normalizeError(`${noun} name and street address are required.`, {
            source: "ui",
            operation: "validate_branch_identity",
            httpStatus: 400,
            log: false,
          }),
        )
        return
      }
      const latVal = draft.latitude.trim() ? Number(draft.latitude) : null
      const lngVal = draft.longitude.trim() ? Number(draft.longitude) : null
      if (
        (latVal !== null && (!Number.isFinite(latVal) || latVal < -90 || latVal > 90)) ||
        (lngVal !== null && (!Number.isFinite(lngVal) || lngVal < -180 || lngVal > 180))
      ) {
        setError(
          normalizeError(
            "Enter valid coordinates: latitude between -90 and 90, longitude between -180 and 180.",
            {
              source: "ui",
              operation: "validate_branch_coordinates",
              httpStatus: 400,
              log: false,
            },
          ),
        )
        return
      }
      if ((latVal === null) !== (lngVal === null)) {
        setError(
          normalizeError("Provide both latitude and longitude, or leave both blank.", {
            source: "ui",
            operation: "validate_branch_coordinates",
            httpStatus: 400,
            log: false,
          }),
        )
        return
      }
      payload.name = draft.name.trim()
      payload.address = draft.address.trim()
      payload.description = draft.description.trim() || null
      payload.latitude = latVal
      payload.longitude = lngVal
    } else if (section === "contact") {
      payload.business_email = draft.businessEmail.trim() || null
      payload.business_phone = draft.businessPhone.trim() || null
      payload.business_whatsapp = draft.businessWhatsapp.trim() || null
    } else {
      const baseAmenities: Record<string, Json | undefined> =
        branch.amenities && typeof branch.amenities === "object" && !Array.isArray(branch.amenities)
          ? { ...branch.amenities }
          : {}
      for (const flag of AMENITY_FLAGS) {
        baseAmenities[flag.key] = Boolean(draft.flags[flag.key])
      }
      payload.amenities = baseAmenities
    }

    setSavingSection(section)
    try {
      if (isLocalBranch(branch.id)) {
        updateLocalBranch(branch.id, payload)
      } else {
        const supabase = getSupabaseBrowserClient()
        const { error: updateErr } = await supabase
          .from("venues")
          .update(payload)
          .eq("id", branch.id)
        if (updateErr) throw updateErr
        await queryClient.invalidateQueries({ queryKey: ["partner", "venues"] })
      }
      setActiveEditSection(null)
      setDraft(null)
      setNotice(
        section === "identity"
          ? `Saved. ${noun} details updated.`
          : section === "contact"
            ? "Saved. Contact details updated."
            : "Saved. Amenities updated.",
      )
    } catch (err) {
      setError(
        normalizeError(err, { source: "supabase_db", operation: `save_branch_${section}` }),
      )
    } finally {
      setSavingSection(null)
    }
  }

  async function executePublishStatus(nextStatus: "draft" | "published") {
    setError(null)
    setNotice(null)
    setPublishing(true)
    setOptimisticStatus(nextStatus)
    try {
      if (isLocalBranch(branch.id)) {
        updateLocalBranch(branch.id, { status: nextStatus })
        setReadinessOpen(false)
        setOptimisticStatus(null)
        setNotice(
          nextStatus === "published"
            ? `${branch.name} is now live.`
            : `${branch.name} moved back to draft.`,
        )
        return
      }
      const supabase = getSupabaseBrowserClient()
      const { error: updateErr } = await supabase
        .from("venues")
        .update({ status: nextStatus })
        .eq("id", branch.id)
      if (updateErr) throw updateErr
      await queryClient.invalidateQueries({ queryKey: ["partner", "venues"] })
      setReadinessOpen(false)
      setOptimisticStatus(null)
      setNotice(
        nextStatus === "published"
          ? `${branch.name} is now live.`
          : `${branch.name} moved back to draft.`,
      )
    } catch (err) {
      setOptimisticStatus(null)
      setError(
        normalizeError(err, { source: "supabase_db", operation: "toggle_venue_publish" }),
      )
    } finally {
      setPublishing(false)
    }
  }

  async function handleTogglePublish() {
    if (!canEdit) return
    setError(null)
    setNotice(null)
    const nextStatus = displayStatus === "published" ? "draft" : "published"

    if (
      nextStatus === "published" &&
      (!readinessReport.canPublish || readinessReport.warnings.length > 0)
    ) {
      setReadinessOpen(true)
      return
    }

    await executePublishStatus(nextStatus)
  }

  const secondaryNavConfig = getVenueSecondaryNavConfig({
    singleVenueMode,
    isMultiBranch: !singleVenueMode,
  })
  const allSecondaryItems = secondaryNavConfig.groups.flatMap((g) => g.items)
  const activeNavMeta =
    allSecondaryItems.find((item) => item.id === activeTab) ?? allSecondaryItems[0]

  return (
    <>
      <Suspense fallback={null}>
        <VenueTabQuerySync
          onSelect={(tab) => {
            setSelectedBranchId(branch.id)
            setActiveTab(tab)
          }}
        />
      </Suspense>

      <DualSidebarShell
        config={secondaryNavConfig}
        activeId={activeTab}
        isLocalBranch={isLocal}
        mobileContextLabel={branch.name}
        mobileStatusSlot={
          <Badge
            className={
              displayStatus === "published"
                ? "shrink-0 bg-emerald-500/15 text-[10px] font-semibold text-emerald-700 capitalize dark:text-emerald-400"
                : "shrink-0 bg-amber-500/15 text-[10px] font-semibold text-amber-700 capitalize dark:text-amber-400"
            }
          >
            {displayStatus}
          </Badge>
        }
        onSelect={(id) => {
          if (isVenueWorkspaceTab(id)) {
            handleTabChange(id)
          }
        }}
      >
        {/* Main Workspace Header (branch name + Draft/Published badge live here) */}
        <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <activeNavMeta.icon className="size-5 shrink-0 text-[#a21c78]" />
              <h1 className="text-xl font-bold tracking-tight text-foreground">
                {activeTab === "details" ? branch.name : activeNavMeta.label}
              </h1>
              {activeTab !== "details" ? (
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  · {branch.name}
                </span>
              ) : null}
              <Badge
                className={
                  displayStatus === "published"
                    ? "bg-emerald-500/15 text-[11px] font-semibold text-emerald-700 capitalize dark:text-emerald-400"
                    : "bg-amber-500/15 text-[11px] font-semibold text-amber-700 capitalize dark:text-amber-400"
                }
              >
                {displayStatus}
              </Badge>
              {isLocal ? (
                <Badge variant="outline" className="border-border text-[11px]">
                  Local Draft
                </Badge>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              Manage details, operating hours, floor-plan layout, pricing, and community tools.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? (
              <button
                type="button"
                onClick={() => setReadinessOpen(true)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/40",
                  readinessReport.status === "ready"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400"
                    : readinessReport.status === "ready_with_warnings"
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
                      : "border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15",
                )}
              >
                {readinessReport.badgeLabel}
                {readinessReport.status !== "ready" ? (
                  <span className="tabular-nums opacity-80">
                    ({readinessReport.completedBlockingCount}/{readinessReport.totalBlockingCount})
                  </span>
                ) : null}
              </button>
            ) : null}
            {canEdit ? (
              <Button
                type="button"
                size="sm"
                disabled={publishing}
                onClick={() => void handleTogglePublish()}
                className={cn(
                  displayStatus === "published"
                    ? "border border-border bg-background text-foreground hover:bg-muted"
                    : "bg-[#a21c78] text-white hover:bg-[#a21c78]/90",
                )}
              >
                {publishing ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
                {displayStatus === "published" ? "Unpublish" : "Publish"}
              </Button>
            ) : null}
            {!singleVenueMode && isOwner && isLocal && onRequestDeleteLocal ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onRequestDeleteLocal(branch)}
                className="border-destructive/30 text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="size-4" />
                Delete Draft
              </Button>
            ) : null}
          </div>
        </div>

      {activeTab === "hours" ? (
        <PartnerHoursPanel />
      ) : activeTab === "layout" ? (
        <PartnerResourcesPanel />
      ) : activeTab === "pricing" ? (
        <PartnerPricingPanel />
      ) : activeTab === "feed" ? (
        isLocalBranchId(branch.id) ? (
          <Notice tone="info" title="Save branch to unlock Live Feed" autoDismissMs={false}>
            This branch is saved locally as a draft. Once synced to Supabase, you can publish posts,
            upload photos, and manage registrations here.
          </Notice>
        ) : (
          <PartnerFeedPanel
            venueId={branch.id}
            venueName={branch.name}
            venueSlug={branch.slug}
            venueAvatarUrl={branch.avatar_url ?? null}
          />
        )
      ) : activeTab === "reviews" ? (
        isLocalBranchId(branch.id) ? (
          <Notice tone="info" title="Save branch to unlock Reviews" autoDismissMs={false}>
            This branch is saved locally as a draft. Once synced to Supabase, player reviews and
            replies will appear here.
          </Notice>
        ) : (
          <PartnerReviewsPanel venueId={branch.id} venueName={branch.name} />
        )
      ) : activeTab === "checkin_qr" ? (
        isLocalBranchId(branch.id) ? (
          <Notice tone="info" title="Save branch to unlock Check-In QR" autoDismissMs={false}>
            This branch is saved locally as a draft. Once synced to Supabase, you can view, print,
            and rotate the static self-check-in QR poster here.
          </Notice>
        ) : (
          <Card className="max-w-xl border-border bg-card text-foreground">
            <CardContent className="space-y-4 p-6">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#a21c78]/12 text-[#a21c78]">
                  <QrCode className="size-5" />
                </span>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-foreground">
                    Static Branch Check-In QR
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Print this poster for the front desk at <strong>{branch.name}</strong>. Players
                    scan it to self-check-in between 15 minutes before and 15 minutes after their
                    booking start time.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setQrModalOpen(true)}
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                <QrCode className="size-4" />
                Open Printable QR Poster
              </Button>
            </CardContent>
          </Card>
        )
      ) : (
        <>

      {error ? (
        <ErrorAlert error={error} operation={error.operation} onDismiss={() => setError(null)} />
      ) : null}
      {notice ? (
        <Notice
          tone="success"
          title="Saved"
          autoDismissMs={5000}
          onDismiss={() => setNotice(null)}
        >
          {notice}
        </Notice>
      ) : null}

      {/* Spacious 2-Column Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Identity & Location */}
          <Card className="border-border bg-card text-foreground">
            <CardContent className="p-6">
              <div className="mb-4 flex items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    Identity &amp; Location
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {noun} listing details and map location.
                  </p>
                </div>
                {canEdit && activeEditSection !== "identity" ? (
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Edit identity and location"
                    onClick={() => startSectionEdit("identity")}
                    className="text-muted-foreground hover:text-[#a21c78]"
                  >
                    <Pencil className="size-4" />
                  </Button>
                ) : null}
              </div>

              {activeEditSection !== "identity" || !draft ? (
                <dl className="space-y-4 text-sm">
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">{noun} Name</dt>
                    <dd className="mt-1 font-semibold text-foreground">{branch.name}</dd>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">Public Link</dt>
                    <dd className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 break-all font-mono text-xs text-foreground">
                        {shareableUrl}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void handleCopyShareLink()}
                        className="shrink-0 border-border bg-card text-xs font-medium hover:border-[#a21c78] hover:text-[#a21c78]"
                      >
                        <Copy className="size-3" />
                        Copy
                      </Button>
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">Street Address</dt>
                    <dd className="mt-1 font-medium text-foreground">{branch.address}</dd>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">Map Location</dt>
                    <dd className="mt-1.5">
                      {googleMapsUrl ? (
                        <a
                          href={googleMapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#a21c78]/30 bg-[#a21c78]/[0.06] px-3 py-1.5 text-xs font-semibold text-[#a21c78] transition-colors hover:border-[#a21c78] hover:bg-[#a21c78]/12 dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]"
                        >
                          <MapPin className="size-3.5" />
                          <span>View on Google Maps</span>
                          <ExternalLink className="size-3" />
                        </a>
                      ) : (
                        <span className="text-sm text-muted-foreground">Not pinned yet</span>
                      )}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">Description</dt>
                    <dd className="mt-1 leading-relaxed text-foreground">
                      {branch.description || (
                        <span className="text-muted-foreground">No description added yet.</span>
                      )}
                    </dd>
                  </div>
                </dl>
              ) : (
                  <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="venue-edit-name">{noun} Name</Label>
                    <Input
                      id="venue-edit-name"
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      className="bg-background"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="venue-edit-address">Street Address</Label>
                    <Input
                      id="venue-edit-address"
                      value={draft.address}
                      onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                      className="bg-background"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="venue-edit-desc">Description</Label>
                    <Textarea
                      id="venue-edit-desc"
                      rows={3}
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                      className="bg-background"
                    />
                  </div>

                  <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-foreground">Public Link</p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {shareableUrl}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void handleCopyShareLink()}
                        className="shrink-0 border-border bg-card text-xs font-medium hover:border-[#a21c78] hover:text-[#a21c78]"
                      >
                        <Copy className="size-3" />
                        Copy
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                      {draftMapsUrl ? (
                        <a
                          href={draftMapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
                        >
                          <MapPin className="size-3.5" />
                          <span>View on Google Maps</span>
                          <ExternalLink className="size-3" />
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not pinned yet</span>
                      )}
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={openLocationModal}
                        className="border-border bg-card text-xs font-medium hover:border-[#a21c78] hover:text-[#a21c78]"
                      >
                        <MapPin className="size-3.5" />
                        {draftMapsUrl ? "Update Location" : "Pin Location on Map"}
                      </Button>
                    </div>
                  </div>

                  {isSectionDirty("identity", draft, baseline) ? (
                    <div className="flex justify-end gap-2 border-t border-border pt-3">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={savingSection !== null}
                        onClick={cancelSectionEdit}
                      >
                        <X className="size-3.5" />
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingSection !== null}
                        onClick={() => void handleSaveSection("identity")}
                        className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                      >
                        {savingSection === "identity" ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : (
                          <Check className="size-3.5" />
                        )}
                        Save
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                      <span>Modify any field to enable Save.</span>
                      <Button type="button" size="xs" variant="ghost" onClick={cancelSectionEdit}>
                        Done
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Official Business Contact */}
          <Card className="border-border bg-card text-foreground">
            <CardContent className="p-6">
              <div className="mb-4 flex items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    Official Business Contact
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Direct contact details displayed to customers.
                  </p>
                </div>
                {canEdit && activeEditSection !== "contact" ? (
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Edit business contact"
                    onClick={() => startSectionEdit("contact")}
                    className="text-muted-foreground hover:text-[#a21c78]"
                  >
                    <Pencil className="size-4" />
                  </Button>
                ) : null}
              </div>

              {activeEditSection !== "contact" || !draft ? (
                <dl className="grid gap-4 text-sm sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-background p-3.5 sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Business Email</dt>
                    <dd className="mt-1 break-all font-medium text-foreground">
                      {branch.business_email || (
                        <span className="text-muted-foreground">Not set</span>
                      )}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">Business Phone</dt>
                    <dd className="mt-1 font-medium tabular-nums text-foreground">
                      {branch.business_phone || (
                        <span className="text-muted-foreground">Not set</span>
                      )}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">WhatsApp</dt>
                    <dd className="mt-1 font-medium tabular-nums text-foreground">
                      {branch.business_whatsapp || (
                        <span className="text-muted-foreground">Not set</span>
                      )}
                    </dd>
                  </div>
                </dl>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="venue-edit-email">Business Email</Label>
                    <Input
                      id="venue-edit-email"
                      type="email"
                      value={draft.businessEmail}
                      onChange={(e) => setDraft({ ...draft, businessEmail: e.target.value })}
                      className="bg-background"
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="venue-edit-phone">Business Phone</Label>
                      <Input
                        id="venue-edit-phone"
                        value={draft.businessPhone}
                        onChange={(e) => setDraft({ ...draft, businessPhone: e.target.value })}
                        className="bg-background tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="venue-edit-wa">WhatsApp (optional)</Label>
                      <Input
                        id="venue-edit-wa"
                        value={draft.businessWhatsapp}
                        onChange={(e) => setDraft({ ...draft, businessWhatsapp: e.target.value })}
                        className="bg-background tabular-nums"
                      />
                    </div>
                  </div>

                  {isSectionDirty("contact", draft, baseline) ? (
                    <div className="flex justify-end gap-2 border-t border-border pt-3">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={savingSection !== null}
                        onClick={cancelSectionEdit}
                      >
                        <X className="size-3.5" />
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingSection !== null}
                        onClick={() => void handleSaveSection("contact")}
                        className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                      >
                        {savingSection === "contact" ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : (
                          <Check className="size-3.5" />
                        )}
                        Save
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                      <span>Modify any field to enable Save.</span>
                      <Button type="button" size="xs" variant="ghost" onClick={cancelSectionEdit}>
                        Done
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Amenities */}
          <Card className="border-border bg-card text-foreground">
            <CardContent className="p-6">
              <div className="mb-4 flex items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">Amenities</h2>
                  <p className="text-xs text-muted-foreground">
                    On-site facilities available to players.
                  </p>
                </div>
                {canEdit && activeEditSection !== "amenities" ? (
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Edit amenities"
                    onClick={() => startSectionEdit("amenities")}
                    className="text-muted-foreground hover:text-[#a21c78]"
                  >
                    <Pencil className="size-4" />
                  </Button>
                ) : null}
              </div>

              {activeEditSection !== "amenities" || !draft ? (
                <div className="flex flex-wrap gap-2">
                  {AMENITY_FLAGS.filter((f) => baseline.flags[f.key]).length === 0 ? (
                    <p className="text-sm text-muted-foreground">No amenities enabled yet.</p>
                  ) : (
                    AMENITY_FLAGS.filter((f) => baseline.flags[f.key]).map((flag) => (
                      <Badge
                        key={flag.key}
                        className="bg-[#a21c78]/10 px-3 py-1 text-xs font-medium text-[#a21c78] hover:bg-[#a21c78]/10 dark:text-[#F0ABDC]"
                      >
                        {flag.label}
                      </Badge>
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {AMENITY_FLAGS.map((flag) => {
                      const active = Boolean(draft.flags[flag.key])
                      return (
                        <button
                          key={flag.key}
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              flags: { ...draft.flags, [flag.key]: !active },
                            })
                          }
                          className={cn(
                            "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                            active
                              ? "border-[#a21c78] bg-[#a21c78]/10 text-[#a21c78] dark:text-[#F0ABDC]"
                              : "border-border bg-background text-muted-foreground hover:border-input",
                          )}
                        >
                          {flag.label}
                        </button>
                      )
                    })}
                  </div>

                  {isSectionDirty("amenities", draft, baseline) ? (
                    <div className="flex justify-end gap-2 border-t border-border pt-3">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={savingSection !== null}
                        onClick={cancelSectionEdit}
                      >
                        <X className="size-3.5" />
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingSection !== null}
                        onClick={() => void handleSaveSection("amenities")}
                        className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                      >
                        {savingSection === "amenities" ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : (
                          <Check className="size-3.5" />
                        )}
                        Save
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                      <span>Toggle an amenity to enable Save.</span>
                      <Button type="button" size="xs" variant="ghost" onClick={cancelSectionEdit}>
                        Done
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Banner, Gallery & Compact Inventory Stats */}
        <div className="space-y-6 lg:col-span-1">
          <Card className="border-border bg-card text-foreground lg:sticky lg:top-24">
            <CardContent className="space-y-5 p-6">
              <div>
                <div className="mb-3 border-b border-border pb-3">
                  <h2 className="text-base font-semibold text-foreground">
                    {singleVenueMode ? "Venue Banner & Gallery" : "Branch Media & Gallery"}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Cover banner, thumbnail, and photos shown to players.
                  </p>
                </div>
                <BranchMediaManager venue={branch} canEdit={canEdit} />
              </div>

              <div className="border-t border-border pt-4">
                <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Inventory Snapshot
                </p>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-border bg-background py-2">
                    <p className="text-base font-bold tabular-nums text-foreground">
                      {summary?.roomCount ?? 0}
                    </p>
                    <p className="text-[10px] text-muted-foreground">Rooms</p>
                  </div>
                  <div className="rounded-lg border border-border bg-background py-2">
                    <p className="text-base font-bold tabular-nums text-foreground">
                      {summary?.unitCount ?? 0}
                    </p>
                    <p className="text-[10px] text-muted-foreground">Units</p>
                  </div>
                  <div className="rounded-lg border border-border bg-background py-2">
                    <p className="text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {summary?.activeUnitCount ?? 0}
                    </p>
                    <p className="text-[10px] text-muted-foreground">Active</p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Quiet Expansion Footer Strip in Single-Venue Mode */}
      {singleVenueMode && isOwner && onRequestAddLocation ? (
        <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-dashed border-border bg-muted/20 px-5 py-4 sm:flex-row sm:items-center">
          <p className="text-sm text-muted-foreground">
            Expanding to a second location?
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onRequestAddLocation}
            className="w-fit border-border bg-card text-xs font-medium hover:border-[#a21c78] hover:text-[#a21c78]"
          >
            <Plus className="size-3.5" />
            Add another location
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      ) : null}
        </>
      )}

      <Dialog
        open={locationModalOpen && activeEditSection === "identity"}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !savingLocation) {
            setLocationModalOpen(false)
            setLocationError(null)
          }
        }}
      >
        <DialogContent className="bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <MapPin className="size-4 text-[#a21c78]" />
              <span>{draftMapsUrl ? "Update Location" : "Pin Location on Map"}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Paste a Google Maps link or use your current location so players can find{" "}
              <strong>{branch.name}</strong> easily.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {locationError ? (
              <ErrorAlert
                error={locationError}
                operation={locationError.operation}
                onDismiss={() => setLocationError(null)}
              />
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="venue-maps-link" className="text-xs font-semibold">
                Google Maps Link
              </Label>
              <Input
                id="venue-maps-link"
                value={mapsLinkInput}
                onChange={(e) => handleMapsLinkChange(e.target.value)}
                onBlur={() => {
                  if (mapsLinkInput.trim() && !parseGoogleMapsCoords(mapsLinkInput) && isShortGoogleMapsLink(mapsLinkInput)) {
                    void tryResolveShortLink(mapsLinkInput)
                  }
                }}
                placeholder="https://maps.app.goo.gl/... or full Google Maps URL"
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
              ) : mapsLinkInput.trim() && parseGoogleMapsCoords(mapsLinkInput) ? (
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  <Check className="size-3" />
                  <span>Location detected from link</span>
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Supports short share links (<span className="font-mono">maps.app.goo.gl</span>)
                  and full URLs with <span className="font-mono">@lat,lng</span>,{" "}
                  <span className="font-mono">?q=lat,lng</span>, or{" "}
                  <span className="font-mono">ll=lat,lng</span>.
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div className="h-px flex-1 bg-border" />
              <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                or
              </span>
              <div className="h-px flex-1 bg-border" />
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={locating || savingLocation}
              onClick={handleUseCurrentLocation}
              className="w-full border-border bg-background text-xs font-medium hover:border-[#a21c78] hover:text-[#a21c78]"
            >
              {locating ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <LocateFixed className="size-3.5 text-[#a21c78]" />
              )}
              {locating ? "Finding your location..." : "Use Current Location"}
            </Button>

            <div className="rounded-xl border border-border bg-muted/20">
              <button
                type="button"
                aria-expanded={showManualCoords}
                onClick={() => setShowManualCoords((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <span>Enter coordinates manually (advanced)</span>
                {showManualCoords ? (
                  <ChevronUp className="size-3.5 text-[#a21c78]" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
              </button>
              {showManualCoords ? (
                <div className="grid gap-3 border-t border-border p-3.5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="loc-manual-lat" className="text-xs">
                      Latitude
                    </Label>
                    <Input
                      id="loc-manual-lat"
                      type="number"
                      step="any"
                      placeholder="24.860700"
                      value={locationLat}
                      onChange={(e) => setLocationLat(e.target.value)}
                      className="bg-background text-xs tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="loc-manual-lng" className="text-xs">
                      Longitude
                    </Label>
                    <Input
                      id="loc-manual-lng"
                      type="number"
                      step="any"
                      placeholder="67.001100"
                      value={locationLng}
                      onChange={(e) => setLocationLng(e.target.value)}
                      className="bg-background text-xs tabular-nums"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={savingLocation}
              onClick={() => {
                setLocationModalOpen(false)
                setLocationError(null)
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={savingLocation || locating || resolvingLink}
              onClick={() => void handleSaveLocation()}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              {savingLocation || resolvingLink ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : null}
              {resolvingLink ? "Resolving link..." : "Save Location"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BranchReadinessModal
        open={readinessOpen}
        branchName={branch.name}
        isPublished={displayStatus === "published"}
        report={readinessReport}
        isPublishing={publishing}
        onClose={() => setReadinessOpen(false)}
        onJumpToTab={(tab) => {
          setReadinessOpen(false)
          handleTabChange(tab)
        }}
        onConfirmPublish={() => void executePublishStatus("published")}
      />

      <VenueQrModal
        open={qrModalOpen}
        onOpenChange={setQrModalOpen}
        venueId={isLocal ? null : branch.id}
        venueName={branch.name}
        venueAddress={branch.address}
        canRegenerate={
          isOwner || can("edit_venue_profile") || can("manage_team") || can("bookings.operate")
        }
        onNotice={(msg) => setNotice(msg)}
      />
      </DualSidebarShell>
    </>
  )
}
