import Link from "next/link"
import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"

export type LegalSection = {
  id: string
  title: string
  body: ReactNode
}

type LegalPageProps = {
  title: string
  description: string
  sections: LegalSection[]
  lastUpdated?: string
}

/**
 * Shared shell for the public legal pages: a header with the last-updated
 * badge, numbered section cards, and a sticky "On this page" list on desktop.
 */
export function LegalPage({
  title,
  description,
  sections,
  lastUpdated = "December 2026",
}: LegalPageProps) {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <header className="max-w-3xl">
        <Badge
          variant="outline"
          className="h-6 border-primary/25 bg-primary/8 px-2.5 text-[11px] font-semibold tracking-[0.14em] text-primary uppercase"
        >
          Legal
        </Badge>
        <h1 className="mt-3 text-3xl font-black tracking-[-0.04em] sm:text-4xl">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          {description}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="h-6 border-primary/25 bg-primary/8 px-2.5 text-[11px] font-medium text-primary"
          >
            Last updated: {lastUpdated}
          </Badge>
        </div>
      </header>

      <Separator className="my-6 sm:my-8" />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0 space-y-4">
          {sections.map((section, index) => (
            <Card key={section.id} id={section.id} className="scroll-mt-24">
              <CardHeader className="border-b border-border/70 pb-3">
                <CardTitle className="flex items-start gap-2.5 text-base">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-primary/10 text-[11px] font-bold text-primary tabular-nums">
                    {index + 1}
                  </span>
                  <span className="min-w-0">{section.title}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-1 text-sm leading-relaxed text-muted-foreground">
                {section.body}
              </CardContent>
            </Card>
          ))}
        </div>

        <aside className="hidden lg:block">
          <nav
            aria-label="On this page"
            className="sticky top-24 rounded-xl border border-border bg-card p-4"
          >
            <p className="mb-2 text-[11px] font-semibold tracking-[0.14em] text-primary uppercase">
              On this page
            </p>
            <ul className="space-y-0.5 text-sm">
              {sections.map((section, index) => (
                <li key={section.id}>
                  <Link
                    href={`#${section.id}`}
                    className="flex items-start gap-2 rounded-md px-2 py-1.5 text-muted-foreground transition-colors hover:bg-primary/8 hover:text-primary"
                  >
                    <span className="mt-px w-4 shrink-0 text-right text-xs text-muted-foreground/70 tabular-nums">
                      {index + 1}.
                    </span>
                    <span className="min-w-0">{section.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
      </div>
    </main>
  )
}
