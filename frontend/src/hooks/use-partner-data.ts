"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type {
  ProfileUpdate,
  ResourceInsert,
  ResourceUpdate,
  VenueExtraInsert,
  VenueExtraUpdate,
  VenueUpdate,
  WeeklyOperatingHours,
} from "@/lib/database.types"
import {
  addVenueMemberByEmail,
  cancelBookingByVenue,
  checkInBooking,
  createResource,
  createSlots,
  createVenue,
  createWalkInBooking,
  deleteResource,
  deleteVenueCustomRole,
  deleteVenueExtra,
  extendBookingEndTime,
  fetchMyVenuePermissions,
  fetchBookingsForVenues,
  fetchOwnedBookings,
  fetchOwnedTeamMembers,
  fetchOwnedVenues,
  fetchOwnerSlots,
  fetchPartnerPayouts,
  fetchUpcomingBookingsForVenue,
  fetchVenueAnalytics,
  fetchVenueAuditLogs,
  fetchVenueBookings,
  fetchVenueExtras,
  fetchVenueMembers,
  fetchVenueRoles,
  inviteTeamMember,
  markBookingCompleted,
  markBookingNoShow,
  publishVenue,
  removeVenueMember,
  saveVenueCustomRole,
  saveVenueExtra,
  setOwnerSlotStatus,
  submitVenueForReview,
  updateResource,
  updateVenue,
  updateVenueMember,
  updateVenueOperatingHours,
  uploadImageToCloudinary,
  type OwnerSlotStatus,
  type InviteTeamMemberValues,
  type PartnerBookingRow,
  type PartnerSlotValues,
  type PartnerVenueValues,
  type WalkInBookingValues,
} from "@/lib/queries/partner"
import type { PartnerPermission } from "@/lib/partner-permissions"
import { updateProfile } from "@/lib/queries/profile"

/* -------------------------------- queries -------------------------------- */

export function usePartnerVenues(ownerId: string | null) {
  return useQuery({
    queryKey: ["partner", "venues", ownerId],
    queryFn: () => fetchOwnedVenues(ownerId as string),
    enabled: Boolean(ownerId),
  })
}

export function usePartnerBookings(ownerId: string | null, venueIds?: string[]) {
  const scopedIds = venueIds
    ? venueIds.filter((id) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
      )
    : undefined
  const scopeKey = scopedIds ? scopedIds.slice().sort().join(",") : "owned"
  return useQuery({
    queryKey: ["partner", "bookings", ownerId, scopeKey],
    queryFn: () =>
      scopedIds ? fetchBookingsForVenues(scopedIds) : fetchOwnedBookings(ownerId as string),
    enabled: Boolean(ownerId) && (scopedIds ? scopedIds.length > 0 : true),
  })
}

/**
 * One venue's bookings on one date — the data behind the timeline POS grid.
 * Refreshed on a short cadence because walk-ins arrive while the page is open.
 */
export function useVenueBookings(venueId: string | null, date: string) {
  return useQuery({
    queryKey: ["partner", "bookings", "venue", venueId, date],
    queryFn: () => fetchVenueBookings(venueId as string, date),
    enabled: Boolean(venueId && date),
    refetchInterval: 30_000,
  })
}

export function usePartnerTeam(ownerId: string | null) {
  return useQuery({
    queryKey: ["partner", "team", ownerId],
    queryFn: () => fetchOwnedTeamMembers(ownerId as string),
    enabled: Boolean(ownerId),
  })
}

/** Sends an invite via the `invite-team-member` Edge Function. */
export function useInviteTeamMemberMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (values: InviteTeamMemberValues) => inviteTeamMember(values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner", "team"] })
    },
  })
}

/**
 * Owner schedule view. Uses the full slot row (not the public projection) so
 * the portal can show when a held slot expires while stale-hold cleanup is
 * still a backend open item.
 */
export function useSlots(courtId: string | null, date: string) {
  return useQuery({
    queryKey: ["partner", "slots", courtId, date],
    queryFn: () => fetchOwnerSlots(courtId as string, date),
    enabled: Boolean(courtId && date),
  })
}

/* ------------------------------- mutations ------------------------------- */

export function useUpdateProfileMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, values }: { userId: string; values: ProfileUpdate }) =>
      updateProfile(userId, values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["auth", "profile"] })
    },
  })
}

