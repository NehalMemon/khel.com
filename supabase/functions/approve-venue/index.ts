import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@^2";
import { z } from "npm:zod@^3.23.8";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const approveSchema = z.object({
  application_id: z
    .string({
      required_error: "application_id is required",
      invalid_type_error: "application_id is required",
    })
    .uuid("application_id must be a valid UUID"),
  admin_notes: z.string().trim().max(1000).optional(),
});

interface VenueApplicationRecord {
  id: string;
  applicant_name: string;
  email: string;
  phone: string;
  cnic: string | null;
  business_whatsapp?: string | null;
  venue_name: string;
  primary_category: string | null;
  description: string | null;
  venue_address: string;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  verification_images: string[] | null;
  status: string;
}

const MAX_SLUG_ATTEMPTS = 5;

function parseValidCoords(
  lat: number | null,
  lng: number | null,
): { lat: number; lng: number } | null {
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return { lat, lng };
}

function buildSlugBase(venueName: string): string {
  const slug = venueName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");
  return slug || "venue";
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function formatVenueAddress(streetAddress: string, city: string | null): string {
  const trimmedAddress = streetAddress.trim();
  const trimmedCity = city?.trim() ?? "";
  if (!trimmedCity) {
    return trimmedAddress;
  }
  if (trimmedAddress.toLowerCase().includes(trimmedCity.toLowerCase())) {
    return trimmedAddress;
  }
  return `${trimmedAddress}, ${trimmedCity}`;
}

function buildVenueAmenities(app: VenueApplicationRecord): Record<string, unknown> {
  const amenities: Record<string, unknown> = {};

  const images = Array.isArray(app.verification_images)
    ? app.verification_images.filter((url): url is string => typeof url === "string" && url.length > 0)
    : [];

  if (images.length > 0) {
    amenities.images = images;
  }

  if (app.primary_category && app.primary_category.trim().length > 0) {
    amenities.primary_category = app.primary_category.trim();
  }

  if (app.city && app.city.trim().length > 0) {
    amenities.city = app.city.trim();
  }

  return amenities;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Only POST is accepted." }, 405);
  }

  try {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    const parseResult = approveSchema.safeParse(rawBody);
    if (!parseResult.success) {
      return jsonResponse(
        { error: parseResult.error.issues[0]?.message || "application_id is required" },
        400,
      );
    }

    const { application_id, admin_notes } = parseResult.data;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ error: "Missing Authorization header" }, 401);
    }

    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse({ error: "Invalid Authorization token" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      console.error("Missing Supabase environment variables");
      return jsonResponse({ error: "Server configuration error" }, 500);
    }

    const supabaseAuth = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: callerAuthErr,
    } = await supabaseAuth.auth.getUser(jwt);

    if (callerAuthErr || !user) {
      return jsonResponse({ error: "Unauthorized caller" }, 401);
    }

    const { data: canReviewApplications, error: permErr } = await supabaseAuth.rpc(
      "has_platform_permission",
      { p_permission: "review_applications" },
    );

    if (permErr) {
      console.error("[approve-venue] has_platform_permission RPC failed:", permErr.message);
      return jsonResponse({ error: "Failed to verify permissions" }, 500);
    }

    if (canReviewApplications !== true) {
      return jsonResponse({ error: "Forbidden: review_applications permission required" }, 403);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: appData, error: fetchErr } = await supabaseAdmin
      .from("venue_applications")
      .select(
        "id, applicant_name, email, phone, cnic, business_whatsapp, venue_name, primary_category, description, venue_address, city, latitude, longitude, verification_images, status",
      )
      .eq("id", application_id)
      .single();

    if (fetchErr || !appData) {
      return jsonResponse({ error: "Application not found." }, 404);
    }

    const app = appData as VenueApplicationRecord;
    if (app.status !== "pending") {
      return jsonResponse({ error: "Application is not pending." }, 409);
    }

    const coords = parseValidCoords(app.latitude, app.longitude);
    if (!coords) {
      return jsonResponse(
        {
          error:
            "Application is missing valid latitude/longitude coordinates. Add valid coordinates before approving.",
        },
        422,
      );
    }

    const rawSiteUrl = Deno.env.get("SITE_URL")?.trim() || "http://localhost:3000";
    const siteUrl = rawSiteUrl.replace(/\/+$/, "");

    const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.inviteUserByEmail(
      app.email,
      {
        data: {
          role: "venue_owner",
          name: app.applicant_name,
          phone: app.phone,
        },
        redirectTo: `${siteUrl}/auth/set-password`,
      },
    );

    if (authErr || !authData?.user) {
      return jsonResponse({ error: authErr?.message || "Failed to invite venue owner." }, 400);
    }

    const newUserId = authData.user.id;

    const { error: roleUpdateErr } = await supabaseAdmin
      .from("profiles")
      .update({ role: "venue_owner" })
      .eq("id", newUserId);

    if (roleUpdateErr) {
      return jsonResponse({ error: roleUpdateErr.message }, 400);
    }

    const slugBase = buildSlugBase(app.venue_name);
    let uniqueSlug: string | null = null;
    for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt += 1) {
      const candidate = `${slugBase}-${crypto.randomUUID().replace(/-/g, "").slice(0, 6)}`;
      const { data: existingSlug, error: slugCheckErr } = await supabaseAdmin
        .from("venues")
        .select("id")
        .eq("slug", candidate)
        .maybeSingle();

      if (slugCheckErr) {
        console.error("[approve-venue] Slug uniqueness check failed:", slugCheckErr.message);
        return jsonResponse({ error: "Failed to allocate venue slug." }, 500);
      }

      if (!existingSlug) {
        uniqueSlug = candidate;
        break;
      }
    }

    if (!uniqueSlug) {
      return jsonResponse({ error: "Failed to generate a unique venue slug." }, 500);
    }

    const fullAddress = formatVenueAddress(app.venue_address, app.city);
    const venueAmenities = buildVenueAmenities(app);

    const { data: createdVenue, error: venueErr } = await supabaseAdmin
      .from("venues")
      .insert({
        owner_id: newUserId,
        name: app.venue_name,
        slug: uniqueSlug,
        description: app.description?.trim() || null,
        address: fullAddress,
        status: "draft",
        amenities: venueAmenities,
        coordinates: `POINT(${coords.lng} ${coords.lat})`,
        latitude: coords.lat,
        longitude: coords.lng,
        business_email: app.email,
        business_phone: app.phone,
        business_whatsapp: app.business_whatsapp ?? null,
      })
      .select("id")
      .single();

    if (venueErr) {
      return jsonResponse({ error: venueErr.message }, 400);
    }

    const applicationUpdate: { status: string; updated_at: string; admin_notes?: string } = {
      status: "approved",
      updated_at: new Date().toISOString(),
    };
    if (admin_notes) {
      applicationUpdate.admin_notes = admin_notes;
    }

    const { error: updateErr } = await supabaseAdmin
      .from("venue_applications")
      .update(applicationUpdate)
      .eq("id", application_id);

    if (updateErr) {
      return jsonResponse({ error: updateErr.message }, 400);
    }

    return jsonResponse(
      {
        success: true,
        venue_id: createdVenue?.id ?? null,
        message: "Venue approved and owner invited.",
      },
      200,
    );
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "An unexpected error occurred";
    console.error("[approve-venue] Unexpected error:", errorMessage);
    return jsonResponse({ error: errorMessage }, 500);
  }
});
