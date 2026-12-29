import type { VenueWithResources } from "@/lib/queries/partner"
import type { Json, ResourceRow, WeeklyOperatingHours } from "@/lib/database.types"

export const ALL_BRANCHES_ID = "__all__"

export type BranchAccessScope = "all" | "multi" | "single"

export interface StaffBranchAssignment {
  memberId: string
  accessScope: BranchAccessScope
  branchIds: string[]
}

export interface CreateBranchInput {
  name: string
  areaLabel?: string
  city?: string
  slug?: string
  address: string
  description?: string
  businessEmail: string
  businessPhone: string
  businessWhatsapp?: string
  latitude?: number | null
  longitude?: number | null
  status?: "draft" | "published"
}

export interface LocalBranchRecord {
  id: string
  owner_id: string
  name: string
  area_label?: string | null
  city?: string | null
  slug: string
  address: string
  description: string | null
  business_email: string | null
  business_phone: string | null
  business_whatsapp: string | null
  latitude?: number | null
  longitude?: number | null
  avatar_url?: string | null
  banner_url?: string | null
  status: "draft" | "published"
  operating_hours: WeeklyOperatingHours
  amenities: Json
  resources: ResourceRow[]
  created_at: string
  updated_at: string
}

export interface BranchSummary {
  id: string
  ownerId: string
  name: string
  areaLabel: string | null
  city: string | null
  slug: string
  address: string
  description: string | null
  businessEmail: string | null
  businessPhone: string | null
  businessWhatsapp: string | null
  latitude: number | null
  longitude: number | null
  status: "draft" | "published"
  roomCount: number
  unitCount: number
  activeUnitCount: number
  isLocal: boolean
}

export interface BrandProfile {
  brandName: string
  tagline: string
  supportEmail: string
  supportPhone: string
  website: string
  headquartersCity: string
  brandBannerUrl: string | null
  brandAvatarUrl: string | null
  updatedAt: string
}

export function getBrandInitials(
  brandName: string | null | undefined,
  fallback?: string | null,
): string {
  const source = (brandName || fallback || "Khel").trim()
  const words = source
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
  const significant = words.length > 1 ? words.filter((w) => w.toLowerCase() !== "the") : words
  const list = significant.length > 0 ? significant : words
  if (list.length >= 2) return `${list[0][0]}${list[1][0]}`.toUpperCase()
  if (list.length === 1) return list[0].slice(0, 2).toUpperCase()
  return "KH"
}

const BRANCH_STORAGE_PREFIX = "khel:partner-branches:"
const AREA_LABELS_PREFIX = "khel:branch-area-labels:"
const STAFF_SCOPE_PREFIX = "khel:staff-branch-scopes:"
const BRAND_PROFILE_PREFIX = "khel:partner-brand:"
const LOCAL_BRANCH_PREFIX = "local-branch-"

export function readBranchAreaLabels(
  ownerId: string | null | undefined,
): Record<string, string> {
  if (!ownerId || typeof window === "undefined") return {}
  try {
    const raw = window.localStorage.getItem(`${AREA_LABELS_PREFIX}${ownerId}`)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" && v.trim()) out[k] = v.trim()
    }
    return out
  } catch {
    return {}
  }
}

export function writeBranchAreaLabels(
  ownerId: string,
  map: Record<string, string>,
): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(`${AREA_LABELS_PREFIX}${ownerId}`, JSON.stringify(map))
  } catch {
    // Ignore storage quota errors.
  }
}

export function readBrandProfile(
  ownerId: string | null | undefined,
  fallbackName?: string,
  fallbackEmail?: string,
): BrandProfile {
  const defaults: BrandProfile = {
    brandName: fallbackName?.trim() || "Partner Brand",
    tagline: "",
    supportEmail: fallbackEmail?.trim() || "",
    supportPhone: "",
    website: "",
    headquartersCity: "",
    brandBannerUrl: null,
    brandAvatarUrl: null,
    updatedAt: "",
  }
  if (!ownerId || typeof window === "undefined") return defaults
  try {
    const raw = window.localStorage.getItem(`${BRAND_PROFILE_PREFIX}${ownerId}`)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<BrandProfile>
    return {
      brandName:
        typeof parsed.brandName === "string" && parsed.brandName.trim()
          ? parsed.brandName
          : defaults.brandName,
      tagline: typeof parsed.tagline === "string" ? parsed.tagline : defaults.tagline,
      supportEmail:
        typeof parsed.supportEmail === "string" ? parsed.supportEmail : defaults.supportEmail,
      supportPhone:
        typeof parsed.supportPhone === "string" ? parsed.supportPhone : defaults.supportPhone,
      website: typeof parsed.website === "string" ? parsed.website : defaults.website,
      headquartersCity:
        typeof parsed.headquartersCity === "string"
          ? parsed.headquartersCity
          : defaults.headquartersCity,
      brandBannerUrl:
        typeof parsed.brandBannerUrl === "string" && parsed.brandBannerUrl.trim()
          ? parsed.brandBannerUrl
          : null,
      brandAvatarUrl:
        typeof parsed.brandAvatarUrl === "string" && parsed.brandAvatarUrl.trim()
          ? parsed.brandAvatarUrl
          : null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    }
  } catch {
    return defaults
  }
}

