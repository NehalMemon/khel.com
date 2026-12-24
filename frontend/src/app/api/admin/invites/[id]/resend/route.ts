import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { requirePlatformAdmin, sendAdminEmail } from "@/lib/supabase-admin"

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requirePlatformAdmin(request, "manage_roles", {
    scope: "admin/invites/resend",
  })
  if (!auth.ok) return auth.response
  const { adminClient } = auth

  try {
    const { id } = await context.params
    const token = crypto.randomBytes(32).toString("hex")
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

    const { data: invite, error: updateErr } = await adminClient
      .from("platform_admin_invites")
      .update({ token, expires_at: expiresAt, status: "pending" })
      .eq("id", id)
      .select("id, email, platform_admin_roles(name)")
      .single()

    if (updateErr || !invite) {
      return NextResponse.json({ error: updateErr?.message ?? "Invite not found" }, { status: 404 })
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
    const inviteUrl = `${appUrl}/admin/invite?token=${token}`
    const roleName =
      (invite.platform_admin_roles as unknown as { name?: string } | null)?.name ?? "Platform Admin"

    await sendAdminEmail({
      to: invite.email,
      subject: `Reminder: Your Khel.com Platform Admin invitation (${roleName})`,
      html: `<p>You have been invited to Khel.com as <strong>${roleName}</strong>. <a href="${inviteUrl}">Accept Invitation</a></p>`,
    })

    const exposeInviteUrl =
      process.env.NODE_ENV !== "production" && !process.env.RESEND_API_KEY?.trim()

    return NextResponse.json({
      ok: true,
      email: invite.email,
      ...(exposeInviteUrl ? { inviteUrl } : {}),
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unexpected error" },
      { status: 500 },
    )
  }
}
