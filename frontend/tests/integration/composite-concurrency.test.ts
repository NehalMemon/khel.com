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

describe("Invariant 1: Composite Resource Concurrency (public.hold_resource_time)", () => {
  let admin: TypedSupabaseClient;
  let tracker: FixtureTracker;
  let owner: ProvisionedUser;
  let customers: ProvisionedUser[] = [];
  let venueId: string;
  let parentResourceId: string;
  let childResourceId: string;
  let standaloneResourceId: string;

  before(async () => {
    admin = createAdminClient();
    tracker = new FixtureTracker(admin);

    owner = await provisionTestUser(admin, {
      prefix: "conc-owner",
      role: "venue_owner",
    });
    tracker.userIds.push(owner.id);

    customers = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        provisionTestUser(admin, {
          prefix: `conc-cust-${idx}`,
          role: "customer",
        }),
      ),
    );
    for (const c of customers) {
      tracker.userIds.push(c.id);
    }

    venueId = await tracker.createVenue({
      ownerId: owner.id,
      name: "Concurrency Arena",
      status: "published",
    });

    parentResourceId = await tracker.createResource({
      venueId,
      name: "Full Arena (Parent)",
      category: "Futsal",
      hourlyRate: 6000,
      isZone: true,
    });

    childResourceId = await tracker.createResource({
      venueId,
      name: "Half Pitch A (Child)",
      category: "Futsal",
      hourlyRate: 3000,
      parentId: parentResourceId,
    });

    standaloneResourceId = await tracker.createResource({
      venueId,
      name: "Standalone Court",
      category: "Badminton",
      hourlyRate: 1500,
    });
  });

  after(async () => {
    await tracker.cleanup();
  });

  it("allows exactly 1 hold out of 10 concurrent Promise.all requests on the same resource_id", async () => {
    const startTime = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const endTime = new Date(Date.now() + 25 * 60 * 60 * 1000).toISOString();

    const results = await Promise.all(
      customers.map((customer) =>
        customer.client.rpc("hold_resource_time", {
          p_resource_id: standaloneResourceId,
          p_user_id: customer.id,
          p_start_time: startTime,
          p_end_time: endTime,
        }),
      ),
    );

    const successes = results.filter((r) => !r.error && typeof r.data === "string");
    const failures = results.filter((r) => Boolean(r.error));

    assert.equal(successes.length, 1, `Expected 1 success, got ${successes.length}`);
    assert.equal(failures.length, 9, `Expected 9 failures, got ${failures.length}`);
    for (const failure of failures) {
      assert.match(
        failure.error?.message ?? "",
        /not available/i,
        `Unexpected error message: ${failure.error?.message}`,
      );
    }

    const { data: logs, error: logsError } = await admin
      .from("hold_logs")
      .select("id")
      .eq("resource_id", standaloneResourceId)
      .eq("start_time", startTime)
      .eq("end_time", endTime);

    assert.equal(logsError, null);
    assert.equal(logs?.length, 1);
  });

  it("serializes concurrent Promise.all requests across parent and child resources so only 1 succeeds", async () => {
    const startTime = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const endTime = new Date(Date.now() + 49 * 60 * 60 * 1000).toISOString();

    const results = await Promise.all(
      customers.map((customer, idx) =>
        customer.client.rpc("hold_resource_time", {
          p_resource_id: idx % 2 === 0 ? parentResourceId : childResourceId,
          p_user_id: customer.id,
          p_start_time: startTime,
          p_end_time: endTime,
        }),
      ),
    );

    const successes = results.filter((r) => !r.error && typeof r.data === "string");
    const failures = results.filter((r) => Boolean(r.error));

    assert.equal(
      successes.length,
      1,
      `Expected exactly 1 hold across parent+child race, got ${successes.length}`,
    );
    assert.equal(failures.length, 9);
    for (const failure of failures) {
      assert.match(failure.error?.message ?? "", /not available/i);
    }

    const { data: logs, error: logsError } = await admin
      .from("hold_logs")
      .select("id")
      .in("resource_id", [parentResourceId, childResourceId])
      .eq("start_time", startTime)
      .eq("end_time", endTime);

    assert.equal(logsError, null);
    assert.equal(logs?.length, 1);
  });

  it("blocks holding a parent resource while its child is held, and blocks child while parent is held", async () => {
    const window1Start = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
    const window1End = new Date(Date.now() + 73 * 60 * 60 * 1000).toISOString();

    const childHold = await customers[0].client.rpc("hold_resource_time", {
      p_resource_id: childResourceId,
      p_user_id: customers[0].id,
      p_start_time: window1Start,
      p_end_time: window1End,
    });
    assert.equal(childHold.error, null);

    const parentAttempt = await customers[1].client.rpc("hold_resource_time", {
      p_resource_id: parentResourceId,
      p_user_id: customers[1].id,
      p_start_time: window1Start,
      p_end_time: window1End,
    });
    assert.ok(parentAttempt.error, "Holding parent while child is held must fail");
    assert.match(parentAttempt.error.message, /not available/i);

    const window2Start = new Date(Date.now() + 96 * 60 * 60 * 1000).toISOString();
    const window2End = new Date(Date.now() + 97 * 60 * 60 * 1000).toISOString();

    const parentHold = await customers[0].client.rpc("hold_resource_time", {
      p_resource_id: parentResourceId,
      p_user_id: customers[0].id,
      p_start_time: window2Start,
      p_end_time: window2End,
    });
    assert.equal(parentHold.error, null);

    const childAttempt = await customers[1].client.rpc("hold_resource_time", {
      p_resource_id: childResourceId,
      p_user_id: customers[1].id,
      p_start_time: window2Start,
      p_end_time: window2End,
    });
    assert.ok(childAttempt.error, "Holding child while parent is held must fail");
    assert.match(childAttempt.error.message, /not available/i);
  });

  it("allows subsequent holds once an earlier hold is past app_config.hold_expiry_minutes", async () => {
    const { data: config, error: configError } = await admin
      .from("app_config")
      .select("hold_expiry_minutes")
      .eq("id", 1)
      .single();

    assert.equal(configError, null);
    const expiryMinutes = config?.hold_expiry_minutes ?? 5;

    const startTime = new Date(Date.now() + 120 * 60 * 60 * 1000).toISOString();
    const endTime = new Date(Date.now() + 121 * 60 * 60 * 1000).toISOString();

    const firstHold = await customers[0].client.rpc("hold_resource_time", {
      p_resource_id: childResourceId,
      p_user_id: customers[0].id,
      p_start_time: startTime,
      p_end_time: endTime,
    });
    assert.equal(firstHold.error, null);
    assert.ok(firstHold.data);

    const expiredAt = new Date(Date.now() - (expiryMinutes + 2) * 60 * 1000).toISOString();
    const { error: backdateError } = await admin
      .from("hold_logs")
      .update({ created_at: expiredAt })
      .eq("id", firstHold.data);
    assert.equal(backdateError, null);

    const secondHold = await customers[1].client.rpc("hold_resource_time", {
      p_resource_id: parentResourceId,
      p_user_id: customers[1].id,
      p_start_time: startTime,
      p_end_time: endTime,
    });
    assert.equal(
      secondHold.error,
      null,
      `Expired hold should not block subsequent hold: ${secondHold.error?.message}`,
    );
    assert.ok(secondHold.data);
    assert.notEqual(secondHold.data, firstHold.data);
  });

  it("rejects anonymous callers on hold_resource_time", async () => {
    const anon = createAnonClient();
    const startTime = new Date(Date.now() + 144 * 60 * 60 * 1000).toISOString();
    const endTime = new Date(Date.now() + 145 * 60 * 60 * 1000).toISOString();

    const anonHold = await anon.rpc("hold_resource_time", {
      p_resource_id: standaloneResourceId,
      p_user_id: customers[0].id,
      p_start_time: startTime,
      p_end_time: endTime,
    });

    assert.ok(anonHold.error, "Anonymous caller must not be allowed to invoke hold_resource_time");
  });
});
