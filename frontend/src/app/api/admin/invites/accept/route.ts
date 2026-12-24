import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { z } from "zod"
import {
  createSupabaseAdminClient,
  getMissingConfigResponse,
  loadPendingAdminInvite,
} from "@/lib/supabase-admin"

const acceptSchema = z.object({
  token: z.string().min(16, "Invalid invitation token"),
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  password: z.string().min(8, "Password must be at least 8 characters"),
})

export async function GET(request: Request) {
  const referenceId = crypto.randomUUID()
  try {
    const { searchParams } = new URL(request.url)
    const token = searchParams.get("token")?.trim()
    if (!token) {
      return NextResponse.json({ error: "Missing invitation token" }, { status: 400 })
    }

    const adminClient = createSupabaseAdminClient()
    if (!adminClient) {
      return getMissingConfigResponse(referenceId, "admin/invites/accept", true)
    }

    const result = await loadPendingAdminInvite(adminClient, token)
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }

    return NextResponse.json({
      email: result.invite.email,
      roleName: result.invite.roleName,
      expiresAt: result.invite.expires_at,
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unexpected error" },
      { status: 500 },
    )
  }
}

export async function POST(request: Request) {
  const referenceId = crypto.randomUUID()
  try {
    const adminClient = createSupabaseAdminClient()
    if (!adminClient) {
      return getMissingConfigResponse(referenceId, "admin/invites/accept", true)
    }

    const parsed = acceptSchema.safeParse(await request.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 },
      )
    }

    const { token, fullName, password } = parsed.data
    const result = await loadPendingAdminInvite(adminClient, token)
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }
    const { invite } = result

    const { data: existingProfile } = await adminClient
      .from("profiles")
      .select("id")
      .ilike("email", invite.email)
      .maybeSingle()

    let userId = existingProfile?.id ?? null

    if (!userId) {
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email: invite.email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      })

      if (createErr || !created.user) {
        return NextResponse.json(
          { error: createErr?.message ?? "Unable to create user account" },
          { status: 400 },
        )
      }
      userId = created.user.id
    }

    const { error: profileErr } = await adminClient.from("profiles").upsert(
      {
        id: userId,
        email: invite.email,
        name: fullName,
        role: "admin",
        must_change_password: false,
      },
      { onConflict: "id" },
    )
    if (profileErr) {
      console.error("[admin/invites/accept] Failed to upsert profile", {
        referenceId,
        error: profileErr.message,
      })
      return NextResponse.json(
        { error: profileErr.message, code: "PROFILE_UPDATE_FAILED", referenceId },
        { status: 500 },
      )
    }

    const { error: metaErr } = await adminClient.auth.admin.updateUserById(userId, {
      app_metadata: { role: "admin", platform_role: invite.roleSlug },
    })
    if (metaErr) {
      console.error("[admin/invites/accept] Failed to update auth app_metadata", {
        referenceId,
        error: metaErr.message,
      })
      return NextResponse.json(
        { error: metaErr.message, code: "AUTH_METADATA_FAILED", referenceId },
        { status: 500 },
      )
    }

    const { error: adminErr } = await adminClient.from("platform_admins").upsert(
      {
        user_id: userId,
        role_id: invite.role_id,
        assigned_by: invite.invited_by,
        is_active: true,
      },
      { onConflict: "user_id" },
    )
    if (adminErr) {
      console.error("[admin/invites/accept] Failed to upsert platform_admins", {
        referenceId,
        error: adminErr.message,
      })
      return NextResponse.json(
        { error: adminErr.message, code: "PLATFORM_ADMIN_UPSERT_FAILED", referenceId },
        { status: 500 },
      )
    }

    await adminClient
      .from("platform_admin_invites")
      .update({ status: "accepted", accepted_at: new Date().toISOString() })
      .eq("id", invite.id)

    return NextResponse.json({ ok: true, email: invite.email })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unexpected error", referenceId },
      { status: 500 },
    )
  }
}
