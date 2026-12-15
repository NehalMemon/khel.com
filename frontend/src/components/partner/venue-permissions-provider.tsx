"use client"

import { createContext, useContext, useMemo, useState, type ReactNode } from "react"
import { useAuth } from "@/components/auth/auth-provider"
import { useMyVenuePermissions, usePartnerVenues } from "@/hooks/use-partner-data"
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
  activeVenue: VenueWithResources | null
  setActiveVenueId: (venueId: string) => void
  isLoading: boolean
  isOwner: boolean
  roleName: string
  permissions: PermissionMap
  can: (permission: PartnerPermission) => boolean
}

const VenuePermissionsContext = createContext<VenuePermissionsContextValue | null>(null)

export function VenuePermissionsProvider({ children }: { children: ReactNode }) {
  const { user, isLoading: authLoading } = useAuth()
  const venuesQuery = usePartnerVenues(user?.id ?? null)
  const venues = useMemo(() => venuesQuery.data ?? [], [venuesQuery.data])
  const [selectedVenueId, setSelectedVenueId] = useState<string>("")

  const activeVenue = useMemo(() => {
    if (venues.length === 0) return null
    return venues.find((v) => v.id === selectedVenueId) ?? venues[0]
  }, [venues, selectedVenueId])

  const permsQuery = useMyVenuePermissions(activeVenue?.id ?? null)
  const isOwnerFallback = Boolean(user?.id && activeVenue && activeVenue.owner_id === user.id)

  const isOwner = permsQuery.data ? permsQuery.data.is_owner : isOwnerFallback
  const roleName = permsQuery.data
    ? permsQuery.data.role_name
    : isOwnerFallback
      ? "Owner"
      : activeVenue
        ? "Staff"
        : "Guest"

  const permissions = useMemo<PermissionMap>(() => {
    if (permsQuery.data) {
      if (permsQuery.data.is_owner) return buildOwnerPermissions()
      const map = buildEmptyPermissions()
      for (const perm of permsQuery.data.permissions) {
        if ((PARTNER_PERMISSIONS as readonly string[]).includes(perm)) {
          map[perm] = true
        }
      }
      return map
    }
    return isOwnerFallback ? buildOwnerPermissions() : buildEmptyPermissions()
  }, [permsQuery.data, isOwnerFallback])

  const value = useMemo<VenuePermissionsContextValue>(
    () => ({
      venues,
      activeVenue,
      setActiveVenueId: setSelectedVenueId,
      isLoading: authLoading || venuesQuery.isPending || (Boolean(activeVenue) && permsQuery.isPending),
      isOwner,
      roleName,
      permissions,
      can: (permission: PartnerPermission) => Boolean(permissions[permission]),
    }),
    [
      venues,
      activeVenue,
      authLoading,
      venuesQuery.isPending,
      permsQuery.isPending,
      isOwner,
      roleName,
      permissions,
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
