import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { checkRateLimit, validateAntiSpam } from "@/lib/anti-spam"
import { sendApplicationReceivedEmail } from "@/lib/email/partner-emails"

const ipHits = new Map<string, number[]>()
const emailHits = new Map<string, number[]>()

const ONE_HOUR_MS = 60 * 60 * 1000
const ONE_DAY_MS = 24 * 60 * 60 * 1000

export async function POST(request: Request) {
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

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !key) {
      return NextResponse.json({ error: "Supabase is not configured." }, { status: 500 })
    }

    const supabase = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data, error } = await supabase
      .from("venue_applications")
      .insert({
        applicant_name: body.applicant_name,
        applicant_user_id: body.applicant_user_id ?? null,
        applicant_email: body.applicant_email ?? body.email,
        business_email: body.business_email ?? body.email,
        business_phone: body.business_phone ?? body.phone,
        email: body.email,
        phone: body.phone,
        business_whatsapp: body.business_whatsapp ?? null,
        cnic: null,
        venue_name: body.venue_name,
        primary_category: body.primary_category ?? null,
        description: body.description ?? null,
        city: body.city ?? null,
        venue_address: body.venue_address,
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
        verification_images: body.verification_images ?? [],
      })
      .select("id, venue_name, city")
      .single()

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || "Could not submit application." },
        { status: 400 },
      )
    }

    if (targetEmail) {
      const emailRes = await sendApplicationReceivedEmail({
        to: targetEmail,
        venueName: String(data.venue_name),
        city: data.city as string | null,
      })
      if (emailRes.status === "sent") {
        await supabase
          .from("venue_applications")
          .update({
            last_notified_status: "pending",
            last_notified_at: new Date().toISOString(),
          })
          .eq("id", data.id)
      }
    }

    return NextResponse.json({ id: data.id }, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid request." },
      { status: 400 },
    )
  }
}
