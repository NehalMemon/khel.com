import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { checkRateLimit, validateAntiSpam } from "@/lib/anti-spam"
import { sendApplicationVerificationEmail } from "@/lib/email/partner-emails"
import {
  createSupabaseAdminClient,
  createSupabaseCallerClient,
  getMissingConfigResponse,
} from "@/lib/supabase-admin"

const ipHits = new Map<string, number[]>()
const emailHits = new Map<string, number[]>()

const ONE_HOUR_MS = 60 * 60 * 1000
const ONE_DAY_MS = 24 * 60 * 60 * 1000

export async function POST(request: Request) {
  const referenceId = crypto.randomUUID()
  try {
    const body = (await request.json()) as Record<string, unknown>

    const spamError = validateAntiSpam(body)
    if (spamError) {
      return NextResponse.json({ error: spamError }, { status: 400 })
    }

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown"
    const targetEmail = String(body.applicant_email ?? body.email ?? "")
      .trim()
      .toLowerCase()

    if (!checkRateLimit(ipHits, ip, 3, ONE_HOUR_MS)) {
      return NextResponse.json(
        { error: "Too many applications from this network. Please try again in an hour." },
        { status: 429 },
      )
    }
    if (targetEmail && !checkRateLimit(emailHits, targetEmail, 2, ONE_DAY_MS)) {
      return NextResponse.json(
        { error: "Too many applications for this email today. Please try again tomorrow." },
        { status: 429 },
      )
    }

    const supabase = createSupabaseAdminClient() ?? createSupabaseCallerClient("")
    if (!supabase) {
      return getMissingConfigResponse(referenceId, "partner/applications", false)
    }

    const rawToken = crypto.randomBytes(32).toString("base64url")
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex")
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()

    const { data, error } = await supabase
      .from("venue_applications")
      .insert({
        applicant_name: String(body.applicant_name ?? ""),
        applicant_user_id: typeof body.applicant_user_id === "string" ? body.applicant_user_id : null,
        applicant_email: String(body.applicant_email ?? body.email ?? ""),
        business_email: String(body.business_email ?? body.email ?? ""),
        business_phone: String(body.business_phone ?? body.phone ?? ""),
        email: String(body.email ?? ""),
        phone: String(body.phone ?? ""),
        business_whatsapp: typeof body.business_whatsapp === "string" ? body.business_whatsapp : null,
        cnic: null,
        venue_name: String(body.venue_name ?? ""),
        primary_category: typeof body.primary_category === "string" ? body.primary_category : null,
        description: typeof body.description === "string" ? body.description : null,
        city: typeof body.city === "string" ? body.city : null,
        venue_address: String(body.venue_address ?? ""),
        latitude: typeof body.latitude === "number" ? body.latitude : null,
        longitude: typeof body.longitude === "number" ? body.longitude : null,
        verification_images: Array.isArray(body.verification_images)
          ? body.verification_images.filter((v): v is string => typeof v === "string")
          : [],
        status: "awaiting_email_verification",
        verification_token_hash: tokenHash,
        verification_expires_at: expiresAt,
      })
      .select("id, venue_name")
      .single()

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || "Could not submit application." },
        { status: 400 },
      )
    }

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "")
    const verifyUrl = `${appUrl}/partner/verify?id=${encodeURIComponent(data.id)}&token=${encodeURIComponent(rawToken)}`

    if (targetEmail) {
      await sendApplicationVerificationEmail({
        to: targetEmail,
        venueName: String(data.venue_name),
        verifyUrl,
      })
    }

    const devVerifyUrl =
      process.env.NODE_ENV !== "production" && !process.env.RESEND_API_KEY?.trim()
        ? verifyUrl
        : undefined

    return NextResponse.json(
      {
        id: data.id,
        applicationId: data.id,
        email: targetEmail,
        ...(devVerifyUrl ? { devVerifyUrl } : {}),
      },
      { status: 201 },
    )
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid request." },
      { status: 400 },
    )
  }
}
