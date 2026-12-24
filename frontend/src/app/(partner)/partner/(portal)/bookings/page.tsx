import { redirect } from "next/navigation"

export default function LegacyPartnerBookingsRedirect() {
  redirect("/partner/dashboard/bookings")
}
