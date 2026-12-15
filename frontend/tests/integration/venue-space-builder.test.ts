import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { FixtureTracker } from "./helpers/fixtures.ts";
import {
  createAdminClient,
  getLocalSupabaseEnv,
  provisionTestUser,
  type ProvisionedUser,
  type TypedSupabaseClient,
} from "./helpers/supabase-env.ts";

describe("2-Level Venue Space Builder, Bundle Pricing, Maintenance & Extras", () => {
  let admin: TypedSupabaseClient;
  let tracker: FixtureTracker;
  let owner: ProvisionedUser;
  let customer: ProvisionedUser;
  let venueId: string;
  let secondVenueId: string;
  let draftVenueId: string;

  before(async () => {
    admin = createAdminClient();
    tracker = new FixtureTracker(admin);

    owner = await provisionTestUser(admin, { prefix: "sb-owner", role: "venue_owner" });
    tracker.userIds.push(owner.id);

    customer = await provisionTestUser(admin, { prefix: "sb-cust", role: "customer" });
    tracker.userIds.push(customer.id);

    venueId = await tracker.createVenue({
      ownerId: owner.id,
      name: "Space Builder Arena",
      status: "published",
    });

    secondVenueId = await tracker.createVenue({
      ownerId: owner.id,
      name: "Second Space Arena",
      status: "published",
    });

    draftVenueId = await tracker.createVenue({
      ownerId: owner.id,
      name: "Draft Space Arena",
      status: "draft",
    });
  });

  after(async () => {
    await tracker.cleanup();
  });

  it("supports standalone units and 2-level mixed-category zones while rejecting nested zones and cross-venue zone moves", async () => {
    const { data: standalone, error: standaloneErr } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Cricket Pitch 1",
        category: "Cricket Pitch",
        hourly_rate: 2500,
        is_zone: false,
        parent_id: null,
      })
      .select("id")
      .single();

    assert.equal(standaloneErr, null, standaloneErr?.message);
    assert.ok(standalone?.id);
    tracker.resourceIds.push(standalone.id);

    const { data: zone, error: zoneErr } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Rec Lounge",
        category: "Mixed",
        hourly_rate: 0,
        is_zone: true,
        parent_id: null,
        container_booking_mode: "hybrid",
      })
      .select("id")
      .single();

    assert.equal(zoneErr, null, zoneErr?.message);
    assert.ok(zone?.id);
    tracker.resourceIds.push(zone.id);

    const { data: snooker, error: snookerErr } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Snooker Table A",
        category: "Snooker",
        hourly_rate: 800,
        is_zone: false,
        parent_id: zone.id,
      })
      .select("id")
      .single();
    assert.equal(snookerErr, null, snookerErr?.message);
    tracker.resourceIds.push(snooker!.id);

    const { data: foosball, error: foosballErr } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Foosball Table 1",
        category: "Foosball",
        hourly_rate: 400,
        is_zone: false,
        parent_id: zone.id,
      })
      .select("id")
      .single();
    assert.equal(foosballErr, null, foosballErr?.message);
    tracker.resourceIds.push(foosball!.id);

    const { data: pc, error: pcErr } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Gaming PC 1",
        category: "PC",
        hourly_rate: 600,
        is_zone: false,
        parent_id: zone.id,
      })
      .select("id")
      .single();
    assert.equal(pcErr, null, pcErr?.message);
    tracker.resourceIds.push(pc!.id);

    const { error: nestedZoneErr } = await owner.client.from("resources").insert({
      venue_id: venueId,
      name: "Nested Zone",
      category: "Mixed",
      hourly_rate: 0,
      is_zone: true,
      parent_id: zone.id,
    });
    assert.ok(nestedZoneErr, "Expected nested Zone -> Zone insert to be rejected");

    const { error: moveZoneErr } = await owner.client
      .from("resources")
      .update({ venue_id: secondVenueId })
      .eq("id", zone.id);
    assert.ok(moveZoneErr, "Expected moving a zone with children to another venue to be rejected");
  });

  it("calculates dynamic bundle hourly rates with percentage/fixed discounts and rejects <= 0 or >= 100% discounts", async () => {
    const { data: zone, error: zoneErr } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Bundle Hall",
        category: "Mixed",
        hourly_rate: 0,
        is_zone: true,
        bundle_discount_type: "percentage",
        bundle_discount_value: 20,
      })
      .select("id")
      .single();
    assert.equal(zoneErr, null, zoneErr?.message);
    tracker.resourceIds.push(zone!.id);

    const { data: u1 } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "PC Alpha",
        category: "PC",
        hourly_rate: 1000,
        is_zone: false,
        parent_id: zone!.id,
      })
      .select("id")
      .single();
    const { data: u2 } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "PS5 Beta",
        category: "PS5",
        hourly_rate: 1500,
        is_zone: false,
        parent_id: zone!.id,
      })
      .select("id")
      .single();
    tracker.resourceIds.push(u1!.id, u2!.id);

    const { data: pctRate, error: pctErr } = await admin.rpc("calculate_resource_hourly_rate", {
      p_resource_id: zone!.id,
    });
    assert.equal(pctErr, null, pctErr?.message);
    assert.equal(Number(pctRate), 2000);

    const { error: overPctErr } = await owner.client
      .from("resources")
      .update({ bundle_discount_type: "percentage", bundle_discount_value: 100 })
      .eq("id", zone!.id);
    assert.ok(overPctErr, "Expected >= 100% percentage discount to be rejected");

    await owner.client
      .from("resources")
      .update({ bundle_discount_type: "fixed", bundle_discount_value: 300 })
      .eq("id", zone!.id);

    const { data: fixedRate, error: fixedErr } = await admin.rpc("calculate_resource_hourly_rate", {
      p_resource_id: zone!.id,
    });
    assert.equal(fixedErr, null, fixedErr?.message);
    assert.equal(Number(fixedRate), 2200);

    await owner.client
      .from("resources")
      .update({ bundle_discount_type: "fixed", bundle_discount_value: 3000 })
      .eq("id", zone!.id);

    const { error: zeroRateErr } = await admin.rpc("calculate_resource_hourly_rate", {
      p_resource_id: zone!.id,
    });
    assert.ok(zeroRateErr, "Expected <= 0 calculated bundle rate to be rejected");
  });

  it("enforces 24h maintenance/delete guards, >24h hold blocking, auto-fallback vs bundle_only lock, and security checks", async () => {
    const { data: autoZone } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Auto Fallback Zone",
        category: "Mixed",
        hourly_rate: 0,
        is_zone: true,
        container_booking_mode: "bundle_only",
        auto_fallback_on_maintenance: true,
      })
      .select("id")
      .single();
    tracker.resourceIds.push(autoZone!.id);

    const { data: autoUnit1 } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Auto Unit 1",
        category: "PC",
        hourly_rate: 500,
        is_zone: false,
        parent_id: autoZone!.id,
      })
      .select("id")
      .single();
    const { data: autoUnit2 } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Auto Unit 2",
        category: "PC",
        hourly_rate: 500,
        is_zone: false,
        parent_id: autoZone!.id,
      })
      .select("id")
      .single();
    tracker.resourceIds.push(autoUnit1!.id, autoUnit2!.id);

    const { error: childOfBundleOnlyErr } = await customer.client.rpc("hold_resource_time", {
      p_resource_id: autoUnit1!.id,
      p_user_id: customer.id,
      p_start_time: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
      p_end_time: new Date(Date.now() + 73 * 60 * 60 * 1000).toISOString(),
    });
    assert.ok(childOfBundleOnlyErr, "Expected child hold inside bundle_only zone to be rejected");

    const { error: spoofErr } = await customer.client.rpc("hold_resource_time", {
      p_resource_id: autoZone!.id,
      p_user_id: owner.id,
      p_start_time: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
      p_end_time: new Date(Date.now() + 73 * 60 * 60 * 1000).toISOString(),
    });
    assert.ok(spoofErr, "Expected hold_resource_time to reject p_user_id spoofing");

    const draftUnitId = await tracker.createResource({
      venueId: draftVenueId,
      name: "Draft Unit",
      category: "PC",
      hourlyRate: 500,
    });
    const { error: draftHoldErr } = await customer.client.rpc("hold_resource_time", {
      p_resource_id: draftUnitId,
      p_user_id: customer.id,
      p_start_time: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
      p_end_time: new Date(Date.now() + 73 * 60 * 60 * 1000).toISOString(),
    });
    assert.ok(draftHoldErr, "Expected hold_resource_time to reject draft venue resource");

    const { data: imminentBooking, error: immErr } = await admin
      .from("bookings")
      .insert({
        booking_ref: `IMM-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        customer_id: customer.id,
        venue_id: venueId,
        resource_id: autoUnit1!.id,
        start_time: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
        end_time: new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString(),
        status: "confirmed",
        payment_status: "paid",
        total_charged: 500,
        venue_payout_amount: 450,
      })
      .select("id")
      .single();
    assert.equal(immErr, null, immErr?.message);
    tracker.bookingIds.push(imminentBooking!.id);

    const { error: maint24Err } = await owner.client
      .from("resources")
      .update({ operational_status: "maintenance" })
      .eq("id", autoUnit1!.id);
    assert.ok(maint24Err, "Expected maintenance transition within 24h of booking to be blocked");

    const { error: delete24Err } = await owner.client
      .from("resources")
      .delete()
      .eq("id", autoUnit1!.id);
    assert.ok(delete24Err, "Expected delete within 24h of booking to be blocked");

    const { data: futureBooking, error: futErr } = await admin
      .from("bookings")
      .insert({
        booking_ref: `FUT-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        customer_id: customer.id,
        venue_id: venueId,
        resource_id: autoUnit2!.id,
        start_time: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
        end_time: new Date(Date.now() + 49 * 60 * 60 * 1000).toISOString(),
        status: "confirmed",
        payment_status: "paid",
        total_charged: 500,
        venue_payout_amount: 450,
      })
      .select("id")
      .single();
    assert.equal(futErr, null, futErr?.message);
    tracker.bookingIds.push(futureBooking!.id);

    const { error: maint48Err } = await owner.client
      .from("resources")
      .update({ operational_status: "maintenance" })
      .eq("id", autoUnit2!.id);
    assert.equal(maint48Err, null, maint48Err?.message);

    const { data: refreshedAutoZone } = await admin
      .from("resources")
      .select("container_booking_mode")
      .eq("id", autoZone!.id)
      .single();
    assert.equal(refreshedAutoZone?.container_booking_mode, "hybrid");

    const { error: holdMaintUnitErr } = await customer.client.rpc("hold_resource_time", {
      p_resource_id: autoUnit2!.id,
      p_user_id: customer.id,
      p_start_time: new Date(Date.now() + 96 * 60 * 60 * 1000).toISOString(),
      p_end_time: new Date(Date.now() + 97 * 60 * 60 * 1000).toISOString(),
    });
    assert.ok(holdMaintUnitErr, "Expected hold on maintenance unit to be rejected");

    const { data: lockedZone } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Locked Bundle Zone",
        category: "Mixed",
        hourly_rate: 0,
        is_zone: true,
        container_booking_mode: "bundle_only",
        auto_fallback_on_maintenance: false,
      })
      .select("id")
      .single();
    tracker.resourceIds.push(lockedZone!.id);

    const { data: lockedChild } = await owner.client
      .from("resources")
      .insert({
        venue_id: venueId,
        name: "Locked Child",
        category: "PC",
        hourly_rate: 700,
        is_zone: false,
        parent_id: lockedZone!.id,
      })
      .select("id")
      .single();
    tracker.resourceIds.push(lockedChild!.id);

    const { error: lockMaintErr } = await owner.client
      .from("resources")
      .update({ operational_status: "maintenance" })
      .eq("id", lockedChild!.id);
    assert.equal(lockMaintErr, null, lockMaintErr?.message);

    const { data: refreshedLockedZone } = await admin
      .from("resources")
      .select("container_booking_mode")
      .eq("id", lockedZone!.id)
      .single();
    assert.equal(refreshedLockedZone?.container_booking_mode, "bundle_only");

    const { error: lockedBundleHoldErr } = await customer.client.rpc("hold_resource_time", {
      p_resource_id: lockedZone!.id,
      p_user_id: customer.id,
      p_start_time: new Date(Date.now() + 96 * 60 * 60 * 1000).toISOString(),
      p_end_time: new Date(Date.now() + 97 * 60 * 60 * 1000).toISOString(),
    });
    assert.ok(
      lockedBundleHoldErr,
      "Expected bundle_only zone with maintenance child and auto_fallback=false to reject holds",
    );
  });

  it("scopes extras to specific resources and settles resource + extras total via initiate-checkout and confirm_booking_with_payment", async () => {
    const cricketId = await tracker.createResource({
      venueId,
      name: "Indoor Cricket Pitch",
      category: "Cricket Pitch",
      hourlyRate: 3000,
    });
    const snookerId = await tracker.createResource({
      venueId,
      name: "Standalone Snooker",
      category: "Snooker",
      hourlyRate: 900,
    });

    const { data: batExtra, error: extraErr } = await owner.client
      .from("venue_extras")
      .insert({
        venue_id: venueId,
        name: "Bat & Ball",
        price: 500,
        billing_type: "flat",
        scope: "selected_resources",
        is_active: true,
      })
      .select("id")
      .single();
    assert.equal(extraErr, null, extraErr?.message);

    const { error: linkErr } = await owner.client.from("resource_extras").insert({
      resource_id: cricketId,
      extra_id: batExtra!.id,
    });
    assert.equal(linkErr, null, linkErr?.message);

    const start = new Date(Date.now() + 120 * 60 * 60 * 1000).toISOString();
    const end = new Date(Date.now() + 121 * 60 * 60 * 1000).toISOString();

    const { data: snookerHoldId } = await customer.client.rpc("hold_resource_time", {
      p_resource_id: snookerId,
      p_user_id: customer.id,
      p_start_time: start,
      p_end_time: end,
    });
    tracker.holdIds.push(snookerHoldId!);

    const env = getLocalSupabaseEnv();
    const wrongExtraRes = await fetch(`${env.url}/functions/v1/initiate-checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.anonKey,
        Authorization: `Bearer ${customer.accessToken}`,
      },
      body: JSON.stringify({
        hold_id: snookerHoldId,
        extras: [{ extra_id: batExtra!.id, quantity: 1 }],
      }),
    });
    assert.equal(wrongExtraRes.status, 400);

    const { data: cricketHoldId, error: cricketHoldErr } = await customer.client.rpc(
      "hold_resource_time",
      {
        p_resource_id: cricketId,
        p_user_id: customer.id,
        p_start_time: start,
        p_end_time: end,
      },
    );
    assert.equal(cricketHoldErr, null, cricketHoldErr?.message);
    tracker.holdIds.push(cricketHoldId!);

    const okCheckoutRes = await fetch(`${env.url}/functions/v1/initiate-checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.anonKey,
        Authorization: `Bearer ${customer.accessToken}`,
      },
      body: JSON.stringify({
        hold_id: cricketHoldId,
        extras: [{ extra_id: batExtra!.id, quantity: 2 }],
      }),
    });
    const okPayload = (await okCheckoutRes.json()) as {
      booking_id?: string;
      amount?: number;
      error?: string;
    };
    assert.equal(okCheckoutRes.status, 200, okPayload.error);
    assert.equal(okPayload.amount, 4000);
    assert.ok(okPayload.booking_id);
    tracker.bookingIds.push(okPayload.booking_id);

    const { data: lines } = await admin
      .from("booking_extras")
      .select("quantity, line_total")
      .eq("booking_id", okPayload.booking_id);
    assert.equal(lines?.length, 1);
    assert.equal(lines?.[0].quantity, 2);
    assert.equal(Number(lines?.[0].line_total), 1000);

    const { error: settleErr } = await admin.rpc("confirm_booking_with_payment", {
      p_booking_id: okPayload.booking_id,
      p_gateway_ref: `GW-${crypto.randomUUID().slice(0, 8)}`,
      p_amount_paid: 4000,
    });
    assert.equal(settleErr, null, settleErr?.message);

    const { data: settledBooking } = await admin
      .from("bookings")
      .select("payment_status, total_charged")
      .eq("id", okPayload.booking_id)
      .single();
    assert.equal(settledBooking?.payment_status, "paid");
    assert.equal(Number(settledBooking?.total_charged), 4000);
  });

  it("enforces business_email and business_phone alongside operating_hours and active resources before publishing", async () => {
    const gatingVenueId = await tracker.createVenue({
      ownerId: owner.id,
      name: "Publish Gating Arena",
      status: "draft",
    });

    await tracker.createResource({
      venueId: gatingVenueId,
      name: "Gating Pitch",
      category: "Futsal",
      hourlyRate: 2000,
    });

    const validHours = {
      monday: { open: "09:00", close: "23:00" },
    };

    const { error: missingContactErr } = await owner.client
      .from("venues")
      .update({
        operating_hours: validHours,
        status: "published",
      })
      .eq("id", gatingVenueId);
    assert.ok(missingContactErr, "Expected publish without business_email and business_phone to fail");

    const { error: publishOkErr } = await owner.client
      .from("venues")
      .update({
        operating_hours: validHours,
        business_email: "arena@khel.pk",
        business_phone: "03001234567",
        status: "published",
      })
      .eq("id", gatingVenueId);
    assert.equal(publishOkErr, null, publishOkErr?.message);
  });
});
