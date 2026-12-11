import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { FixtureTracker } from "./helpers/fixtures.ts";
import {
  createAdminClient,
  getLocalSupabaseEnv,
  provisionTestUser,
  type ProvisionedUser,
  type TypedSupabaseClient,
} from "./helpers/supabase-env.ts";

function signSafepayPayload(secret: string, rawBody: string): string {
  return crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

describe("Invariant 2: Payment Webhook Idempotency & Security (safepay-webhook + confirm_booking_with_payment)", () => {
  let admin: TypedSupabaseClient;
  let tracker: FixtureTracker;
  let owner: ProvisionedUser;
  let customer: ProvisionedUser;
  let venueId: string;
  let resourceId: string;
  let webhookUrl: string;
  let safepaySecret: string;

  before(async () => {
    const env = getLocalSupabaseEnv();
    webhookUrl = `${env.url}/functions/v1/safepay-webhook`;
    safepaySecret = env.safepaySecretKey;

    admin = createAdminClient();
    tracker = new FixtureTracker(admin);

    owner = await provisionTestUser(admin, {
      prefix: "wh-owner",
      role: "venue_owner",
    });
    customer = await provisionTestUser(admin, {
      prefix: "wh-cust",
      role: "customer",
    });
    tracker.userIds.push(owner.id, customer.id);

    venueId = await tracker.createVenue({
      ownerId: owner.id,
      name: "Webhook Test Arena",
      status: "published",
    });
    resourceId = await tracker.createResource({
      venueId,
      name: "Webhook Pitch 1",
      hourlyRate: 3000,
    });
  });

  after(async () => {
    await tracker.cleanup();
  });

  async function createPendingBooking(): Promise<{ id: string; bookingRef: string }> {
    const bookingRef = `KHEL-WH-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const startTime = new Date(Date.now() + 36 * 60 * 60 * 1000).toISOString();
    const endTime = new Date(Date.now() + 37 * 60 * 60 * 1000).toISOString();

    const { data, error } = await admin
      .from("bookings")
      .insert({
        booking_ref: bookingRef,
        customer_id: customer.id,
        venue_id: venueId,
        resource_id: resourceId,
        start_time: startTime,
        end_time: endTime,
        status: "confirmed",
        payment_status: "pending",
        total_charged: 3000,
        venue_payout_amount: 3000,
        commission_amount_snapshot: 0,
      })
      .select("id, booking_ref")
      .single();

    assert.equal(error, null);
    assert.ok(data);
    tracker.bookingIds.push(data.id);
    return { id: data.id, bookingRef: data.booking_ref };
  }

  it("rejects missing and invalid HMAC SHA-256 signatures with HTTP 401 without mutating bookings", async () => {
    const booking = await createPendingBooking();
    const gatewayRef = `track_${crypto.randomUUID().slice(0, 10)}`;
    const payload = JSON.stringify({
      event: "payment.succeeded",
      tracker: gatewayRef,
      amount: 3000,
      metadata: { booking_id: booking.id },
    });

    const missingSigRes = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
    });
    assert.equal(missingSigRes.status, 401);

    const invalidSigRes = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-sfpy-signature": "0".repeat(64),
      },
      body: payload,
    });
    assert.equal(invalidSigRes.status, 401);

    const { data: persisted, error } = await admin
      .from("bookings")
      .select("payment_status, payment_gateway_ref")
      .eq("id", booking.id)
      .single();

    assert.equal(error, null);
    assert.equal(persisted?.payment_status, "pending");
    assert.equal(persisted?.payment_gateway_ref, null);
  });

  it("replays an identical valid payment.succeeded webhook twice with HTTP 200 and zero duplicate mutations", async () => {
    const booking = await createPendingBooking();
    const gatewayRef = `track_${crypto.randomUUID().slice(0, 10)}`;
    const amountPaid = 3000;

    const { data: config } = await admin
      .from("app_config")
      .select("commission_rate")
      .eq("id", 1)
      .single();
    const commissionRate = Number(config?.commission_rate ?? 0);
    const expectedCommission = Math.round(((amountPaid * commissionRate) / 100) * 100) / 100;
    const expectedPayout = amountPaid - expectedCommission;

    const payload = JSON.stringify({
      event: "payment.succeeded",
      tracker: gatewayRef,
      amount: amountPaid,
      metadata: { booking_id: booking.id },
    });
    const signature = signSafepayPayload(safepaySecret, payload);

    const firstRes = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-sfpy-signature": signature,
      },
      body: payload,
    });
    assert.equal(firstRes.status, 200, `Expected 200 on first webhook, got ${firstRes.status}`);

    const secondRes = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-sfpy-signature": signature,
      },
      body: payload,
    });
    assert.equal(secondRes.status, 200, `Expected 200 on replay webhook, got ${secondRes.status}`);
    const secondBody = (await secondRes.json()) as { message?: string };
    assert.match(secondBody.message ?? "", /idempotent/i);

    const { data: matchingBookings, error: queryError } = await admin
      .from("bookings")
      .select(
        "id, status, payment_status, payment_gateway_ref, total_charged, commission_amount_snapshot, venue_payout_amount",
      )
      .eq("payment_gateway_ref", gatewayRef);

    assert.equal(queryError, null);
    assert.equal(matchingBookings?.length, 1);
    const settled = matchingBookings[0];
    assert.equal(settled.id, booking.id);
    assert.equal(settled.status, "confirmed");
    assert.equal(settled.payment_status, "paid");
    assert.equal(Number(settled.total_charged), amountPaid);
    assert.equal(Number(settled.commission_amount_snapshot), expectedCommission);
    assert.equal(Number(settled.venue_payout_amount), expectedPayout);
  });

  it("rejects underpaid payment.succeeded webhook without settling booking", async () => {
    const booking = await createPendingBooking();
    const gatewayRef = `track_${crypto.randomUUID().slice(0, 10)}`;
    const payload = JSON.stringify({
      event: "payment.succeeded",
      tracker: gatewayRef,
      amount: 1,
      metadata: { booking_id: booking.id },
    });
    const signature = signSafepayPayload(safepaySecret, payload);

    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-sfpy-signature": signature,
      },
      body: payload,
    });

    assert.ok(res.status >= 400 && res.status < 500, `Expected 4xx for underpayment, got ${res.status}`);

    const { data: persisted, error } = await admin
      .from("bookings")
      .select("payment_status, total_charged, payment_gateway_ref")
      .eq("id", booking.id)
      .single();

    assert.equal(error, null);
    assert.equal(persisted?.payment_status, "pending");
    assert.equal(Number(persisted?.total_charged), 3000);
    assert.equal(persisted?.payment_gateway_ref, null);
  });

  it("rejects out-of-range payment amount (1e308) with HTTP 400 without mutating booking", async () => {
    const booking = await createPendingBooking();
    const gatewayRef = `track_${crypto.randomUUID().slice(0, 10)}`;
    const payload = JSON.stringify({
      event: "payment.succeeded",
      tracker: gatewayRef,
      amount: 1e308,
      metadata: { booking_id: booking.id },
    });
    const signature = signSafepayPayload(safepaySecret, payload);

    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-sfpy-signature": signature,
      },
      body: payload,
    });

    assert.equal(res.status, 400);

    const { data: persisted, error } = await admin
      .from("bookings")
      .select("payment_status, total_charged")
      .eq("id", booking.id)
      .single();

    assert.equal(error, null);
    assert.equal(persisted?.payment_status, "pending");
    assert.equal(Number(persisted?.total_charged), 3000);
  });
});
