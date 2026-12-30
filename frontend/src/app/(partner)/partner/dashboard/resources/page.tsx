import { redirect } from "next/navigation"

export default function PartnerResourcesRedirectPage() {
  redirect("/partner/dashboard/venues?tab=layout")
}
