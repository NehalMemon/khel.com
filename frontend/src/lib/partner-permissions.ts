export const PARTNER_PERMISSIONS = [
  "view_analytics",
  "finance.view",
  "exports.run",
  "manage_zones",
  "toggle_maintenance",
  "manage_bookings",
  "bookings.view",
  "bookings.operate",
  "bookings.refund_cancel",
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
    "finance.view": true,
    "exports.run": true,
    manage_zones: true,
    toggle_maintenance: true,
    manage_bookings: true,
    "bookings.view": true,
    "bookings.operate": true,
    "bookings.refund_cancel": true,
    apply_manual_discount: true,
    manage_team: true,
    view_logs: true,
    edit_venue_profile: true,
  }
}

export function buildEmptyPermissions(): PermissionMap {
  return {
    view_analytics: false,
    "finance.view": false,
    "exports.run": false,
    manage_zones: false,
    toggle_maintenance: false,
    manage_bookings: false,
    "bookings.view": false,
    "bookings.operate": false,
    "bookings.refund_cancel": false,
    apply_manual_discount: false,
    manage_team: false,
    view_logs: false,
    edit_venue_profile: false,
  }
}
