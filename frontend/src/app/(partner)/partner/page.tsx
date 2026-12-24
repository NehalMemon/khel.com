import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowRight,
  CheckCircle2,
  Lock,
  Layers,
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
    title: "2-Level Zone & Unit Builder",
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
    description:
      "Sell per-hour gear or flat cafeteria add-ons during customer checkout.",
  },
  {
    icon: CheckCircle2,
    title: "3-Step Business Verification",
    description:
      "Fast onboarding using official business contact info and venue photos — no personal owner identity clutter.",
  },
]

const pcUnits = [
  { name: "PC 01", price: "PKR 800/hr", status: "available" },
  { name: "PC 02", price: "PKR 800/hr", status: "maintenance" },
  { name: "PC 03", price: "PKR 800/hr", status: "locked" },
  { name: "PC 04", price: "PKR 800/hr", status: "available" },
]

const verificationSteps = [
  {
    label: "Apply",
    title: "Submit Application",
    description:
      "Share your business contact, venue details and photos in a short form.",
    cta: "Start Application",
  },
  {
    label: "Review",
    title: "Team Review",
    description:
      "Our team checks your application and keeps you updated on its status.",
    cta: null,
  },
  {
    label: "Go Live",
    title: "Build & Launch",
    description:
      "Build zones and standalone units, set extras, and start taking confirmed bookings.",
    cta: null,
  },
]

