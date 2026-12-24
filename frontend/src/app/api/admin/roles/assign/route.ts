import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { z } from "zod"
import { requirePlatformAdmin, sendAdminEmail } from "@/lib/supabase-admin"

const assignSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  roleId: z.string().uuid("Valid roleId is required"),
  confirmInvite: z.boolean().optional(),
})

export async function POST(request: Request) {
  const auth = await requirePlatformAdmin(request, "manage_roles", {
    scope: "admin/roles/assign",
  })
  if (!auth.ok) return auth.response
  const { user, adminClient, referenceId } = auth

  try {
    const parsed = assignSchema.safeParse(await request.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid payload",
          code: "INVALID_PAYLOAD",
          referenceId,
        },
        { status: 400 },
      )
    }

    const email = parsed.data.email.toLowerCase()
    const roleId = parsed.data.roleId
    const confirmInvite = Boolean(parsed.data.confirmInvite)

    const { data: roleRow, error: roleErr } = await adminClient
      .from("platform_admin_roles")
      .select("id, name, slug")
      .eq("id", roleId)
      .maybeSingle()

    if (roleErr || !roleRow) {
      return NextResponse.json(
        { error: "Role not found", code: "ROLE_NOT_FOUND", referenceId },
        { status: 404 },
      )
    }

    const { data: existingProfile } = await adminClient
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .maybeSingle()

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"

    if (existingProfile?.id) {
      const { error: assignErr } = await adminClient.from("platform_admins").upsert(
        {
          user_id: existingProfile.id,
          role_id: roleId,
          assigned_by: user.id,
          is_active: true,
        },
        { onConflict: "user_id" },
      )
      if (assignErr) {
        console.error("[admin/roles/assign] Failed to upsert platform_admins", {
          referenceId,
          error: assignErr.message,
        })
        return NextResponse.json(
          { error: assignErr.message, code: "ASSIGN_FAILED", referenceId },
          { status: 500 },
        )
      }

      const { error: profileRoleErr } = await adminClient
        .from("profiles")
        .update({ role: "admin" })
        .eq("id", existingProfile.id)
      if (profileRoleErr) {
        console.error("[admin/roles/assign] Failed to update profiles.role", {
          referenceId,
          error: profileRoleErr.message,
        })
        return NextResponse.json(
          { error: profileRoleErr.message, code: "PROFILE_UPDATE_FAILED", referenceId },
          { status: 500 },
        )
      }

      const { error: metaErr } = await adminClient.auth.admin.updateUserById(existingProfile.id, {
        app_metadata: { role: "admin", platform_role: roleRow.slug },
      })
      if (metaErr) {
        console.error("[admin/roles/assign] Failed to update auth app_metadata", {
          referenceId,
          error: metaErr.message,
        })
        return NextResponse.json(
          { error: metaErr.message, code: "AUTH_METADATA_FAILED", referenceId },
          { status: 500 },
        )
      }

      await sendAdminEmail({
        to: email,
        subject: `You've been assigned ${roleRow.name} on Khel.com`,
        html: `
          <div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0A0A0A">
            <h2>Platform Admin Role Assigned</h2>
            <p>You have been assigned the <strong>${roleRow.name}</strong> role on Khel.com.</p>
            <p><a href="${appUrl}/admin">Open Platform Admin</a></p>
          </div>
        `,
      })

      return NextResponse.json({
        ok: true,
        mode: "assigned",
        email,
        roleName: roleRow.name,
      })
    }

    if (!confirmInvite) {
      return NextResponse.json({
        ok: false,
        code: "USER_NOT_FOUND_INVITE_REQUIRED",
        requiresInviteConfirmation: true,
        email,
        roleName: roleRow.name,
      })
    }

    const token = crypto.randomBytes(32).toString("hex")
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

    await adminClient
      .from("platform_admin_invites")
      .update({ status: "revoked" })
      .ilike("email", email)
      .eq("status", "pending")

    const { error: inviteErr } = await adminClient.from("platform_admin_invites").insert({
      email,
      role_id: roleId,
      invited_by: user.id,
      token,
      status: "pending",
      expires_at: expiresAt,
    })

    if (inviteErr) {
      console.error("[admin/roles/assign] Failed to insert platform_admin_invites", {
        referenceId,
        error: inviteErr.message,
      })
      return NextResponse.json(
        { error: inviteErr.message, code: "INVITE_FAILED", referenceId },
        { status: 500 },
      )
    }

    const inviteUrl = `${appUrl}/admin/invite?token=${token}`
    await sendAdminEmail({
      to: email,
      subject: `You're invited to Khel.com Platform Admin (${roleRow.name})`,
      html: `
        <div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0A0A0A">
          <h2>Khel.com Platform Admin Invitation</h2>
          <p>You have been invited to join Khel.com as <strong>${roleRow.name}</strong>.</p>
          <p><a href="${inviteUrl}" style="display:inline-block;padding:10px 18px;background:#111111;color:#fff;text-decoration:none;border-radius:8px;">Accept Invitation</a></p>
          <p style="font-size:12px;color:#6B7280">This invitation expires in 7 days.</p>
        </div>
      `,
    })

    const exposeInviteUrl =
      process.env.NODE_ENV !== "production" && !process.env.RESEND_API_KEY?.trim()

    return NextResponse.json({
      ok: true,
      mode: "invited",
      email,
      roleName: roleRow.name,
      ...(exposeInviteUrl ? { inviteUrl } : {}),
    })
  } catch (err) {
    console.error("[admin/roles/assign] Unexpected error", {
      referenceId,
      error: err instanceof Error ? err.message : String(err),
    })
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Unexpected error",
        code: "UNEXPECTED_ERROR",
        referenceId,
      },
      { status: 500 },
    )
  }
}
