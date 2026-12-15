"use client"

import { FileText, ShieldAlert } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"

export default function PartnerLogsPage() {
  const { activeVenue, can } = useVenuePermissions()

  if (!can("view_logs")) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <ShieldAlert className="size-5 text-destructive" />
          You do not have permission to view audit logs for this branch.
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="size-5 text-primary" />
          Audit Logs — {activeVenue?.name ?? "Branch"}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        Branch activity and permission audit logs will appear here in Phase B.
      </CardContent>
    </Card>
  )
}
