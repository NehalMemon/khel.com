import Link from "next/link"
import { Logo } from "@/components/app/logo"

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-8 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <div className="flex flex-col sm:text-left">
          <Logo />
          <p className="mt-2 text-[13px] text-muted-foreground">
            Indoor sports, made easy in Karachi.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <div>
            <h4 className="font-semibold mb-3">Platform</h4>
            <ul className="space-y-2 text-[13px] text-muted-foreground">
              <li>
                <Link href="/features" className="hover:text-foreground">Features</Link>
              </li>
              <li>
                <Link href="#product" className="hover:text-foreground">Product</Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold mb-3">Partners</h4>
            <ul className="space-y-2 text-[13px] text-muted-foreground">
              <li>
                <Link href="/partner" className="hover:text-foreground">Partner with us</Link>
              </li>
              <li>
                <Link href="/partner/sign-in" className="hover:text-foreground">Partner Sign In</Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold mb-3">Resources</h4>
            <ul className="space-y-2 text-[13px] text-muted-foreground">
              <li>
                <Link href="/resources" className="hover:text-foreground">Documentation</Link>
              </li>
              <li>
                <Link href="/guides" className="hover:text-foreground">Guides</Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold mb-3">Karachi</h4>
            <ul className="space-y-2 text-[13px] text-muted-foreground">
              <li>
                <Link href="/karachi" className="hover:text-foreground">City Guide</Link>
              </li>
              <li>
                <Link href="/support" className="hover:text-foreground">Support</Link>
              </li>
            </ul>
          </div>
        </div>
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>© {new Date().getFullYear()} khel.com · Karachi, Pakistan</p>
          <nav aria-label="Legal" className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link href="/faq" className="hover:text-primary">
              FAQ
            </Link>
            <Link href="/terms" className="hover:text-primary">
              Terms of Service
            </Link>
            <Link href="/privacy" className="hover:text-primary">
              Privacy Policy
            </Link>
            <Link href="/refund-policy" className="hover:text-primary">
              Cancellation &amp; Refund Policy
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  )
}