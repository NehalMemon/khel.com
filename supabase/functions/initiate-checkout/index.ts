import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@^2";
import { z } from "npm:zod@^3.23.8";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const timestampSchema = z
  .string()
  .min(1, "Timestamp is required")
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Must be a valid ISO-8601 timestamp",
  });

const holdByIdSchema = z.object({
  hold_id: z.string().uuid("hold_id must be a valid UUID"),
  user_id: z.string().uuid("user_id must be a valid UUID").optional(),
});

const holdByWindowSchema = z.object({
  resource_id: z.string().uuid("resource_id must be a valid UUID"),
  start_time: timestampSchema,
  end_time: timestampSchema,
  user_id: z.string().uuid("user_id must be a valid UUID").optional(),
});

const requestSchema = z.union([holdByIdSchema, holdByWindowSchema]);

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

interface VenueSummary {
  id: string;
  name: string;
  status: string;
}

interface ResourceWithVenue {
  id: string;
  venue_id: string;
  parent_id: string | null;
  name: string;
  category: string | null;
  hourly_rate: number | string;
  is_active: boolean | null;
  metadata: Record<string, unknown> | null;
  venue: VenueSummary;
}

interface HoldLogWithResource {
  id: string;
  user_id: string;
  resource_id: string;
  start_time: string;
  end_time: string;
  created_at: string;
  resource: ResourceWithVenue;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function generateBookingRef(): string {
  const token = crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
  return `KHEL-${token}`;
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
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
      throw new HttpError(400, "Invalid JSON body");
    }

    const parseResult = requestSchema.safeParse(rawBody);
    if (!parseResult.success) {
      const issue = parseResult.error.issues[0];
      throw new HttpError(
        400,
        issue?.message || "Provide either hold_id or (resource_id, start_time, end_time)",
      );
    }

    const input = parseResult.data;

