"use client"

import { useQuery } from "@tanstack/react-query"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"

export interface PlatformRoleRow {
  id: string
  name: string
  slug: string
  is_system_preset: boolean
  permissions: string[]
}

export interface PlatformAdminRow {
  id: string
  user_id: string
  role_id: string
  is_active: boolean
  created_at: string
  profiles: { email: string; name: string | null } | null
}

export interface PlatformInviteRow {
  id: string
  email: string
  role_id: string
  status: string
  expires_at: string
  created_at: string
  platform_admin_roles: { name: string } | null
}

export async function getAdminAccessToken(): Promise<string | undefined> {
  const { data } = await getSupabaseBrowserClient().auth.getSession()
  return data.session?.access_token
}

export function usePlatformRolesList() {
  return useQuery({
    queryKey: ["admin", "platform-roles"],
    queryFn: async () => {
      const supabase = getSupabaseBrowserClient()
      const { data, error } = await supabase
        .from("platform_admin_roles")
        .select("id, name, slug, is_system_preset, permissions")
        .order("is_system_preset", { ascending: false })
        .order("name", { ascending: true })
      if (error) throw error
      return (data ?? []) as PlatformRoleRow[]
    },
  })
}

export function usePlatformAdminsList() {
  return useQuery({
    queryKey: ["admin", "platform-admins"],
    queryFn: async () => {
      const token = await getAdminAccessToken()
      const res = await fetch("/api/admin/roles", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) throw new Error("Failed to load platform admins")
      const payload = (await res.json()) as { admins: PlatformAdminRow[] }
      return payload.admins ?? []
    },
  })
}

export function usePendingPlatformInvites() {
  return useQuery({
    queryKey: ["admin", "platform-invites"],
    queryFn: async () => {
      const supabase = getSupabaseBrowserClient()
      const { data, error } = await supabase
        .from("platform_admin_invites")
        .select("id, email, role_id, status, expires_at, created_at, platform_admin_roles(name)")
        .eq("status", "pending")
        .order("created_at", { ascending: false })
      if (error) throw error
      return (data ?? []) as unknown as PlatformInviteRow[]
    },
  })
}
