import { redirect } from "next/navigation"

export default function PartnerLogsRedirectPage() {
  redirect("/partner/dashboard/settings?section=audit-logs")
}
