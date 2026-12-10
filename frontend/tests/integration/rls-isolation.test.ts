import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { FixtureTracker } from "./helpers/fixtures.ts";
import {
  createAdminClient,
  createAnonClient,
  provisionTestUser,
  type ProvisionedUser,
  type TypedSupabaseClient,
} from "./helpers/supabase-env.ts";

describe("Invariant 3: Multi-Tenant Venue & Resource RLS Isolation", () => {
  let admin: TypedSupabaseClient;
  let anon: TypedSupabaseClient;
  let tracker: FixtureTracker;

  let ownerA: ProvisionedUser;
  let staffA: ProvisionedUser;
  let ownerB: ProvisionedUser;
  let customer: ProvisionedUser;
  let platformAdmin: ProvisionedUser;

  let venueAId: string;
  let venueBId: string;
  let resourceAId: string;
  let resourceBId: string;
  let bookingAId: string;
  let bookingBId: string;
  let holdAId: string;
  let holdBId: string;
  let applicationId: string;

  before(async () => {
    admin = createAdminClient();
    anon = createAnonClient();
    tracker = new FixtureTracker(admin);

    [ownerA, staffA, ownerB, customer, platformAdmin] = await Promise.all([
      provisionTestUser(admin, { prefix: "rls-owner-a", role: "venue_owner" }),
      provisionTestUser(admin, { prefix: "rls-staff-a", role: "venue_staff" }),
      provisionTestUser(admin, { prefix: "rls-owner-b", role: "venue_owner" }),
      provisionTestUser(admin, { prefix: "rls-cust", role: "customer" }),
      provisionTestUser(admin, { prefix: "rls-admin", role: "admin" }),
    ]);
    tracker.userIds.push(ownerA.id, staffA.id, ownerB.id, customer.id, platformAdmin.id);

    venueAId = await tracker.createVenue({
      ownerId: ownerA.id,
      name: "Tenant A Draft Arena",
      status: "draft",
    });
    venueBId = await tracker.createVenue({
      ownerId: ownerB.id,
      name: "Tenant B Draft Arena",
      status: "draft",
    });

    const { error: teamError } = await admin.from("venue_team").insert({
      venue_id: venueAId,
      user_id: staffA.id,
      permissions: ["view_bookings", "manage_resources"],
    });
    assert.equal(teamError, null);

    resourceAId = await tracker.createResource({
      venueId: venueAId,
      name: "Tenant A Court 1",
      hourlyRate: 2500,
    });
    resourceBId = await tracker.createResource({
      venueId: venueBId,
      name: "Tenant B Court 1",
      hourlyRate: 3500,
    });

    const startTime = new Date(Date.now() + 60 * 60 * 60 * 1000).toISOString();
    const endTime = new Date(Date.now() + 61 * 60 * 60 * 1000).toISOString();

    const { data: bA, error: bAErr } = await admin
      .from("bookings")
      .insert({
        booking_ref: `KHEL-RLSA-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        customer_id: customer.id,
        venue_id: venueAId,
        resource_id: resourceAId,
        start_time: startTime,
        end_time: endTime,
        status: "confirmed",
        payment_status: "paid",
        total_charged: 2500,
        venue_payout_amount: 2500,
      })
      .select("id")
      .single();
    assert.equal(bAErr, null);
    assert.ok(bA);
    bookingAId = bA.id;
    tracker.bookingIds.push(bookingAId);

    const { data: bB, error: bBErr } = await admin
      .from("bookings")
      .insert({
        booking_ref: `KHEL-RLSB-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        customer_id: customer.id,
        venue_id: venueBId,
        resource_id: resourceBId,
        start_time: startTime,
        end_time: endTime,
        status: "confirmed",
        payment_status: "paid",
        total_charged: 3500,
        venue_payout_amount: 3500,
      })
      .select("id")
      .single();
    assert.equal(bBErr, null);
    assert.ok(bB);
    bookingBId = bB.id;
    tracker.bookingIds.push(bookingBId);

    const { data: hA, error: hAErr } = await admin
      .from("hold_logs")
      .insert({
        user_id: customer.id,
        resource_id: resourceAId,
        start_time: startTime,
        end_time: endTime,
      })
      .select("id")
      .single();
    assert.equal(hAErr, null);
    assert.ok(hA);
    holdAId = hA.id;
    tracker.holdIds.push(holdAId);

    const { data: hB, error: hBErr } = await admin
      .from("hold_logs")
      .insert({
        user_id: customer.id,
        resource_id: resourceBId,
        start_time: startTime,
        end_time: endTime,
      })
      .select("id")
      .single();
    assert.equal(hBErr, null);
    assert.ok(hB);
    holdBId = hB.id;
    tracker.holdIds.push(holdBId);

    const { data: appRow, error: appErr } = await admin
      .from("venue_applications")
      .insert({
        applicant_name: "Sensitive Applicant",
        email: `applicant-${crypto.randomUUID().slice(0, 6)}@khel-test.local`,
        phone: "+923001112233",
        venue_name: "Sensitive Venue",
        venue_address: "Clifton Block 4, Karachi",
        cnic: "42101-1234567-1",
        city: "Karachi",
        verification_images: ["https://res.cloudinary.com/demo/image/upload/cnic-front.jpg"],
      })
      .select("id")
      .single();
    assert.equal(appErr, null);
    assert.ok(appRow);
    applicationId = appRow.id;
    tracker.applicationIds.push(applicationId);
  });

  after(async () => {
    await tracker.cleanup();
  });

  it("allows venue_owner and venue_staff to read and manage only their own venue resources", async () => {
    for (const actor of [ownerA, staffA]) {
      const { data: ownResources, error: ownErr } = await actor.client
        .from("resources")
        .select("id")
        .in("id", [resourceAId, resourceBId]);

      assert.equal(ownErr, null);
      assert.deepEqual(
        ownResources?.map((r) => r.id),
        [resourceAId],
        `${actor.role} must only see Tenant A resource`,
      );

      const { data: created, error: createErr } = await actor.client
        .from("resources")
        .insert({
          venue_id: venueAId,
          name: `Added by ${actor.role}`,
          category: "Futsal",
          hourly_rate: 2800,
        })
        .select("id")
        .single();

      assert.equal(createErr, null, `${actor.role} should create resource in own venue`);
      assert.ok(created);
      tracker.resourceIds.push(created.id);

      const { error: crossInsertErr } = await actor.client.from("resources").insert({
        venue_id: venueBId,
        name: "Unauthorized Tenant B Resource",
        category: "Futsal",
        hourly_rate: 9999,
      });
      assert.ok(crossInsertErr, `${actor.role} must be denied inserting into Tenant B`);

      const { data: crossUpdateData } = await actor.client
        .from("resources")
        .update({ name: "Hijacked" })
        .eq("id", resourceBId)
        .select("id");
      assert.equal(crossUpdateData?.length ?? 0, 0);

      const { error: crossParentErr } = await actor.client.from("resources").insert({
        venue_id: venueAId,
        parent_id: resourceBId,
        name: "Cross-Tenant Parent Link",
        category: "Futsal",
        hourly_rate: 1000,
      });
      assert.ok(crossParentErr, `${actor.role} must not link parent_id to another tenant resource`);
    }
  });

  it("allows venue_owner and venue_staff to read/update only their own venue bookings", async () => {
    for (const actor of [ownerA, staffA]) {
      const { data: visibleBookings, error: selectErr } = await actor.client
        .from("bookings")
        .select("id")
        .in("id", [bookingAId, bookingBId]);

      assert.equal(selectErr, null);
      assert.deepEqual(
        visibleBookings?.map((b) => b.id),
        [bookingAId],
        `${actor.role} must only see Tenant A booking`,
      );

      const { data: updatedOwn, error: updateOwnErr } = await actor.client
        .from("bookings")
        .update({ status: "completed" })
        .eq("id", bookingAId)
        .select("id, status");

      assert.equal(updateOwnErr, null, `${actor.role} should update Tenant A booking`);
      assert.equal(updatedOwn?.length, 1);

      const { data: updatedCross } = await actor.client
        .from("bookings")
        .update({ status: "cancelled_by_venue" })
        .eq("id", bookingBId)
        .select("id");
      assert.equal(updatedCross?.length ?? 0, 0);

      const { error: crossResourceBookingErr } = await actor.client
        .from("bookings")
        .update({ resource_id: resourceBId })
        .eq("id", bookingAId);
      assert.ok(
        crossResourceBookingErr,
        `${actor.role} must not reassign booking resource_id to another tenant`,
      );
    }
  });

  it("allows venue_owner and venue_staff to read only their own venue hold_logs", async () => {
    for (const actor of [ownerA, staffA]) {
      const { data: visibleHolds, error: selectErr } = await actor.client
        .from("hold_logs")
        .select("id")
        .in("id", [holdAId, holdBId]);

      assert.equal(selectErr, null);
      assert.deepEqual(
        visibleHolds?.map((h) => h.id),
        [holdAId],
        `${actor.role} must only see Tenant A hold_logs`,
      );

      const { data: crossDelete } = await actor.client
        .from("hold_logs")
        .delete()
        .eq("id", holdBId)
        .select("id");
      assert.equal(crossDelete?.length ?? 0, 0);
    }
  });

  it("keeps venue_applications verification fields (cnic, verification_images) inaccessible to non-admin users", async () => {
    for (const [label, client] of [
      ["anon", anon],
      ["customer", customer.client],
      ["venue_owner", ownerA.client],
      ["venue_staff", staffA.client],
    ] as const) {
      const { data } = await client
        .from("venue_applications")
        .select("id, cnic, verification_images")
        .eq("id", applicationId);

      assert.equal(
        data?.length ?? 0,
        0,
        `Non-admin (${label}) must not read venue_applications verification fields`,
      );
    }

    const { data: adminRows, error: adminErr } = await platformAdmin.client
      .from("venue_applications")
      .select("id, cnic, verification_images")
      .eq("id", applicationId);

    assert.equal(adminErr, null);
    assert.equal(adminRows?.length, 1);
    assert.equal(adminRows?.[0]?.cnic, "42101-1234567-1");
    assert.equal(adminRows?.[0]?.verification_images?.length, 1);
  });
});
