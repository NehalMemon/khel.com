import type { Metadata } from "next"
import Link from "next/link"
import { AuthPageFrame } from "@/components/auth/auth-page-frame"
import { PartnerSignInForm } from "@/components/auth/partner-auth-forms"

export const metadata: Metadata = { title: "Sign in" }

/**
 * Only same-origin, path-absolute targets survive. Anything protocol-relative or
 * absolute would turn the post-login redirect into an open redirect.
 */
export function getSafeNextPath(value: string | string[] | undefined): string {
  const candidate = Array.isArray(value) ? value[0] : value
  if (
    !candidate ||
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.includes("\\") ||
    /[\u0000-\u001f]/.test(candidate)
  ) {
    return "/partner/dashboard"
  }
  try {
    const baseUrl = new URL("https://khel.local")
    const url = new URL(candidate, baseUrl)
    if (url.origin !== baseUrl.origin || url.pathname.startsWith("//")) return "/partner/dashboard"
    if (
      url.pathname === "/partner/sign-in" ||
      url.pathname.startsWith("/partner/sign-in/") ||
      url.pathname === "/partner/apply" ||
      url.pathname.startsWith("/partner/apply/") ||
      url.pathname === "/partner/overview" ||
      url.pathname.startsWith("/partner/overview/")
    ) {
      return "/partner/dashboard"
    }
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return "/partner/dashboard"
  }
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>
}) {
  const { next, error } = await searchParams
  const errorParam = Array.isArray(error) ? error[0] : error
  const initialError =
    errorParam === "unauthorized"
      ? "This account does not have partner venue access. Sign in with an approved venue owner account."
      : null
  return (
    <AuthPageFrame
      eyebrow="Welcome back"
      title="Run your venue from one place."
      description="Sign in to manage courts, schedules, photos, and every booking your venue receives."
      footer={
        <>
          New partner?{" "}
          <Link href="/partner" className="font-semibold text-primary hover:underline">
            Partner with us
          </Link>{" "}
          to submit a venue application.
        </>
      }
      backLink={{ href: "/partner", label: "Back to partner overview" }}
    >
      <PartnerSignInForm nextPath={getSafeNextPath(next)} initialError={initialError} />
    </AuthPageFrame>
  )
}
