"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { useState } from "react"
import {
  ArrowLeft,
  Building2,
  Check,
  Clock,
  Layers,
  LoaderCircle,
  Pencil,
  Send,
  X,
} from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { BranchMediaManager } from "@/components/partner/branch-media-manager"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { AppError, normalizeError } from "@/lib/errors"
import {
  getBranchPublishReadiness,
  isLocalBranchId,
  slugifyBranchName,
} from "@/lib/partner-branches"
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

function formatCoordinate(value: number | null | undefined, axis: "lat" | "lng"): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Not set"
  const suffix = axis === "lat" ? (value >= 0 ? "N" : "S") : value >= 0 ? "E" : "W"
  return `${Math.abs(value).toFixed(6)}° ${suffix}`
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

export default function PartnerBranchDetailPage() {
  const params = useParams<{ branchId: string }>()
  const branchId = typeof params?.branchId === "string" ? decodeURIComponent(params.branchId) : ""
  const queryClient = useQueryClient()
  const {
    venues,
    can,
    isOwner,
    isLocalBranch,
    setSelectedBranchId,
    updateLocalBranch,
  } = useVenuePermissions()
  const canEdit = isOwner || can("edit_venue_profile")

  const branch = venues.find((v) => v.id === branchId) ?? null
  const baseline = branch ? buildBranchDraft(branch) : null

  const [activeEditSection, setActiveEditSection] = useState<EditorSection | null>(null)
  const [draft, setDraft] = useState<BranchDraft | null>(null)
  const [savingSection, setSavingSection] = useState<EditorSection | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (!branch || !baseline) {
    return (
      <div className="space-y-4">
        <Link
          href="/partner/dashboard/venues"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-[#a21c78]"
        >
          <ArrowLeft className="size-3.5" />
          Back to Venues &amp; Branches
        </Link>
        <ErrorAlert
          error={
            new AppError({
              code: "NOT_FOUND",
              source: "ui",
              operation: "load_branch_detail",
              httpStatus: 404,
              userMessage:
                "This branch could not be found or you do not have access to manage it.",
              retryable: false,
            })
          }
          title="Branch Unavailable"
        />
      </div>
    )
  }

  const currentBranch = branch
  const currentBaseline = baseline
  const readiness = getBranchPublishReadiness(currentBranch)
  const isLocal = isLocalBranchId(currentBranch.id)

  function startSectionEdit(section: EditorSection) {
    setError(null)
    setDraft(buildBranchDraft(currentBranch))
    setActiveEditSection(section)
  }

  function cancelSectionEdit() {
    setError(null)
    setDraft(null)
    setActiveEditSection(null)
  }

  async function handleSaveSection(section: EditorSection) {
    if (!draft || !canEdit) return
    setError(null)
    setNotice(null)

    const payload: Record<string, unknown> = {}

    if (section === "identity") {
      if (!draft.name.trim() || !draft.slug.trim() || !draft.address.trim()) {
        setError(
          normalizeError("Branch name, URL slug, and street address are required.", {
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
      payload.slug = slugifyBranchName(draft.slug)
      payload.address = draft.address.trim()
      payload.description = draft.description.trim() || null
      payload.latitude = latVal
      payload.longitude = lngVal
    } else if (section === "contact") {
      payload.business_email = draft.businessEmail.trim() || null
      payload.business_phone = draft.businessPhone.trim() || null
      payload.business_whatsapp = draft.businessWhatsapp.trim() || null
    } else {
      const baseAmenities =
        currentBranch.amenities &&
        typeof currentBranch.amenities === "object" &&
        !Array.isArray(currentBranch.amenities)
          ? { ...(currentBranch.amenities as Record<string, unknown>) }
          : {}
      for (const flag of AMENITY_FLAGS) {
        baseAmenities[flag.key] = Boolean(draft.flags[flag.key])
      }
      payload.amenities = baseAmenities
    }

    setSavingSection(section)
    try {
      if (isLocalBranch(currentBranch.id)) {
        updateLocalBranch(currentBranch.id, payload as never)
      } else {
        const supabase = getSupabaseBrowserClient()
        const { error: updateErr } = await supabase
          .from("venues")
          .update(payload as never)
          .eq("id", currentBranch.id)
        if (updateErr) throw updateErr
        await queryClient.invalidateQueries({ queryKey: ["partner", "venues"] })
      }
      setActiveEditSection(null)
      setDraft(null)
      setNotice(
        section === "identity"
          ? "Branch identity & location saved."
          : section === "contact"
            ? "Official business contact saved."
            : "Branch amenities updated.",
      )
    } catch (err) {
      setError(
        normalizeError(err, { source: "supabase_db", operation: `save_branch_${section}` }),
      )
    } finally {
      setSavingSection(null)
    }
  }

  async function handleTogglePublish() {
    if (!canEdit) return
    setError(null)
    setNotice(null)
    const nextStatus = currentBranch.status === "published" ? "draft" : "published"

    if (nextStatus === "published" && !readiness.canPublish) {
      setError(
        normalizeError(
          `Cannot publish "${currentBranch.name}" yet. Complete: ${readiness.blockers.map((b) => b.label).join(", ")}.`,
          {
            source: "ui",
            operation: "publish_guardrail_check",
            httpStatus: 400,
            log: false,
          },
        ),
      )
      return
    }

    setPublishing(true)
    try {
      if (isLocalBranch(currentBranch.id)) {
        updateLocalBranch(currentBranch.id, { status: nextStatus })
        setNotice(
          nextStatus === "published"
            ? `"${currentBranch.name}" is now published.`
            : `"${currentBranch.name}" moved back to draft.`,
        )
        return
      }
      const supabase = getSupabaseBrowserClient()
      const { error: updateErr } = await supabase
        .from("venues")
        .update({ status: nextStatus })
        .eq("id", currentBranch.id)
      if (updateErr) throw updateErr
      await queryClient.invalidateQueries({ queryKey: ["partner", "venues"] })
      setNotice(
        nextStatus === "published"
          ? `"${currentBranch.name}" published live.`
          : `"${currentBranch.name}" moved back to draft.`,
      )
    } catch (err) {
      setError(
        normalizeError(err, { source: "supabase_db", operation: "toggle_venue_publish" }),
      )
    } finally {
      setPublishing(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-border pb-5">
        <Link
          href="/partner/dashboard/venues"
          className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-[#a21c78]"
        >
          <ArrowLeft className="size-3.5" />
          Back to Venues &amp; Branches
        </Link>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Building2 className="size-5 shrink-0 text-[#a21c78]" />
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {currentBranch.name}
              </h1>
              <Badge
                className={
                  currentBranch.status === "published"
                    ? "bg-emerald-500/15 text-[11px] font-semibold text-emerald-700 capitalize dark:text-emerald-400"
                    : "bg-amber-500/15 text-[11px] font-semibold text-amber-700 capitalize dark:text-amber-400"
                }
              >
                {currentBranch.status}
              </Badge>
              {currentBranch.status !== "published" ? (
                <Badge variant="outline" className="border-border text-[11px] tabular-nums">
                  {readiness.completedCount}/{readiness.totalCount} ready
                </Badge>
              ) : null}
              {isLocal ? (
                <Badge variant="outline" className="border-border text-[11px]">
                  Local Draft
                </Badge>
              ) : null}
            </div>
            <p className="text-sm text-muted-foreground">
              Fields are read-only by default. Click the pencil icon on any section to edit.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              asChild
              size="sm"
              variant="outline"
              className="border-border bg-card hover:border-[#a21c78]/50 hover:text-[#a21c78]"
              onClick={() => setSelectedBranchId(currentBranch.id)}
            >
              <Link href="/partner/dashboard/hours">
                <Clock className="size-4" />
                Operating Timings
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="border-border bg-card hover:border-[#a21c78]/50 hover:text-[#a21c78]"
              onClick={() => setSelectedBranchId(currentBranch.id)}
            >
              <Link href="/partner/dashboard/resources">
                <Layers className="size-4" />
                Venue Layout
              </Link>
            </Button>
            {canEdit ? (
              <Button
                type="button"
                size="sm"
                disabled={publishing}
                onClick={() => void handleTogglePublish()}
                className={cn(
                  currentBranch.status === "published"
                    ? "border border-border bg-background text-foreground hover:bg-muted"
                    : "bg-[#a21c78] text-white hover:bg-[#a21c78]/90",
                )}
              >
                {publishing ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
                {currentBranch.status === "published" ? "Unpublish" : "Publish"}
              </Button>
            ) : null}
          </div>
        </div>
      </div>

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
        {/* Left/Main Column */}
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
                    Branch listing details and geographic coordinates.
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
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-border bg-background p-3.5">
                      <dt className="text-xs text-muted-foreground">Branch Name</dt>
                      <dd className="mt-1 font-semibold text-foreground">{currentBranch.name}</dd>
                    </div>
                    <div className="rounded-xl border border-border bg-background p-3.5">
                      <dt className="text-xs text-muted-foreground">URL Slug</dt>
                      <dd className="mt-1 break-all font-mono text-xs text-foreground">
                        {currentBranch.slug}
                      </dd>
                    </div>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">Street Address</dt>
                    <dd className="mt-1 font-medium text-foreground">{currentBranch.address}</dd>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-border bg-background p-3.5">
                      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        Latitude (N/S)
                      </dt>
                      <dd className="mt-1 font-mono text-sm font-medium tabular-nums text-foreground">
                        {formatCoordinate(currentBranch.latitude, "lat")}
                      </dd>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        Decimal degrees (-90 to 90)
                      </p>
                    </div>
                    <div className="rounded-xl border border-border bg-background p-3.5">
                      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        Longitude (E/W)
                      </dt>
                      <dd className="mt-1 font-mono text-sm font-medium tabular-nums text-foreground">
                        {formatCoordinate(currentBranch.longitude, "lng")}
                      </dd>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        Decimal degrees (-180 to 180)
                      </p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">Description</dt>
                    <dd className="mt-1 leading-relaxed text-foreground">
                      {currentBranch.description || (
                        <span className="text-muted-foreground">No description added yet.</span>
                      )}
                    </dd>
                  </div>
                </dl>
              ) : (
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="branch-name">Branch Name</Label>
                      <Input
                        id="branch-name"
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        className="bg-background"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="branch-slug">URL Slug</Label>
                      <Input
                        id="branch-slug"
                        value={draft.slug}
                        onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                        className="bg-background font-mono text-xs"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="branch-address">Street Address</Label>
                    <Input
                      id="branch-address"
                      value={draft.address}
                      onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                      className="bg-background"
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="branch-lat">Latitude</Label>
                      <Input
                        id="branch-lat"
                        type="number"
                        step="any"
                        placeholder="24.860700"
                        value={draft.latitude}
                        onChange={(e) => setDraft({ ...draft, latitude: e.target.value })}
                        className="bg-background tabular-nums"
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Decimal degrees (-90 to 90)
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="branch-lng">Longitude</Label>
                      <Input
                        id="branch-lng"
                        type="number"
                        step="any"
                        placeholder="67.001100"
                        value={draft.longitude}
                        onChange={(e) => setDraft({ ...draft, longitude: e.target.value })}
                        className="bg-background tabular-nums"
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Decimal degrees (-180 to 180)
                      </p>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="branch-desc">Description</Label>
                    <Textarea
                      id="branch-desc"
                      rows={3}
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                      className="bg-background"
                    />
                  </div>

                  {isSectionDirty("identity", draft, currentBaseline) ? (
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
                    Direct contact details displayed to customers for this branch.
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
                      {currentBranch.business_email || (
                        <span className="text-muted-foreground">Not set</span>
                      )}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">Business Phone</dt>
                    <dd className="mt-1 font-medium tabular-nums text-foreground">
                      {currentBranch.business_phone || (
                        <span className="text-muted-foreground">Not set</span>
                      )}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-3.5">
                    <dt className="text-xs text-muted-foreground">WhatsApp</dt>
                    <dd className="mt-1 font-medium tabular-nums text-foreground">
                      {currentBranch.business_whatsapp || (
                        <span className="text-muted-foreground">Not set</span>
                      )}
                    </dd>
                  </div>
                </dl>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="branch-email">Business Email</Label>
                    <Input
                      id="branch-email"
                      type="email"
                      value={draft.businessEmail}
                      onChange={(e) => setDraft({ ...draft, businessEmail: e.target.value })}
                      className="bg-background"
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="branch-phone">Business Phone</Label>
                      <Input
                        id="branch-phone"
                        value={draft.businessPhone}
                        onChange={(e) => setDraft({ ...draft, businessPhone: e.target.value })}
                        className="bg-background tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="branch-wa">WhatsApp (optional)</Label>
                      <Input
                        id="branch-wa"
                        value={draft.businessWhatsapp}
                        onChange={(e) => setDraft({ ...draft, businessWhatsapp: e.target.value })}
                        className="bg-background tabular-nums"
                      />
                    </div>
                  </div>

                  {isSectionDirty("contact", draft, currentBaseline) ? (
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
                    On-site facilities available at this branch.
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
                  {AMENITY_FLAGS.filter((f) => currentBaseline.flags[f.key]).length === 0 ? (
                    <p className="text-sm text-muted-foreground">No amenities enabled yet.</p>
                  ) : (
                    AMENITY_FLAGS.filter((f) => currentBaseline.flags[f.key]).map((flag) => (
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

                  {isSectionDirty("amenities", draft, currentBaseline) ? (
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

        {/* Right Column: Branch Media & Gallery */}
        <div className="lg:col-span-1">
          <Card className="border-border bg-card text-foreground lg:sticky lg:top-24">
            <CardContent className="p-6">
              <div className="mb-4 border-b border-border pb-3">
                <h2 className="text-base font-semibold text-foreground">
                  Branch Media &amp; Gallery
                </h2>
                <p className="text-xs text-muted-foreground">
                  Cover banner, thumbnail, and photos specific to this branch.
                </p>
              </div>
              <BranchMediaManager venue={currentBranch} canEdit={canEdit} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
