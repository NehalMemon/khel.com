import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowRight,
  CheckCircle2,
  Layers,
  Lock,
  ShieldCheck,
  Trophy,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { SiteFooter } from "@/components/app/site-footer"
import { Logo } from "@/components/app/logo"

export const metadata: Metadata = {
  title: "Partner with Khel.com — List your indoor sports venue",
  description:
    "List your courts on Khel.com, set up zones, units and extras, and take Safepay bookings from local players in minutes.",
}

const guarantees = [
  {
    icon: Lock,
    title: "Atomic Slot Locks",
    description: "Concurrent holds help prevent double-bookings during checkout.",
  },
  {
    icon: Layers,
    title: "2-Level Zone & Unit Control",
    description: "Standalone courts or hybrid/bundle lobbies with dynamic pricing.",
  },
  {
    icon: ShieldCheck,
    title: "Venue-First Multi-Branch",
    description: "Dedicated business contacts, avatars, and staff access per branch.",
  },
]

const features = [
  {
    icon: Layers,
    title: "2-Level Zone & Inventory Builder",
    description:
      "Create zones and standalone units, mix game categories in one lobby, and set dynamic bundle discounts.",
  },
  {
    icon: ShieldCheck,
    title: "24h Maintenance & Auto-Fallback Guards",
    description:
      "Protect imminent bookings and auto-switch bundle lobbies to hybrid when a unit needs maintenance.",
  },
  {
    icon: Trophy,
    title: "Resource-Scoped & Venue-Wide Extras",
    description: "Sell per-hour gear or flat cafeteria add-ons during customer checkout.",
  },
  {
    icon: CheckCircle2,
    title: "3-Step Business Verification",
    description:
      "Fast onboarding using official business contact info and venue photos — no personal owner identity clutter.",
  },
]

const pcUnits = [
  { name: "PC 01", price: "PKR 800/hr" },
  { name: "PC 02", price: "PKR 800/hr" },
  { name: "PC 03", price: "PKR 800/hr" },
  { name: "PC 04", price: "PKR 800/hr" },
]

