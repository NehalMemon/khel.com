import { NextResponse } from "next/server"
import { requirePlatformAdmin } from "@/lib/supabase-admin"

export async function GET(request: Request) {
  try {
    const auth = await requirePlatformAdmin(request, "manage_roles", {
      scope: "admin/roles",
    })
    if (!auth.ok) return auth.response
    const { adminClient } = auth

    const [{ data: roles, error: rolesErr }, { data: admins, error: adminsErr }] = await Promise.all([
      adminClient
        .from("platform_admin_roles")
        .select("id, name, slug, is_system_preset, permissions")
        .order("is_system_preset", { ascending: false })
        .order("name", { ascending: true }),
      adminClient
        .from("platform_admins")
        .select("id, user_id, role_id, is_active, created_at")
        .order("created_at", { ascending: false }),
    ])

    if (rolesErr) return NextResponse.json({ error: rolesErr.message }, { status: 500 })
    if (adminsErr) return NextResponse.json({ error: adminsErr.message }, { status: 500 })

    const userIds = (admins ?? []).map((a) => a.user_id)
    const profilesMap = new Map<string, { email: string | null; name: string | null }>()
    if (userIds.length > 0) {
      const { data: profiles } = await adminClient
        .from("profiles")
        .select("id, email, name")
        .in("id", userIds)
      for (const p of profiles ?? []) {
        profilesMap.set(p.id, { email: p.email, name: p.name })
      }
    }

    const enrichedAdmins = (admins ?? []).map((a) => ({
      ...a,
      profiles: profilesMap.get(a.user_id) ?? null,
    }))

    return NextResponse.json({ roles: roles ?? [], admins: enrichedAdmins })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unexpected error" },
      { status: 500 },
    )
  }
}
