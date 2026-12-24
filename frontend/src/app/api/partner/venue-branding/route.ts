import { NextResponse } from "next/server"
import { requireAuthenticatedUser } from "@/lib/supabase-admin"
import { readVenueImages, withVenueImages } from "@/lib/utils"

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"])
const MAX_BYTES = 5 * 1024 * 1024
const MAX_GALLERY_IMAGES = 15

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request, {
    scope: "partner/venue-branding",
    requireServiceRole: true,
  })
  if (!auth.ok) return auth.response
  const { user, callerClient, adminClient } = auth
  if (!adminClient) {
    return NextResponse.json({ error: "Server configuration missing" }, { status: 503 })
  }

  try {
    const formData = await request.formData()
    const venueId = String(formData.get("venueId") ?? "").trim()
    const kind = String(formData.get("kind") ?? "").trim()
    const action = String(formData.get("action") ?? "upload").trim()

    if (!venueId || (kind !== "avatar" && kind !== "banner" && kind !== "gallery")) {
      return NextResponse.json({ error: "Invalid venueId or kind" }, { status: 400 })
    }

    const { data: venue, error: venueErr } = await adminClient
      .from("venues")
      .select("id, owner_id, amenities")
      .eq("id", venueId)
      .maybeSingle()

    if (venueErr || !venue) {
      return NextResponse.json({ error: "Venue not found" }, { status: 404 })
    }

    let canEdit = venue.owner_id === user.id
    if (!canEdit) {
      const { data: hasPerm } = await callerClient.rpc("has_venue_permission", {
        p_venue_id: venueId,
        p_permission: "edit_venue_profile",
      })
      canEdit = Boolean(hasPerm)
    }

    if (!canEdit) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    if (kind === "gallery") {
      const currentImages = readVenueImages(venue.amenities)

      if (action === "remove") {
        const targetUrl = String(formData.get("url") ?? "").trim()
        if (!targetUrl) {
          return NextResponse.json({ error: "Image URL is required" }, { status: 400 })
        }
        const nextImages = currentImages.filter((item) => item !== targetUrl)
        const { error: updateErr } = await adminClient
          .from("venues")
          .update({ amenities: withVenueImages(venue.amenities, nextImages) })
          .eq("id", venueId)
        if (updateErr) {
          return NextResponse.json({ error: updateErr.message }, { status: 500 })
        }
        return NextResponse.json({ ok: true, images: nextImages })
      }

      if (currentImages.length >= MAX_GALLERY_IMAGES) {
        return NextResponse.json(
          { error: `Maximum ${MAX_GALLERY_IMAGES} gallery photos reached. Remove one before uploading another.` },
          { status: 400 },
        )
      }

      const file = formData.get("file")
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Image file is required" }, { status: 400 })
      }
      if (!ALLOWED_TYPES.has(file.type)) {
        return NextResponse.json(
          { error: "Only JPG, PNG, and WebP images are supported" },
          { status: 400 },
        )
      }
      if (file.size > MAX_BYTES) {
        return NextResponse.json(
          { error: "Image must be 5 MB or smaller" },
          { status: 400 },
        )
      }

      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg"
      const path = `venues/${venueId}/gallery-${Date.now()}-${currentImages.length + 1}.${ext}`
      const buffer = Buffer.from(await file.arrayBuffer())

      const { error: uploadErr } = await adminClient.storage
        .from("venue-assets")
        .upload(path, buffer, {
          contentType: file.type,
          upsert: true,
        })

      if (uploadErr) {
        return NextResponse.json({ error: uploadErr.message }, { status: 500 })
      }

      const { data: publicData } = adminClient.storage.from("venue-assets").getPublicUrl(path)
      const publicUrl = publicData.publicUrl
      const nextImages = [...currentImages, publicUrl].slice(0, MAX_GALLERY_IMAGES)

      const { error: updateErr } = await adminClient
        .from("venues")
        .update({ amenities: withVenueImages(venue.amenities, nextImages) })
        .eq("id", venueId)

      if (updateErr) {
        return NextResponse.json({ error: updateErr.message }, { status: 500 })
      }

      return NextResponse.json({ ok: true, url: publicUrl, images: nextImages })
    }

    if (action === "remove") {
      const payload = kind === "avatar" ? { avatar_url: null } : { banner_url: null }
      const { error: updateErr } = await adminClient
        .from("venues")
        .update(payload)
        .eq("id", venueId)
      if (updateErr) {
        return NextResponse.json({ error: updateErr.message }, { status: 500 })
      }
      return NextResponse.json({ ok: true, url: null })
    }

    const file = formData.get("file")
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Image file is required" }, { status: 400 })
    }

    if (!ALLOWED_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Only JPG, PNG, and WebP images are supported" },
        { status: 400 },
      )
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "Image must be 5 MB or smaller" },
        { status: 400 },
      )
    }

    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg"
    const path = `venues/${venueId}/${kind}-${Date.now()}.${ext}`
    const buffer = Buffer.from(await file.arrayBuffer())

    const { error: uploadErr } = await adminClient.storage
      .from("venue-assets")
      .upload(path, buffer, {
        contentType: file.type,
        upsert: true,
      })

    if (uploadErr) {
      return NextResponse.json({ error: uploadErr.message }, { status: 500 })
    }

    const { data: publicData } = adminClient.storage.from("venue-assets").getPublicUrl(path)
    const publicUrl = publicData.publicUrl

    const payload = kind === "avatar" ? { avatar_url: publicUrl } : { banner_url: publicUrl }
    const { error: updateErr } = await adminClient
      .from("venues")
      .update(payload)
      .eq("id", venueId)

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 })
    }

    return NextResponse.json({ ok: true, url: publicUrl })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unexpected error" },
      { status: 500 },
    )
  }
}
