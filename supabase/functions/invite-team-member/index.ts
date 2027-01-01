import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@^2";
import { z } from "npm:zod@^3.23.8";

const LIST_USERS_PER_PAGE = 1000;
const MAX_LIST_USERS_PAGES = 100;

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const inviteSchema = z.object({
  email: z.string({
    required_error: "Missing required fields: 'email' and 'venue_id' are required.",
    invalid_type_error: "Missing required fields: 'email' and 'venue_id' are required.",
  }).email("Invalid email address"),
  venue_id: z.string({
    required_error: "Missing required fields: 'email' and 'venue_id' are required.",
    invalid_type_error: "Missing required fields: 'email' and 'venue_id' are required.",
  }).uuid("Invalid venue_id: must be a valid UUID."),
  permissions: z.array(z.string()).default([]),
});

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Only POST is accepted." }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ error: "Unauthorized caller: Missing Authorization header" }, 401);
    }

    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse({ error: "Unauthorized caller: Invalid token" }, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonResponse(
        { error: "Missing required fields: 'email' and 'venue_id' are required." },
        400,
      );
    }

    const parseResult = inviteSchema.safeParse(rawBody);
    if (!parseResult.success) {
      return jsonResponse(
        {
          error:
            parseResult.error.issues[0]?.message ||
            "Missing required fields: 'email' and 'venue_id' are required.",
        },
        400,
      );
    }

    const { email, venue_id, permissions } = parseResult.data;

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      console.error("[invite-team-member] Missing Supabase environment variables");
      return jsonResponse({ error: "Server configuration error" }, 500);
    }

    const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser(jwt);
    if (authError || !user) {
      return jsonResponse({ error: "Unauthorized caller" }, 401);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: venue, error: venueError } = await supabaseAdmin
      .from("venues")
      .select("id, owner_id")
      .eq("id", venue_id)
      .maybeSingle();

    if (venueError) {
      console.error("[invite-team-member] Failed to fetch venue:", venueError.message);
      return jsonResponse({ error: "Failed to verify venue." }, 500);
    }

    if (!venue) {
      return jsonResponse({ error: "Venue not found." }, 404);
    }

    if (venue.owner_id !== user.id) {
      const { data: canManageTeam, error: permError } = await supabaseClient.rpc(
        "has_venue_permission",
        { p_venue_id: venue_id, p_permission: "manage_team" },
      );

      if (permError) {
        console.error("[invite-team-member] has_venue_permission RPC failed:", permError.message);
        return jsonResponse({ error: "Failed to verify team management permissions." }, 500);
      }

      if (canManageTeam !== true) {
        return jsonResponse(
          { error: "Forbidden: You do not have permission to manage this venue's team." },
          403,
        );
      }
    }

    let newUserId: string;
    const { data: authData, error: inviteError } = await supabaseAdmin.auth.admin.inviteUserByEmail(
      email,
      {
        data: {
          role: "venue_staff",
          name: email.split("@")[0],
        },
      },
    );

    if (inviteError) {
      const normalizedEmail = email.trim().toLowerCase();
      let existingUserId: string | null = null;
      let exhaustedPages = false;

      for (let page = 1; page <= MAX_LIST_USERS_PAGES; page += 1) {
        const { data: existingUsers, error: listError } =
          await supabaseAdmin.auth.admin.listUsers({
            page,
            perPage: LIST_USERS_PER_PAGE,
          });
        if (listError) {
          console.error("[invite-team-member] listUsers failed:", listError.message);
          return jsonResponse({ error: "Failed to look up existing user." }, 500);
        }

        const users = existingUsers?.users ?? [];
        const existing = users.find((u) => u.email?.toLowerCase() === normalizedEmail);
        if (existing) {
          existingUserId = existing.id;
          break;
        }

        if (users.length < LIST_USERS_PER_PAGE) {
          break;
        }

        if (page === MAX_LIST_USERS_PAGES) {
          exhaustedPages = true;
        }
      }

      if (exhaustedPages && !existingUserId) {
        console.warn(
          "[invite-team-member] Reached MAX_LIST_USERS_PAGES while searching for existing user",
        );
      }

      if (!existingUserId) {
        return jsonResponse({ error: inviteError.message }, 400);
      }
      newUserId = existingUserId;
    } else if (authData?.user) {
      newUserId = authData.user.id;
    } else {
      return jsonResponse({ error: "Failed to invite user." }, 500);
    }

    const { data: inviteeProfile } = await supabaseAdmin
      .from("profiles")
      .select("role")
      .eq("id", newUserId)
      .maybeSingle();

    if (inviteeProfile?.role === "customer") {
      const { error: staffRoleErr } = await supabaseAdmin
        .from("profiles")
        .update({ role: "venue_staff" })
        .eq("id", newUserId);

      if (staffRoleErr) {
        console.error("[invite-team-member] Failed to update invitee role:", staffRoleErr.message);
        return jsonResponse({ error: staffRoleErr.message }, 500);
      }
    }

    const { error: teamError } = await supabaseAdmin.from("venue_team").upsert(
      {
        venue_id,
        user_id: newUserId,
        permissions,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "venue_id,user_id" },
    );

    if (teamError) {
      console.error("[invite-team-member] Failed to upsert venue_team:", teamError.message);
      return jsonResponse({ error: teamError.message }, 500);
    }

    return jsonResponse({ success: true, message: "Team member invited successfully." }, 200);
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "An unexpected error occurred";
    console.error("[invite-team-member] Unexpected error:", errorMessage);
    return jsonResponse({ error: errorMessage }, 500);
  }
});
