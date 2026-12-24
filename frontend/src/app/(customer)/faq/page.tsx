import type { Metadata } from "next"
import { FaqContent } from "@/components/faq/faq-content"
import { ALL_FAQ_ITEMS } from "@/lib/faq"
import { buildOpenGraph } from "@/lib/seo"

const title = "Frequently Asked Questions"
const description =
  "Find quick answers about booking gaming PCs, consoles, and courts, listing your venue, payments, and refunds on khel.com."
const path = "/faq"

export const metadata: Metadata = {
  title,
  description,
  openGraph: buildOpenGraph({ title: `${title} — khel.com`, description, path }),
}

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: ALL_FAQ_ITEMS.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
}

export default function FaqPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(faqJsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <FaqContent />
    </>
  )
}
