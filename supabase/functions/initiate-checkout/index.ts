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

const extraSelectionSchema = z.object({
  extra_id: z.string().uuid("extra_id must be a valid UUID"),
  quantity: z.number().int().min(1).max(100),
});

const holdByIdSchema = z.object({
  hold_id: z.string().uuid("hold_id must be a valid UUID").optional(),
  hold_log_id: z.string().uuid("hold_log_id must be a valid UUID").optional(),
  user_id: z.string().uuid("user_id must be a valid UUID").optional(),
  extras: z.array(extraSelectionSchema).optional(),
}).refine((d) => Boolean(d.hold_id || d.hold_log_id), {
  message: "hold_id or hold_log_id is required",
});

const holdByWindowSchema = z.object({
  resource_id: z.string().uuid("resource_id must be a valid UUID"),
  start_time: timestampSchema,
  end_time: timestampSchema,
  user_id: z.string().uuid("user_id must be a valid UUID").optional(),
  extras: z.array(extraSelectionSchema).optional(),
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
  slug: string;
  status: string;
}

const SAFEPAY_ENVIRONMENTS = {
  production: {
    apiBase: "https://api.getsafepay.com",
    checkoutBase: "https://getsafepay.com",
  },
  sandbox: {
    apiBase: "https://sandbox.api.getsafepay.com",
    checkoutBase: "https://sandbox.api.getsafepay.com",
  },
  development: {
    apiBase: "https://dev.api.getsafepay.com",
    checkoutBase: "https://dev.api.getsafepay.com",
  },
} as const;

type SafepayEnvironment = keyof typeof SAFEPAY_ENVIRONMENTS;

function resolveSafepayEnvironment(raw: string | undefined): SafepayEnvironment {
  const normalized = (raw ?? "sandbox").trim().toLowerCase();
  if (normalized === "production" || normalized === "sandbox" || normalized === "development") {
    return normalized;
  }
  throw new HttpError(
    500,
    `Invalid SAFEPAY_ENV (${normalized}). Expected sandbox, production, or development.`,
  );
}

interface ResourceWithVenue {
  id: string;
  venue_id: string;
  parent_id: string | null;
  name: string;
  category: string | null;
  hourly_rate: number | string;
  is_active: boolean | null;
  is_zone: boolean;
  operational_status: string;
  container_booking_mode: string;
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

    const rawCommissionRate = config?.commission_rate;
    if (
      rawCommissionRate === null ||
      rawCommissionRate === undefined ||
      (typeof rawCommissionRate === "string" && rawCommissionRate.trim() === "")
    ) {
      throw new HttpError(
        500,
        "Platform commission_rate is missing or invalid. Expected a decimal fraction between 0 and 1.",
      );
    }
    const commissionRate = Number(rawCommissionRate);
    if (!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 1) {
      throw new HttpError(
        500,
        `Platform commission_rate (${String(rawCommissionRate)}) is invalid. Expected a decimal fraction between 0 and 1.`,
      );
    }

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
        is_zone,
        operational_status,
        container_booking_mode,
        metadata,
        venue:venues!inner (
          id,
          name,
          slug,
          status
        )
      )
    `;

    let holdQuery = supabaseAdmin.from("hold_logs").select(holdSelect);

    if ("hold_id" in input || "hold_log_id" in input) {
      const targetHoldId = ("hold_id" in input ? input.hold_id : undefined) ??
        ("hold_log_id" in input ? input.hold_log_id : undefined);
      holdQuery = holdQuery.eq("id", targetHoldId!);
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

    if (resource.operational_status === "maintenance") {
      throw new HttpError(409, "This resource is currently under maintenance");
    }

    if (resource.venue.status !== "published") {
      throw new HttpError(409, "This venue is not currently accepting bookings");
    }

    if (resource.parent_id) {
      const { data: parentZone, error: parentErr } = await supabaseAdmin
        .from("resources")
        .select("id, is_active, operational_status, container_booking_mode")
        .eq("id", resource.parent_id)
        .single();

      if (parentErr || !parentZone) {
        throw new HttpError(409, "Parent zone could not be verified");
      }
      if (parentZone.is_active === false) {
        throw new HttpError(409, "Parent zone is currently inactive");
      }
      if (parentZone.operational_status === "maintenance") {
        throw new HttpError(409, "Parent zone is currently under maintenance");
      }
      if (parentZone.container_booking_mode === "bundle_only") {
        throw new HttpError(409, "Individual units in a bundle-only zone cannot be booked separately");
      }
    }

    const holdStartMs = Date.parse(hold.start_time);
    const holdEndMs = Date.parse(hold.end_time);
    if (Number.isNaN(holdStartMs) || Number.isNaN(holdEndMs) || holdEndMs <= holdStartMs) {
      throw new HttpError(400, "Hold has an invalid time window");
    }

    const { data: childResources, error: childErr } = await supabaseAdmin
      .from("resources")
      .select("id, operational_status")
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
      if (
        resource.is_zone &&
        resource.container_booking_mode === "bundle_only" &&
        child.operational_status === "maintenance"
      ) {
        throw new HttpError(409, "Zone bundle is unavailable while a unit is under maintenance");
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
    const { data: computedHourlyRate, error: rateErr } = await supabaseAdmin.rpc(
      "calculate_resource_hourly_rate",
      { p_resource_id: hold.resource_id },
    );

    if (rateErr) {
      throw new HttpError(400, rateErr.message || "Resource pricing is not configured");
    }

    const hourlyRate = Number(computedHourlyRate);
    if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) {
      throw new HttpError(400, "Resource pricing is not configured");
    }

    const resourceSubtotal = roundCurrency(hourlyRate * durationHours);

    const requestedExtras = input.extras ?? [];
    const mergedExtras = new Map<string, number>();
    for (const item of requestedExtras) {
      mergedExtras.set(item.extra_id, (mergedExtras.get(item.extra_id) ?? 0) + item.quantity);
    }

    type PreparedExtra = {
      extra_id: string;
      quantity: number;
      unit_price_snapshot: number;
      billing_type_snapshot: "per_hour" | "flat";
      line_total: number;
    };
    const preparedExtras: PreparedExtra[] = [];
    let extrasSubtotal = 0;

    if (mergedExtras.size > 0) {
      const extraIds = Array.from(mergedExtras.keys());
      const { data: extraRows, error: extrasErr } = await supabaseAdmin
        .from("venue_extras")
        .select("id, venue_id, price, billing_type, scope, is_active")
        .in("id", extraIds);

      if (extrasErr) {
        throw new HttpError(500, "Failed to load selected extras");
      }

      const extrasById = new Map((extraRows ?? []).map((row) => [row.id as string, row]));
      const scopeTargets = [hold.resource_id];
      if (resource.parent_id) {
        scopeTargets.push(resource.parent_id);
      }

      const { data: scopedLinks, error: linkErr } = await supabaseAdmin
        .from("resource_extras")
        .select("resource_id, extra_id")
        .in("resource_id", scopeTargets)
        .in("extra_id", extraIds);

      if (linkErr) {
        throw new HttpError(500, "Failed to verify extra scoping");
      }

      const allowedScopedExtras = new Set(
        (scopedLinks ?? []).map((link) => link.extra_id as string),
      );

      for (const [extraId, quantity] of mergedExtras.entries()) {
        const extra = extrasById.get(extraId);
        if (!extra || extra.venue_id !== resource.venue_id || extra.is_active !== true) {
          throw new HttpError(400, "Selected extra is unavailable for this venue");
        }
        if (extra.scope === "selected_resources" && !allowedScopedExtras.has(extraId)) {
          throw new HttpError(400, "Selected extra is not available for this resource");
        }
        const unitPrice = Number(extra.price);
        const billingType = extra.billing_type === "per_hour" ? "per_hour" : "flat";
        const lineTotal =
          billingType === "per_hour"
            ? roundCurrency(unitPrice * durationHours * quantity)
            : roundCurrency(unitPrice * quantity);

        if (lineTotal <= 0) {
          throw new HttpError(400, "Selected extra produces a zero line total for this duration");
        }

        extrasSubtotal = roundCurrency(extrasSubtotal + lineTotal);
        preparedExtras.push({
          extra_id: extraId,
          quantity,
          unit_price_snapshot: unitPrice,
          billing_type_snapshot: billingType,
          line_total: lineTotal,
        });
      }
    }

    const totalAmount = roundCurrency(resourceSubtotal + extrasSubtotal);
    if (totalAmount <= 0) {
      throw new HttpError(400, "Calculated booking amount must be greater than zero");
    }

    const commissionAmount = roundCurrency(totalAmount * commissionRate);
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
      .in("status", ["confirmed", "pending"])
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

      if (bookingErr?.code === "23505") {
        const { data: winner, error: winnerErr } = await supabaseAdmin
          .from("bookings")
          .select("id, booking_ref")
          .eq("customer_id", user.id)
          .eq("resource_id", hold.resource_id)
          .eq("start_time", hold.start_time)
          .eq("end_time", hold.end_time)
          .eq("payment_status", "pending")
          .in("status", ["confirmed", "pending"])
          .order("created_at", { ascending: false })
          .limit(1)
          .single();

        if (winnerErr || !winner) {
          throw new HttpError(500, "Failed to resolve concurrent pending booking");
        }
        bookingId = winner.id;
        bookingRef = winner.booking_ref;

        await supabaseAdmin
          .from("bookings")
          .update({
            total_charged: totalAmount,
            commission_amount_snapshot: commissionAmount,
            venue_payout_amount: venuePayout,
          })
          .eq("id", bookingId);
      } else if (bookingErr || !newBooking) {
        throw new HttpError(500, bookingErr?.message || "Failed to create pending booking");
      } else {
        bookingId = newBooking.id;
        bookingRef = newBooking.booking_ref;
      }
    }

    const { error: clearExtrasErr } = await supabaseAdmin
      .from("booking_extras")
      .delete()
      .eq("booking_id", bookingId);

    if (clearExtrasErr) {
      throw new HttpError(500, "Failed to update booking extras");
    }

    if (preparedExtras.length > 0) {
      const { error: insertExtrasErr } = await supabaseAdmin.from("booking_extras").insert(
        preparedExtras.map((extra) => ({
          booking_id: bookingId,
          ...extra,
        })),
      );
      if (insertExtrasErr) {
        throw new HttpError(500, "Failed to save booking extras");
      }
    }

    // 8. Initialize Safepay Express Checkout Session (v3 Tracker + Passport TBT + Embedded URL)
    const safepayPublicKey = Deno.env.get("SAFEPAY_PUBLIC_KEY")?.trim() ?? "";
    const safepaySecretKey = Deno.env.get("SAFEPAY_SECRET_KEY")?.trim() ?? "";
    if (!safepayPublicKey || !safepaySecretKey) {
      throw new HttpError(
        500,
        "Safepay server keys are not configured (SAFEPAY_PUBLIC_KEY and SAFEPAY_SECRET_KEY are required).",
      );
    }

    const safepayEnv = resolveSafepayEnvironment(Deno.env.get("SAFEPAY_ENV"));
    const { apiBase, checkoutBase } = SAFEPAY_ENVIRONMENTS[safepayEnv];
    const amountPaisa = Math.round(totalAmount * 100);
    if (!Number.isInteger(amountPaisa) || amountPaisa < 1) {
      throw new HttpError(400, "Calculated payment amount is invalid");
    }

    const safepayHeaders = {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-SFPY-MERCHANT-SECRET": safepaySecretKey,
    };

    // Step 8A: Create payment session via POST /order/payments/v3/ (amount in paisa)
    let tracker = "";
    const initRes = await fetch(`${apiBase}/order/payments/v3/`, {
      method: "POST",
      headers: safepayHeaders,
      body: JSON.stringify({
        merchant_api_key: safepayPublicKey,
        intent: "CYBERSOURCE",
        mode: "payment",
        currency: "PKR",
        amount: amountPaisa,
        include_fees: false,
        metadata: {
          order_id: bookingRef,
        },
      }),
    });

    const initText = await initRes.text();
    let initJson: Record<string, unknown> | null = null;
    try {
      initJson = JSON.parse(initText) as Record<string, unknown>;
    } catch {
      initJson = null;
    }

    if (!initRes.ok) {
      console.error("Safepay v3 payment session error:", initRes.status, initText);
      throw new HttpError(502, `Could not create Safepay payment session (HTTP ${initRes.status}).`);
    }

    const initData = initJson?.data as { tracker?: { token?: unknown } } | undefined;
    tracker = typeof initData?.tracker?.token === "string" ? initData.tracker.token.trim() : "";
    if (!tracker) {
      console.error("Safepay v3 session missing tracker.token:", initText);
      throw new HttpError(502, "Safepay did not return a payment session tracker.");
    }

    // Step 8B: Create short-lived Passport authentication token (TBT)
    const tbtRes = await fetch(`${apiBase}/client/passport/v1/token`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "X-SFPY-MERCHANT-SECRET": safepaySecretKey,
      },
    });

    const tbtText = await tbtRes.text();
    let tbtJson: Record<string, unknown> | null = null;
    try {
      tbtJson = JSON.parse(tbtText) as Record<string, unknown>;
    } catch {
      tbtJson = null;
    }

    if (!tbtRes.ok) {
      console.error("Safepay passport token error:", tbtRes.status, tbtText);
      throw new HttpError(502, `Could not create Safepay auth token (HTTP ${tbtRes.status}).`);
    }

    const tbt = typeof tbtJson?.data === "string" ? tbtJson.data.trim() : "";
    if (!tbt) {
      console.error("Safepay passport token response missing data string:", tbtText);
      throw new HttpError(502, "Safepay did not return a valid authentication token.");
    }

    // Link Safepay tracker to the pending booking before handing out the checkout URL
    const { data: linkedBooking, error: trackerErr } = await supabaseAdmin
      .from("bookings")
      .update({ payment_gateway_ref: tracker })
      .eq("id", bookingId)
      .select("id")
      .maybeSingle();

    if (trackerErr || !linkedBooking) {
      console.error(
        "Failed to persist payment_gateway_ref:",
        trackerErr?.message ?? "No booking row updated",
      );
      throw new HttpError(500, "Failed to link Safepay session to booking.");
    }

    const siteUrl = (Deno.env.get("SITE_URL")?.trim() || "http://localhost:3000").replace(/\/+$/, "");
    const redirectUrl = `${siteUrl}/bookings/confirmation/${encodeURIComponent(bookingRef)}`;
    const cancelUrl = resource.venue.slug
      ? `${siteUrl}/venues/${encodeURIComponent(resource.venue.slug)}`
      : `${siteUrl}/`;

    const checkoutParams = new URLSearchParams({
      tbt,
      tracker,
      environment: safepayEnv,
      source: "hosted",
      redirect_url: redirectUrl,
      cancel_url: cancelUrl,
      order_id: bookingRef,
    });
    const checkoutUrl = `${checkoutBase}/embedded/?${checkoutParams.toString()}`;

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
        checkout_url: checkoutUrl,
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
