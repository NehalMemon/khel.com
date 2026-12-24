"use client"

import { ErrorAlert } from "@/components/app/error-alert"

export default function PortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <main className="grid gap-4">
      <ErrorAlert
        error={error}
        title="Something went wrong in the partner portal"
        operation="partner_portal_render"
        onRetry={reset}
      />
    </main>
  )
}