    // 1. Authenticate the caller from the Bearer JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      throw new HttpError(401, "Missing Authorization header");
    }

    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      throw new HttpError(401, "Invalid Authorization token");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      console.error("Missing Supabase environment variables");
      throw new HttpError(500, "Server configuration error");
    }

    const supabaseAuth = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: userErr,
    } = await supabaseAuth.auth.getUser(jwt);

    if (userErr || !user) {
      throw new HttpError(401, "Unauthorized request");
    }

    if (input.user_id && input.user_id !== user.id) {
      throw new HttpError(403, "Authenticated user does not match requested user_id");
    }

    // 2. Initialize Service Role Client for secure DB checks & booking creation
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 3. Load dynamic platform configuration (hold expiry & commission rate)
    const { data: config, error: configErr } = await supabaseAdmin
      .from("app_config")
      .select("commission_rate, hold_expiry_minutes")
      .eq("id", 1)
      .maybeSingle();

    if (configErr) {
      console.error("Failed to fetch app_config:", configErr.message);
      throw new HttpError(500, "Failed to load platform configuration");
    }

    const holdExpiryMinutes =
      typeof config?.hold_expiry_minutes === "number" && config.hold_expiry_minutes > 0
        ? config.hold_expiry_minutes
        : 5;
    const commissionRate = Number(config?.commission_rate) || 0;

    // 4. Query hold_logs joined with resources & parent venue
    const holdSelect = `
      id,
      user_id,
      resource_id,
      start_time,
      end_time,
      created_at,
      resource:resources!inner (
        id,
        venue_id,
        parent_id,
        name,
        category,
        hourly_rate,
        is_active,
        metadata,
        venue:venues!inner (
          id,
          name,
          status
        )
      )
    `;

    let holdQuery = supabaseAdmin.from("hold_logs").select(holdSelect);

    if ("hold_id" in input) {
      holdQuery = holdQuery.eq("id", input.hold_id);
    } else {
      const startMs = Date.parse(input.start_time);
      const endMs = Date.parse(input.end_time);
      if (endMs <= startMs) {
        throw new HttpError(400, "Invalid time window: start_time must be before end_time");
      }

      holdQuery = holdQuery
        .eq("user_id", user.id)
        .eq("resource_id", input.resource_id)
        .eq("start_time", new Date(startMs).toISOString())
        .eq("end_time", new Date(endMs).toISOString())
        .order("created_at", { ascending: false })
        .limit(1);
    }

    const { data: rawHold, error: holdErr } = await holdQuery.maybeSingle();

    if (holdErr) {
      console.error("Failed to query hold_logs:", holdErr.message);
      throw new HttpError(500, "Failed to validate active hold");
    }

    if (!rawHold) {
      throw new HttpError(400, "Active hold not found. Please select a time slot first.");
    }

    const hold = rawHold as unknown as HoldLogWithResource;

    if (hold.user_id !== user.id) {
      throw new HttpError(403, "This hold belongs to another customer");
    }

    // 5. Verify hold has not expired against app_config.hold_expiry_minutes
    const holdCreatedMs = Date.parse(hold.created_at);
    const expiryMs = holdExpiryMinutes * 60 * 1000;
    if (Number.isNaN(holdCreatedMs) || Date.now() - holdCreatedMs > expiryMs) {
      throw new HttpError(409, "Your slot hold has expired. Please reselect the time slot.");
    }

    const resource = hold.resource;
    if (!resource || !resource.venue) {
      throw new HttpError(400, "Held resource or venue could not be found");
    }

    if (resource.is_active === false) {
      throw new HttpError(409, "This resource is currently inactive");
    }

    if (resource.venue.status !== "published") {
      throw new HttpError(409, "This venue is not currently accepting bookings");
    }

    // 6. Validate hold time window & compute price from resource.hourly_rate
    const holdStartMs = Date.parse(hold.start_time);
    const holdEndMs = Date.parse(hold.end_time);
    if (Number.isNaN(holdStartMs) || Number.isNaN(holdEndMs) || holdEndMs <= holdStartMs) {
      throw new HttpError(400, "Hold has an invalid time window");
    }

    // Ensure no paid booking already occupies this resource or its hierarchy for this window
    const { data: childResources, error: childErr } = await supabaseAdmin
      .from("resources")
      .select("id")
      .eq("parent_id", hold.resource_id);

    if (childErr) {
      console.error("Failed to load child resources:", childErr.message);
      throw new HttpError(500, "Failed to verify resource availability");
    }

    const relatedIds = new Set<string>([hold.resource_id]);
    if (resource.parent_id) {
      relatedIds.add(resource.parent_id);
    }
    for (const child of childResources ?? []) {
      if (typeof child.id === "string") {
        relatedIds.add(child.id);
      }
    }

    const { data: paidConflicts, error: conflictErr } = await supabaseAdmin
      .from("bookings")
      .select("id")
      .in("resource_id", Array.from(relatedIds))
      .eq("status", "confirmed")
      .eq("payment_status", "paid")
      .lt("start_time", hold.end_time)
      .gt("end_time", hold.start_time)
      .limit(1);

    if (conflictErr) {
      console.error("Failed to check booking conflicts:", conflictErr.message);
      throw new HttpError(500, "Failed to verify booking availability");
    }

    if (paidConflicts && paidConflicts.length > 0) {
      throw new HttpError(409, "This time window has already been booked.");
    }

    const durationHours = (holdEndMs - holdStartMs) / (1000 * 60 * 60);
    const hourlyRate = Number(resource.hourly_rate);

    if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) {
      throw new HttpError(400, "Resource pricing is not configured");
    }

    const totalAmount = roundCurrency(hourlyRate * durationHours);
    if (totalAmount <= 0) {
      throw new HttpError(400, "Calculated booking amount must be greater than zero");
    }

    const commissionAmount = roundCurrency((totalAmount * commissionRate) / 100);
    const venuePayout = roundCurrency(totalAmount - commissionAmount);

    // 7. Reuse existing pending booking for this hold window or insert a new one
    let bookingId: string;
    let bookingRef: string;

    const { data: existingBooking, error: existingErr } = await supabaseAdmin
      .from("bookings")
      .select("id, booking_ref")
      .eq("customer_id", user.id)
      .eq("resource_id", hold.resource_id)
      .eq("start_time", hold.start_time)
      .eq("end_time", hold.end_time)
      .eq("payment_status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingErr) {
      console.error("Failed to check existing pending booking:", existingErr.message);
      throw new HttpError(500, "Failed to prepare pending booking");
    }

    if (existingBooking) {
      bookingId = existingBooking.id;
      bookingRef = existingBooking.booking_ref;

      const { error: refreshErr } = await supabaseAdmin
        .from("bookings")
        .update({
          total_charged: totalAmount,
          commission_amount_snapshot: commissionAmount,
          venue_payout_amount: venuePayout,
        })
        .eq("id", bookingId);

      if (refreshErr) {
        console.error("Failed to refresh pending booking totals:", refreshErr.message);
        throw new HttpError(500, "Failed to update pending booking");
      }
    } else {
      bookingRef = generateBookingRef();

      const { data: newBooking, error: bookingErr } = await supabaseAdmin
        .from("bookings")
        .insert({
          booking_ref: bookingRef,
          customer_id: user.id,
          venue_id: resource.venue_id,
          resource_id: hold.resource_id,
          start_time: hold.start_time,
          end_time: hold.end_time,
          status: "confirmed",
          payment_status: "pending",
          total_charged: totalAmount,
          commission_amount_snapshot: commissionAmount,
          venue_payout_amount: venuePayout,
        })
        .select("id, booking_ref")
        .single();

      if (bookingErr || !newBooking) {
        throw new HttpError(500, bookingErr?.message || "Failed to create pending booking");
      }

      bookingId = newBooking.id;
      bookingRef = newBooking.booking_ref;
    }

    // 8. Initialize Safepay Payment Session (Tracker + TBT)
    const safepayPublicKey = Deno.env.get("SAFEPAY_PUBLIC_KEY") ?? "";
    const safepaySecretKey = Deno.env.get("SAFEPAY_SECRET_KEY") ?? "";
    const safepayEnv = Deno.env.get("SAFEPAY_ENV") ?? "sandbox";
    const baseUrl =
      safepayEnv === "production"
        ? "https://api.getsafepay.com"
        : "https://sandbox.api.getsafepay.com";

    let tracker = "";
    let tbt = "";

    // Step 8A: Create Tracker Session with booking_id attached to metadata
    if (safepayPublicKey) {
      try {
        const initRes = await fetch(`${baseUrl}/order/v1/init`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            client: safepayPublicKey,
            amount: totalAmount,
            currency: "PKR",
            environment: safepayEnv,
            metadata: {
              booking_id: bookingId,
              hold_id: hold.id,
            },
          }),
        });

        if (initRes.ok) {
          const initData = await initRes.json();
          tracker = typeof initData?.data?.token === "string" ? initData.data.token : "";
        } else {
          console.error("Safepay init error:", await initRes.text());
        }
      } catch (err: unknown) {
        console.error("Safepay init network error:", err);
      }
    }

    // Step 8B: Create Time-Based Token (Passport TBT) using Merchant Secret
    if (safepaySecretKey) {
      try {
        const tbtRes = await fetch(`${baseUrl}/client/passport/v1/token`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-SFPY-MERCHANT-SECRET": safepaySecretKey,
          },
          body: JSON.stringify({
            client: safepayPublicKey,
          }),
        });

        if (tbtRes.ok) {
          const tbtData = await tbtRes.json();
          tbt = typeof tbtData?.data === "string" ? tbtData.data : "";
        } else {
          console.error("Safepay passport error:", await tbtRes.text());
        }
      } catch (err: unknown) {
        console.error("Safepay passport network error:", err);
      }
    }

    // Link Safepay tracker to the pending booking when created
    if (tracker) {
      const { error: trackerErr } = await supabaseAdmin
        .from("bookings")
        .update({ payment_gateway_ref: tracker })
        .eq("id", bookingId);

      if (trackerErr) {
        console.error("Failed to persist payment_gateway_ref:", trackerErr.message);
      }
    }

    return jsonResponse(
      {
        success: true,
        booking_id: bookingId,
        booking_ref: bookingRef,
        hold_id: hold.id,
        resource_id: hold.resource_id,
        start_time: hold.start_time,
        end_time: hold.end_time,
        amount: totalAmount,
        tracker,
        tbt,
      },
      200,
    );
  } catch (error: unknown) {
    if (error instanceof HttpError) {
      return jsonResponse({ error: error.message }, error.status);
    }
    const errorMessage = error instanceof Error ? error.message : "An unexpected error occurred";
    return jsonResponse({ error: errorMessage }, 400);
  }
});
