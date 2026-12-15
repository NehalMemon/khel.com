import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { FixtureTracker } from "./helpers/fixtures.ts";
import {
  createAdminClient,
  provisionTestUser,
  type ProvisionedUser,
  type TypedSupabaseClient,
} from "./helpers/supabase-env.ts";

describe("Phase B: RAM RBAC, Manual Discount Gating, and Immutable Audit Logs", () => {
  let admin: TypedSupabaseClient;
  let tracker: FixtureTracker;
  let owner: ProvisionedUser;
  let floorOp: ProvisionedUser;
  let cashier: ProvisionedUser;
  let customer: ProvisionedUser;
  let branchAId: string;
  let branchBId: string;
  let resourceAId: string;

  before(async () => {
    admin = createAdminClient();
    tracker = new FixtureTracker(admin);

    owner = await provisionTestUser(admin, { prefix: "ram-owner", role: "venue_owner" });
    floorOp = await provisionTestUser(admin, { prefix: "ram-floor", role: "venue_staff" });
    cashier = await provisionTestUser(admin, { prefix: "ram-cash", role: "venue_staff" });
    customer = await provisionTestUser(admin, { prefix: "ram-cust", role: "customer" });
    tracker.userIds.push(owner.id, floorOp.id, cashier.id, customer.id);

    branchAId = await tracker.createVenue({
      ownerId: owner.id,
      name: "RAM Branch A",
      status: "published",
    });
    branchBId = await tracker.createVenue({
      ownerId: owner.id,
      name: "RAM Branch B",
      status: "published",
    });

    resourceAId = await tracker.createResource({
      venueId: branchAId,
      name: "RAM Pitch 1",
      category: "Futsal",
      hourlyRate: 2000,
    });
  });

  after(async () => {
    await tracker.cleanup();
  });

  it("enforces preset and custom role permissions per branch via has_venue_permission", async () => {
    const { data: presets } = await admin
      .from("venue_roles")
      .select("id, slug")
      .is("venue_id", null);

    const floorRole = presets?.find((r) => r.slug === "floor-operator");
    const cashierRole = presets?.find((r) => r.slug === "cashier");
    assert.ok(floorRole && cashierRole);

    const { error: addFloorErr } = await owner.client.from("venue_members").insert({
      venue_id: branchAId,
      user_id: floorOp.id,
      role_id: floorRole.id,
      invited_by: owner.id,
    });
    assert.equal(addFloorErr, null, addFloorErr?.message);

    const { error: addCashierErr } = await owner.client.from("venue_members").insert({
      venue_id: branchAId,
      user_id: cashier.id,
      role_id: cashierRole.id,
      invited_by: owner.id,
    });
    assert.equal(addCashierErr, null, addCashierErr?.message);

    const { data: floorMaint } = await floorOp.client.rpc("has_venue_permission", {
      p_venue_id: branchAId,
      p_permission: "toggle_maintenance",
    });
    assert.equal(floorMaint, true);

    const { data: floorDiscount } = await floorOp.client.rpc("has_venue_permission", {
      p_venue_id: branchAId,
      p_permission: "apply_manual_discount",
    });
    assert.equal(floorDiscount, false);

    const { data: floorBranchB } = await floorOp.client.rpc("has_venue_permission", {
      p_venue_id: branchBId,
      p_permission: "toggle_maintenance",
    });
    assert.equal(floorBranchB, false);

    const { data: customRole, error: customErr } = await owner.client
      .from("venue_roles")
      .insert({
        venue_id: branchAId,
        name: "Auditor",
        slug: "auditor",
        is_system_preset: false,
        permissions: ["view_logs", "view_analytics"],
      })
      .select("id")
      .single();
    assert.equal(customErr, null, customErr?.message);
    assert.ok(customRole?.id);
  });

  it("blocks manual_discount_amount > 0 for staff without apply_manual_discount and allows it for Cashier", async () => {
    const start = new Date(Date.now() + 72 * 3600_000).toISOString();
    const end = new Date(Date.now() + 73 * 3600_000).toISOString();

    const { error: deniedErr } = await floorOp.client.from("bookings").insert({
      booking_ref: `DISC-NO-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      customer_id: customer.id,
      venue_id: branchAId,
      resource_id: resourceAId,
      start_time: start,
      end_time: end,
      status: "confirmed",
      payment_status: "pending",
      total_charged: 1500,
      venue_payout_amount: 1350,
      manual_discount_amount: 500,
    });
    assert.ok(deniedErr, "Expected Floor Operator manual discount insert to be rejected");

    const { data: allowedBooking, error: allowedErr } = await cashier.client
      .from("bookings")
      .insert({
        booking_ref: `DISC-OK-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        customer_id: customer.id,
        venue_id: branchAId,
        resource_id: resourceAId,
        start_time: start,
        end_time: end,
        status: "confirmed",
        payment_status: "pending",
        total_charged: 1500,
        venue_payout_amount: 1350,
        manual_discount_amount: 500,
      })
      .select("id")
      .single();
    assert.equal(allowedErr, null, allowedErr?.message);
    tracker.bookingIds.push(allowedBooking!.id);
  });

  it("writes immutable audit logs on role/maintenance/discount events and blocks UPDATE/DELETE", async () => {
    const { error: maintErr } = await floorOp.client
      .from("resources")
      .update({ operational_status: "maintenance" })
      .eq("id", resourceAId);
    assert.equal(maintErr, null, maintErr?.message);

    const { data: logs, error: logsErr } = await owner.client
      .from("venue_audit_logs")
      .select("id, action")
      .eq("venue_id", branchAId);
    assert.equal(logsErr, null, logsErr?.message);

    const actions = new Set((logs ?? []).map((l) => l.action));
    assert.ok(actions.has("member.added"));
    assert.ok(actions.has("role.created"));
    assert.ok(actions.has("resource.status_changed"));
    assert.ok(actions.has("booking.discount_applied"));

    const targetLogId = logs![0].id;
    const { data: updatedRows } = await owner.client
      .from("venue_audit_logs")
      .update({ action: "tampered" })
      .eq("id", targetLogId)
      .select("id");
    assert.equal(updatedRows?.length ?? 0, 0);

    const { data: deletedRows } = await owner.client
      .from("venue_audit_logs")
      .delete()
      .eq("id", targetLogId)
      .select("id");
    assert.equal(deletedRows?.length ?? 0, 0);
  });
});
