import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  sendApplicationApprovedEmail,
  sendApplicationReceivedEmail,
  sendApplicationRejectedEmail,
  type ResendLike,
} from "../../src/lib/email/partner-emails.ts";
import { checkRateLimit, validateAntiSpam } from "../../src/lib/anti-spam.ts";
import { FixtureTracker } from "./helpers/fixtures.ts";
import {
  createAdminClient,
  type TypedSupabaseClient,
} from "./helpers/supabase-env.ts";

describe("Anti-Spam Guards & Partner Lifecycle Emails", () => {
  let admin: TypedSupabaseClient;
  let tracker: FixtureTracker;

  before(() => {
    admin = createAdminClient();
    tracker = new FixtureTracker(admin);
  });

  after(async () => {
    await tracker.cleanup();
  });

  it("blocks duplicate pending applications and enforces 24h cooldown after rejection", async () => {
    const email = `spam.${crypto.randomUUID().slice(0, 8)}@khel-test.local`;

    const { data: first, error: firstErr } = await admin
      .from("venue_applications")
      .insert({
        applicant_name: "First Arena",
        applicant_email: email,
        email,
        phone: "03001234567",
        venue_name: "First Arena",
        venue_address: "Plot 1",
        verification_images: ["https://example.com/1.jpg"],
      })
      .select("id")
      .single();
    assert.equal(firstErr, null, firstErr?.message);
    tracker.applicationIds.push(first!.id);

    const { error: dupErr } = await admin.from("venue_applications").insert({
      applicant_name: "Dup Arena",
      applicant_email: email,
      email,
      phone: "03001234567",
      venue_name: "Dup Arena",
      venue_address: "Plot 2",
      verification_images: ["https://example.com/2.jpg"],
    });
    assert.ok(dupErr, "Expected duplicate pending email to be rejected");

    await admin
      .from("venue_applications")
      .update({ status: "rejected", rejection_reason: "Blurry photo" })
      .eq("id", first!.id);

    const { error: cooldownErr } = await admin.from("venue_applications").insert({
      applicant_name: "Cooldown Arena",
      applicant_email: email,
      email,
      phone: "03001234567",
      venue_name: "Cooldown Arena",
      venue_address: "Plot 3",
      verification_images: ["https://example.com/3.jpg"],
    });
    assert.ok(cooldownErr, "Expected 24h rejection cooldown to block immediate resubmit");
  });

  it("validates honeypot, minimum fill time, and IP/email rate limits", () => {
    assert.ok(validateAntiSpam({ company_fax: "123", submitted_after_ms: 5000 }));
    assert.ok(validateAntiSpam({ company_fax: "", submitted_after_ms: 1200 }));
    assert.equal(validateAntiSpam({ company_fax: "", submitted_after_ms: 5000 }), null);

    const ipMap = new Map<string, number[]>();
    const now = Date.now();
    assert.equal(checkRateLimit(ipMap, "1.2.3.4", 3, 3600_000, now), true);
    assert.equal(checkRateLimit(ipMap, "1.2.3.4", 3, 3600_000, now), true);
    assert.equal(checkRateLimit(ipMap, "1.2.3.4", 3, 3600_000, now), true);
    assert.equal(checkRateLimit(ipMap, "1.2.3.4", 3, 3600_000, now), false);
  });

  it("no-ops gracefully when RESEND_API_KEY is unset and dispatches mocked emails when set", async () => {
    const prevKey = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;

    const skipped = await sendApplicationReceivedEmail({
      to: "owner@khel.pk",
      venueName: "Test Arena",
      city: "Karachi",
    });
    assert.deepEqual(skipped, { status: "skipped", reason: "missing_api_key" });

    process.env.RESEND_API_KEY = "re_test_mock_key";
    const sentPayloads: Array<{ to: string; subject: string; html: string }> = [];
    const mockFactory = (): ResendLike => ({
      emails: {
        send: async (payload) => {
          sentPayloads.push(payload);
          return { data: { id: "msg_123" }, error: null };
        },
      },
    });

    const r1 = await sendApplicationReceivedEmail(
      { to: "owner@khel.pk", venueName: "Test Arena", city: "Karachi" },
      mockFactory,
    );
    const r2 = await sendApplicationApprovedEmail(
      { to: "owner@khel.pk", venueName: "Test Arena" },
      mockFactory,
    );
    const r3 = await sendApplicationRejectedEmail(
      { to: "owner@khel.pk", venueName: "Test Arena", reason: "Missing exterior sign" },
      mockFactory,
    );

    assert.equal(r1.status, "sent");
    assert.equal(r2.status, "sent");
    assert.equal(r3.status, "sent");
    assert.equal(sentPayloads.length, 3);
    assert.ok(sentPayloads[1].html.includes("/signup?email=owner%40khel.pk"));
    assert.ok(sentPayloads[2].html.includes("Missing exterior sign"));

    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
  });
});