export function writeBrandProfile(ownerId: string, profile: BrandProfile): void {
  if (typeof window === "undefined") return
  window.localStorage.setItem(`${BRAND_PROFILE_PREFIX}${ownerId}`, JSON.stringify(profile))
}

export function deriveBrandNameFromVenues(venues: VenueWithResources[]): string {
  if (venues.length === 0) return "Partner Brand"
  if (venues.length === 1) return venues[0].name
  const wordsList = venues.map((v) => v.name.trim().split(/\s+/))
  const minLen = Math.min(...wordsList.map((w) => w.length))
  const common: string[] = []
  for (let i = 0; i < minLen; i++) {
    const candidate = wordsList[0][i]
    if (wordsList.every((w) => w[i].toLowerCase() === candidate.toLowerCase())) {
      common.push(candidate)
    } else {
      break
    }
  }
  const joined = common.join(" ").replace(/[-–—,]+$/, "").trim()
  return joined.length >= 3 ? joined : venues[0].name
}

export function buildBranchSummaryMap(
  venues: VenueWithResources[],
  areaLabels: Record<string, string> = {},
): { byId: Record<string, BranchSummary>; order: string[] } {
  const byId: Record<string, BranchSummary> = {}
  const order: string[] = []
  for (const venue of venues) {
    const resources = venue.resources ?? []
    const roomCount = resources.filter((r) => r.is_zone).length
    const units = resources.filter((r) => !r.is_zone)
    const activeUnitCount = units.filter((u) => u.operational_status !== "maintenance").length
    const typed = venue as VenueWithResources & {
      area_label?: string | null
      city?: string | null
    }
    const storedLabel = areaLabels[venue.id]?.trim() || typed.area_label?.trim() || null
    byId[venue.id] = {
      id: venue.id,
      ownerId: venue.owner_id ?? "",
      name: venue.name,
      areaLabel: storedLabel,
      city: typeof typed.city === "string" && typed.city.trim() ? typed.city.trim() : null,
      slug: venue.slug,
      address: venue.address,
      description: venue.description ?? null,
      businessEmail: venue.business_email ?? null,
      businessPhone: venue.business_phone ?? null,
      businessWhatsapp: venue.business_whatsapp ?? null,
      latitude:
        typeof venue.latitude === "number" && Number.isFinite(venue.latitude)
          ? venue.latitude
          : null,
      longitude:
        typeof venue.longitude === "number" && Number.isFinite(venue.longitude)
          ? venue.longitude
          : null,
      status: venue.status === "published" ? "published" : "draft",
      roomCount,
      unitCount: units.length,
      activeUnitCount,
      isLocal: isLocalBranchId(venue.id),
    }
    order.push(venue.id)
  }
  return { byId, order }
}

export function isLocalBranchId(venueId: string | null | undefined): boolean {
  return Boolean(venueId && venueId.startsWith(LOCAL_BRANCH_PREFIX))
}

export function slugifyBranchName(raw: string): string {
  return (
    raw
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "branch"
  )
}