export function useCreateVenueMutation(ownerId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (values: PartnerVenueValues) => createVenue(ownerId, values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner"] })
    },
  })
}

export function useUpdateVenueMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ venueId, values }: { venueId: string; values: VenueUpdate }) =>
      updateVenue(venueId, values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner"] })
    },
  })
}

export function useSubmitVenueMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (venueId: string) => submitVenueForReview(venueId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner"] })
    },
  })
}

export function useUpdateVenueOperatingHoursMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      venueId,
      operatingHours,
    }: {
      venueId: string
      operatingHours: WeeklyOperatingHours
    }) => updateVenueOperatingHours(venueId, operatingHours),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner"] })
    },
  })
}

export function usePublishVenueMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (venueId: string) => publishVenue(venueId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner"] })
    },
  })
}

export function useCreateResourceMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (values: ResourceInsert) => createResource(values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner"] })
    },
  })
}

export function useUpdateResourceMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ resourceId, values }: { resourceId: string; values: ResourceUpdate }) =>
      updateResource(resourceId, values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner"] })
    },
  })
}

export function useDeleteResourceMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (resourceId: string) => deleteResource(resourceId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner"] })
    },
  })
}

/** Walk-in block from the timeline POS: creates the booking row directly. */
export function useCreateWalkInBookingMutation(ownerId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (values: WalkInBookingValues) => createWalkInBooking(ownerId, values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner", "bookings"] })
    },
  })
}

export function useCreateSlotsMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (values: PartnerSlotValues[]) => createSlots(values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner"] })
    },
  })
}

export function useSetPartnerSlotStatusMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      slotId,
      status,
      expectedStatus,
    }: {
      slotId: string
      status: OwnerSlotStatus
      expectedStatus: OwnerSlotStatus
    }) => setOwnerSlotStatus(slotId, status, expectedStatus),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner", "slots"] })
    },
  })
}

function syncBookingRowInCache(
  queryClient: ReturnType<typeof useQueryClient>,
  updated: PartnerBookingRow,
) {
  queryClient.setQueriesData<PartnerBookingRow[]>(
    { queryKey: ["partner", "bookings"] },
    (prev) => {
      if (!prev) return prev
      return prev.map((row) =>
        row.id === updated.id
          ? {
              ...row,
              ...updated,
              customer_name: updated.customer_name ?? row.customer_name,
              customer_phone: updated.customer_phone ?? row.customer_phone,
            }
          : row,
      )
    },
  )
}

function usePartnerBookingAction(
  mutationFn: (bookingId: string) => Promise<PartnerBookingRow>,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: (updated) => {
      syncBookingRowInCache(queryClient, updated)
      void queryClient.invalidateQueries({ queryKey: ["partner", "bookings"] })
    },
  })
}

export function useMarkPartnerBookingNoShowMutation() {
  return usePartnerBookingAction(markBookingNoShow)
}

export function useMarkPartnerBookingCompletedMutation() {
  return usePartnerBookingAction(markBookingCompleted)
}

export function useCancelPartnerBookingMutation() {
  return usePartnerBookingAction(cancelBookingByVenue)
}

export function useCheckInBookingMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      bookingId: string
      checkInCode?: string | null
      checkedInBy?: string | null
      method?: "staff_code" | "staff_manual"
    }) => checkInBooking(input),
    onSuccess: (updated) => {
      syncBookingRowInCache(queryClient, updated)
      void queryClient.invalidateQueries({ queryKey: ["partner", "bookings"] })
    },
  })
}

export function useExtendBookingMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      bookingId: string
      currentEndTime: string
      extraMinutes: number
    }) => extendBookingEndTime(input),
    onSuccess: (updated) => {
      syncBookingRowInCache(queryClient, updated)
      void queryClient.invalidateQueries({ queryKey: ["partner", "bookings"] })
    },
  })
}

/* ------------------------- venue image uploads --------------------------- */

export function useVenueImageUploadMutation() {
  return useMutation({
    mutationFn: ({ file, folder }: { file: File; folder: string }) =>
      uploadImageToCloudinary(file, folder),
  })
}

export function useVenueExtras(venueId: string | null) {
  return useQuery({
    queryKey: ["partner", "extras", venueId],
    queryFn: () => fetchVenueExtras(venueId!),
    enabled: Boolean(venueId),
  })
}

