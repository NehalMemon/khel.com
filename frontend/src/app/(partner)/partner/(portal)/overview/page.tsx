import { redirect } from "next/navigation"

export default function LegacyPartnerOverviewRedirect() {
  redirect("/partner/dashboard")
}
