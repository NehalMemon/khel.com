import { NextResponse } from "next/server"
import { requireAuthenticatedUser } from "@/lib/supabase-admin"

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request, {
    scope: "auth/setup-password",
    requireServiceRole: true,
  })
  if (!auth.ok) return auth.response
  if (!auth.adminClient) {
    return NextResponse.json({ error: "Supabase not configured." }, { status: 503 })
  }

  const { error } = await auth.adminClient
    .from("profiles")
    .update({ must_change_password: false })
    .eq("id", auth.user.id)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
