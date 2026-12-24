import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js"
import type { Database } from "@/types/database.types"

export type AdminSupabaseClient = SupabaseClient<Database>

interface SupabaseEnvResult {
  url: string
  anonKey: string
  serviceKey: string
}

export function getMissingSupabaseKeys(requireServiceRole = true): string[] {
  const missing: string[] = []
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()) missing.push("NEXT_PUBLIC_SUPABASE_URL")
  if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY")
  if (requireServiceRole && !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    missing.push("SUPABASE_SERVICE_ROLE_KEY")
  }
  return missing
}

export function getSupabaseEnv(): SupabaseEnvResult | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !anonKey || !serviceKey) return null
  return { url, anonKey, serviceKey }
}

export function createSupabaseAdminClient(): AdminSupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !serviceKey) return null
  return createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export function createSupabaseCallerClient(authorizationHeader: string): AdminSupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) return null
  const header = authorizationHeader.trim()
  return createClient<Database>(url, anonKey, {
    global: header ? { headers: { Authorization: header } } : undefined,
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export function getMissingConfigResponse(referenceId: string, scope: string, requireServiceRole = true) {
  const missingKeys = getMissingSupabaseKeys(requireServiceRole)
  console.error(`[${scope}] Missing server config`, { referenceId, missingKeys })
  return NextResponse.json(
    {
      error: `Missing server configuration: ${missingKeys.join(", ")}`,
      code: "MISSING_SUPABASE_ADMIN_CONFIG",
      referenceId,
    },
    { status: 503 },
  )
}

export async function requireAuthenticatedUser(
  request: Request,
  options?: { scope?: string; requireServiceRole?: boolean; referenceId?: string },
): Promise<
  | {
      ok: true
      user: User
      callerClient: AdminSupabaseClient
      adminClient: AdminSupabaseClient | null
      referenceId: string
    }
  | { ok: false; response: NextResponse }
> {
  const referenceId = options?.referenceId ?? crypto.randomUUID()
  const scope = options?.scope ?? "api"
  const requireServiceRole = options?.requireServiceRole ?? true

  const missingKeys = getMissingSupabaseKeys(requireServiceRole)
  if (missingKeys.length > 0) {
    return {
      ok: false,
      response: getMissingConfigResponse(referenceId, scope, requireServiceRole),
    }
  }

  const authHeader = request.headers.get("authorization") ?? ""
  if (!authHeader.startsWith("Bearer ")) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unauthorized", code: "UNAUTHORIZED", referenceId },
        { status: 401 },
      ),
    }
  }

  const callerClient = createSupabaseCallerClient(authHeader)
  if (!callerClient) {
    return {
      ok: false,
      response: getMissingConfigResponse(referenceId, scope, requireServiceRole),
    }
  }

  const { data: userData, error: userErr } = await callerClient.auth.getUser()
  if (userErr || !userData.user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unauthorized", code: "UNAUTHORIZED", referenceId },
        { status: 401 },
      ),
    }
  }

  const adminClient = requireServiceRole ? createSupabaseAdminClient() : null
  if (requireServiceRole && !adminClient) {
    return {
      ok: false,
      response: getMissingConfigResponse(referenceId, scope, requireServiceRole),
    }
  }

  return { ok: true, user: userData.user, callerClient, adminClient, referenceId }
}

export async function requirePlatformAdmin(
  request: Request,
  permission: string,
  options?: { scope?: string },
): Promise<
  | {
      ok: true
      user: User
      callerClient: AdminSupabaseClient
      adminClient: AdminSupabaseClient
      referenceId: string
    }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireAuthenticatedUser(request, {
    scope: options?.scope ?? "admin-api",
    requireServiceRole: true,
  })
  if (!auth.ok) return auth

  const { data: hasPerm, error: permErr } = await auth.callerClient.rpc("has_platform_permission", {
    p_permission: permission,
  })

  if (permErr || !hasPerm) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Forbidden: ${permission} required`,
          code: "FORBIDDEN",
          referenceId: auth.referenceId,
        },
        { status: 403 },
      ),
    }
  }

  return {
    ok: true,
    user: auth.user,
    callerClient: auth.callerClient,
    adminClient: auth.adminClient!,
    referenceId: auth.referenceId,
  }
}

export async function sendAdminEmail(params: {
  to: string
  subject: string
  html: string
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim()
  if (!apiKey) {
    console.warn("[admin-invites] RESEND_API_KEY is unset; skipping email send.")
    return false
  }
  try {
    const { Resend } = await import("resend")
    const resend = new Resend(apiKey)
    const from = process.env.EMAIL_FROM || "Khel.com <onboarding@resend.dev>"
    await resend.emails.send({
      from,
      to: params.to,
      subject: params.subject,
      html: params.html,
    })
    return true
  } catch (err) {
    console.warn("[admin-invites] Failed to send email:", err)
    return false
  }
}

export interface ValidatedAdminInvite {
  id: string
  email: string
  role_id: string
  invited_by: string | null
  status: string
  expires_at: string
  roleName: string
  roleSlug: string
}

export async function loadPendingAdminInvite(
  adminClient: AdminSupabaseClient,
  token: string,
): Promise<
  | { ok: true; invite: ValidatedAdminInvite }
  | { ok: false; status: number; error: string }
> {
  const { data: invite, error } = await adminClient
    .from("platform_admin_invites")
    .select("id, email, role_id, invited_by, status, expires_at, platform_admin_roles(name, slug)")
    .eq("token", token)
    .maybeSingle()

  if (error || !invite) {
    return { ok: false, status: 404, error: "Invitation not found" }
  }
  if (invite.status !== "pending") {
    return {
      ok: false,
      status: 400,
      error: `This invitation has already been ${invite.status}.`,
    }
  }
  if (new Date(invite.expires_at).getTime() <= Date.now()) {
    return { ok: false, status: 400, error: "This invitation has expired." }
  }

  const roleMeta = invite.platform_admin_roles as unknown as { name?: string; slug?: string } | null
  return {
    ok: true,
    invite: {
      id: invite.id,
      email: invite.email,
      role_id: invite.role_id,
      invited_by: invite.invited_by,
      status: invite.status,
      expires_at: invite.expires_at,
      roleName: roleMeta?.name ?? "Platform Admin",
      roleSlug: roleMeta?.slug ?? "admin",
    },
  }
}