export default function PartnerLandingPage() {
  return (
    <main>
      {/* Partner top bar */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6 lg:px-8">
          <span className="flex items-center gap-2.5">
            <Logo />
            <span className="hidden rounded-md border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground sm:inline-block">
              For Venues
            </span>
          </span>
          <nav aria-label="Partner" className="ml-auto flex items-center gap-1 sm:gap-2">
            <Link
              href="#features"
              className="rounded-lg px-2 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:px-3"
            >
              Features
            </Link>
            <Link
              href="#onboarding-steps"
              className="hidden rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:block"
            >
              Onboarding Steps
            </Link>
            <Link
              href="/partner/sign-in"
              className="rounded-lg px-2 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:px-3"
            >
              Partner Sign In
            </Link>
            <Button size="sm" className="ml-1" asChild>
              <Link href="/partner/apply">List Your Venue</Link>
            </Button>
          </nav>
        </div>
      </header>

      <div className="min-h-[calc(100vh-4rem)]">
        {/* Hero */}
        <section className="border-b border-border">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:px-8">
            <div>
              <p className="inline-flex items-center rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Venue Management & Booking Platform
              </p>
              <h1 className="mt-5 max-w-xl text-4xl font-bold leading-[1.05] tracking-tight text-balance sm:text-5xl">
                Launch and Manage Your Venue Online in Minutes
              </h1>
              <p className="mt-4 max-w-lg text-sm leading-6 text-muted-foreground sm:text-base">
                Real-time slot locks, a 2-level zone &amp; unit inventory, add-on extras at
                checkout, and Safepay payments — set up once, then take bookings from players
                who are ready to play.
              </p>
              <div className="mt-8 flex flex-wrap gap-2.5">
                <Button size="lg" asChild>
                  <Link href="/partner/apply">
                    List Your Venue <ArrowRight />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <Link href="#features">See Features</Link>
                </Button>
              </div>
            </div>

            {/* Product preview: 2-Level Zone & Unit Builder */}
            <div className="rounded-xl border border-border bg-card">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  2-Level Zone &amp; Unit Builder
                </p>
                <span className="rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                  Hybrid
                </span>
              </div>
              <div className="px-4 py-4">
                <p className="text-sm font-semibold">VIP PC Lobby</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Bundle discount applies when units are booked together.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {pcUnits.map((unit) => (
                    <div
                      key={unit.name}
                      className="rounded-lg border border-border bg-surface-2 px-3 py-2.5"
                    >
                      <p className="text-xs font-semibold">{unit.name}</p>
                      <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                        {unit.price}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 border-t border-border pt-3">
                  <p className="text-sm font-semibold">Cricket Pitch 1</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Standalone unit · <span className="tabular-nums">PKR 1,500/hr</span> · linked
                    extras: bat hire, ball pack
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-border px-4 py-3">
                <p className="text-[11px] text-muted-foreground">
                  Extras: gear hire and cafeteria add-ons at checkout.
                </p>
                <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                  PKR/hr
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Platform guarantees */}
        <section className="border-b border-border">
          <div className="mx-auto grid max-w-7xl gap-4 px-4 py-12 sm:px-6 sm:py-16 md:grid-cols-3 lg:px-8">
            {guarantees.map((item) => {
              const Icon = item.icon
              return (
                <div key={item.title} className="rounded-xl border border-border bg-card p-5">
                  <Icon className="size-4 text-primary" />
                  <p className="mt-3 text-sm font-semibold">{item.title}</p>
                  <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">
                    {item.description}
                  </p>
                </div>
              )
            })}
          </div>
        </section>

        {/* Feature breakdown */}
        <section id="features" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
            Feature Breakdown
          </p>
          <h2 className="mt-2 max-w-xl text-2xl font-bold tracking-tight sm:text-3xl">
            Everything You Need to Run a Modern Venue
          </h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {features.map((feature) => {
              const Icon = feature.icon
              return (
                <div key={feature.title} className="rounded-xl border border-border bg-card p-5">
                  <Icon className="size-4 text-primary" />
                  <p className="mt-3 text-sm font-semibold">{feature.title}</p>
                  <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">
                    {feature.description}
                  </p>
                </div>
              )
            })}
          </div>
        </section>

        {/* Onboarding steps */}
        <section id="onboarding-steps" className="scroll-mt-20 border-t border-border">
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
              Onboarding Steps
            </p>
            <h2 className="mt-2 max-w-xl text-2xl font-bold tracking-tight sm:text-3xl">
              Live in three steps
            </h2>
            <ol className="mt-8 grid gap-4 md:grid-cols-3">
              {[
                {
                  label: "Apply",
                  description:
                    "Share your business contact, venue details and photos in a short 3-step form.",
                },
                {
                  label: "Get reviewed",
                  description:
                    "Our team checks your application and keeps you updated on its status.",
                },
                {
                  label: "Go live",
                  description:
                    "Build zones and standalone units, set extras, and start taking confirmed bookings.",
                },
              ].map((step, index) => (
                <li key={step.label} className="rounded-xl border border-border bg-card p-5">
                  <span className="flex size-6 items-center justify-center rounded-md border border-border bg-surface-2 text-[11px] font-semibold tabular-nums text-foreground">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <p className="mt-3 text-sm font-semibold">{step.label}</p>
                  <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">
                    {step.description}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Bottom conversion banner */}
        <section className="mx-auto max-w-7xl px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-5 py-5">
            <div>
              <p className="text-sm font-semibold">Ready to list your branch on Khel.com?</p>
              <p className="text-[13px] text-muted-foreground">
                One short application, then set up your zones, units and extras.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href="/partner/apply">
                  Start Venue Application <ArrowRight />
                </Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href="/partner/sign-in">Sign In to Partner Dashboard</Link>
              </Button>
            </div>
          </div>
        </section>
      </div>
      <SiteFooter />
    </main>
  )
}
