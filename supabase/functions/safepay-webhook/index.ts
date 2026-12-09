import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@^2";
import { z } from "npm:zod@^3.23.8";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sfpy-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const webhookSchema = z
  .object({
    event: z.string(),
    tracker: z.string().optional(),
    amount: z.union([z.string(), z.number()]).optional(),
    metadata: z
      .object({
        booking_id: z.string().optional(),
      })
      .passthrough()
      .optional(),
    data: z
      .object({
        tracker: z.string().optional(),
        amount: z.union([z.string(), z.number()]).optional(),
        metadata: z
          .object({
            booking_id: z.string().optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const uuidSchema = z.string().uuid();

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function hexToBytes(hex: string): Uint8Array | null {
  const normalized = hex.trim().replace(/^sha256=/i, "");
  if (normalized.length === 0 || normalized.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(normalized)) {
    return null;
  }

  const bytes = new Uint8Array(normalized.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function verifyHmacSha256Signature(
  secret: string,
  rawPayload: string,
  signatureHeader: string,
): Promise<boolean> {
  const incomingBytes = hexToBytes(signatureHeader);
  if (!incomingBytes) {
    return false;
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signatureBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(rawPayload));
  const expectedBytes = new Uint8Array(signatureBuffer);
  return timingSafeEqual(expectedBytes, incomingBytes);
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Only POST is accepted." }, 405);
  }

  try {
    // 1. Extract Safepay Signature Header and raw body
    const signature = req.headers.get("x-sfpy-signature") ?? req.headers.get("X-SFPY-SIGNATURE");
    if (!signature || signature.trim().length === 0) {
      return jsonResponse({ error: "Missing webhook signature" }, 401);
    }

    const payload = await req.text();
    if (!payload || payload.trim().length === 0) {
      return jsonResponse({ error: "Empty payload" }, 400);
    }

    // 2. Verify the HMAC SHA-256 signature with constant-time comparison
    const webhookSecret =
      Deno.env.get("SAFEPAY_WEBHOOK_SECRET") ?? Deno.env.get("SAFEPAY_SECRET_KEY");
    if (!webhookSecret) {
      console.error("Missing SAFEPAY_WEBHOOK_SECRET / SAFEPAY_SECRET_KEY environment variable");
      return jsonResponse({ error: "Webhook secret is not configured" }, 500);
    }

    const signatureValid = await verifyHmacSha256Signature(webhookSecret, payload, signature);
    if (!signatureValid) {
      return jsonResponse({ error: "Invalid webhook signature" }, 401);
    }

    // 3. Parse and validate JSON payload
    let rawBody: unknown;
    try {
      rawBody = JSON.parse(payload);
    } catch {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    const validationResult = webhookSchema.safeParse(rawBody);
    if (!validationResult.success) {
      return jsonResponse(
        {
          error: "Invalid request payload",
          details: validationResult.error.flatten(),
        },
        400,
      );
    }

    const data = validationResult.data;

    // Ignore non-success events cleanly
    if (data.event !== "payment.succeeded") {
      return jsonResponse({ message: `Ignored event type: ${data.event}` }, 200);
    }

    const gatewayRef = data.tracker ?? data.data?.tracker;
    const bookingId = data.metadata?.booking_id ?? data.data?.metadata?.booking_id;
    const rawAmount = data.amount ?? data.data?.amount;

    if (!bookingId || !uuidSchema.safeParse(bookingId).success) {
      return jsonResponse({ error: "Missing or invalid booking_id in metadata" }, 400);
    }

    if (!gatewayRef || gatewayRef.trim().length === 0) {
      return jsonResponse({ error: "Missing tracker in payload" }, 400);
    }

    const amountPaid = Number(rawAmount);
    if (rawAmount === undefined || !Number.isFinite(amountPaid) || amountPaid <= 0) {
      return jsonResponse({ error: "Missing or invalid payment amount in payload" }, 400);
    }

    // 4. Initialize Supabase Admin Client (service_role required by confirm_booking_with_payment)
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseServiceRoleKey) {
      console.error("Missing Supabase environment variables");
      return jsonResponse({ error: "Server configuration error" }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 5. Atomically settle booking via confirm_booking_with_payment RPC
    const { data: bookingRef, error: rpcError } = await supabaseAdmin.rpc(
      "confirm_booking_with_payment",
      {
        p_booking_id: bookingId,
        p_gateway_ref: gatewayRef,
        p_amount_paid: amountPaid,
      },
    );

    if (rpcError) {
      if (rpcError.message.includes("Booking already paid")) {
        return jsonResponse(
          {
            message: "Booking already settled (idempotent)",
            booking_id: bookingId,
          },
          200,
        );
      }

      if (rpcError.message.includes("Booking not found")) {
        return jsonResponse({ error: `Booking not found: ${bookingId}` }, 404);
      }

      console.error("confirm_booking_with_payment RPC error:", rpcError.message);
      return jsonResponse({ error: rpcError.message }, 500);
    }

    return jsonResponse(
      {
        message: "Booking settled atomically via confirm_booking_with_payment",
        booking_id: bookingId,
        booking_ref: bookingRef,
      },
      200,
    );
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : "Internal Server Error";
    console.error("Webhook Error:", errorMessage);
    return jsonResponse({ error: errorMessage }, 500);
  }
});
