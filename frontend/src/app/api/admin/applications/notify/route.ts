import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import {
  sendApplicationApprovedEmail,
  sendApplicationRejectedEmail,
} from "@/lib/email/partner-emails"

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      applicationId?: string
      status?: "approved" | "rejected"
      reason?: string
    }
    if (!body.applicationId || (body.status !== "approved" && body.status !== "rejected")) {
      return NextResponse.json({ error: "Invalid notification payload." }, { status: 400 })
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key) {
      return NextResponse.json({ status: "skipped", reason: "missing_service_key" })
    }

    const supabase = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: app } = await supabase
      .from("venue_applications")
      .select("id, venue_name, applicant_email, email, rejection_reason")
      .eq("id", body.applicationId)
      .maybeSingle()

    if (!app) {
      return NextResponse.json({ error: "Application not found." }, { status: 404 })
    }

    const to = (app.applicant_email || app.email || "").trim()
    if (!to) {
      return NextResponse.json({ status: "skipped", reason: "missing_recipient" })
    }

    const result =
      body.status === "approved"
        ? await sendApplicationApprovedEmail({ to, venueName: app.venue_name })
        : await sendApplicationRejectedEmail({
            to,
            venueName: app.venue_name,
            reason: body.reason || app.rejection_reason || "Please review and resubmit.",
          })

    if (result.status === "sent") {
      await supabase
        .from("venue_applications")
        .update({
          last_notified_status: body.status,
          last_notified_at: new Date().toISOString(),
        })
        .eq("id", app.id)
    }

    return NextResponse.json(result)
  } catch (err) {
    return NextResponse.json(
      { status: "failed", error: err instanceof Error ? err.message : "Unknown error" },
      { status: 200 },
    )
  }
}
