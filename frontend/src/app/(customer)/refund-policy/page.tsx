import type { Metadata } from "next"
import Link from "next/link"
import { LegalPage, type LegalSection } from "@/components/legal/legal-page"
import { buildOpenGraph } from "@/lib/seo"

const title = "Cancellation & Refund Policy"
const description =
  "Read how cancellations, rescheduling, venue-initiated cancellations, and refunds work on khel.com."
const path = "/refund-policy"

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
    id: "player-cancellations",
    title: "Player Cancellations",
    body: (
      <ul className={listClass}>
        <li>
          <span className={strongClass}>Standard window:</span> you can cancel a standard booking
          and get a full refund if you cancel at least 24 hours before the slot start time.
        </li>
        <li>
          <span className={strongClass}>Stricter venue windows:</span> individual venues may set
          a stricter cancellation window for certain slots, busy hours, or equipment. When a venue
          does, the window is shown clearly before checkout and in your booking confirmation, and
          the venue&apos;s window applies instead of the 24-hour default.
        </li>
        <li>
          <span className={strongClass}>Inside the window:</span> cancellations made inside the
          applicable window are generally non-refundable because the venue has already reserved
          staff and equipment for you. If you cannot attend because of an emergency, contact
          support and we will ask the venue to consider your case.
        </li>
        <li>
          <span className={strongClass}>How to cancel:</span> cancel from{" "}
          <Link href="/bookings" className={linkClass}>
            My bookings
          </Link>{" "}
          or email {supportLink} before the window closes. Your cancellation time is when the
          platform receives your request.
        </li>
      </ul>
    ),
  },
  {
    id: "private-buyouts-group-bookings",
    title: "Private Buyout / Group Room Bookings",
    body: (
      <ul className={listClass}>
        <li>
          Private Buyout and group room bookings block an entire room, area, or group of units for
          a large group. These bookings are harder for venues to resell, so stricter rules apply.
        </li>
        <li>
          A full refund requires at least 48 hours&apos; notice before the start time, or the
          longer notice window shown before checkout if the venue sets one.
        </li>
        <li>
          Cancellations inside this window are non-refundable unless the venue agrees otherwise or
          the cancellation is caused by the venue.
        </li>
        <li>
          To reduce the risk of loss, consider booking standard slots instead of a buyout, or
          contact support before you cancel.
        </li>
      </ul>
    ),
  },
  {
    id: "venue-initiated-cancellations",
    title: "Venue-Initiated Cancellations",
    body: (
      <ul className={listClass}>
        <li>
          If a venue cannot honor your booking because a PC, console, or court is Out of Service
          due to hardware failure, maintenance, a power cut, a safety issue, or a scheduling
          mistake, the venue must mark the affected unit Out of Service.
        </li>
        <li>
          You will be notified by email and in the app. You can choose either a free reschedule to
          another available slot of equal value, or a 100% refund of the full amount you paid,
          including any platform fee.
        </li>
        <li>
          If you accept an alternative slot, any price difference is settled fairly: if the new
          slot costs more, you pay the difference; if it costs less, the difference is refunded.
        </li>
        <li>
          If a venue is closed or does not open without notice, contact support. We treat this as
          a venue-initiated cancellation and arrange a refund or reschedule.
        </li>
        <li>
          Repeated venue cancellations may lead to a review of the listing, as described in our{" "}
          <Link href="/terms" className={linkClass}>
            Terms of Service
          </Link>
          .
        </li>
      </ul>
    ),
  },
  {
    id: "no-shows",
    title: "No-Shows",
    body: (
      <ul className={listClass}>
        <li>
          <span className={strongClass}>Player no-show:</span> if you do not arrive within the
          venue&apos;s grace period (usually 10 to 15 minutes after the start time), the venue may
          release your slot and treat the booking as a no-show. No-show bookings are not
          refundable. Arriving late does not extend the end time of your session. Repeated
          no-shows may lead to restrictions on your account.
        </li>
        <li>
          <span className={strongClass}>Venue no-show:</span> if you arrive on time and the venue
          is closed or cannot provide your booked unit without offering an alternative, report it
          to support as soon as possible, with evidence such as a photo or a message from staff.
          We will treat it as a venue-initiated cancellation.
        </li>
        <li>
          Bookings cannot be resold or transferred. Reselling a slot may result in the booking
          being cancelled without a refund.
        </li>
      </ul>
    ),
  },
  {
    id: "refund-processing-timeline",
    title: "Refund Processing Timeline",
    body: (
      <ul className={listClass}>
        <li>
          When a refund is approved, we send it back to the original payment method through
          Safepay within 5 to 7 business days of approval.
        </li>
        <li>
          Your bank or wallet may take additional time to show the credit after Safepay processes
          it. That timing depends on your bank and is outside our control.
        </li>
        <li>
          We cannot send refunds to a different card, wallet, or bank account than the one used to
          pay. If that account is closed, contact your bank and our support team.
        </li>
        <li>
          You will receive an email when a refund is approved. If the refund has not arrived
          after 7 business days from approval, contact support with your booking reference.
        </li>
      </ul>
    ),
  },
  {
    id: "dispute-support",
    title: "Dispute Support",
    body: (
      <>
        <ul className={listClass}>
          <li>
            If you disagree with a cancellation or refund outcome, email {supportLink} with your
            booking reference, venue name, booking date, and any evidence (such as messages,
            photos, or receipts) as soon as possible, and generally within 7 days of the booking.
          </li>
          <li>
            Our team will review the booking record, venue logs, and payment status with the venue
            and reply with a decision. We aim to resolve disputes fairly and within a reasonable
            time.
          </li>
          <li>
            Please contact us before raising a chargeback or payment dispute with your bank. A
            chargeback can slow down the review and may lead to your account being suspended while
            it is investigated.
          </li>
        </ul>
        <p>
          This policy is part of our{" "}
          <Link href="/terms" className={linkClass}>
            Terms of Service
          </Link>{" "}
          and should be read with our{" "}
          <Link href="/privacy" className={linkClass}>
            Privacy Policy
          </Link>
          .
        </p>
      </>
    ),
  },
]

export default function RefundPolicyPage() {
  return (
    <LegalPage
      title={title}
      description="This policy explains when bookings can be cancelled, when refunds apply, how rescheduling works, and how long refunds take."
      sections={sections}
    />
  )
}