export function useSaveVenueExtraMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (params: {
      id?: string
      values: VenueExtraInsert | VenueExtraUpdate
      resourceIds: string[]
    }) => saveVenueExtra(params),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner", "extras"] })
    },
  })
}

export function useDeleteVenueExtraMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (extraId: string) => deleteVenueExtra(extraId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner", "extras"] })
    },
  })
}

export function usePartnerPayouts(venueIds: string[]) {
  const validIds = venueIds.filter((id) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
  )
  const key = validIds.slice().sort().join(",")
  return useQuery({
    queryKey: ["partner", "payouts", key],
    queryFn: () => fetchPartnerPayouts(validIds),
    enabled: validIds.length > 0,
  })
}

export function useMultiVenueAnalytics(params: {
  venueIds: string[]
  startTs: string | null
  endTs: string | null
}) {
  const validIds = params.venueIds.filter((id) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
  )
  const key = validIds.slice().sort().join(",")
  return useQuery({
    queryKey: ["partner", "analytics-multi", key, params.startTs, params.endTs],
    queryFn: async () => {
      const results = await Promise.all(
        validIds.map(async (venueId) => ({
          venueId,
          analytics: await fetchVenueAnalytics({
            venueId,
            startTs: params.startTs as string,
            endTs: params.endTs as string,
          }),
        })),
      )
      return results
    },
    enabled: Boolean(validIds.length > 0 && params.startTs && params.endTs),
  })
}

export function useUpcomingVenueBookings(venueId: string | null) {
  return useQuery({
    queryKey: ["partner", "upcoming-bookings", venueId],
    queryFn: () => fetchUpcomingBookingsForVenue(venueId!),
    enabled: Boolean(venueId),
  })
}

export function useVenueAnalytics(params: {
  venueId: string | null
  startTs: string
  endTs: string
}) {
  return useQuery({
    queryKey: ["partner", "analytics", params.venueId, params.startTs, params.endTs],
    queryFn: () =>
      fetchVenueAnalytics({
        venueId: params.venueId!,
        startTs: params.startTs,
        endTs: params.endTs,
      }),
    enabled: Boolean(params.venueId && params.startTs && params.endTs),
  })
}

export function useMyVenuePermissions(venueId: string | null) {
  return useQuery({
    queryKey: ["partner", "my-permissions", venueId],
    queryFn: () => fetchMyVenuePermissions(venueId!),
    enabled: Boolean(venueId),
  })
}

export function useVenueRoles(venueId: string | null) {
  return useQuery({
    queryKey: ["partner", "roles", venueId],
    queryFn: () => fetchVenueRoles(venueId!),
    enabled: Boolean(venueId),
  })
}

export function useSaveVenueCustomRoleMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (params: {
      id?: string
      venueId: string
      name: string
      permissions: PartnerPermission[]
    }) => saveVenueCustomRole(params),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner", "roles"] })
      void queryClient.invalidateQueries({ queryKey: ["partner", "my-permissions"] })
    },
  })
}

export function useDeleteVenueCustomRoleMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (roleId: string) => deleteVenueCustomRole(roleId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner", "roles"] })
    },
  })
}

export function useVenueMembers(venueId: string | null) {
  return useQuery({
    queryKey: ["partner", "members", venueId],
    queryFn: () => fetchVenueMembers(venueId!),
    enabled: Boolean(venueId),
  })
}

export function useAddVenueMemberMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (params: {
      venueId: string
      email: string
      roleId: string
      invitedBy: string
    }) => addVenueMemberByEmail(params),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner", "members"] })
      void queryClient.invalidateQueries({ queryKey: ["partner", "audit-logs"] })
    },
  })
}

export function useUpdateVenueMemberMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (params: { memberId: string; roleId?: string; isActive?: boolean }) =>
      updateVenueMember(params),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner", "members"] })
      void queryClient.invalidateQueries({ queryKey: ["partner", "audit-logs"] })
    },
  })
}

export function useRemoveVenueMemberMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (memberId: string) => removeVenueMember(memberId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["partner", "members"] })
      void queryClient.invalidateQueries({ queryKey: ["partner", "audit-logs"] })
    },
  })
}

export function useVenueAuditLogs(venueId: string | null) {
  return useQuery({
    queryKey: ["partner", "audit-logs", venueId],
    queryFn: () => fetchVenueAuditLogs({ venueId: venueId! }),
    enabled: Boolean(venueId),
  })
}
