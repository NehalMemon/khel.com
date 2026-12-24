import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowLeft,
  BookOpen,
  CopyPlus,
  Cpu,
  Layers,
  Lock,
  PlayCircle,
  Sparkles,
  Wrench,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

export const metadata: Metadata = {
  title: "Resource Setup Guide",
  description:
    "How to configure zones, bookable units, bulk inventory, exclusivity rules, specs, and maintenance on Khel.com.",
}

const DOC_SECTIONS = [
  { id: "quick-start", label: "Quick Start" },
  { id: "parent-zones", label: "Parent Zones" },
  { id: "bookable-units", label: "Bookable Units" },
  { id: "bulk-add", label: "Bulk Add" },
  { id: "exclusivity", label: "Exclusivity Rules" },
  { id: "specs-metadata", label: "Specs & Metadata" },
  { id: "maintenance-status", label: "Maintenance Status" },
] as const

const SECTION_CARD_CLASS =
  "scroll-mt-24 rounded-2xl border border-border bg-card text-foreground transition-all target:border-primary target:ring-2 target:ring-primary/20"

export default function ResourceDocsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Link
              href="/partner/dashboard/resources"
              className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
            >
              <ArrowLeft className="size-3.5" />
              Back to Zones &amp; Resources
            </Link>
            <div className="flex items-center gap-2">
              <BookOpen className="size-6 text-primary" />
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Resource Setup Guide
              </h1>
            </div>
            <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
              Everything venue owners need to model gaming zones, private rooms, padel courts, and
              indoor turfs without double bookings.
            </p>
          </div>
          <Button
            asChild
            className="w-fit bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Link href="/partner/dashboard/resources">Open Resource Manager</Link>
          </Button>
        </div>

        <div className="grid gap-8 lg:grid-cols-12">
          <aside className="lg:col-span-3">
            <nav
              aria-label="Documentation sections"
              className="rounded-2xl border border-border bg-card p-4 lg:sticky lg:top-6"
            >
              <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                On this page
              </p>
              <ul className="flex flex-wrap gap-1.5 lg:flex-col lg:gap-1">
                {DOC_SECTIONS.map((section) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                    >
                      {section.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          <main className="space-y-6 lg:col-span-9">
            <Card id="quick-start" className={SECTION_CARD_CLASS}>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Sparkles className="size-5 text-primary" />
                  <CardTitle className="text-lg">Quick Start</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-5 text-sm text-muted-foreground">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-border bg-background p-4">
                    <Badge className="mb-2 bg-primary/10 text-primary hover:bg-primary/10">
                      Step 1
                    </Badge>
                    <p className="font-semibold text-foreground">Create Zones</p>
                    <p className="mt-1 text-xs leading-relaxed">
                      Add optional Parent Zones for private rooms, VIP booths, or whole gaming
                      floors.
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-4">
                    <Badge className="mb-2 bg-primary/10 text-primary hover:bg-primary/10">
                      Step 2
                    </Badge>
                    <p className="font-semibold text-foreground">Add Bookable Units</p>
                    <p className="mt-1 text-xs leading-relaxed">
                      Nest PCs or PS5 pods inside a Zone, or create standalone padel and futsal
                      courts at the venue root.
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-4">
                    <Badge className="mb-2 bg-primary/10 text-primary hover:bg-primary/10">
                      Step 3
                    </Badge>
                    <p className="font-semibold text-foreground">Set Pricing &amp; Hours</p>
                    <p className="mt-1 text-xs leading-relaxed">
                      Configure hourly rates, bundle discounts, and weekly operating hours before
                      publishing your venue.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-primary/40 bg-primary/5 px-6 py-10 text-center">
                  <PlayCircle className="size-10 text-primary" />
                  <p className="mt-2.5 text-sm font-semibold text-foreground">
                    60-Second Walkthrough Video
                  </p>
                  <p className="mt-1 max-w-md text-xs text-muted-foreground">
                    Coming soon — a quick visual tour covering zones, bulk PC creation, and bundle
                    exclusivity.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card id="parent-zones" className={SECTION_CARD_CLASS}>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Layers className="size-5 text-primary" />
                  <CardTitle className="text-lg">Parent Zones</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  A <strong className="text-foreground">Parent Zone</strong> groups related bookable
                  units together — such as a <strong className="text-foreground">VIP Room</strong>{" "}
                  with 5 PCs, a <strong className="text-foreground">Main Arena Floor</strong> with 10
                  PCs, or a <strong className="text-foreground">Console Lounge</strong>.
                </p>
                <ul id="private-buyout" className="scroll-mt-24 list-disc space-y-1.5 pl-5 text-xs sm:text-sm">
                  <li>
                    <strong className="text-foreground">Open Lobby:</strong> Units inside the Room
                    are booked individually only — no whole-room buyout option is offered.
                  </li>
                  <li>
                    <strong className="text-foreground">Hybrid:</strong> Players can book
                    individual Units <em>or</em> reserve the entire Room as a Private Buyout.
                  </li>
                  <li>
                    <strong className="text-foreground">Full Buyout (Private Buyout):</strong> The
                    Room is only bookable as a whole; individual Units cannot be rented separately.
                  </li>
                </ul>
              </CardContent>
            </Card>

            <Card id="bookable-units" className={SECTION_CARD_CLASS}>
              <CardHeader>
                <CardTitle className="text-lg">Bookable Units</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 text-sm text-muted-foreground sm:grid-cols-2">
                <div className="rounded-xl border border-border bg-background p-4">
                  <Badge className="mb-2 bg-[#10B981]/15 text-emerald-700 dark:text-emerald-400 hover:bg-[#10B981]/15">
                    Standalone Units
                  </Badge>
                  <p className="font-semibold text-foreground">Root-level courts &amp; turfs</p>
                  <p className="mt-1.5 text-xs leading-relaxed">
                    Resources with no parent (<code className="text-[11px]">parent_id = null</code>
                    ), such as <strong>Padel Court 1</strong> or <strong>Futsal Pitch A</strong>.
                    Booking one locks only that unit.
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-background p-4">
                  <Badge className="mb-2 bg-primary/10 text-primary hover:bg-primary/10">
                    Child Units
                  </Badge>
                  <p className="font-semibold text-foreground">Units inside a Parent Zone</p>
                  <p className="mt-1.5 text-xs leading-relaxed">
                    Individual seats or stations such as <strong>PC-01</strong> or{" "}
                    <strong>PS5 Pod 1</strong> inside a room. Mixed categories (e.g., Snooker +
                    Foosball) can coexist inside the same Zone.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card id="bulk-add" className={SECTION_CARD_CLASS}>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <CopyPlus className="size-5 text-primary" />
                  <CardTitle className="text-lg">Bulk Add</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  Instead of creating identical stations one by one, use Bulk Add to generate a
                  numbered sequence (for example{" "}
                  <strong className="tabular-nums text-foreground">PC-01</strong> through{" "}
                  <strong className="tabular-nums text-foreground">PC-20</strong>) in a single click.
                </p>
                <div className="rounded-xl border border-border bg-background p-4 text-xs">
                  <p className="font-semibold text-foreground">Example configuration</p>
                  <p className="mt-1 font-mono text-muted-foreground">
                    Prefix: &quot;PC-&quot; · Start: 1 · Count: 20 · Zero-pad: 2 &rarr; PC-01, PC-02,
                    &hellip;, PC-20
                  </p>
                </div>
                <p className="text-xs">
                  All generated units inherit the selected Parent Zone, category, hourly rate, and
                  hardware specs. You can still tweak or pause any individual unit afterward.
                </p>
              </CardContent>
            </Card>

            <Card id="exclusivity" className={SECTION_CARD_CLASS}>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Lock className="size-5 text-primary" />
                  <CardTitle className="text-lg">Parent-Child Exclusivity Rules</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 text-sm text-muted-foreground">
                <p>
                  Khel.com enforces locking atomically inside{" "}
                  <code className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-xs text-foreground">
                    public.hold_resource_time
                  </code>{" "}
                  so a room and its individual units can never be double booked for the same slot.
                </p>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-background p-4 text-xs">
                    <p className="font-semibold text-foreground">Rule A: Whole Room Booked</p>
                    <p className="mt-1.5 text-muted-foreground">
                      Booking <strong>Room A (10 PCs)</strong> for 19:00&ndash;20:00 locks:
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <Badge className="bg-primary text-primary-foreground hover:bg-primary">
                        Room A (Booked)
                      </Badge>
                      <Badge variant="outline" className="border-[#F97316] text-orange-700 dark:text-orange-400">
                        PC-01 &ndash; PC-10 (Locked)
                      </Badge>
                    </div>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-4 text-xs">
                    <p className="font-semibold text-foreground">Rule B: Single Unit Booked</p>
                    <p className="mt-1.5 text-muted-foreground">
                      Booking <strong>PC-01</strong> for 19:00&ndash;20:00 locks:
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <Badge className="bg-[#10B981]/15 text-emerald-700 dark:text-emerald-400 hover:bg-[#10B981]/15">
                        PC-02 &ndash; PC-10 (Available)
                      </Badge>
                      <Badge variant="outline" className="border-[#F97316] text-orange-700 dark:text-orange-400">
                        Room A Bundle (Blocked)
                      </Badge>
                    </div>
                  </div>
                </div>
                <p className="text-xs">
                  <strong className="text-foreground">Rule C (Standalone units):</strong> Padel
                  courts and turfs with no parent lock only themselves and never affect other
                  courts.
                </p>
              </CardContent>
            </Card>

            <Card id="specs-metadata" className={SECTION_CARD_CLASS}>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Cpu className="size-5 text-primary" />
                  <CardTitle className="text-lg">Specs &amp; Metadata</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="grid gap-4 text-sm text-muted-foreground sm:grid-cols-2">
                <div className="rounded-xl border border-border bg-background p-4">
                  <p className="font-semibold text-foreground">Gaming Zones</p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">
                    <li>CPU (e.g., Ryzen 7 7800X3D)</li>
                    <li>GPU (e.g., RTX 4070 Super)</li>
                    <li>Monitor refresh rate (e.g., 240 Hz)</li>
                    <li>RAM &amp; peripherals (headset, mechanical keyboard)</li>
                  </ul>
                </div>
                <div className="rounded-xl border border-border bg-background p-4">
                  <p className="font-semibold text-foreground">Padel &amp; Indoor Courts</p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">
                    <li>Surface type (e.g., Mondo turf, indoor acrylic)</li>
                    <li>Covered / air-conditioned status</li>
                    <li>Floodlights / LED lighting</li>
                    <li>Recommended player capacity (e.g., 4 doubles, 10 futsal)</li>
                  </ul>
                </div>
              </CardContent>
            </Card>

            <Card id="maintenance-status" className={SECTION_CARD_CLASS}>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Wrench className="size-5 text-[#F97316]" />
                  <CardTitle className="text-lg">Maintenance Status</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  Switch any single PC or court between{" "}
                  <Badge className="bg-[#10B981]/15 text-emerald-700 dark:text-emerald-400 hover:bg-[#10B981]/15">
                    Active
                  </Badge>{" "}
                  and{" "}
                  <Badge className="bg-[#F97316]/15 text-orange-700 dark:text-orange-400 hover:bg-[#F97316]/15">
                    Maintenance
                  </Badge>{" "}
                  without deleting the unit or losing its past booking history.
                </p>
                <ul className="list-disc space-y-1.5 pl-5 text-xs sm:text-sm">
                  <li>
                    <strong className="text-foreground">24-hour booking guard:</strong> Units with
                    confirmed bookings starting within the next 24 hours are protected from
                    accidental maintenance toggles until resolved.
                  </li>
                  <li>
                    <strong className="text-foreground">Auto-fallback for bundles:</strong> When a
                    child unit inside a bundle-only Zone enters maintenance and auto-fallback is
                    enabled, the Zone automatically switches to hybrid so healthy units remain
                    bookable.
                  </li>
                </ul>
              </CardContent>
            </Card>
          </main>
        </div>
      </div>
    </div>
  )
}
