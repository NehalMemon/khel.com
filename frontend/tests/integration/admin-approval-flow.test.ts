import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { FixtureTracker } from "./helpers/fixtures.ts";
import {
  createAdminClient,
  provisionTestUser,
  type ProvisionedUser,
  type TypedSupabaseClient,
} from "./helpers/supabase-env.ts";

describe("Platform Admin RAM & Venue Approval Flow", () => {
  let admin: TypedSupabaseClient;
  let tracker: FixtureTracker;
  let reviewer: ProvisionedUser;
  let supportAdmin: ProvisionedUser;
  let applicant1: ProvisionedUser;
  let applicant2: ProvisionedUser;
  let customer: ProvisionedUser;

  before(async () => {
    admin = createAdminClient();
    tracker = new FixtureTracker(admin);

    reviewer = await provisionTestUser(admin, { prefix: "adm-rev", role: "customer" });
    supportAdmin = await provisionTestUser(admin, { prefix: "adm-sup", role: "customer" });
    applicant1 = await provisionTestUser(admin, { prefix: "adm-app1", role: "customer" });
    applicant2 = await provisionTestUser(admin, { prefix: "adm-app2", role: "customer" });
    customer = await provisionTestUser(admin, { prefix: "adm-cust", role: "customer" });
    tracker.userIds.push(
      reviewer.id,
      supportAdmin.id,
      applicant1.id,
      applicant2.id,
      customer.id,
    );

    const { data: roles } = await admin
      .from("platform_admin_roles")
      .select("id, slug");
    const revRole = roles?.find((r) => r.slug === "verification_reviewer");
    const supRole = roles?.find((r) => r.slug === "platform_support");
    assert.ok(revRole && supRole);

    await admin.from("platform_admins").insert([
      { user_id: reviewer.id, role_id: revRole.id },
      { user_id: supportAdmin.id, role_id: supRole.id },
    ]);
  });

  after(async () => {
    await tracker.cleanup();
  });

  it("blocks non-admins and admins lacking review_applications, then atomically approves with coordinates and audit log", async () => {
    const { data: app, error: appErr } = await admin
      .from("venue_applications")
      .insert({
        applicant_name: "Approval Test Arena",
        email: applicant1.email,
        phone: "02134567890",
        business_whatsapp: "03001234567",
        venue_name: "Approval Test Arena",
        primary_category: "Padel",
        description: "Indoor padel courts with floodlights and parking.",
        city: "Karachi",
        venue_address: "Plot 12, Clifton Block 5",
        latitude: 24.8138,
        longitude: 67.0299,
        verification_images: ["https://example.com/photo1.jpg"],
      })
      .select("id")
      .single();
    assert.equal(appErr, null, appErr?.message);
    tracker.applicationIds.push(app!.id);

    const { error: custErr } = await customer.client.rpc("approve_venue_application", {
      p_application_id: app!.id,
    });
    assert.ok(custErr, "Expected customer to be blocked from approving");

    const { error: supErr } = await supportAdmin.client.rpc("approve_venue_application", {
      p_application_id: app!.id,
    });
    assert.ok(supErr, "Expected Platform Support without review_applications to be blocked");

    const { data: venueId, error: revErr } = await reviewer.client.rpc(
      "approve_venue_application",
      {
        p_application_id: app!.id,
        p_notes: "Verified exterior and coordinates",
      },
    );
    assert.equal(revErr, null, revErr?.message);
    assert.ok(venueId);
    tracker.venueIds.push(venueId);

    const { data: venue } = await admin
      .from("venues")
      .select("owner_id, latitude, longitude, business_email, business_phone, status")
      .eq("id", venueId)
      .single();
    assert.equal(venue?.owner_id, applicant1.id);
    assert.equal(venue?.latitude, 24.8138);
    assert.equal(venue?.longitude, 67.0299);
    assert.equal(venue?.business_email, applicant1.email);
    assert.equal(venue?.business_phone, "02134567890");
    assert.equal(venue?.status, "draft");

    const { data: logs } = await reviewer.client
      .from("platform_audit_logs")
      .select("action, target_id")
      .eq("target_id", app!.id);
    assert.equal(logs?.[0]?.action, "application.approved");
  });

  it("rejects application with reason and leaves applicant without any owned venue", async () => {
    const { data: app2 } = await admin
      .from("venue_applications")
      .insert({
        applicant_name: "Rejected Arena",
        email: applicant2.email,
        phone: "03009998877",
        venue_name: "Rejected Arena",
        venue_address: "Plot 99",
        verification_images: ["https://example.com/photo2.jpg"],
      })
      .select("id")
      .single();
    tracker.applicationIds.push(app2!.id);

    const { error: rejErr } = await reviewer.client.rpc("reject_venue_application", {
      p_application_id: app2!.id,
      p_reason: "Blurry exterior photo",
    });
    assert.equal(rejErr, null, rejErr?.message);

    const { data: updatedApp } = await admin
      .from("venue_applications")
      .select("status, rejection_reason")
      .eq("id", app2!.id)
      .single();
    assert.equal(updatedApp?.status, "rejected");
    assert.equal(updatedApp?.rejection_reason, "Blurry exterior photo");

    const { data: venues } = await admin
      .from("venues")
      .select("id")
      .eq("owner_id", applicant2.id);
    assert.equal(venues?.length ?? 0, 0);
  });

  it("approves application without an existing user profile and auto-claims ownership on signup", async () => {
    const futureEmail = `unclaimed.${crypto.randomUUID().slice(0, 8)}@khel-test.local`;
    const { data: app3, error: app3Err } = await admin
      .from("venue_applications")
      .insert({
        applicant_name: "Unclaimed Arena",
        applicant_email: futureEmail,
        email: futureEmail,
        business_email: "desk@unclaimed.pk",
        business_phone: "02134567890",
        phone: "02134567890",
        venue_name: "Unclaimed Arena",
        venue_address: "Plot 77, Gulshan",
        verification_images: ["https://example.com/photo3.jpg"],
      })
      .select("id")
      .single();
    assert.equal(app3Err, null, app3Err?.message);
    tracker.applicationIds.push(app3!.id);

    const { data: venueId, error: approveErr } = await reviewer.client.rpc(
      "approve_venue_application",
      { p_application_id: app3!.id },
    );
    assert.equal(approveErr, null, approveErr?.message);
    assert.ok(venueId);
    tracker.venueIds.push(venueId);

    const { data: pendingVenue } = await admin
      .from("venues")
      .select("owner_id, pending_owner_email, business_email")
      .eq("id", venueId)
      .single();
    assert.equal(pendingVenue?.owner_id, null);
    assert.equal(pendingVenue?.pending_owner_email, futureEmail);
    assert.equal(pendingVenue?.business_email, "desk@unclaimed.pk");

    const { data: createdAuth, error: authErr } = await admin.auth.admin.createUser({
      email: futureEmail,
      password: "TestPassword123!",
      email_confirm: true,
    });
    assert.equal(authErr, null, authErr?.message);
    tracker.userIds.push(createdAuth.user!.id);

    const { data: claimedVenue } = await admin
      .from("venues")
      .select("owner_id, pending_owner_email")
      .eq("id", venueId)
      .single();
    assert.equal(claimedVenue?.owner_id, createdAuth.user!.id);
    assert.equal(claimedVenue?.pending_owner_email, null);
  });
});
