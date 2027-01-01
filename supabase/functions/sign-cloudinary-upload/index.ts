import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@^2";
import { z } from "npm:zod@^3.23.8";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SAFE_FOLDER_RE = /^[a-zA-Z0-9][a-zA-Z0-9/_-]*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FEED_FOLDER_UUID_RE = /^khel\/feed\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i;
const AVATAR_FOLDER_UUID_RE = /^khel\/avatars\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i;

const folderSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(
    (value) =>
      SAFE_FOLDER_RE.test(value) &&
      !value.includes("..") &&
      !value.includes("//") &&
      !value.endsWith("/"),
    {
      message: "Invalid folder path. Use letters, numbers, hyphens, underscores, and single slashes only.",
    },
  );

const requestSchema = z
  .object({
    folder: folderSchema.optional(),
    venue_id: z.string().regex(UUID_RE, "Invalid venue_id").optional(),
  })
  .optional();

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Only POST is accepted." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const apiKey = Deno.env.get("CLOUDINARY_API_KEY");
    const apiSecret = Deno.env.get("CLOUDINARY_API_SECRET");
    const cloudName = Deno.env.get("CLOUDINARY_CLOUD_NAME");

    if (!supabaseUrl || !supabaseAnonKey) {
      console.error("Missing Supabase environment variables");
      return jsonResponse({ error: "Server auth configuration missing" }, 500);
    }

    if (!apiKey || !apiSecret || !cloudName) {
      console.error("Missing Cloudinary environment variables");
      return jsonResponse({ error: "Cloudinary credentials not configured on server" }, 500);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ error: "Missing Authorization header" }, 401);
    }

    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse({ error: "Invalid Authorization token" }, 401);
    }

    const supabaseAuth = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authErr,
    } = await supabaseAuth.auth.getUser(jwt);

    if (authErr || !user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    let rawBody: unknown = {};
    const text = await req.text();
    if (text && text.trim().length > 0) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        return jsonResponse({ error: "Malformed JSON payload" }, 400);
      }
    }

    const validationResult = requestSchema.safeParse(rawBody);
    if (!validationResult.success) {
      return jsonResponse(
        {
          error: "Invalid request payload",
          details: validationResult.error.flatten(),
        },
        400,
      );
    }

    const folder = validationResult.data?.folder;
    const explicitVenueId = validationResult.data?.venue_id;
    const feedMatch = folder ? FEED_FOLDER_UUID_RE.exec(folder) : null;
    const avatarMatch = folder ? AVATAR_FOLDER_UUID_RE.exec(folder) : null;

    if (avatarMatch && avatarMatch[1].toLowerCase() !== user.id.toLowerCase()) {
      const { data: isAdmin } = await supabaseAuth.rpc("is_admin");
      if (!isAdmin) {
        return jsonResponse({ error: "Forbidden: cannot upload to another user's avatar folder" }, 403);
      }
    }

    const scopedVenueId = explicitVenueId ?? feedMatch?.[1];
    if (scopedVenueId) {
      const [{ data: isMember, error: memberErr }, { data: isAdmin }] = await Promise.all([
        supabaseAuth.rpc("is_venue_member", { p_venue_id: scopedVenueId }),
        supabaseAuth.rpc("is_admin"),
      ]);
      if (memberErr) {
        console.error("Error checking venue membership:", memberErr.message);
        return jsonResponse({ error: "Unable to verify venue access" }, 500);
      }
      if (!isMember && !isAdmin) {
        return jsonResponse({ error: "Forbidden: not a member of this venue" }, 403);
      }
    }

    const timestamp = Math.floor(Date.now() / 1000);
    // Parameters sorted alphabetically per Cloudinary spec: folder, then timestamp.
    const paramsToSign = folder
      ? `folder=${folder}&timestamp=${timestamp}`
      : `timestamp=${timestamp}`;

    const encoder = new TextEncoder();
    const hashBuffer = await crypto.subtle.digest("SHA-1", encoder.encode(`${paramsToSign}${apiSecret}`));
    const signature = Array.from(new Uint8Array(hashBuffer))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");

    return jsonResponse(
      {
        signature,
        timestamp,
        api_key: apiKey,
        cloud_name: cloudName,
        folder: folder || undefined,
      },
      200,
    );
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : "Internal Server Error";
    console.error("Error signing Cloudinary upload:", errorMessage);
    return jsonResponse({ error: "Internal Server Error" }, 500);
  }
});