export default function PartnerLandingPage() {
  return (
    <main>
      {/* Partner top bar */}
      <header
        className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-xl"
      >
        <div className="mx-auto flex h-16 max-w-7xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6 lg:px-8">
          <span className="flex items-center gap-2.5">
            <Logo />
            <span className="hidden rounded-md border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground sm:inline-block">
              For Venues
            </span>
          </span>
          <nav aria-label="Partner" className="ml-auto flex items-center gap-1 sm:gap-2">
            <Link
              href="#product"
              className="rounded-lg px-2 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:px-3"
            >
              Product
            </Link>
            <Link
              href="#steps"
              className="hidden rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:block"
            >
              Steps
            </Link>
            <Link
              href="/partner/sign-in"
              className="rounded-lg px-2 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:px-3"
            >
              Partner Sign In
            </Link>
            <Button size="sm" asChild>
              <Link href="/partner/apply">List Your Venue</Link>
            </Button>
          </nav>
        </div>
      </header>

      <div className="min-h-[calc(100vh-4rem)]">
        {/* Hero & Product Stage - split layout */}
        <section className="border-b border-border">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:px-8">
            <div className="space-y-3">
              {/* Value prop - no generic all-caps eyebrow */}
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

            {/* Hero CONSOLE Preview Frame - balanced 2x2 unit matrix with status bar */}
            <div className="relative bg-card border border-border shadow-sm min-h-[380px] p-5 rounded-2xl">
              <p className="absolute top-3 left-3 text-[10px] font-medium uppercase tracking-[0.1em] text-primary">
                Console
              </p>
              <div className="relative h-[380px] overflow-hidden rounded-lg border border-border bg-muted/50 shadow-sm">
                {/* Unit matrix: balanced 2x2 with consistent padding and tabular-nums */}
                <div className="grid grid-cols-2 gap-2.5 mt-6 pt-5 border-t border-border bg-muted/50">
                  {pcUnits.map((unit, i) => (
                    <div
                      key={unit.name}
                      className={`
                        rounded-md border border-border bg-card p-2.5 text-[10px] font-semibold
                        transition-colors hover:bg-muted/50
                        ${unit.status !== "available" ? "opacity-50 cursor-not-allowed" : ""}
                      `}
                    >
                      <p className="font-medium text-[9px] tabular-nums">{unit.name}</p>
                      <p className="mt-0.5 text-[9px] tabular-nums">{unit.price}</p>
                    </div>
                  ))}
                </div>

                {/* Single bottom status bar - no dead void */}
                <div className="mt-3 pt-3 border-t border-border text-[10px] font-semibold text-primary">
                  All units available
                </div>

                {/* Zone/Unit switching - no pink/rose fill wash */}
                <div className="mt-5 pt-3 border-t border-border bg-muted/50">
                  <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground mb-3">Zones</p>
                  <div className="flex gap-1.5">
                    {["Cricket", "PC", "Console"].map((zone, i) => (
                      <button
                        key={zone}
                        className={`
                          rounded-md px-3 py-1.5 text-[10px] font-semibold 
                          transition-colors focus:outline-none focus:ring-2 focus:ring-primary/30
                          ${pcUnits[i].status !== "available" ? "opacity-50 cursor-not-allowed" : ""}
                        `}
                      >
                        {zone}
                      </button>
                    ))}
                  </div>
                </div>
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

        {/* Feature Breakdown Section: tabs on one non-wrapping row with primary active indicator;
            active tab paired with 2-column layout (left: concise capability list with highlight;
            right: 1 focused detail card) */}
        <section id="features" className="scroll-mt-20 px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
            Feature Breakdown
          </p>
          <h2 className="mt-2 max-w-xl text-2xl font-bold tracking-tight sm:text-3xl">
            Everything You Need to Run a Modern Venue
          </h2>

          <div className="mt-8">
            {/* Single non-wrapping tab row with primary active indicator */}
            <div className="overflow-x-auto whitespace-nowrap shrink-0 border-b border-border pb-3 mb-4">
              {features.map((feature, i) => (
                <button
                  key={feature.title}
                  className={`
                    inline-flex items-center rounded-md px-3 py-1.5 text-[10px] font-semibold 
                    transition-colors border border-border bg-card 
                    ${i === 0 ? "border-primary text-primary" : "text-muted-foreground"}
                    hover:bg-primary/5 hover:text-primary
                    focus:outline-none focus:ring-2 focus:ring-primary/30
                    mb-0 me-1 last:mr-0
                  `}
                >
                  <span className="mr-1.5">{feature.title}</span>
                </button>
              ))}
            </div>

            {/* Paired layout: left panel (active feature capabilities) + right detail card */}
            <div className="grid lg:grid-cols-2 gap-6">
              {/* Left: concise capability list with active highlight (first tab shown by default) */}
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-primary mb-3">
                  2-Level Zone & Unit Builder
                </p>
                <ul className="space-y-2 text-[12px] text-muted-foreground">
                  <li className="font-medium">Create zones and standalone units</li>
                  <li className="font-medium">Mix game categories in one lobby</li>
                  <li className="font-medium">Set dynamic bundle discounts</li>
                </ul>
              </div>

              {/* Right: 1 focused detail card for active feature */}
              <div className="rounded-xl border border-border bg-card p-4">
                <Layers className="size-4 mb-3 text-primary" />
                <p className="text-sm font-semibold">Dynamic bundle pricing</p>
                <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">
                  Mix game categories in one lobby and set tiered discounts per bundle.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Live in Three Steps: read-only milestone descriptions only;
            only Step 1 has CTA (Start Application); steps 2 and 3 are descriptive */}
        <section id="steps" className="border-t border-border">
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
              Live in three steps
            </p>
            <h2 className="mt-2 max-w-xl text-2xl font-bold tracking-tight sm:text-3xl">
              Live in three steps
            </h2>

            <div className="relative flex -space-x-px pt-4 pb-4">
              {verificationSteps.map((step, index) => {
                const isFirst = index === 0
                const isLast = index === verificationSteps.length - 1

                return (
                  <div
                    key={step.label}
                    className={`
                      flex flex-col items-center ${isFirst ? "pr-2" : ""} ${isLast ? "pl-2" : ""}
                    `}
                  >
                    <div
                      className={`
                        relative w-14 h-14 rounded-full border border-border flex items-center justify-center
                        ${index === 0 ? "bg-primary text-primary-foreground" : "bg-surface-2 text-muted-foreground"}
                        ${index > 0 ? "border2" : ""}
                      `}
                    >
                      {index > 0 && (
                        <div
                          className={`
                            absolute -top-1/2 -right-1/2 w-9 h-9 rounded-full border border-background
                            bg-card
                          `}
                        />
                      )}
                      <span className="text-[10px] font-semibold tabular-nums">
                        {String(index + 1)}
                      </span>
                    </div>

                    <p className="mt-3 text-center text-sm font-semibold">{step.label}</p>

                    {/* Read-only milestone description - no CTA buttons on steps 2 & 3 */}
                    <p className="mt-1.5 text-[13px] leading-6 text-center text-muted-foreground">
                      {step.description}
                    </p>

                    {/* Only step 1 has primary CTA; steps 2 and 3 show none */}
                    {index === 0 && (
                      <Button
                        size="sm"
                        className="mt-3 w-full justify-center"
                        asChild
                      >
                        <Link href={`/partner/${step.label.toLowerCase()}`}>
                          {step.cta}
                        </Link>
                      </Button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      </div>

      {/* Closing CTA: proper contained surface (rounded-2xl, clear padding, two buttons) */}
      <div className="mt-6 rounded-2xl border border-border bg-card px-6 py-4">
        <p className="text-sm font-semibold text-muted-foreground mb-3">
          Ready to list your branch on Khel.com?
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" asChild>
            <Link href="/partner/apply">
              Start Venue Application <ArrowRight />
            </Link>
          </Button>
          <Button variant="outline" size="lg" asChild>
            <Link href="/partner/sign-in">Sign In to Partner Dashboard</Link>
          </Button>
        </div>
      </div>

      {/* Footer: 4-column layout aligned inside same max-width container as header */}
      <SiteFooter />
    </main>
  )
}