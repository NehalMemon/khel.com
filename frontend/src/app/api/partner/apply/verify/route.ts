import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { sendApplicationReceivedEmail } from "@/lib/email/partner-emails"
import { notifyPlatformAdmins } from "@/lib/notifications"
import { createSupabaseAdminClient, getMissingConfigResponse } from "@/lib/supabase-admin"

export async function GET(request: Request) {
  const referenceId = crypto.randomUUID()
  const { searchParams } = new URL(request.url)
  const id = searchParams.get("id")?.trim()
  const token = searchParams.get("token")?.trim()

  if (!id || !token) {
    return NextResponse.json({ error: "Missing verification parameters." }, { status: 400 })
  }

  const supabase = createSupabaseAdminClient()
  if (!supabase) {
    return getMissingConfigResponse(referenceId, "partner/apply/verify", true)
  }

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex")
  const nowIso = new Date().toISOString()

  const { data: app, error: findErr } = await supabase
    .from("venue_applications")
    .select("id, venue_name, city, applicant_email, email, status, verification_token_hash, verification_expires_at")
    .eq("id", id)
    .maybeSingle()

  if (findErr || !app) {
    return NextResponse.json({ error: "Application not found." }, { status: 404 })
  }

  if (app.status !== "awaiting_email_verification") {
    return NextResponse.json({ verified: true, alreadyVerified: true, venueName: app.venue_name })
  }

  if (
    !app.verification_token_hash ||
    app.verification_token_hash !== tokenHash ||
    !app.verification_expires_at ||
    app.verification_expires_at <= nowIso
  ) {
    return NextResponse.json(
      { error: "Verification link is invalid or has expired." },
      { status: 400 },
    )
  }

  const { error: updateErr } = await supabase
    .from("venue_applications")
    .update({
      status: "pending",
      email_verified_at: nowIso,
      verification_token_hash: null,
      verification_expires_at: null,
      updated_at: nowIso,
    })
    .eq("id", app.id)

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 })
  }

  const to = (app.applicant_email || app.email || "").trim()
  if (to) {
    await sendApplicationReceivedEmail({
      to,
      venueName: app.venue_name,
      city: app.city,
    })
  }

  await notifyPlatformAdmins({
    title: "New verified venue application",
    body: `${app.venue_name} is ready for review.`,
    href: "/admin/applications",
    category: "application",
  })

  return NextResponse.json({ verified: true, venueName: app.venue_name })
}
