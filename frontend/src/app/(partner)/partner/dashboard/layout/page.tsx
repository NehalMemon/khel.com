import { redirect } from "next/navigation"

export default function PartnerLayoutRedirectPage() {
  redirect("/partner/dashboard/venues?tab=layout")
}
