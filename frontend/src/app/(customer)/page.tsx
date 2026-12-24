import type { Metadata } from "next"
import { DiscoverPage } from "@/components/app/discover-page"
import { buildOpenGraph } from "@/lib/seo"

const title = "Discover indoor sports venues"
const description =
  "Discover and book gaming PCs, consoles, and indoor sports courts across Karachi with instant confirmation on khel.com."

export const metadata: Metadata = {
  title,
  description,
  openGraph: buildOpenGraph({ title: `${title} — khel.com`, description, path: "/" }),
}

export default function HomePage() {
  return <DiscoverPage />
}
