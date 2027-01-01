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
    type: z.string().optional(),
    event: z.string().optional(),
    tracker: z.string().optional(),
    amount: z.union([z.string(), z.number()]).optional(),
    currency: z.string().optional(),
    metadata: z.record(z.unknown()).optional(),
    data: z
      .object({
        tracker: z.string().optional(),
        state: z.string().optional(),
        amount: z.union([z.string(), z.number()]).optional(),
        currency: z.string().optional(),
        metadata: z.record(z.unknown()).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function hexToBytes(hex: string): Uint8Array | null {
  const normalized = hex.trim().replace(/^sha512=/i, "");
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

async function signHmacSha512(secret: string, body: string): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const signatureBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return new Uint8Array(signatureBuffer);
}

async function verifyHmacSha512Signature(
  secret: string,
  rawPayload: string,
  signatureHeader: string,
): Promise<boolean> {
  const incomingBytes = hexToBytes(signatureHeader);
  if (!incomingBytes) {
    return false;
  }

  // Safepay signs webhooks with HMAC-SHA512 over the raw body (matching safepay-python).
  const expectedRaw = await signHmacSha512(secret, rawPayload);
  if (timingSafeEqual(expectedRaw, incomingBytes)) {
    return true;
  }

  // Fallback to compact JSON re-encoding (mirrors safepay-python/webhooks.py).
  try {
    const compactPayload = JSON.stringify(JSON.parse(rawPayload));
    if (compactPayload !== rawPayload) {
      const expectedCompact = await signHmacSha512(secret, compactPayload);
      return timingSafeEqual(expectedCompact, incomingBytes);
    }
  } catch {
    return false;
  }
  return false;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Only POST is accepted." }, 405);
  }

  try {
    const signature = req.headers.get("x-sfpy-signature") ?? req.headers.get("X-SFPY-SIGNATURE");
    if (!signature || signature.trim().length === 0) {
      return jsonResponse({ error: "Missing webhook signature" }, 401);
    }

    const payload = await req.text();
    if (!payload || payload.trim().length === 0) {
      return jsonResponse({ error: "Empty payload" }, 400);
    }

    const webhookSecret = Deno.env.get("SAFEPAY_WEBHOOK_SECRET")?.trim();
    if (!webhookSecret) {
      console.error("Missing SAFEPAY_WEBHOOK_SECRET environment variable; refusing to process webhook.");
      return jsonResponse({ error: "Webhook secret is not configured" }, 500);
    }

    const signatureValid = await verifyHmacSha512Signature(webhookSecret, payload, signature);
    if (!signatureValid) {
      return jsonResponse({ error: "Invalid webhook signature" }, 401);
    }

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
    const eventType = data.type ?? data.event;
    if (!eventType) {
      return jsonResponse({ error: "Missing event type in payload" }, 400);
    }

    if (eventType !== "payment.succeeded" && eventType !== "payment.failed") {
      return jsonResponse({ message: `Ignored event type: ${eventType}` }, 200);
    }

    const gatewayRef = (data.data?.tracker ?? data.tracker ?? "").trim();
    const rawAmount = data.data?.amount ?? data.amount;
    const currency = (data.data?.currency ?? data.currency ?? "").trim().toUpperCase();

    if (currency && currency !== "PKR") {
      return jsonResponse({ error: `Unsupported currency: ${currency}` }, 400);
    }

    if (!gatewayRef) {
      return jsonResponse({ error: "Missing tracker in payload" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseServiceRoleKey) {
      console.error("Missing Supabase environment variables");
      return jsonResponse({ error: "Server configuration error" }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: bookingRow, error: bookingFetchErr } = await supabaseAdmin
      .from("bookings")
      .select("id, payment_status, payment_gateway_ref")
      .eq("payment_gateway_ref", gatewayRef)
      .maybeSingle();

    if (bookingFetchErr) {
      console.error("Failed to load booking:", bookingFetchErr.message);
      return jsonResponse({ error: "Failed to verify booking" }, 500);
    }

    if (!bookingRow) {
      return jsonResponse({ error: `Unknown payment tracker: ${gatewayRef}` }, 404);
    }

    const bookingId = bookingRow.id as string;

    if (eventType === "payment.failed") {
      if (bookingRow.payment_status === "paid") {
        return jsonResponse(
          {
            message: "Booking already paid; ignoring payment.failed",
            booking_id: bookingId,
          },
          200,
        );
      }

      const { error: failErr } = await supabaseAdmin
        .from("bookings")
        .update({
          payment_status: "failed",
          status: "expired",
        })
        .eq("id", bookingId)
        .neq("payment_status", "paid");

      if (failErr) {
        console.error("Failed to mark booking payment failed:", failErr.message);
        return jsonResponse({ error: "Failed to update failed booking" }, 500);
      }

      return jsonResponse(
        {
          message: "Booking marked failed and expired; slot released",
          booking_id: bookingId,
        },
        200,
      );
    }

    // Safepay sends amounts in the lowest denomination (paisa): Rs 900.00 -> 90000.
    // Convert to PKR rupees before storing in our database.
    const amountPaisa = typeof rawAmount === "string" ? Number(rawAmount.trim()) : Number(rawAmount);
    if (
      rawAmount === undefined ||
      !Number.isFinite(amountPaisa) ||
      !Number.isInteger(amountPaisa) ||
      amountPaisa <= 0 ||
      amountPaisa > 10_000_000_000
    ) {
      return jsonResponse({ error: "Missing or invalid payment amount in paisa" }, 400);
    }
    const amountPaidPkr = Math.round(amountPaisa) / 100;

    if (bookingRow.payment_status === "paid") {
      return jsonResponse(
        {
          message: "Booking already settled (idempotent)",
          booking_id: bookingId,
        },
        200,
      );
    }

    const { data: bookingRef, error: rpcError } = await supabaseAdmin.rpc(
      "confirm_booking_with_payment",
      {
        p_booking_id: bookingId,
        p_gateway_ref: gatewayRef,
        p_amount_paid: amountPaidPkr,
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

      if (rpcError.message.includes("Payment amount")) {
        return jsonResponse({ error: rpcError.message }, 400);
      }

      console.error("confirm_booking_with_payment RPC error:", rpcError.message);
      return jsonResponse({ error: rpcError.message }, 500);
    }

    const { data: settled } = await supabaseAdmin
      .from("bookings")
      .select("status, needs_refund, refund_reason")
      .eq("id", bookingId)
      .maybeSingle();

    if (settled?.needs_refund) {
      return jsonResponse(
        {
          message: "Late payment recorded for refund; slot was not double-booked",
          booking_id: bookingId,
          booking_ref: bookingRef,
          status: settled.status,
          refund_required: true,
          refund_reason: settled.refund_reason,
        },
        200,
      );
    }

    return jsonResponse(
      {
        message: "Booking settled atomically via confirm_booking_with_payment",
        booking_id: bookingId,
        booking_ref: bookingRef,
        refund_required: false,
      },
      200,
    );
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : "Internal Server Error";
    console.error("Webhook Error:", errorMessage);
    return jsonResponse({ error: errorMessage }, 500);
  }
});