export function readLocalBranches(ownerId: string | null | undefined): LocalBranchRecord[] {
  if (!ownerId || typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(`${BRANCH_STORAGE_PREFIX}${ownerId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as LocalBranchRecord[]) : []
  } catch {
    return []
  }
}

export function writeLocalBranches(ownerId: string, branches: LocalBranchRecord[]): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(`${BRANCH_STORAGE_PREFIX}${ownerId}`, JSON.stringify(branches))
  } catch {
    // Ignore storage quota errors.
  }
}

export function buildLocalBranchRecord(
  ownerId: string,
  input: CreateBranchInput,
  existingSlugs: Set<string>,
): LocalBranchRecord {
  const now = new Date().toISOString()
  const baseSlug = slugifyBranchName(input.slug?.trim() || input.name)
  let slug = baseSlug
  let counter = 2
  while (existingSlugs.has(slug)) {
    slug = `${baseSlug}-${counter}`
    counter += 1
  }
  const id = `${LOCAL_BRANCH_PREFIX}${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Date.now()}`

  return {
    id,
    owner_id: ownerId,
    name: input.name.trim(),
    area_label: input.areaLabel?.trim() || null,
    city: input.city?.trim() || null,
    slug,
    address: input.address.trim(),
    description: input.description?.trim() || null,
    business_email: input.businessEmail.trim() || null,
    business_phone: input.businessPhone.trim() || null,
    business_whatsapp: input.businessWhatsapp?.trim() || null,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    avatar_url: null,
    banner_url: null,
    status: input.status ?? "draft",
    operating_hours: {
      monday: { open: "10:00", close: "22:00" },
      tuesday: { open: "10:00", close: "22:00" },
      wednesday: { open: "10:00", close: "22:00" },
      thursday: { open: "10:00", close: "22:00" },
      friday: { open: "10:00", close: "22:00" },
      saturday: { open: "10:00", close: "22:00" },
      sunday: { open: "10:00", close: "22:00" },
    },
    amenities: {},
    resources: [],
    created_at: now,
    updated_at: now,
  }
}

export function toVenueWithResources(record: LocalBranchRecord): VenueWithResources {
  return {
    id: record.id,
    owner_id: record.owner_id,
    name: record.name,
    area_label: record.area_label ?? null,
    city: record.city ?? null,
    slug: record.slug,
    address: record.address,
    description: record.description,
    coordinates: null,
    area_id: null,
    status: record.status,
    avg_rating: 0,
    amenities: record.amenities,
    max_advance_booking_days: 30,
    operating_hours: record.operating_hours as unknown as Json,
    subscription_tier: "free",
    avatar_url: record.avatar_url ?? null,
    banner_url: record.banner_url ?? null,
    business_email: record.business_email,
    business_phone: record.business_phone,
    business_whatsapp: record.business_whatsapp,
    brand_group_id: null,
    latitude: record.latitude ?? null,
    longitude: record.longitude ?? null,
    created_at: record.created_at,
    updated_at: record.updated_at,
    resources: record.resources,
  } as unknown as VenueWithResources
}

export function readStaffAssignments(
  ownerId: string | null | undefined,
): Record<string, StaffBranchAssignment> {
  if (!ownerId || typeof window === "undefined") return {}
  try {
    const raw = window.localStorage.getItem(`${STAFF_SCOPE_PREFIX}${ownerId}`)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    return parsed as Record<string, StaffBranchAssignment>
  } catch {
    return {}
  }
}

export function writeStaffAssignments(
  ownerId: string,
  map: Record<string, StaffBranchAssignment>,
): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(`${STAFF_SCOPE_PREFIX}${ownerId}`, JSON.stringify(map))
  } catch {
    // Ignore storage quota errors.
  }
}

export interface BranchPublishBlocker {
  id: "address" | "operating_hours" | "active_resource"
  label: string
  href: string
}

export interface BranchPublishReadiness {
  canPublish: boolean
  completedCount: number
  totalCount: number
  blockers: BranchPublishBlocker[]
}

export function hasConfiguredOperatingHours(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false
  const record = raw as Record<string, unknown>
  return Object.values(record).some((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false
    const day = entry as { open?: unknown; close?: unknown }
    return (
      typeof day.open === "string" &&
      typeof day.close === "string" &&
      day.open.trim().length > 0 &&
      day.close.trim().length > 0 &&
      day.open.trim() !== day.close.trim()
    )
  })
}

export function getBranchPublishReadiness(venue: VenueWithResources): BranchPublishReadiness {
  const blockers: BranchPublishBlocker[] = []

  if (!venue.address || venue.address.trim().length < 5) {
    blockers.push({
      id: "address",
      label: "Complete street address",
      href: "/partner/dashboard/venues",
    })
  }

  if (!hasConfiguredOperatingHours(venue.operating_hours)) {
    blockers.push({
      id: "operating_hours",
      label: "At least one open operating day",
      href: "/partner/dashboard/hours",
    })
  }

  const resources = venue.resources ?? []
  const hasActiveResource = resources.some((r) => r.operational_status !== "maintenance")
  if (!hasActiveResource) {
    blockers.push({
      id: "active_resource",
      label: "At least one active room or bookable unit",
      href: "/partner/dashboard/resources",
    })
  }

  const totalCount = 3
  return {
    canPublish: blockers.length === 0,
    completedCount: totalCount - blockers.length,
    totalCount,
    blockers,
  }
}

export function getScopeBadgeLabel(
  assignment: StaffBranchAssignment | undefined,
  venues: VenueWithResources[],
): string {
  if (!assignment || assignment.accessScope === "all") return "All Branches"
  if (assignment.accessScope === "single") {
    const match = venues.find((v) => v.id === assignment.branchIds[0])
    return match ? match.name : "Single Branch"
  }
  const count = assignment.branchIds.filter((id) => venues.some((v) => v.id === id)).length
  return `${count} ${count === 1 ? "Branch" : "Branches"}`
}
