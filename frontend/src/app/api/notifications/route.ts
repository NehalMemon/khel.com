import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"

export async function GET(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) {
    return NextResponse.json({ notifications: [], unreadCount: 0 })
  }

  const authHeader = request.headers.get("authorization") ?? ""
  const supabase = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: authHeader ? { headers: { Authorization: authHeader } } : undefined,
  })

  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) {
    return NextResponse.json({ notifications: [], unreadCount: 0 }, { status: 401 })
  }

  const { data, error } = await supabase
    .from("notifications")
    .select("id, title, body, href, category, is_read, read_at, created_at")
    .eq("user_id", userData.user.id)
    .order("created_at", { ascending: false })
    .limit(20)

  if (error) {
    return NextResponse.json({ notifications: [], unreadCount: 0 })
  }

  const notifications = data ?? []
  const unreadCount = notifications.filter((n) => !n.is_read).length
  return NextResponse.json({ notifications, unreadCount })
}
