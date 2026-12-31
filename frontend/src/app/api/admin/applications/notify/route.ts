import { NextResponse } from "next/server"
import { z } from "zod"
import {
  sendApplicationApprovedEmail,
  sendApplicationRejectedEmail,
} from "@/lib/email/partner-emails"
import { requirePlatformAdmin } from "@/lib/supabase-admin"

const notifyApplicationSchema = z.object({
  applicationId: z.string().uuid(),
  status: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(1000).optional(),
})

export async function POST(request: Request) {
  const auth = await requirePlatformAdmin(request, "manage_applications", {
    scope: "admin/applications/notify",
  })
  if (!auth.ok) return auth.response
  const { adminClient: supabase } = auth

  let rawBody: unknown
  try {
    rawBody = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 })
  }

  const parsed = notifyApplicationSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid notification payload.", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  const { applicationId, status, reason } = parsed.data

  try {
    const { data: app, error: appErr } = await supabase
      .from("venue_applications")
      .select("id, venue_name, applicant_email, email, rejection_reason")
      .eq("id", applicationId)
      .maybeSingle()

    if (appErr) {
      return NextResponse.json({ error: appErr.message }, { status: 500 })
    }

    if (!app) {
      return NextResponse.json({ error: "Application not found." }, { status: 404 })
    }

    const to = (app.applicant_email || app.email || "").trim()
    if (!to) {
      return NextResponse.json({ status: "skipped", reason: "missing_recipient" })
    }

    const result =
      status === "approved"
        ? await sendApplicationApprovedEmail({ to, venueName: app.venue_name })
        : await sendApplicationRejectedEmail({
            to,
            venueName: app.venue_name,
            reason: reason || app.rejection_reason || "Please review and resubmit.",
          })

    if (result.status === "sent") {
      await supabase
        .from("venue_applications")
        .update({
          last_notified_status: status,
          last_notified_at: new Date().toISOString(),
        })
        .eq("id", app.id)
    }

    return NextResponse.json(result)
  } catch (err) {
    return NextResponse.json(
      { status: "failed", error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 },
    )
  }
}
