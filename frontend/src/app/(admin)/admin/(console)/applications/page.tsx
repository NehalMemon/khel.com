import type { Metadata } from "next"
import { ApplicationsPage } from "@/components/admin/applications-page"

export const metadata: Metadata = {
  title: "Venue Applications",
}

export default function AdminApplicationsRoute() {
  return <ApplicationsPage />
}
