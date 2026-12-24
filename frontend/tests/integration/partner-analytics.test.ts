import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { FixtureTracker } from "./helpers/fixtures.ts";
import {
  createAdminClient,
  createAnonClient,
  provisionTestUser,
  type ProvisionedUser,
  type TypedSupabaseClient,
} from "./helpers/supabase-env.ts";

describe("Partner Admin Dashboard: get_venue_analytics RPC", () => {
  let admin: TypedSupabaseClient;
  let tracker: FixtureTracker;
  let owner: ProvisionedUser;
  let otherOwner: ProvisionedUser;
  let customer: ProvisionedUser;
  let venueId: string;

  before(async () => {
    admin = createAdminClient();
    tracker = new FixtureTracker(admin);

    owner = await provisionTestUser(admin, { prefix: "pa-owner", role: "venue_owner" });
    otherOwner = await provisionTestUser(admin, { prefix: "pa-other", role: "venue_owner" });
    customer = await provisionTestUser(admin, { prefix: "pa-cust", role: "customer" });
    tracker.userIds.push(owner.id, otherOwner.id, customer.id);

    venueId = await tracker.createVenue({
      ownerId: owner.id,
      name: "Analytics Arena",
      status: "published",
    });

    const pcId = await tracker.createResource({
      venueId,
      name: "PC 01",
      category: "PC",
      hourlyRate: 1000,
    });

    const start = new Date();
    start.setUTCHours(14, 0, 0, 0);
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

    const { data: booking, error: bErr } = await admin
      .from("bookings")
      .insert({
        booking_ref: `ANA-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        customer_id: customer.id,
        venue_id: venueId,
        resource_id: pcId,
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        status: "confirmed",
        payment_status: "paid",
        total_charged: 2000,
        venue_payout_amount: 1800,
      })
      .select("id")
      .single();

    assert.equal(bErr, null, bErr?.message);
    tracker.bookingIds.push(booking!.id);
  });

  after(async () => {
    await tracker.cleanup();
  });

  it("rejects unauthorized callers (anon, customer, other venue owner)", async () => {
    const startTs = new Date(Date.now() - 7 * 86400_000).toISOString();
    const endTs = new Date(Date.now() + 86400_000).toISOString();

    const anon = createAnonClient();
    const { error: anonErr } = await anon.rpc("get_venue_analytics", {
      p_venue_id: venueId,
      p_start_ts: startTs,
      p_end_ts: endTs,
    });
    assert.ok(anonErr, "Expected anon caller to be rejected");

    const { error: custErr } = await customer.client.rpc("get_venue_analytics", {
      p_venue_id: venueId,
      p_start_ts: startTs,
      p_end_ts: endTs,
    });
    assert.ok(custErr, "Expected customer caller to be rejected");

    const { error: otherErr } = await otherOwner.client.rpc("get_venue_analytics", {
      p_venue_id: venueId,
      p_start_ts: startTs,
      p_end_ts: endTs,
    });
    assert.ok(otherErr, "Expected other venue owner to be rejected");
  });

  it("returns summary, daily_trend, 24 peak_hours buckets, category_breakdown, and top_resources for the owner", async () => {
    const startTs = new Date(Date.now() - 2 * 86400_000).toISOString();
    const endTs = new Date(Date.now() + 86400_000).toISOString();

    const { data, error } = await owner.client.rpc("get_venue_analytics", {
      p_venue_id: venueId,
      p_start_ts: startTs,
      p_end_ts: endTs,
    });
    assert.equal(error, null, error?.message);
    const analytics = data as {
      summary: { total_earnings_pkr: number; total_bookings: number; active_units_count: number };
      daily_trend: Array<{ date: string; earnings_pkr: number; bookings_count: number }>;
      peak_hours: Array<{ hour: number; bookings_count: number }>;
      category_breakdown: Array<{ category: string; earnings_pkr: number }>;
      top_resources: Array<{ name: string; earnings_pkr: number; booked_hours: number }>;
    };

    assert.equal(Number(analytics.summary.total_earnings_pkr), 2000);
    assert.equal(analytics.summary.total_bookings, 1);
    assert.equal(analytics.summary.active_units_count, 1);
    assert.ok(analytics.daily_trend.length >= 3);
    assert.equal(analytics.peak_hours.length, 24);
    assert.equal(analytics.category_breakdown[0]?.category, "PC");
    assert.equal(analytics.top_resources[0]?.name, "PC 01");
    assert.equal(Number(analytics.top_resources[0]?.booked_hours), 2);
  });
});
