import { redirect } from "next/navigation"

export default function PartnerHoursRedirectPage() {
  redirect("/partner/dashboard/venues?tab=hours")
}
