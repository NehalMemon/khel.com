import type { Metadata } from "next"
import { LiveFeedPage } from "@/components/feed/live-feed-page"

export const metadata: Metadata = { title: "Live Feed" }

export default function FeedRoutePage() {
  return <LiveFeedPage />
}
