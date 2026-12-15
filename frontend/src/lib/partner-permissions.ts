export const PARTNER_PERMISSIONS = [
  "view_analytics",
  "manage_zones",
  "toggle_maintenance",
  "manage_bookings",
  "apply_manual_discount",
  "manage_team",
  "view_logs",
  "edit_venue_profile",
] as const

export type PartnerPermission = (typeof PARTNER_PERMISSIONS)[number]

export type PermissionMap = Record<PartnerPermission, boolean>

export function buildOwnerPermissions(): PermissionMap {
  return {
    view_analytics: true,
    manage_zones: true,
    toggle_maintenance: true,
    manage_bookings: true,
    apply_manual_discount: true,
    manage_team: true,
    view_logs: true,
    edit_venue_profile: true,
  }
}

export function buildEmptyPermissions(): PermissionMap {
  return {
    view_analytics: false,
    manage_zones: false,
    toggle_maintenance: false,
    manage_bookings: false,
    apply_manual_discount: false,
    manage_team: false,
    view_logs: false,
    edit_venue_profile: false,
  }
}
