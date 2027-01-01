"use client"

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import { useAuth } from "@/components/auth/auth-provider"
import { useMyVenuePermissions, usePartnerVenues } from "@/hooks/use-partner-data"
import { AppError } from "@/lib/errors"
import {
  ALL_BRANCHES_ID,
  buildBranchSummaryMap,
  buildLocalBranchRecord,
  deriveBrandNameFromVenues,
  isLocalBranchId,
  readBranchAreaLabels,
  readBrandProfile,
  readLocalBranches,
  readStaffAssignments,
  toVenueWithResources,
  writeBranchAreaLabels,
  writeBrandProfile,
  writeLocalBranches,
  writeStaffAssignments,
  type BranchAccessScope,
  type BranchSummary,
  type BrandProfile,
  type CreateBranchInput,
  type LocalBranchRecord,
  type StaffBranchAssignment,
} from "@/lib/partner-branches"
import {
  buildEmptyPermissions,
  buildOwnerPermissions,
  PARTNER_PERMISSIONS,
  type PartnerPermission,
  type PermissionMap,
} from "@/lib/partner-permissions"
import type { VenueWithResources } from "@/lib/queries/partner"

type VenuePermissionsContextValue = {
  venues: VenueWithResources[]
  allBranches: VenueWithResources[]
  branchesById: Record<string, BranchSummary>
  branchOrder: string[]
  isMultiBranch: boolean
  areaLabels: Record<string, string>
  setBranchAreaLabel: (venueId: string, areaLabel: string) => void
  brandProfile: BrandProfile
  updateBrandProfile: (patch: Partial<Omit<BrandProfile, "updatedAt">>) => BrandProfile
  activeVenue: VenueWithResources | null
  selectedBranchId: string
  isCombinedView: boolean
  canUseCombined: boolean
  setActiveVenueId: (venueId: string) => void
  setSelectedBranchId: (branchId: string) => void
  accessError: AppError | null
  clearAccessError: () => void
  isLoading: boolean
  isOwner: boolean
  roleName: string
  permissions: PermissionMap
  can: (permission: PartnerPermission) => boolean
  isLocalBranch: (venueId: string | null | undefined) => boolean
  createBranch: (input: CreateBranchInput) => VenueWithResources
  updateLocalBranch: (
    venueId: string,
    patch: Partial<Omit<LocalBranchRecord, "id" | "owner_id" | "created_at">>,
  ) => void
  removeLocalBranch: (venueId: string) => void
  staffAssignments: Record<string, StaffBranchAssignment>
  saveStaffAssignment: (assignment: StaffBranchAssignment) => void
  removeStaffAssignment: (memberId: string) => void
  activeStaffScope: { accessScope: BranchAccessScope; branchIds: string[] }
}

const VenuePermissionsContext = createContext<VenuePermissionsContextValue | null>(null)

const ACTIVE_BRANCH_KEY = "khel:active-branch:"

function readActiveBranchId(ownerId: string | null): string {
  if (!ownerId || typeof window === "undefined") return ""
  try {
    return window.localStorage.getItem(`${ACTIVE_BRANCH_KEY}${ownerId}`) ?? ""
  } catch {
    return ""
  }
}

