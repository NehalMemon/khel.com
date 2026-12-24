import { NextResponse } from "next/server"
import { requireAuthenticatedUser } from "@/lib/supabase-admin"

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request, {
    scope: "notifications/read-all",
    requireServiceRole: false,
  })
  if (!auth.ok) return auth.response

  const { error } = await auth.callerClient
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("user_id", auth.user.id)
    .eq("is_read", false)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 })
  }
  return NextResponse.json({ ok: true })
}
