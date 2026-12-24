import { NextResponse } from "next/server"
import { requirePlatformAdmin } from "@/lib/supabase-admin"

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requirePlatformAdmin(request, "manage_roles", {
    scope: "admin/invites/revoke",
  })
  if (!auth.ok) return auth.response
  const { adminClient } = auth

  try {
    const { id } = await context.params
    const { error: revokeErr } = await adminClient
      .from("platform_admin_invites")
      .update({ status: "revoked" })
      .eq("id", id)

    if (revokeErr) {
      return NextResponse.json({ error: revokeErr.message }, { status: 500 })
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unexpected error" },
      { status: 500 },
    )
  }
}
