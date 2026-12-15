import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { FixtureTracker } from "./helpers/fixtures.ts";
import {
  createAdminClient,
  provisionTestUser,
  type ProvisionedUser,
  type TypedSupabaseClient,
} from "./helpers/supabase-env.ts";

describe("Partner Venue Setup: Nested Resources & Publish Gating", () => {
  let admin: TypedSupabaseClient;
  let tracker: FixtureTracker;
  let ownerA: ProvisionedUser;
  let ownerB: ProvisionedUser;
  let customer: ProvisionedUser;
  let venueAId: string;
  let venueBId: string;

  before(async () => {
    admin = createAdminClient();
    tracker = new FixtureTracker(admin);

    [ownerA, ownerB, customer] = await Promise.all([
      provisionTestUser(admin, { prefix: "setup-owner-a", role: "venue_owner" }),
      provisionTestUser(admin, { prefix: "setup-owner-b", role: "venue_owner" }),
      provisionTestUser(admin, { prefix: "setup-cust", role: "customer" }),
    ]);
    tracker.userIds.push(ownerA.id, ownerB.id, customer.id);

    venueAId = await tracker.createVenue({
      ownerId: ownerA.id,
      name: "Setup Draft Arena A",
      status: "draft",
    });
    venueBId = await tracker.createVenue({
      ownerId: ownerB.id,
      name: "Setup Draft Arena B",
      status: "draft",
    });
  });

  after(async () => {
    await tracker.cleanup();
  });

  it("rejects publishing a draft venue without valid operating_hours or active resources, then allows publish once met", async () => {
    const { error: clearHoursErr } = await ownerA.client
      .from("venues")
      .update({ operating_hours: {} })
      .eq("id", venueAId);
    assert.equal(clearHoursErr, null);

    const { error: publishNoHoursErr } = await ownerA.client
      .from("venues")
      .update({
        status: "published",
        business_email: "setup@khel.pk",
        business_phone: "03001234567",
      })
      .eq("id", venueAId);
    assert.ok(publishNoHoursErr, "Publishing without operating_hours must fail");

    const { error: setHoursErr } = await ownerA.client
      .from("venues")
      .update({
        operating_hours: {
          monday: { open: "09:00", close: "22:00" },
          tuesday: { open: "09:00", close: "22:00" },
        },
      })
      .eq("id", venueAId);
    assert.equal(setHoursErr, null);

    const { error: publishNoResourcesErr } = await ownerA.client
      .from("venues")
      .update({
        status: "published",
        business_email: "setup@khel.pk",
        business_phone: "03001234567",
      })
      .eq("id", venueAId);
    assert.ok(publishNoResourcesErr, "Publishing without active resources must fail");

    const { data: inactiveRes, error: inactiveErr } = await ownerA.client
      .from("resources")
      .insert({
        venue_id: venueAId,
        name: "Inactive Court",
        category: "Futsal",
        hourly_rate: 2500,
        is_active: false,
      })
      .select("id")
      .single();
    assert.equal(inactiveErr, null);
    assert.ok(inactiveRes);
    tracker.resourceIds.push(inactiveRes.id);

    const { error: publishInactiveOnlyErr } = await ownerA.client
      .from("venues")
      .update({
        status: "published",
        business_email: "setup@khel.pk",
        business_phone: "03001234567",
      })
      .eq("id", venueAId);
    assert.ok(publishInactiveOnlyErr, "Publishing with only inactive resources must fail");

    const { data: activeRes, error: activeErr } = await ownerA.client
      .from("resources")
      .insert({
        venue_id: venueAId,
        name: "Main Pitch",
        category: "Futsal",
        hourly_rate: 4000,
        is_active: true,
        metadata: { capacity: 10 },
      })
      .select("id")
      .single();
    assert.equal(activeErr, null);
    assert.ok(activeRes);
    tracker.resourceIds.push(activeRes.id);

    const { data: publishedVenue, error: publishOkErr } = await ownerA.client
      .from("venues")
      .update({
        status: "published",
        business_email: "setup@khel.pk",
        business_phone: "03001234567",
      })
      .eq("id", venueAId)
      .select("id, status")
      .single();
    assert.equal(publishOkErr, null, `Publishing with valid prerequisites failed: ${publishOkErr?.message}`);
    assert.equal(publishedVenue?.status, "published");

    const { error: clearPublishedHoursErr } = await ownerA.client
      .from("venues")
      .update({ operating_hours: {} })
      .eq("id", venueAId);
    assert.ok(clearPublishedHoursErr, "Clearing operating_hours on a published venue must fail");

    const { error: deactivateLastErr } = await ownerA.client
      .from("resources")
      .update({ is_active: false })
      .eq("id", activeRes.id);
    assert.ok(deactivateLastErr, "Deactivating the last active resource of a published venue must fail");

    const { error: directInsertPublishedErr } = await ownerA.client.from("venues").insert({
      owner_id: ownerA.id,
      name: "Bypass Attempt",
      slug: `bypass-${crypto.randomUUID().slice(0, 8)}`,
      address: "Test",
      coordinates: "POINT(67.0673 24.8825)",
      status: "published",
      operating_hours: {},
    });
    assert.ok(directInsertPublishedErr, "Direct INSERT with status='published' must fail");

    const { error: mixedHoursErr } = await ownerA.client
      .from("venues")
      .update({
        operating_hours: {
          monday: { open: "09:00", close: "22:00" },
          tuesday: "invalid-day",
        },
      })
      .eq("id", venueAId);
    assert.ok(mixedHoursErr, "Mixed valid+invalid operating_hours must be rejected");
  });

  it("supports nested parent/child resource tree CRUD and rejects cross-tenant mutations", async () => {
    const { data: parent, error: parentErr } = await ownerA.client
      .from("resources")
      .insert({
        venue_id: venueAId,
        name: "VIP Gaming Zone",
        category: "Gaming",
        hourly_rate: 5000,
        is_zone: true,
        metadata: { capacity: 8 },
      })
      .select("id, parent_id")
      .single();
    assert.equal(parentErr, null);
    assert.ok(parent);
    assert.equal(parent.parent_id, null);
    tracker.resourceIds.push(parent.id);

    const { data: child, error: childErr } = await ownerA.client
      .from("resources")
      .insert({
        venue_id: venueAId,
        parent_id: parent.id,
        name: "VIP PC 1",
        category: "Gaming",
        hourly_rate: 1000,
        metadata: { capacity: 1 },
      })
      .select("id, parent_id")
      .single();
    assert.equal(childErr, null);
    assert.ok(child);
    assert.equal(child.parent_id, parent.id);
    tracker.resourceIds.push(child.id);

    const { data: updatedChild, error: updateErr } = await ownerA.client
      .from("resources")
      .update({ hourly_rate: 1200, metadata: { capacity: 2 } })
      .eq("id", child.id)
      .select("hourly_rate, metadata")
      .single();
    assert.equal(updateErr, null);
    assert.equal(Number(updatedChild?.hourly_rate), 1200);

    const { error: crossInsertErr } = await ownerB.client.from("resources").insert({
      venue_id: venueAId,
      name: "Cross-Tenant Resource",
      category: "Gaming",
      hourly_rate: 500,
    });
    assert.ok(crossInsertErr, "Another venue_owner must not insert into Venue A");

    const { data: crossUpdateData } = await ownerB.client
      .from("resources")
      .update({ hourly_rate: 1 })
      .eq("id", child.id)
      .select("id");
    assert.equal(crossUpdateData?.length ?? 0, 0);

    const { data: crossDeleteData } = await ownerB.client
      .from("resources")
      .delete()
      .eq("id", child.id)
      .select("id");
    assert.equal(crossDeleteData?.length ?? 0, 0);

    const { error: custInsertErr } = await customer.client.from("resources").insert({
      venue_id: venueBId,
      name: "Customer Resource",
      category: "Futsal",
      hourly_rate: 500,
    });
    assert.ok(custInsertErr, "Customer must not insert resources");

    const { error: selfCycleErr } = await ownerA.client
      .from("resources")
      .update({ parent_id: parent.id })
      .eq("id", parent.id);
    assert.ok(selfCycleErr, "Self-referential parent_id must be rejected");

    const { error: twoNodeCycleErr } = await ownerA.client
      .from("resources")
      .update({ parent_id: child.id })
      .eq("id", parent.id);
    assert.ok(twoNodeCycleErr, "Two-node parent_id cycle must be rejected");

    const { error: deleteParentErr } = await ownerA.client
      .from("resources")
      .delete()
      .eq("id", parent.id);
    assert.equal(deleteParentErr, null);

    const { data: remainingChild } = await admin
      .from("resources")
      .select("id")
      .eq("id", child.id);
    assert.equal(remainingChild?.length ?? 0, 0, "Deleting parent must cascade to child");
  });
});
