import type { Metadata } from "next"
import Link from "next/link"
import { LegalPage, type LegalSection } from "@/components/legal/legal-page"
import { buildOpenGraph } from "@/lib/seo"

const title = "Terms of Service"
const description =
  "Read the terms that govern accounts, bookings, venue listings, and payments on khel.com."
const path = "/terms"

export const metadata: Metadata = {
  title,
  description,
  openGraph: buildOpenGraph({ title: `${title} — khel.com`, description, path }),
}

const linkClass = "font-medium text-primary hover:underline"
const listClass = "list-disc space-y-1.5 pl-5 marker:text-primary/60"

const supportLink = (
  <a href="mailto:support@khel.com" className={linkClass}>
    support@khel.com
  </a>
)

const sections: LegalSection[] = [
  {
    id: "acceptance-of-terms",
    title: "Acceptance of Terms",
    body: (
      <>
        <p>
          These Terms of Service (&quot;Terms&quot;) set out the rules for using khel.com, an
          online marketplace for discovering indoor sports venues and booking gaming PCs, consoles,
          and courts in Pakistan. The platform is operated from Karachi, Pakistan.
        </p>
        <p>
          By browsing venues, creating an account, listing a venue, or completing a booking, you
          agree to these Terms and to our{" "}
          <Link href="/privacy" className={linkClass}>
            Privacy Policy
          </Link>{" "}
          and{" "}
          <Link href="/refund-policy" className={linkClass}>
            Cancellation &amp; Refund Policy
          </Link>
          . If you do not agree with these Terms, please do not use khel.com.
        </p>
      </>
    ),
  },
  {
    id: "accounts-eligibility",
    title: "Accounts & Eligibility",
    body: (
      <ul className={listClass}>
        <li>
          You must be at least 18 years old to hold an account, or use khel.com with the permission
          and supervision of a parent or guardian.
        </li>
        <li>
          Provide accurate, current information when you sign up and keep it updated so bookings
          and receipts reach you.
        </li>
        <li>
          Keep your login credentials secure. You are responsible for all activity under your
          account. Tell our support team immediately if you believe someone else has accessed it.
        </li>
        <li>
          Accounts are personal and cannot be sold, shared, or transferred. Do not create multiple
          accounts to avoid limits or restrictions.
        </li>
        <li>
          Venue partners must complete partner verification. We may approve, pause, or reject a
          venue listing that does not meet our standards or that contains inaccurate information.
        </li>
      </ul>
    ),
  },
  {
    id: "bookings-instant-confirmations",
    title: "Bookings & Instant Confirmations",
    body: (
      <>
        <ul className={listClass}>
          <li>
            Venue pages show live availability for bookable units such as PC stations, consoles,
            and courts. A slot is held for a short time while you complete checkout. If payment is
            not completed before the hold expires, the slot returns to the venue.
          </li>
          <li>
            When your payment succeeds, the booking is confirmed instantly, the slot is blocked for
            you, and a booking reference is sent to your account and email.
          </li>
          <li>
            Arrive at the venue at the start time shown on your booking. Late arrival may shorten
            your session because the booked end time does not change. Repeated late arrivals or
            no-shows are handled under the{" "}
            <Link href="/refund-policy" className={linkClass}>
              Cancellation &amp; Refund Policy
            </Link>
            .
          </li>
          <li>
            Private Buyout and group room bookings reserve the selected room, area, or group of
            units for the whole booking window. The same confirmation rules apply.
          </li>
          <li>
            Check the venue, date, time, and price before you pay. Contact support quickly if any
            detail on your booking is wrong.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "venue-partner-responsibilities",
    title: "Venue Partner Responsibilities",
    body: (
      <ul className={listClass}>
        <li>
          Venue partners must keep prices accurate and clearly shown in Pakistani Rupees (PKR),
          including any taxes or charges that apply.
        </li>
        <li>
          Listings must describe the venue honestly: PC hardware and console types, number of
          stations, court type and surface, facilities, and operating hours.
        </li>
        <li>
          Partners must keep availability up to date and mark any PC, console, or court that is
          faulty, under maintenance, or unavailable as Out of Service. Out of Service units are
          removed from bookable inventory so players cannot book them. Records of past bookings
          are kept.
        </li>
        <li>
          Partners must honor confirmed bookings and provide the facilities and services they
          advertise.
        </li>
        <li>
          Partners must not ask players to pay outside khel.com to avoid platform fees or booking
          rules.
        </li>
        <li>
          khel.com may pause or remove listings that repeatedly misrepresent details, cancel
          confirmed bookings without good reason, or fail to meet service standards.
        </li>
      </ul>
    ),
  },
  {
    id: "payments-platform-fees",
    title: "Payments & Platform Fees",
    body: (
      <ul className={listClass}>
        <li>
          All prices on khel.com are shown in PKR. The total shown before you pay includes the
          venue price and any platform fee that applies.
        </li>
        <li>
          Online payments are collected through Safepay, our payment gateway, or other authorized
          payment gateways. khel.com does not store raw card numbers; card, wallet, and bank
          details are handled by the payment gateway.
        </li>
        <li>
          A platform fee may apply to each booking. Where it applies, it is shown separately at
          checkout before payment. Platform fees on completed bookings are non-refundable, except
          when a venue cancels the booking or the service cannot be delivered.
        </li>
        <li>
          Venue payouts are calculated from amounts collected for completed sessions and are
          settled according to the partner terms agreed during onboarding. Detailed payout figures
          appear in the partner dashboard.
        </li>
        <li>
          Failed, reversed, or disputed payments may cause a booking to be cancelled. We may ask
          for another payment method or for additional verification.
        </li>
      </ul>
    ),
  },
  {
    id: "prohibited-conduct",
    title: "Prohibited Conduct",
    body: (
      <>
        <p>You agree not to:</p>
        <ul className={listClass}>
          <li>Create fake accounts, make false bookings, or book slots you do not intend to use.</li>
          <li>Resell, share, or transfer a booking to another person for profit.</li>
          <li>Use bots, scrapers, or automated tools to access khel.com or hold slots.</li>
          <li>Bypass platform fees or move a confirmed booking&apos;s payment off the platform.</li>
          <li>Commit payment fraud, abuse chargebacks, or use a payment method you are not authorized to use.</li>
          <li>Harass venue staff or other players, damage venue property, or break venue rules.</li>
          <li>
            Use the platform for any unlawful purpose, or upload unlawful, misleading, or
            infringing content.
          </li>
        </ul>
        <p>
          We may suspend or close accounts that break these rules, cancel affected bookings, and
          report serious issues to the relevant authorities.
        </p>
      </>
    ),
  },
  {
    id: "limitation-of-liability",
    title: "Limitation of Liability",
    body: (
      <ul className={listClass}>
        <li>
          khel.com is a booking marketplace. Venues are independent businesses and are responsible
          for their facilities, equipment, safety, staff, and the services they provide.
        </li>
        <li>
          To the fullest extent allowed by Pakistani law, khel.com is not liable for indirect or
          consequential losses, loss of profit, personal injury or property damage at a venue, or
          for a venue&apos;s failure to provide the booked service beyond the remedies in our{" "}
          <Link href="/refund-policy" className={linkClass}>
            Cancellation &amp; Refund Policy
          </Link>
          .
        </li>
        <li>
          khel.com is not liable for losses caused by events beyond our reasonable control, such
          as internet outages, payment gateway failures, power cuts, or natural disasters.
        </li>
        <li>
          Where liability cannot be excluded, our total liability for a booking is limited to the
          amount you paid khel.com for that booking.
        </li>
        <li>
          Nothing in these Terms removes rights you have under Pakistani consumer law that cannot
          be excluded.
        </li>
      </ul>
    ),
  },
  {
    id: "governing-law",
    title: "Governing Law",
    body: (
      <>
        <p>
          These Terms are governed by the laws of Pakistan. If a dispute arises, please contact us
          first so we can try to resolve it in good faith.
        </p>
        <p>
          If a dispute cannot be resolved, the courts of Karachi have exclusive jurisdiction,
          unless mandatory law requires a different forum. If any part of these Terms is found
          invalid or unenforceable, the remaining parts stay in effect.
        </p>
      </>
    ),
  },
  {
    id: "changes-to-terms-contact",
    title: "Changes to Terms & Contact",
    body: (
      <>
        <p>
          We may update these Terms to reflect changes to the platform, payment partners, or the
          law. We will post the new version on this page with a new &quot;Last updated&quot; date.
          For material changes, we will give notice by email or in-app before the change takes
          effect. Continuing to use khel.com after the effective date means you accept the
          updated Terms.
        </p>
        <p>
          Questions about these Terms? Email {supportLink}. We are based in Karachi, Pakistan.
          Please also read our{" "}
          <Link href="/privacy" className={linkClass}>
            Privacy Policy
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

export default function TermsPage() {
  return (
    <LegalPage
      title={title}
      description="These Terms explain how accounts, bookings, venue listings, payments, and cancellations work on khel.com."
      sections={sections}
    />
  )
}
