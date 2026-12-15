"use client"

import { ShieldAlert, Users } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"

export default function PartnerTeamPage() {
  const { activeVenue, can } = useVenuePermissions()

  if (!can("manage_team")) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <ShieldAlert className="size-5 text-destructive" />
          You do not have permission to manage team members for this branch.
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Users className="size-5 text-primary" />
          Team & RAM Roles — {activeVenue?.name ?? "Branch"}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        Role-based access management (`venue_members` & custom RAM roles) will be enabled here in Phase B.
      </CardContent>
    </Card>
  )
}
