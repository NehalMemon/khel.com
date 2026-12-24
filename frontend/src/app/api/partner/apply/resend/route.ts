import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { sendApplicationVerificationEmail } from "@/lib/email/partner-emails"
import { createSupabaseAdminClient, getMissingConfigResponse } from "@/lib/supabase-admin"

export async function POST(request: Request) {
  const referenceId = crypto.randomUUID()
  try {
    const body = (await request.json()) as { applicationId?: string }
    if (!body.applicationId) {
      return NextResponse.json({ error: "applicationId is required." }, { status: 400 })
    }

    const supabase = createSupabaseAdminClient()
    if (!supabase) {
      return getMissingConfigResponse(referenceId, "partner/apply/resend", true)
    }

    const { data: app } = await supabase
      .from("venue_applications")
      .select("id, venue_name, applicant_email, email, status")
      .eq("id", body.applicationId)
      .maybeSingle()

    if (!app) {
      return NextResponse.json({ error: "Application not found." }, { status: 404 })
    }
    if (app.status !== "awaiting_email_verification") {
      return NextResponse.json({ error: "Application is already verified." }, { status: 400 })
    }

    const rawToken = crypto.randomBytes(32).toString("base64url")
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex")
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()

    await supabase
      .from("venue_applications")
      .update({
        verification_token_hash: tokenHash,
        verification_expires_at: expiresAt,
      })
      .eq("id", app.id)

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "")
    const verifyUrl = `${appUrl}/partner/verify?id=${encodeURIComponent(app.id)}&token=${encodeURIComponent(rawToken)}`
    const to = (app.applicant_email || app.email || "").trim()

    if (to) {
      await sendApplicationVerificationEmail({
        to,
        venueName: app.venue_name,
        verifyUrl,
      })
    }

    const devVerifyUrl =
      process.env.NODE_ENV !== "production" && !process.env.RESEND_API_KEY?.trim()
        ? verifyUrl
        : undefined

    return NextResponse.json({ ok: true, ...(devVerifyUrl ? { devVerifyUrl } : {}) })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not resend verification email." },
      { status: 400 },
    )
  }
}
