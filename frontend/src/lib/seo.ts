import type { Metadata } from "next"

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://khel.com").replace(/\/+$/, "")
export const SITE_NAME = "khel.com"

/** Resolve a site path against the public origin, without a trailing slash on "/". */
export function absoluteUrl(path: string): string {
  if (!path || path === "/") return SITE_URL
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`
}

/** Shared Open Graph shape for every public page. */
export function buildOpenGraph({
  title,
  description,
  path,
}: {
  title: string
  description: string
  path: string
}): NonNullable<Metadata["openGraph"]> {
  return {
    title,
    description,
    url: absoluteUrl(path),
    siteName: SITE_NAME,
    locale: "en_PK",
    type: "website",
  }
}
