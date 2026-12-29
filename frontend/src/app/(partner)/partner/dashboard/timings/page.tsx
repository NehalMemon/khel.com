import { redirect } from "next/navigation"

export default function PartnerTimingsRedirectPage() {
  redirect("/partner/dashboard/venues?tab=hours")
}
