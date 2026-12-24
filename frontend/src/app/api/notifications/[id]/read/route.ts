import { NextResponse } from "next/server"
import { requireAuthenticatedUser } from "@/lib/supabase-admin"

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const auth = await requireAuthenticatedUser(request, {
    scope: "notifications/read",
    requireServiceRole: false,
  })
  if (!auth.ok) return auth.response

  const { error } = await auth.callerClient
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", auth.user.id)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 })
  }
  return NextResponse.json({ ok: true })
}
