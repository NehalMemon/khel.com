import type { Json } from "@/lib/database.types"
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase-browser"
import {
  buildCommentThreads,
  normalizePostStatus,
  normalizeRegistrationFields,
  promoteDueScheduledPosts,
  type FeedPostView,
  type PostStatus,
  type RegistrationField,
  type VenuePostCommentRecord,
  type VenuePostRecord,
  type VenuePostRegistrationRecord,
} from "@/lib/venue-feed"

const VENUE_POST_SELECT =
  "id, venue_id, author_id, content, image_url, image_public_id, has_registration, registration_title, registration_fields, status, scheduled_for, published_at, created_at, updated_at"

interface RawVenuePostRow {
  id: string
  venue_id: string
  author_id: string
  content: string
  image_url: string | null
  image_public_id: string | null
  has_registration: boolean
  registration_title: string | null
  registration_fields: Json
  status: string
  scheduled_for: string | null
  published_at: string | null
  created_at: string
  updated_at: string
}

function toVenuePostRecord(row: RawVenuePostRow): VenuePostRecord {
  return {
    id: row.id,
    venue_id: row.venue_id,
    author_id: row.author_id,
    content: row.content,
    image_url: row.image_url,
    image_public_id: row.image_public_id,
    has_registration: row.has_registration,
    registration_title: row.registration_title,
    registration_fields: normalizeRegistrationFields(row.registration_fields),
    status: normalizePostStatus(row.status),
    scheduled_for: row.scheduled_for,
    published_at: row.published_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export interface PromoteDueResult {
  ok: boolean
  promotedCount: number
  error: string | null
}

export async function promoteDueScheduledPostsOnServer(): Promise<PromoteDueResult> {
  if (!isSupabaseConfigured()) return { ok: false, promotedCount: 0, error: null }
  try {
    const supabase = getSupabaseBrowserClient()
    const { data, error } = await supabase.rpc("promote_due_scheduled_posts")
    if (error) {
      return { ok: false, promotedCount: 0, error: error.message }
    }
    return {
      ok: true,
      promotedCount: typeof data === "number" ? data : 0,
      error: null,
    }
  } catch (err) {
    return {
      ok: false,
      promotedCount: 0,
      error: err instanceof Error ? err.message : "Failed to promote scheduled posts.",
    }
  }
}

interface VenueSummaryRow {
  id: string
  name: string
  slug: string
  avatar_url: string | null
  owner_id: string
}

export async function fetchLiveFeed(params: {
  venueId?: string | null
  currentUserId?: string | null
  currentUserName?: string | null
}): Promise<FeedPostView[]> {
  if (!isSupabaseConfigured()) return []
  const supabase = getSupabaseBrowserClient()

  // Best-effort due-post promotion so scheduled posts go live without external cron.
  await promoteDueScheduledPostsOnServer()

  let postQuery = supabase
    .from("venue_posts")
    .select(VENUE_POST_SELECT)
    .order("created_at", { ascending: false })

  if (params.venueId) {
    postQuery = postQuery.eq("venue_id", params.venueId)
  } else {
    postQuery = postQuery.eq("status", "published")
  }

  const { data: postRows, error: postError } = await postQuery
  if (postError) throw postError
  if (!postRows || postRows.length === 0) return []

  const postIds = postRows.map((p) => p.id)
  const venueIds = Array.from(new Set(postRows.map((p) => p.venue_id)))

  const [venuesRes, likesRes, commentsRes, myRegsRes, membersRes] = await Promise.all([
    supabase.from("venues").select("id, name, slug, avatar_url, owner_id").in("id", venueIds),
    supabase.from("venue_post_likes").select("post_id, user_id").in("post_id", postIds),
    supabase
      .from("venue_post_comments")
      .select("id, post_id, user_id, parent_comment_id, body, created_at, updated_at")
      .in("post_id", postIds)
      .order("created_at", { ascending: true }),
    params.currentUserId
      ? supabase
          .from("venue_post_registrations")
          .select("post_id, user_id")
          .in("post_id", postIds)
      : Promise.resolve({ data: [] as Array<{ post_id: string; user_id: string }>, error: null }),
    params.currentUserId
      ? supabase
          .from("venue_members")
          .select("venue_id, user_id")
          .in("venue_id", venueIds)
          .eq("is_active", true)
      : Promise.resolve({ data: [] as Array<{ venue_id: string; user_id: string }>, error: null }),
  ])

  if (venuesRes.error) throw venuesRes.error
  if (likesRes.error) throw likesRes.error
  if (commentsRes.error) throw commentsRes.error

  const venueMap = new Map<string, VenueSummaryRow>(
    ((venuesRes.data ?? []) as VenueSummaryRow[]).map((v) => [v.id, v]),
  )

  const membersByVenue = new Map<string, Set<string>>()
  for (const v of venueMap.values()) {
    const set = membersByVenue.get(v.id) ?? new Set<string>()
    if (v.owner_id) set.add(v.owner_id)
    membersByVenue.set(v.id, set)
  }
  if (!membersRes.error && membersRes.data) {
    for (const m of membersRes.data) {
      const set = membersByVenue.get(m.venue_id) ?? new Set<string>()
      set.add(m.user_id)
      membersByVenue.set(m.venue_id, set)
    }
  }

  const likeCountMap = new Map<string, number>()
  const likedByMeSet = new Set<string>()
  for (const like of likesRes.data ?? []) {
    likeCountMap.set(like.post_id, (likeCountMap.get(like.post_id) ?? 0) + 1)
    if (params.currentUserId && like.user_id === params.currentUserId) {
      likedByMeSet.add(like.post_id)
    }
  }

  const commentsByPost = new Map<string, VenuePostCommentRecord[]>()
  for (const row of commentsRes.data ?? []) {
    const list = commentsByPost.get(row.post_id) ?? []
    list.push(row)
    commentsByPost.set(row.post_id, list)
  }

  const regCountMap = new Map<string, number>()
  const myRegSet = new Set<string>()
  if (!myRegsRes.error && myRegsRes.data) {
    for (const reg of myRegsRes.data) {
      regCountMap.set(reg.post_id, (regCountMap.get(reg.post_id) ?? 0) + 1)
      if (params.currentUserId && reg.user_id === params.currentUserId) {
        myRegSet.add(reg.post_id)
      }
    }
  }

  const mapped = postRows.map((row): FeedPostView => {
    const venue = venueMap.get(row.venue_id)
    const venueName = venue?.name ?? "Venue"
    const flatComments = commentsByPost.get(row.id) ?? []
    return {
      ...toVenuePostRecord(row),
      venueName,
      venueSlug: venue?.slug ?? "",
      venueAvatarUrl: venue?.avatar_url ?? null,
      likeCount: likeCountMap.get(row.id) ?? 0,
      likedByMe: likedByMeSet.has(row.id),
      commentCount: flatComments.length,
      registrationCount: regCountMap.get(row.id) ?? 0,
      alreadyRegistered: myRegSet.has(row.id),
      comments: buildCommentThreads(
        flatComments,
        row.author_id,
        venueName,
        params.currentUserId ?? null,
        params.currentUserName ?? null,
        membersByVenue.get(row.venue_id),
      ),
    }
  })
  return promoteDueScheduledPosts(mapped).posts
}

export async function createVenuePost(input: {
  venueId: string
  authorId: string
  content: string
  imageUrl: string | null
  imagePublicId: string | null
  hasRegistration: boolean
  registrationTitle: string | null
  registrationFields: RegistrationField[]
  status?: PostStatus
  scheduledFor?: string | null
}): Promise<VenuePostRecord> {
  const supabase = getSupabaseBrowserClient()
  const status: PostStatus = input.status ?? "published"
  const scheduledFor = status === "scheduled" ? input.scheduledFor ?? null : null
  // Omit published_at when publishing immediately: the column has no default/trigger
  // and RLS checks (published_at IS NULL OR published_at <= now()), avoiding client-clock skew.
  const { data, error } = await supabase
    .from("venue_posts")
    .insert({
      venue_id: input.venueId,
      author_id: input.authorId,
      content: input.content.trim(),
      image_url: input.imageUrl,
      image_public_id: input.imagePublicId,
      has_registration: input.hasRegistration,
      registration_title: input.hasRegistration ? input.registrationTitle?.trim() || null : null,
      registration_fields: (input.hasRegistration ? input.registrationFields : []) as unknown as Json,
      status,
      scheduled_for: scheduledFor,
      ...(status === "published" ? {} : { published_at: null }),
    })
    .select(VENUE_POST_SELECT)
    .single()
  if (error) throw error
  return toVenuePostRecord(data)
}

export async function updateVenuePost(input: {
  postId: string
  content: string
  imageUrl: string | null
  imagePublicId: string | null
  status?: PostStatus
  scheduledFor?: string | null
}): Promise<VenuePostRecord> {
  const supabase = getSupabaseBrowserClient()
  const patch: {
    content: string
    image_url: string | null
    image_public_id: string | null
    status?: PostStatus
    scheduled_for?: string | null
    published_at?: string | null
  } = {
    content: input.content.trim(),
    image_url: input.imageUrl,
    image_public_id: input.imagePublicId,
  }
  if (input.status) {
    patch.status = input.status
    patch.scheduled_for = input.status === "scheduled" ? input.scheduledFor ?? null : null
    // Leave published_at null on direct publish/draft to avoid client-clock skew against RLS now().
    patch.published_at = null
  }
  const { data, error } = await supabase
    .from("venue_posts")
    .update(patch)
    .eq("id", input.postId)
    .select(VENUE_POST_SELECT)
    .single()
  if (error) throw error
  return toVenuePostRecord(data)
}

export async function setVenuePostStatus(input: {
  postId: string
  status: PostStatus
  scheduledFor?: string | null
}): Promise<VenuePostRecord> {
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase
    .from("venue_posts")
    .update({
      status: input.status,
      scheduled_for: input.status === "scheduled" ? input.scheduledFor ?? null : null,
      published_at: null,
    })
    .eq("id", input.postId)
    .select(VENUE_POST_SELECT)
    .single()
  if (error) throw error
  return toVenuePostRecord(data)
}

export async function deleteVenuePost(postId: string) {
  const supabase = getSupabaseBrowserClient()
  const { error } = await supabase.from("venue_posts").delete().eq("id", postId)
  if (error) throw error
}

export async function togglePostLike(input: {
  postId: string
  userId: string
  currentlyLiked: boolean
}) {
  const supabase = getSupabaseBrowserClient()
  if (input.currentlyLiked) {
    const { error } = await supabase
      .from("venue_post_likes")
      .delete()
      .eq("post_id", input.postId)
      .eq("user_id", input.userId)
    if (error) throw error
  } else {
    const { error } = await supabase
      .from("venue_post_likes")
      .insert({ post_id: input.postId, user_id: input.userId })
    if (error) throw error
  }
}

export async function createPostComment(input: {
  postId: string
  userId: string
  parentCommentId?: string | null
  body: string
}): Promise<VenuePostCommentRecord> {
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase
    .from("venue_post_comments")
    .insert({
      post_id: input.postId,
      user_id: input.userId,
      parent_comment_id: input.parentCommentId ?? null,
      body: input.body.trim(),
    })
    .select("id, post_id, user_id, parent_comment_id, body, created_at, updated_at")
    .single()
  if (error) throw error
  return data
}

export async function updatePostComment(input: { commentId: string; body: string }) {
  const supabase = getSupabaseBrowserClient()
  const { error } = await supabase
    .from("venue_post_comments")
    .update({ body: input.body.trim() })
    .eq("id", input.commentId)
  if (error) throw error
}

export async function deletePostComment(commentId: string) {
  const supabase = getSupabaseBrowserClient()
  const { error } = await supabase.from("venue_post_comments").delete().eq("id", commentId)
  if (error) throw error
}

export async function reportPostComment(input: {
  commentId: string
  reporterId: string
  reason: string
}) {
  const supabase = getSupabaseBrowserClient()
  const { error } = await supabase.from("venue_post_comment_reports").insert({
    comment_id: input.commentId,
    reporter_id: input.reporterId,
    reason: input.reason.trim(),
  })
  if (error) throw error
}

export async function submitPostRegistration(input: {
  postId: string
  userId: string
  responses: Record<string, string>
}) {
  const supabase = getSupabaseBrowserClient()
  const { error } = await supabase.from("venue_post_registrations").insert({
    post_id: input.postId,
    user_id: input.userId,
    responses: input.responses as unknown as Json,
  })
  if (error) throw error
}

interface RegistrationProfileSummary {
  name: string | null
  email: string | null
  phone: string | null
}

async function fetchProfilesForRegistrations(
  userIds: readonly string[],
): Promise<Map<string, RegistrationProfileSummary>> {
  const map = new Map<string, RegistrationProfileSummary>()
  if (userIds.length === 0) return map
  const ids = [...userIds]
  const supabase = getSupabaseBrowserClient()

  // Fall back to narrower column sets if RLS blocks phone or email on profiles.
  try {
    const full = await supabase.from("profiles").select("id, name, email, phone").in("id", ids)
    if (!full.error && full.data) {
      for (const row of full.data) {
        map.set(row.id, {
          name: row.name?.trim() || null,
          email: row.email?.trim() || null,
          phone: row.phone?.trim() || null,
        })
      }
      return map
    }
  } catch {
    // Try narrower column set below.
  }

  try {
    const noPhone = await supabase.from("profiles").select("id, name, email").in("id", ids)
    if (!noPhone.error && noPhone.data) {
      for (const row of noPhone.data) {
        map.set(row.id, {
          name: row.name?.trim() || null,
          email: row.email?.trim() || null,
          phone: null,
        })
      }
      return map
    }
  } catch {
    // Try name-only fallback below.
  }

  try {
    const nameOnly = await supabase.from("profiles").select("id, name").in("id", ids)
    if (!nameOnly.error && nameOnly.data) {
      for (const row of nameOnly.data) {
        map.set(row.id, {
          name: row.name?.trim() || null,
          email: null,
          phone: null,
        })
      }
    }
  } catch {
    // Keep user_id only when profile lookup is unavailable.
  }

  return map
}

export async function fetchPostRegistrations(
  postId: string,
): Promise<VenuePostRegistrationRecord[]> {
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase
    .from("venue_post_registrations")
    .select("id, post_id, user_id, responses, created_at")
    .eq("post_id", postId)
    .order("created_at", { ascending: false })
  if (error) throw error
  const rows = data ?? []
  const uniqueUserIds = Array.from(new Set(rows.map((row) => row.user_id).filter(Boolean)))
  const profileMap = await fetchProfilesForRegistrations(uniqueUserIds)
  return rows.map((row) => {
    const profile = profileMap.get(row.user_id)
    return {
      id: row.id,
      post_id: row.post_id,
      user_id: row.user_id,
      responses:
        row.responses && typeof row.responses === "object" && !Array.isArray(row.responses)
          ? Object.fromEntries(
              Object.entries(row.responses as Record<string, Json>).map(([k, v]) => [
                k,
                String(v ?? ""),
              ]),
            )
          : {},
      created_at: row.created_at,
      playerName: profile?.name ?? null,
      playerEmail: profile?.email ?? null,
      playerPhone: profile?.phone ?? null,
    }
  })
}
