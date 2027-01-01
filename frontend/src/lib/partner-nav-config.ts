import {
  ArrowLeftRight,
  Building2,
  CalendarCheck2,
  Clock,
  Download,
  FileText,
  Layers,
  LayoutDashboard,
  Newspaper,
  QrCode,
  Settings,
  Star,
  Tag,
  UserCircle2,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react"
import type { WorkspaceNavGroup } from "@/components/layout/workspace-shell"
import type { PartnerPermission } from "@/lib/partner-permissions"

export interface SecondaryNavItem {
  id: string
  label: string
  icon: LucideIcon
  requiresDb?: boolean
  badge?: string | number
}

export interface SecondaryNavGroup {
  title: string
  items: ReadonlyArray<SecondaryNavItem>
}

export interface SecondarySidebarConfig {
  heading: string
  backLink?: {
    href: string
    label: string
  }
  groups: ReadonlyArray<SecondaryNavGroup>
}

export type VenueWorkspaceTab =
  | "details"
  | "hours"
  | "layout"
  | "pricing"
  | "feed"
  | "reviews"
  | "checkin_qr"

export function isVenueWorkspaceTab(value: string | null): value is VenueWorkspaceTab {
  return (
    value === "details" ||
    value === "hours" ||
    value === "layout" ||
    value === "pricing" ||
    value === "feed" ||
    value === "reviews" ||
    value === "checkin_qr"
  )
}

export function getVenueSecondaryNavConfig(options: {
  singleVenueMode: boolean
  isMultiBranch: boolean
}): SecondarySidebarConfig {
  return {
    heading: options.isMultiBranch ? "Venues" : "Venue",
    backLink: options.singleVenueMode
      ? undefined
      : { href: "/partner/dashboard/venues", label: "All Branches" },
    groups: [
      {
        title: "Configuration",
        items: [
          { id: "details", label: "Details", icon: Building2 },
          { id: "hours", label: "Hours", icon: Clock },
          { id: "layout", label: "Layout", icon: Layers },
          { id: "pricing", label: "Pricing & Extras", icon: Tag },
        ],
      },
      {
        title: "Community & Check-In",
        items: [
          { id: "feed", label: "Feed", icon: Newspaper, requiresDb: true },
          { id: "reviews", label: "Reviews", icon: Star, requiresDb: true },
          { id: "checkin_qr", label: "Check-In QR", icon: QrCode, requiresDb: true },
        ],
      },
    ],
  }
}

export type FinanceWorkspaceTab = "overview" | "branches" | "sources" | "payouts" | "exports"

export function isFinanceWorkspaceTab(value: string | null): value is FinanceWorkspaceTab {
  return (
    value === "overview" ||
    value === "branches" ||
    value === "sources" ||
    value === "payouts" ||
    value === "exports"
  )
}

export function getFinanceSecondaryNavConfig(): SecondarySidebarConfig {
  return {
    heading: "Finance",
    groups: [
      {
        title: "Overview",
        items: [{ id: "overview", label: "Overview", icon: LayoutDashboard }],
      },
      {
        title: "Breakdowns",
        items: [
          { id: "branches", label: "Branch Breakdown", icon: Building2 },
          { id: "sources", label: "Online vs. Walk-In", icon: ArrowLeftRight },
        ],
      },
      {
        title: "Settlements",
        items: [
          { id: "payouts", label: "Payouts Ledger", icon: Wallet },
          { id: "exports", label: "Exports", icon: Download },
        ],
      },
    ],
  }
}

export function buildPartnerPrimaryNavGroups(options: {
  can: (permission: PartnerPermission) => boolean
  isMultiBranch: boolean
}): WorkspaceNavGroup[] {
  const { can, isMultiBranch } = options
  const items = [
    { href: "/partner/dashboard", label: "Overview", icon: LayoutDashboard },
    ...(can("manage_bookings") || can("bookings.view")
      ? [{ href: "/partner/dashboard/bookings", label: "Bookings", icon: CalendarCheck2 }]
      : []),
    ...(can("finance.view") || can("view_analytics")
      ? [{ href: "/partner/dashboard/finance", label: "Finance", icon: Wallet }]
      : []),
    ...(can("edit_venue_profile") ||
    can("manage_zones") ||
    can("toggle_maintenance") ||
    can("apply_manual_discount")
      ? [
          {
            href: "/partner/dashboard/venues",
            label: isMultiBranch ? "Venues" : "Venue",
            icon: Building2,
          },
        ]
      : []),
    ...(can("manage_team")
      ? [{ href: "/partner/dashboard/team", label: "Team", icon: Users }]
      : []),
    ...(can("view_logs")
      ? [{ href: "/partner/dashboard/settings?section=audit-logs", label: "Logs", icon: FileText }]
      : []),
    { href: "/partner/dashboard/settings", label: "Settings", icon: Settings },
    { href: "/partner/dashboard/profile", label: "Profile", icon: UserCircle2 },
  ]
  return items.length > 0 ? [{ items }] : []
}
