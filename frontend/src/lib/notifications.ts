import { createClient } from "@supabase/supabase-js"

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

export async function emitNotification(params: {
  userId: string
  title: string
  body: string
  href?: string
  category?: "application" | "approval" | "booking" | "system"
}): Promise<void> {
  try {
    const admin = getAdminClient()
    if (!admin) return
    await admin.from("notifications").insert({
      user_id: params.userId,
      title: params.title,
      body: params.body,
      href: params.href ?? null,
      category: params.category ?? "system",
    })
  } catch {
    // Non-blocking notification
  }
}

export async function notifyPlatformAdmins(params: {
  title: string
  body: string
  href?: string
  category?: "application" | "approval" | "booking" | "system"
}): Promise<void> {
  try {
    const admin = getAdminClient()
    if (!admin) return
    const [{ data: adminProfiles }, { data: platformAdmins }] = await Promise.all([
      admin.from("profiles").select("id").eq("role", "admin"),
      admin.from("platform_admins").select("user_id").eq("is_active", true),
    ])
    const ids = new Set<string>()
    for (const p of adminProfiles ?? []) ids.add(p.id)
    for (const pa of platformAdmins ?? []) ids.add(pa.user_id)
    if (ids.size === 0) return

    await admin.from("notifications").insert(
      Array.from(ids).map((userId) => ({
        user_id: userId,
        title: params.title,
        body: params.body,
        href: params.href ?? null,
        category: params.category ?? "application",
      })),
    )
  } catch {
    // Non-blocking notification
  }
}
