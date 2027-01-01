import { Badge } from "@/components/ui/badge"
import type {
  BookingStatus,
  PaymentStatus,
  SlotStatus,
  SubscriptionTier,
  UserRole,
  VenueStatus,
} from "@/lib/database.types"
import { cn } from "@/lib/utils"

type StatusValue =
  | BookingStatus
  | PaymentStatus
  | SlotStatus
  | VenueStatus
  | UserRole
  | SubscriptionTier
  | "awaiting_email_verification"

const labels: Record<StatusValue, string> = {
  confirmed: "Confirmed",
  checked_in: "Checked In",
  completed: "Completed",
  cancelled_by_customer: "Cancelled by customer",
  cancelled_by_venue: "Cancelled by venue",
  no_show: "No show",
  expired: "Expired",
  pending: "Pending",
  awaiting_email_verification: "Awaiting Verification",
  paid: "Paid",
  failed: "Failed",
  refunded: "Refunded",
  available: "Available",
  held: "Held",
  booked: "Booked",
  blocked: "Blocked",
  maintenance: "Maintenance",
  draft: "Draft",
  submitted: "Submitted",
  under_review: "Under review",
  approved: "Approved",
  published: "Published",
  rejected: "Rejected",
  suspended: "Suspended",
  archived: "Archived",
  customer: "Customer",
  venue_owner: "Venue owner",
  venue_staff: "Venue staff",
  admin: "Admin",
  super_admin: "Super admin",
  free: "Free",
  premium: "Premium",
}

/**
 * Every tone is a low-alpha fill over the card surface plus a matching hairline,
 * so a badge reads at the same weight as the row it sits in. Slot states reuse
 * the `slot-*` tokens, which keeps badges and the slot picker in agreement.
 */
const classes: Record<StatusValue, string> = {
  confirmed: "border-slot-available-line bg-slot-available-soft text-success",
  checked_in: "border-[#a21c78]/35 bg-[#a21c78]/12 text-[#a21c78] dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]",
  completed: "border-info/25 bg-info/10 text-info",
  cancelled_by_customer: "border-border bg-muted text-muted-foreground",
  cancelled_by_venue: "border-border bg-muted text-muted-foreground",
  no_show: "border-warning/25 bg-warning/10 text-warning",
  expired: "border-border bg-muted text-muted-foreground",
  pending: "border-warning/25 bg-warning/10 text-warning",
  awaiting_email_verification: "border-warning/25 bg-warning/10 text-warning",
  paid: "border-slot-available-line bg-slot-available-soft text-success",
  failed: "border-destructive/25 bg-destructive/10 text-destructive",
  refunded: "border-info/25 bg-info/10 text-info",
  available: "border-slot-available-line bg-slot-available-soft text-success",
  held: "border-slot-held-line bg-slot-held-soft text-warning",
  booked: "border-slot-booked/30 bg-slot-booked-soft text-slot-booked",
  blocked: "border-border bg-muted text-muted-foreground",
  maintenance: "border-warning/25 bg-warning/10 text-warning",
  draft: "border-border bg-muted text-muted-foreground",
  submitted: "border-info/25 bg-info/10 text-info",
  under_review: "border-warning/25 bg-warning/10 text-warning",
  approved: "border-slot-available-line bg-slot-available-soft text-success",
  published: "border-primary/30 bg-primary/10 text-primary",
  rejected: "border-destructive/25 bg-destructive/10 text-destructive",
  suspended: "border-warning/25 bg-warning/10 text-warning",
  archived: "border-border bg-muted text-muted-foreground",
  customer: "border-info/25 bg-info/10 text-info",
  venue_owner: "border-primary/30 bg-primary/10 text-primary",
  venue_staff: "border-border bg-muted text-foreground/80",
  admin: "border-foreground/15 bg-foreground/10 text-foreground",
  super_admin: "border-foreground bg-foreground text-background",
  free: "border-border bg-muted text-muted-foreground",
  premium: "border-primary/30 bg-primary/10 text-primary",
}

export function StatusBadge({ status }: { status: StatusValue }) {
  return (
    <Badge variant="outline" className={cn("border tabular-nums", classes[status])}>
      {labels[status]}
    </Badge>
  )
}
