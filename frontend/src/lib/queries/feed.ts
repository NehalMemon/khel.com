import type { Json } from "@/lib/database.types"
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase-browser"
import {
  buildCommentThreads,
  normalizeRegistrationFields,
  type FeedPostView,
  type RegistrationField,
  type VenuePostCommentRecord,
  type VenuePostRegistrationRecord,
} from "@/lib/venue-feed"

interface VenueSummaryRow {
  id: string
  name: string
  slug: string
  avatar_url: string | null
}

export async function fetchLiveFeed(params: {
  venueId?: string | null
  currentUserId?: string | null
  currentUserName?: string | null
}): Promise<FeedPostView[]> {
  if (!isSupabaseConfigured()) return []
  const supabase = getSupabaseBrowserClient()

  let postQuery = supabase
    .from("venue_posts")
    .select(
      "id, venue_id, author_id, content, image_url, image_public_id, has_registration, registration_title, registration_fields, created_at, updated_at",
    )
    .order("created_at", { ascending: false })

  if (params.venueId) {
    postQuery = postQuery.eq("venue_id", params.venueId)
  }

  const { data: postRows, error: postError } = await postQuery
  if (postError) throw postError
  if (!postRows || postRows.length === 0) return []

  const postIds = postRows.map((p) => p.id)
  const venueIds = Array.from(new Set(postRows.map((p) => p.venue_id)))

  const [venuesRes, likesRes, commentsRes, myRegsRes] = await Promise.all([
    supabase.from("venues").select("id, name, slug, avatar_url").in("id", venueIds),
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
  ])

  if (venuesRes.error) throw venuesRes.error
  if (likesRes.error) throw likesRes.error
  if (commentsRes.error) throw commentsRes.error

  const venueMap = new Map<string, VenueSummaryRow>(
    ((venuesRes.data ?? []) as VenueSummaryRow[]).map((v) => [v.id, v]),
  )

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

  return postRows.map((row): FeedPostView => {
    const venue = venueMap.get(row.venue_id)
    const venueName = venue?.name ?? "Venue"
    const flatComments = commentsByPost.get(row.id) ?? []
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
      created_at: row.created_at,
      updated_at: row.updated_at,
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
      ),
    }
  })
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
}) {
  const supabase = getSupabaseBrowserClient()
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
    })
    .select("id")
    .single()
  if (error) throw error
  return data
}

export async function updateVenuePost(input: {
  postId: string
  content: string
  imageUrl: string | null
  imagePublicId: string | null
}) {
  const supabase = getSupabaseBrowserClient()
  const { error } = await supabase
    .from("venue_posts")
    .update({
      content: input.content.trim(),
      image_url: input.imageUrl,
      image_public_id: input.imagePublicId,
    })
    .eq("id", input.postId)
  if (error) throw error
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
}) {
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase
    .from("venue_post_comments")
    .insert({
      post_id: input.postId,
      user_id: input.userId,
      parent_comment_id: input.parentCommentId ?? null,
      body: input.body.trim(),
    })
    .select("id")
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
  return (data ?? []).map((row) => ({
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
  }))
}
