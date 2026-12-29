import { redirect } from "next/navigation"

export default function PartnerPricingRedirectPage() {
  redirect("/partner/dashboard/venues?tab=pricing")
}
