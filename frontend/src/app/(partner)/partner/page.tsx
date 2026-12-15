import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight, CheckCircle2, MapPinned } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SiteFooter } from "@/components/app/site-footer"
import { SiteHeader } from "@/components/app/site-header"
import { APP_TAGLINE } from "@/lib/utils"

export const metadata: Metadata = {
  title: "Partner with Khel.com — List your indoor sports venue",
  description:
    "List your courts on Khel.com, get discovered by local players, and manage bookings all in one dashboard.",
}

const steps = [
  {
    label: "Apply",
    description: "Share your venue details in a short form. No technical setup needed.",
  },
  {
    label: "Get reviewed",
    description: "Our team checks your application and keeps you updated on its status.",
  },
  {
    label: "Go live",
    description: "Publish units, set slots and start taking confirmed bookings.",
  },
]

const features = [
  {
    title: "Reach local players",
    description: "Get found by people looking for your courts, right when they want to play.",
  },
  {
    title: "Keep your calendar in sync",
    description: "Update slots and block time for maintenance from one simple dashboard.",
  },
  {
    title: "Stay on top of payments",
    description: "Track payment status and payout snapshots from a clear reservations ledger.",
  },
]

export default function PartnerLandingPage() {
  return (
    <main>
      <SiteHeader />
      <div className="min-h-[calc(100vh-8.5rem)]">
        <section className="border-b border-border">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-start lg:px-8">
            <div>
              <p className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                <MapPinned className="size-3.5 text-primary" />
                For venue partners
              </p>
              <h1 className="mt-5 max-w-xl text-4xl font-bold leading-[1.05] tracking-tight text-balance sm:text-5xl">
                {APP_TAGLINE}
              </h1>
              <p className="mt-4 max-w-lg text-sm leading-6 text-muted-foreground sm:text-base">
                Publish your venue, manage your schedule, and take bookings from players who are
                ready to play right now.
              </p>
              <div className="mt-8 flex flex-wrap gap-2.5">
                <Button size="lg" asChild>
                  <Link href="/partner/apply">
                    Start your application <ArrowRight />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <Link href="/partner/sign-in">Partner sign in</Link>
                </Button>
              </div>
              <p className="mt-4 text-[13px] text-muted-foreground">
                Karachi, Pakistan · Real-time availability · Simple payout ledger
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  How onboarding works
                </p>
                <span className="text-[11px] tabular-nums text-muted-foreground">3 steps</span>
              </div>
              <ol className="divide-y divide-border">
                {steps.map((step, index) => (
                  <li key={step.label} className="flex gap-3 px-4 py-4">
                    <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-surface-2 text-[11px] font-semibold tabular-nums text-foreground">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div>
                      <p className="text-sm font-semibold">{step.label}</p>
                      <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
                        {step.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="border-t border-border px-4 py-3">
                <p className="text-[11px] text-muted-foreground">
                  Applications are reviewed before a venue can publish.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
            Why partner with Khel.com
          </p>
          <h2 className="mt-2 max-w-xl text-2xl font-bold tracking-tight sm:text-3xl">
            Grow bookings without extra admin
          </h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {features.map((feature) => (
              <div
                key={feature.title}
                className="rounded-xl border border-border bg-card p-5"
              >
                <CheckCircle2 className="size-4 text-primary" />
                <p className="mt-3 text-sm font-semibold">{feature.title}</p>
                <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">
                  {feature.description}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-5 py-4">
            <div>
              <p className="text-sm font-semibold">Ready to list your venue?</p>
              <p className="text-[13px] text-muted-foreground">
                It takes one short application to get started.
              </p>
            </div>
            <div className="flex gap-2">
              <Button asChild>
                <Link href="/partner/apply">Apply now</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href="/partner/sign-in">Sign in</Link>
              </Button>
            </div>
          </div>
        </section>
      </div>
      <SiteFooter />
    </main>
  )
}
