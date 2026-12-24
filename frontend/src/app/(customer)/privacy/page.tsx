import type { Metadata } from "next"
import Link from "next/link"
import { LegalPage, type LegalSection } from "@/components/legal/legal-page"
import { buildOpenGraph } from "@/lib/seo"

const title = "Privacy Policy"
const description =
  "Learn what information khel.com collects, how we use it, and how we protect your data."
const path = "/privacy"

export const metadata: Metadata = {
  title,
  description,
  openGraph: buildOpenGraph({ title: `${title} — khel.com`, description, path }),
}

const linkClass = "font-medium text-primary hover:underline"
const listClass = "list-disc space-y-1.5 pl-5 marker:text-primary/60"
const strongClass = "font-semibold text-foreground"

const supportLink = (
  <a href="mailto:support@khel.com" className={linkClass}>
    support@khel.com
  </a>
)

const sections: LegalSection[] = [
  {
    id: "information-we-collect",
    title: "Information We Collect",
    body: (
      <>
        <p>We collect only the information needed to run khel.com and provide bookings:</p>
        <ul className={listClass}>
          <li>
            <span className={strongClass}>Account details:</span> your name, email address, phone
            number, profile details, and sign-in credentials. Passwords are handled by Supabase Auth
            and stored as hashes; we never see your plain password.
          </li>
          <li>
            <span className={strongClass}>Booking history:</span> venues you viewed or booked,
            dates and times, units booked, amounts paid, booking references, status changes, and
            support messages linked to your bookings.
          </li>
          <li>
            <span className={strongClass}>Venue details for partners:</span> business name, venue
            location and map pin, contact details, photos, descriptions, pricing, rooms, units or
            courts, and payout information shared during partner onboarding.
          </li>
          <li>
            <span className={strongClass}>Technical logs:</span> IP address, browser and device
            type, operating system, pages visited, and timestamps recorded by our servers and
            error logs.
          </li>
          <li>
            <span className={strongClass}>Communications:</span> messages you send to support,
            including email and in-app notices.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "how-we-use-information",
    title: "How We Use Information",
    body: (
      <ul className={listClass}>
        <li>Create and secure your account and keep you signed in.</li>
        <li>
          Show live venue availability, hold slots, process bookings, and send confirmations,
          reminders, and booking updates.
        </li>
        <li>Process payments and refunds through our payment partner and keep transaction records.</li>
        <li>
          Give venue partners the tools to manage rooms, units or courts, pricing, and Out of
          Service status.
        </li>
        <li>Prevent fraud, duplicate accounts, fake bookings, and abuse; investigate disputes.</li>
        <li>Answer support requests and improve search, discovery, and platform reliability.</li>
        <li>
          Send service notices. We send product updates or offers only where allowed by law, and
          you can opt out at any time.
        </li>
        <li>
          We do not sell your personal information. We share it only as described in this policy
          or when the law requires it.
        </li>
      </ul>
    ),
  },
  {
    id: "payments-third-party-services",
    title: "Payments & Third-Party Services",
    body: (
      <>
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-3.5 text-foreground">
          <p className="text-sm font-semibold">khel.com does not store raw card numbers.</p>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Card, wallet, and bank details are entered on the payment gateway&apos;s secure page
            and handled by the gateway.
          </p>
        </div>
        <p>We rely on trusted service providers to run the platform:</p>
        <ul className={listClass}>
          <li>
            <span className={strongClass}>Supabase</span> — authentication, database, and storage
            for account, booking, and venue records.
          </li>
          <li>
            <span className={strongClass}>Cloudinary</span> — hosting, optimization, and delivery
            of venue photos and other media.
          </li>
          <li>
            <span className={strongClass}>Safepay</span> — payment processing for online bookings.
            Safepay receives the payment details you enter and shares only transaction results and
            reference details with us.
          </li>
          <li>
            Other service providers, such as email delivery and hosting providers, process data
            only to help us operate khel.com.
          </li>
        </ul>
        <p>
          Each third party processes data under its own agreement and privacy policy. Some
          providers may process data on servers outside Pakistan; where required, we rely on their
          safeguards for cross-border transfers.
        </p>
      </>
    ),
  },
  {
    id: "cookies-local-storage",
    title: "Cookies & Local Storage",
    body: (
      <ul className={listClass}>
        <li>
          <span className={strongClass}>Session cookies:</span> we use cookies and similar storage
          from Supabase and our hosting layer to keep you signed in and protect your session.
          These are needed for accounts and bookings.
        </li>
        <li>
          <span className={strongClass}>Browser local storage:</span> we may save preferences
          such as your recent location choice or interface settings so you do not have to enter
          them again.
        </li>
        <li>We do not use third-party advertising cookies or sell data to ad networks.</li>
        <li>
          You can clear cookies and local storage in your browser settings. If you clear session
          cookies, you will be signed out, and some preferences will reset.
        </li>
      </ul>
    ),
  },
  {
    id: "data-retention-deletion",
    title: "Data Retention & Deletion Requests",
    body: (
      <ul className={listClass}>
        <li>
          We keep account and booking records while your account is active and for as long as
          needed to provide the service.
        </li>
        <li>
          After account closure, we may keep booking and payment records where needed for
          accounting, tax, fraud prevention, dispute handling, or other legal obligations. We keep
          technical logs for a limited period for security and debugging.
        </li>
        <li>
          You can request a copy of your personal data or ask us to delete it by emailing{" "}
          {supportLink} from the email address on your account.
        </li>
        <li>
          We will respond within a reasonable time, normally within 30 days, and tell you if we
          must keep certain records by law. Some data may be anonymized instead of deleted.
        </li>
      </ul>
    ),
  },
  {
    id: "security-practices",
    title: "Security Practices",
    body: (
      <ul className={listClass}>
        <li>Data is encrypted in transit using HTTPS/TLS.</li>
        <li>
          Access to production systems and admin tools is limited to authorized team members
          using role-based access.
        </li>
        <li>
          Database access is protected with row-level security policies, so accounts can read and
          change only the records they are allowed to access.
        </li>
        <li>
          Authentication is handled by Supabase Auth, and passwords are stored as hashes, not
          plain text.
        </li>
        <li>
          No online system is completely secure. If a breach affects your personal data, we will
          notify affected users and the relevant authorities as required by law. Contact us
          immediately if you suspect unauthorized access to your account.
        </li>
      </ul>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <>
        <p>
          Questions, data requests, or privacy concerns? Email {supportLink}. You can also write
          to us at Karachi, Pakistan.
        </p>
        <p>
          This policy was last updated in December 2026. We may update it, and material changes
          will be announced on this page or by email before they take effect. See also our{" "}
          <Link href="/terms" className={linkClass}>
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href="/refund-policy" className={linkClass}>
            Cancellation &amp; Refund Policy
          </Link>
          .
        </p>
      </>
    ),
  },
]

export default function PrivacyPage() {
  return (
    <LegalPage
      title={title}
      description="This Privacy Policy explains what information khel.com collects, how we use it, and the choices you have over your data."
      sections={sections}
    />
  )
}
