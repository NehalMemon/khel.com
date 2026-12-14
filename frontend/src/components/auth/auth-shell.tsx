import Link from "next/link"
import { ArrowLeft, Check } from "lucide-react"
import { Logo } from "@/components/app/logo"

const points = [
  "Real-time slot availability, held while you pay.",
  "One account for bookings, venues and partners.",
  "Secure checkout with Safepay.",
]

export function AuthShell({
  eyebrow,
  title,
  description,
  children,
  footer,
  backLink,
  contentMaxWidthClassName = "max-w-md",
}: {
  eyebrow: string
  title: string
  description: string
  children: React.ReactNode
  footer: React.ReactNode
  /** Optional; the portal root is authenticated, so pages opt in explicitly. */
  backLink?: { href: string; label: string }
  contentMaxWidthClassName?: string
}) {
  const back = backLink ? (
    <Link
      href={backLink.href}
      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft className="size-3.5" />
      {backLink.label}
    </Link>
  ) : null

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto grid min-h-screen max-w-6xl lg:grid-cols-[1fr_minmax(0,32rem)]">
        <aside className="hidden flex-col justify-between border-r border-border px-10 py-10 lg:flex">
          <Logo />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
              {eyebrow}
            </p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-balance">{title}</h1>
            <p className="mt-3 max-w-sm text-sm leading-6 text-muted-foreground">{description}</p>
            <ul className="mt-8 grid gap-3 border-t border-border pt-6">
              {points.map((point) => (
                <li key={point} className="flex items-start gap-2.5 text-[13px] text-muted-foreground">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />
                  {point}
                </li>
              ))}
            </ul>
          </div>
          <p className="text-[11px] text-muted-foreground">Indoor sports, Karachi.</p>
        </aside>

        <div className="flex flex-col px-4 py-6 sm:px-8 lg:px-10">
          <div className="flex items-center justify-between gap-3 lg:hidden">
            <Logo />
            {back}
          </div>

          <div className="flex flex-1 items-center justify-center py-10">
            <div className={`w-full ${contentMaxWidthClassName}`}>
              <div className="mb-5 lg:hidden">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
                  {eyebrow}
                </p>
                <h1 className="mt-2 text-2xl font-bold tracking-tight text-balance">{title}</h1>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
              </div>

              <div className="rounded-xl border border-border bg-card p-5 text-foreground sm:p-6">
                {children}
              </div>

              <div className="mt-4 text-center text-[13px] text-muted-foreground">{footer}</div>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
