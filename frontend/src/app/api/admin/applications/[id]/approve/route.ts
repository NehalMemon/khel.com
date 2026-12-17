import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { sendApplicationApprovedEmail } from "@/lib/email/partner-emails"
import { emitNotification } from "@/lib/notifications"

function generateTempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%"
  const bytes = crypto.randomBytes(14)
  let out = ""
  for (let i = 0; i < 14; i++) {
    out += chars[bytes[i] % chars.length]
  }
  return out
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: applicationId } = await context.params
    const body = (await request.json().catch(() => ({}))) as { notes?: string }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !serviceKey || !anonKey) {
      return NextResponse.json({ error: "Supabase is not configured." }, { status: 500 })
    }

    const authHeader = request.headers.get("authorization") ?? ""
    const userClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: authHeader ? { headers: { Authorization: authHeader } } : undefined,
    })

    const { data: adminCtx } = await userClient.rpc("get_my_platform_admin_context")
    const perms = Array.isArray((adminCtx as { permissions?: string[] } | null)?.permissions)
      ? ((adminCtx as { permissions: string[] }).permissions)
      : []
    if (!perms.includes("review_applications")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 })
    }

    const admin = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: app, error: appErr } = await admin
      .from("venue_applications")
      .select("id, venue_name, applicant_email, email, status")
      .eq("id", applicationId)
      .maybeSingle()

    if (appErr || !app) {
      return NextResponse.json({ error: "Application not found." }, { status: 404 })
    }
    if (app.status !== "pending") {
      return NextResponse.json(
        { error: `Application cannot be approved from "${app.status}" status.` },
        { status: 400 },
      )
    }

    const ownerEmail = (app.applicant_email || app.email || "").trim().toLowerCase()
    if (!ownerEmail) {
      return NextResponse.json({ error: "Applicant email is missing." }, { status: 400 })
    }

    const { data: existingProfile } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", ownerEmail)
      .maybeSingle()

    let temporaryPassword: string | undefined
    if (!existingProfile) {
      temporaryPassword = generateTempPassword()
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email: ownerEmail,
        password: temporaryPassword,
        email_confirm: true,
      })
      if (createErr && !createErr.message.toLowerCase().includes("already")) {
        return NextResponse.json({ error: createErr.message }, { status: 400 })
      }
      if (created?.user?.id) {
        await admin
          .from("profiles")
          .update({ role: "venue_owner", must_change_password: true })
          .eq("id", created.user.id)
      }
    }

    const { data: venueId, error: approveErr } = await userClient.rpc(
      "approve_venue_application",
      {
        p_application_id: applicationId,
        p_notes: body.notes?.trim() || undefined,
      },
    )

    if (approveErr) {
      return NextResponse.json({ error: approveErr.message }, { status: 400 })
    }

    await sendApplicationApprovedEmail({
      to: ownerEmail,
      venueName: app.venue_name,
      temporaryPassword,
    })

    const { data: ownerProf } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", ownerEmail)
      .maybeSingle()

    if (ownerProf?.id) {
      await emitNotification({
        userId: ownerProf.id,
        title: "Venue Approved!",
        body: `${app.venue_name} has been approved. Open your Partner Dashboard to finish setup.`,
        href: "/partner/dashboard",
        category: "approval",
      })
    }

    const exposeTempPassword =
      Boolean(temporaryPassword) &&
      process.env.NODE_ENV !== "production" &&
      !process.env.RESEND_API_KEY?.trim()

    return NextResponse.json({
      venueId,
      email: ownerEmail,
      ...(exposeTempPassword ? { temporaryPassword } : {}),
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Approval failed." },
      { status: 500 },
    )
  }
}
