import { NextResponse } from "next/server"
import { requireAuthenticatedUser } from "@/lib/supabase-admin"

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request, {
    scope: "notifications",
    requireServiceRole: false,
  })
  if (!auth.ok) {
    return NextResponse.json(
      { notifications: [], unreadCount: 0 },
      { status: auth.response.status === 401 ? 401 : 200 },
    )
  }

  const { data, error } = await auth.callerClient
    .from("notifications")
    .select("id, title, body, href, category, is_read, read_at, created_at")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(20)

  if (error) {
    return NextResponse.json({ notifications: [], unreadCount: 0 })
  }

  const notifications = data ?? []
  const unreadCount = notifications.filter((n) => !n.is_read).length
  return NextResponse.json({ notifications, unreadCount })
}
