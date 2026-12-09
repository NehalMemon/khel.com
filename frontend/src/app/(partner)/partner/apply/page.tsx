import type { Metadata } from "next"
import Link from "next/link"
import { AuthPageFrame } from "@/components/auth/auth-page-frame"
import { VenueApplicationForm } from "@/components/partner/venue-application-form"

export const metadata: Metadata = {
  title: "List your venue — Partner Application",
  description: "Apply in 3 quick steps to verify and list your indoor sports venue or gaming zone on Khel.com.",
}

export default function PartnerApplyPage() {
  return (
    <AuthPageFrame
      eyebrow="Venue onboarding"
      title="Apply to list your venue"
      description="Complete 3 quick steps for verification. No bank details, schedules, or pricing required yet."
      contentMaxWidthClassName="max-w-xl"
      footer={
        <>
          Already approved and onboarded?{" "}
          <Link href="/partner/sign-in" className="font-semibold text-primary hover:underline">
            Sign in to your partner portal
          </Link>
        </>
      }
      backLink={{ href: "/partner", label: "Back to overview" }}
    >
      <VenueApplicationForm />
    </AuthPageFrame>
  )
}