export function VenuePermissionsProvider({ children }: { children: ReactNode }) {
  const { user, isLoading: authLoading } = useAuth()
  const ownerId = user?.id ?? null
  const venuesQuery = usePartnerVenues(ownerId)

  const [localBranches, setLocalBranches] = useState<LocalBranchRecord[]>(() =>
    readLocalBranches(ownerId),
  )
  const [areaLabels, setAreaLabels] = useState<Record<string, string>>(() =>
    readBranchAreaLabels(ownerId),
  )
  const [staffAssignments, setStaffAssignments] = useState<
    Record<string, StaffBranchAssignment>
  >(() => readStaffAssignments(ownerId))
  const [storedBrand, setStoredBrand] = useState<BrandProfile>(() =>
    readBrandProfile(ownerId, user?.email ?? undefined, user?.email ?? undefined),
  )
  const [syncedOwnerId, setSyncedOwnerId] = useState<string | null>(ownerId)
  const [selectedBranchId, setSelectedBranchIdState] = useState<string>(() =>
    readActiveBranchId(ownerId),
  )
  const [accessError, setAccessError] = useState<AppError | null>(null)

  if (ownerId !== syncedOwnerId) {
    setSyncedOwnerId(ownerId)
    setLocalBranches(readLocalBranches(ownerId))
    setAreaLabels(readBranchAreaLabels(ownerId))
    setStaffAssignments(readStaffAssignments(ownerId))
    setStoredBrand(readBrandProfile(ownerId, user?.email ?? undefined, user?.email ?? undefined))
    setSelectedBranchIdState(readActiveBranchId(ownerId))
  }

  const allBranches = useMemo<VenueWithResources[]>(() => {
    const dbVenues = venuesQuery.data ?? []
    const localAsVenues = localBranches.map(toVenueWithResources)
    const seen = new Set(dbVenues.map((v) => v.id))
    return [...dbVenues, ...localAsVenues.filter((v) => !seen.has(v.id))]
  }, [venuesQuery.data, localBranches])

  // Determine whether the current user owns any branch (owners see all branches + Combined).
  const isAccountOwner = useMemo(() => {
    if (!ownerId || allBranches.length === 0) return false
    return allBranches.some((v) => v.owner_id === ownerId)
  }, [ownerId, allBranches])

  // Apply explicit branch assignment scoping for non-owner staff members.
  const activeStaffScope = useMemo<{
    accessScope: BranchAccessScope
    branchIds: string[]
  }>(() => {
    if (isAccountOwner || !ownerId) {
      return { accessScope: "all", branchIds: allBranches.map((v) => v.id) }
    }
    const selfAssignment = staffAssignments[ownerId]
    if (!selfAssignment) {
      return {
        accessScope: allBranches.length > 1 ? "multi" : "single",
        branchIds: allBranches.map((v) => v.id),
      }
    }
    if (selfAssignment.accessScope === "all") {
      return { accessScope: "all", branchIds: allBranches.map((v) => v.id) }
    }
    const validIds = selfAssignment.branchIds.filter((id) =>
      allBranches.some((v) => v.id === id),
    )
    return {
      accessScope: selfAssignment.accessScope,
      branchIds: validIds.length > 0 ? validIds : allBranches.slice(0, 1).map((v) => v.id),
    }
  }, [isAccountOwner, ownerId, allBranches, staffAssignments])

  const venues = useMemo<VenueWithResources[]>(() => {
    if (isAccountOwner || activeStaffScope.accessScope === "all") return allBranches
    const allowed = new Set(activeStaffScope.branchIds)
    return allBranches.filter((v) => allowed.has(v.id))
  }, [isAccountOwner, activeStaffScope, allBranches])

  const { byId: branchesById, order: branchOrder } = useMemo(
    () => buildBranchSummaryMap(venues, areaLabels),
    [venues, areaLabels],
  )

  const brandProfile = useMemo<BrandProfile>(() => {
    const derivedName = deriveBrandNameFromVenues(allBranches)
    const fallbackEmail =
      allBranches.find((v) => v.business_email)?.business_email ?? user?.email ?? ""
    const fallbackAvatar =
      allBranches.find((v) => v.avatar_url)?.avatar_url ?? null
    const fallbackBanner =
      (allBranches.find((v) => (v as VenueWithResources & { banner_url?: string | null }).banner_url) as
        | (VenueWithResources & { banner_url?: string | null })
        | undefined)?.banner_url ?? null
    if (storedBrand.updatedAt) return storedBrand
    return {
      ...storedBrand,
      brandName:
        storedBrand.brandName &&
        storedBrand.brandName !== "Partner Brand" &&
        storedBrand.brandName !== (user?.email ?? "")
          ? storedBrand.brandName
          : derivedName,
      supportEmail: storedBrand.supportEmail || fallbackEmail,
      brandAvatarUrl: storedBrand.brandAvatarUrl ?? fallbackAvatar,
      brandBannerUrl: storedBrand.brandBannerUrl ?? fallbackBanner,
    }
  }, [allBranches, storedBrand, user?.email])

  const updateBrandProfile = useCallback(
    (patch: Partial<Omit<BrandProfile, "updatedAt">>): BrandProfile => {
      const next: BrandProfile = {
        ...brandProfile,
        ...patch,
        updatedAt: new Date().toISOString(),
      }
      setStoredBrand(next)
      if (ownerId) writeBrandProfile(ownerId, next)
      return next
    },
    [brandProfile, ownerId],
  )

  const isMultiBranch = venues.length > 1

  const canUseCombined =
    isMultiBranch && (isAccountOwner || activeStaffScope.accessScope !== "single")

  const resolvedSelectedBranchId = useMemo(() => {
    if (venues.length === 0) return ""
    if (!isMultiBranch) return venues[0].id
    if (selectedBranchId === ALL_BRANCHES_ID && canUseCombined) {
      return ALL_BRANCHES_ID
    }
    if (venues.some((v) => v.id === selectedBranchId)) {
      return selectedBranchId
    }
    return venues[0].id
  }, [venues, isMultiBranch, selectedBranchId, canUseCombined])

  const isCombinedView = resolvedSelectedBranchId === ALL_BRANCHES_ID

  const activeVenue = useMemo(() => {
    if (venues.length === 0) return null
    if (isCombinedView) return venues[0]
    return venues.find((v) => v.id === resolvedSelectedBranchId) ?? venues[0]
  }, [venues, isCombinedView, resolvedSelectedBranchId])

  const setSelectedBranchId = useCallback(
    (branchId: string) => {
      if (branchId === ALL_BRANCHES_ID) {
        if (!canUseCombined) {
          setAccessError(
            new AppError({
              code: "FORBIDDEN_RLS",
              source: "ui",
              operation: "switch_branch",
              httpStatus: 403,
              userMessage:
                "Your staff role is scoped to a single branch and cannot access Consolidated View.",
              retryable: false,
            }),
          )
          return
        }
        setAccessError(null)
        setSelectedBranchIdState(ALL_BRANCHES_ID)
        if (ownerId && typeof window !== "undefined") {
          try {
            window.localStorage.setItem(`${ACTIVE_BRANCH_KEY}${ownerId}`, ALL_BRANCHES_ID)
          } catch {
            // Ignore storage errors.
          }
        }
        return
      }

      if (venues.length > 0 && !venues.some((v) => v.id === branchId)) {
        setAccessError(
          new AppError({
            code: "FORBIDDEN_RLS",
            source: "ui",
            operation: "switch_branch",
            httpStatus: 403,
            userMessage:
              "You do not have permission to view or manage this branch. Select an assigned branch.",
            retryable: false,
          }),
        )
        return
      }

      setAccessError(null)
      setSelectedBranchIdState(branchId)
      if (ownerId && typeof window !== "undefined") {
        try {
          window.localStorage.setItem(`${ACTIVE_BRANCH_KEY}${ownerId}`, branchId)
        } catch {
          // Ignore storage errors.
        }
      }
    },
    [canUseCombined, venues, ownerId],
  )

  const clearAccessError = useCallback(() => setAccessError(null), [])

  const dbVenueIdForPerms =
    activeVenue && !isLocalBranchId(activeVenue.id) ? activeVenue.id : null
  const permsQuery = useMyVenuePermissions(dbVenueIdForPerms)
  const isOwnerFallback = Boolean(ownerId && activeVenue && activeVenue.owner_id === ownerId)

  const isOwner =
    activeVenue && isLocalBranchId(activeVenue.id)
      ? true
      : permsQuery.data
        ? permsQuery.data.is_owner
        : isOwnerFallback

  const roleName =
    activeVenue && isLocalBranchId(activeVenue.id)
      ? "Owner"
      : permsQuery.data
        ? permsQuery.data.role_name
        : isOwnerFallback
          ? "Owner"
          : activeVenue
            ? "Staff"
            : "Guest"

  const permissions = useMemo<PermissionMap>(() => {
    if (activeVenue && isLocalBranchId(activeVenue.id)) return buildOwnerPermissions()
    if (permsQuery.data) {
      if (permsQuery.data.is_owner) return buildOwnerPermissions()
      const map = buildEmptyPermissions()
      for (const perm of permsQuery.data.permissions) {
        if ((PARTNER_PERMISSIONS as readonly string[]).includes(perm)) {
          map[perm] = true
        }
        if (perm === "manage_bookings") {
          map["bookings.view"] = true
          map["bookings.operate"] = true
          map["bookings.refund_cancel"] = true
        }
        if (perm === "view_analytics") {
          map["finance.view"] = true
          map["exports.run"] = true
        }
      }
      return map
    }
    return isOwnerFallback ? buildOwnerPermissions() : buildEmptyPermissions()
  }, [activeVenue, permsQuery.data, isOwnerFallback])

  const setBranchAreaLabel = useCallback(
    (venueId: string, rawLabel: string) => {
      if (!ownerId || !venueId) return
      const trimmed = rawLabel.trim()
      setAreaLabels((prev) => {
        const next = { ...prev }
        if (trimmed) {
          next[venueId] = trimmed
        } else {
          delete next[venueId]
        }
        writeBranchAreaLabels(ownerId, next)
        return next
      })
      if (isLocalBranchId(venueId)) {
        setLocalBranches((prev) => {
          const next = prev.map((b) =>
            b.id === venueId
              ? { ...b, area_label: trimmed || null, updated_at: new Date().toISOString() }
              : b,
          )
          writeLocalBranches(ownerId, next)
          return next
        })
      }
    },
    [ownerId],
  )

  const createBranch = useCallback(
    (input: CreateBranchInput): VenueWithResources => {
      if (!ownerId) {
        throw new AppError({
          code: "AUTH_SESSION_EXPIRED",
          source: "ui",
          operation: "create_branch",
          httpStatus: 401,
          userMessage: "Sign in to create a branch.",
          retryable: false,
        })
      }
      const existingSlugs = new Set(allBranches.map((v) => v.slug))
      const record = buildLocalBranchRecord(ownerId, input, existingSlugs)
      const next = [...localBranches, record]
      setLocalBranches(next)
      writeLocalBranches(ownerId, next)
      if (record.area_label) {
        setAreaLabels((prev) => {
          const nextLabels = { ...prev, [record.id]: record.area_label as string }
          writeBranchAreaLabels(ownerId, nextLabels)
          return nextLabels
        })
      }
      setSelectedBranchIdState(record.id)
      try {
        window.localStorage.setItem(`${ACTIVE_BRANCH_KEY}${ownerId}`, record.id)
      } catch {
        // Ignore storage errors.
      }
      return toVenueWithResources(record)
    },
    [ownerId, allBranches, localBranches],
  )

  const updateLocalBranch = useCallback(
    (
      venueId: string,
      patch: Partial<Omit<LocalBranchRecord, "id" | "owner_id" | "created_at">>,
    ) => {
      if (!ownerId || !isLocalBranchId(venueId)) return
      setLocalBranches((prev) => {
        const next = prev.map((branch) =>
          branch.id === venueId
            ? { ...branch, ...patch, updated_at: new Date().toISOString() }
            : branch,
        )
        writeLocalBranches(ownerId, next)
        return next
      })
    },
    [ownerId],
  )

  const removeLocalBranch = useCallback(
    (venueId: string) => {
      if (!ownerId || !isLocalBranchId(venueId)) return
      setLocalBranches((prev) => {
        const next = prev.filter((branch) => branch.id !== venueId)
        writeLocalBranches(ownerId, next)
        return next
      })
      setAreaLabels((prev) => {
        if (!(venueId in prev)) return prev
        const next = { ...prev }
        delete next[venueId]
        writeBranchAreaLabels(ownerId, next)
        return next
      })
      setSelectedBranchIdState((prev) => {
        if (prev !== venueId) return prev
        const fallback = allBranches.find((b) => b.id !== venueId)?.id ?? ""
        if (typeof window !== "undefined") {
          try {
            if (fallback) {
              window.localStorage.setItem(`${ACTIVE_BRANCH_KEY}${ownerId}`, fallback)
            } else {
              window.localStorage.removeItem(`${ACTIVE_BRANCH_KEY}${ownerId}`)
            }
          } catch {
            // Ignore storage errors.
          }
        }
        return fallback
      })
    },
    [ownerId, allBranches],
  )

  const saveStaffAssignment = useCallback(
    (assignment: StaffBranchAssignment) => {
      if (!ownerId) return
      setStaffAssignments((prev) => {
        const next = { ...prev, [assignment.memberId]: assignment }
        writeStaffAssignments(ownerId, next)
        return next
      })
    },
    [ownerId],
  )

  const removeStaffAssignment = useCallback(
    (memberId: string) => {
      if (!ownerId) return
      setStaffAssignments((prev) => {
        const next = { ...prev }
        delete next[memberId]
        writeStaffAssignments(ownerId, next)
        return next
      })
    },
    [ownerId],
  )

  const value = useMemo<VenuePermissionsContextValue>(
    () => ({
      venues,
      allBranches,
      branchesById,
      branchOrder,
      isMultiBranch,
      areaLabels,
      setBranchAreaLabel,
      brandProfile,
      updateBrandProfile,
      activeVenue,
      selectedBranchId: resolvedSelectedBranchId,
      isCombinedView,
      canUseCombined,
      setActiveVenueId: setSelectedBranchId,
      setSelectedBranchId,
      accessError,
      clearAccessError,
      isLoading:
        authLoading ||
        venuesQuery.isPending ||
        (Boolean(dbVenueIdForPerms) && permsQuery.isPending),
      isOwner,
      roleName,
      permissions,
      can: (permission: PartnerPermission) => Boolean(permissions[permission]),
      isLocalBranch: isLocalBranchId,
      createBranch,
      updateLocalBranch,
      removeLocalBranch,
      staffAssignments,
      saveStaffAssignment,
      removeStaffAssignment,
      activeStaffScope,
    }),
    [
      venues,
      allBranches,
      branchesById,
      branchOrder,
      isMultiBranch,
      areaLabels,
      setBranchAreaLabel,
      brandProfile,
      updateBrandProfile,
      activeVenue,
      resolvedSelectedBranchId,
      isCombinedView,
      canUseCombined,
      setSelectedBranchId,
      accessError,
      clearAccessError,
      authLoading,
      venuesQuery.isPending,
      dbVenueIdForPerms,
      permsQuery.isPending,
      isOwner,
      roleName,
      permissions,
      createBranch,
      updateLocalBranch,
      removeLocalBranch,
      staffAssignments,
      saveStaffAssignment,
      removeStaffAssignment,
      activeStaffScope,
    ],
  )

  return (
    <VenuePermissionsContext.Provider value={value}>
      {children}
    </VenuePermissionsContext.Provider>
  )
}

export function useVenuePermissions(): VenuePermissionsContextValue {
  const ctx = useContext(VenuePermissionsContext)
  if (!ctx) {
    throw new Error("useVenuePermissions must be used inside VenuePermissionsProvider")
  }
  return ctx
}
