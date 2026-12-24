export function checkRateLimit(
  store: Map<string, number[]>,
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): boolean {
  const recent = (store.get(key) ?? []).filter((ts) => now - ts < windowMs)
  if (recent.length >= limit) {
    store.set(key, recent)
    return false
  }
  recent.push(now)
  store.set(key, recent)
  return true
}

export function validateAntiSpam(body: {
  company_fax?: unknown
  submitted_after_ms?: unknown
}): string | null {
  if (typeof body.company_fax === "string" && body.company_fax.trim().length > 0) {
    return "Invalid submission."
  }
  if (typeof body.submitted_after_ms === "number" && body.submitted_after_ms < 3000) {
    return "Please take a moment to review your venue details before submitting."
  }
  return null
}
