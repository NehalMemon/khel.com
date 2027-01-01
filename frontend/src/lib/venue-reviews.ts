"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Tables } from "@/lib/database.types"
import { normalizeError } from "@/lib/errors"
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase-browser"

export const REVIEW_QUICK_TAGS = [
  "Clean setup",
  "Great gear",
  "Friendly staff",
  "Good AC & lighting",
  "Fair pricing",
  "Worth revisiting",
] as const

export type ReviewRating = 1 | 2 | 3 | 4 | 5
export type ReviewFilter = "all" | "unreplied" | "5" | "4" | "lte3"
export type ReviewSort = "newest" | "highest" | "lowest"

export interface VenueReviewReply {
  id: string
  reviewId: string
  authorId: string
  body: string
  createdAt: string
  updatedAt: string
}

export interface VenueReview {
  id: string
  venueId: string
  authorId: string
  authorName: string
  rating: ReviewRating
  tags: string[]
  comment: string
  createdAt: string
  updatedAt: string
  ownerReply: VenueReviewReply | null
}

export interface ReviewSummary {
  average: number
  total: number
  unrepliedCount: number
  lowRatingCount: number
  distribution: Record<ReviewRating, number>
}

export interface ReviewValidationResult {
  valid: boolean
  error: string | null
}

type VenueReviewRow = Tables<"venue_reviews">
type VenueReviewReplyRow = Tables<"venue_review_replies">

function isValidRating(value: unknown): value is ReviewRating {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5
}

function mapReplyRow(row: VenueReviewReplyRow): VenueReviewReply {
  return {
    id: row.id,
    reviewId: row.review_id,
    authorId: row.author_id,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapReviewRow(row: VenueReviewRow, ownerReply: VenueReviewReply | null): VenueReview {
  const clamped = Math.min(5, Math.max(1, Math.round(row.rating))) as ReviewRating
  return {
    id: row.id,
    venueId: row.venue_id,
    authorId: row.author_id,
    authorName: row.author_name,
    rating: clamped,
    tags: Array.isArray(row.tags) ? row.tags.filter(Boolean) : [],
    comment: row.comment,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ownerReply,
  }
}

export function validateReviewInput(input: {
  rating: number
  comment: string
}): ReviewValidationResult {
  if (!isValidRating(input.rating)) {
    return { valid: false, error: "Select a star rating from 1 to 5." }
  }
  const trimmed = input.comment.trim()
  if (trimmed.length < 5) {
    return { valid: false, error: "Write at least 5 characters about your experience." }
  }
  if (trimmed.length > 500) {
    return { valid: false, error: "Keep your review under 500 characters." }
  }
  return { valid: true, error: null }
}

export function computeReviewSummary(reviews: readonly VenueReview[]): ReviewSummary {
  const distribution: Record<ReviewRating, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  if (reviews.length === 0) {
    return { average: 0, total: 0, unrepliedCount: 0, lowRatingCount: 0, distribution }
  }

  let sum = 0
  let unrepliedCount = 0
  let lowRatingCount = 0
  for (const review of reviews) {
    const clamped = Math.min(5, Math.max(1, Math.round(review.rating))) as ReviewRating
    distribution[clamped] += 1
    sum += clamped
    if (!review.ownerReply) unrepliedCount += 1
    if (clamped <= 3) lowRatingCount += 1
  }

  return {
    average: Math.round((sum / reviews.length) * 10) / 10,
    total: reviews.length,
    unrepliedCount,
    lowRatingCount,
    distribution,
  }
}

export function filterAndSortReviews(
  reviews: readonly VenueReview[],
  filter: ReviewFilter,
  sort: ReviewSort,
): VenueReview[] {
  const filtered = reviews.filter((review) => {
    if (filter === "unreplied") return !review.ownerReply
    if (filter === "5") return review.rating === 5
    if (filter === "4") return review.rating === 4
    if (filter === "lte3") return review.rating <= 3
    return true
  })

  return [...filtered].sort((a, b) => {
    if (sort === "highest" && a.rating !== b.rating) return b.rating - a.rating
    if (sort === "lowest" && a.rating !== b.rating) return a.rating - b.rating
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  })
}

export const venueReviewsQueryKey = (venueId: string) => ["venue-reviews", venueId] as const

export async function fetchVenueReviews(venueId: string): Promise<VenueReview[]> {
  if (!isSupabaseConfigured()) return []
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase
    .from("venue_reviews")
    .select("id, venue_id, author_id, author_name, rating, tags, comment, created_at, updated_at")
    .eq("venue_id", venueId)
    .order("updated_at", { ascending: false })
  if (error) {
    throw normalizeError(error, { source: "supabase_db", operation: "fetch_venue_reviews" })
  }
  const rows = data ?? []
  if (rows.length === 0) return []

  const reviewIds = rows.map((r) => r.id)
  const { data: repliesData, error: repliesError } = await supabase
    .from("venue_review_replies")
    .select("id, review_id, author_id, body, created_at, updated_at")
    .in("review_id", reviewIds)
  if (repliesError) {
    throw normalizeError(repliesError, {
      source: "supabase_db",
      operation: "fetch_venue_review_replies",
    })
  }

  const replyMap = new Map<string, VenueReviewReply>()
  for (const row of repliesData ?? []) {
    replyMap.set(row.review_id, mapReplyRow(row))
  }

  return rows.map((row) => mapReviewRow(row, replyMap.get(row.id) ?? null))
}

export interface UpsertVenueReviewInput {
  venueId: string
  authorId: string
  authorName: string
  rating: ReviewRating
  tags: string[]
  comment: string
}

export async function upsertVenueReview(
  input: UpsertVenueReviewInput,
): Promise<{ review: VenueReview; isUpdate: boolean }> {
  if (!isSupabaseConfigured()) {
    throw normalizeError("Supabase is not configured.", {
      source: "ui",
      operation: "upsert_venue_review",
      httpStatus: 503,
      log: false,
    })
  }
  const supabase = getSupabaseBrowserClient()
  const { data: existingRow } = await supabase
    .from("venue_reviews")
    .select("id")
    .eq("venue_id", input.venueId)
    .eq("author_id", input.authorId)
    .maybeSingle()

  const payload = {
    venue_id: input.venueId,
    author_id: input.authorId,
    author_name: input.authorName.trim() || "Player",
    rating: input.rating,
    tags: Array.from(new Set(input.tags)).slice(0, 6),
    comment: input.comment.trim(),
  }

  const { data, error } = await supabase
    .from("venue_reviews")
    .upsert(payload, { onConflict: "venue_id,author_id" })
    .select("id, venue_id, author_id, author_name, rating, tags, comment, created_at, updated_at")
    .single()

  if (error) {
    throw normalizeError(error, { source: "supabase_db", operation: "upsert_venue_review" })
  }
  return {
    review: mapReviewRow(data, null),
    isUpdate: Boolean(existingRow?.id),
  }
}

export async function replyToReview(input: {
  reviewId: string
  body: string
}): Promise<VenueReviewReply> {
  const trimmed = input.body.trim()
  if (!trimmed || trimmed.length > 1000) {
    throw normalizeError("Reply must be between 1 and 1,000 characters.", {
      source: "ui",
      operation: "validate_review_reply",
      httpStatus: 400,
      log: false,
    })
  }
  const supabase = getSupabaseBrowserClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    throw normalizeError(authError ?? "Please sign in to reply.", {
      source: "supabase_auth",
      operation: "reply_to_review_auth",
    })
  }

  const { data, error } = await supabase
    .from("venue_review_replies")
    .insert({
      review_id: input.reviewId,
      author_id: user.id,
      body: trimmed,
    })
    .select("id, review_id, author_id, body, created_at, updated_at")
    .single()

  if (error) {
    throw normalizeError(error, { source: "supabase_db", operation: "reply_to_review" })
  }
  return mapReplyRow(data)
}

export async function updateReviewReply(input: {
  replyId: string
  body: string
}): Promise<VenueReviewReply> {
  const trimmed = input.body.trim()
  if (!trimmed || trimmed.length > 1000) {
    throw normalizeError("Reply must be between 1 and 1,000 characters.", {
      source: "ui",
      operation: "validate_review_reply",
      httpStatus: 400,
      log: false,
    })
  }
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase
    .from("venue_review_replies")
    .update({ body: trimmed })
    .eq("id", input.replyId)
    .select("id, review_id, author_id, body, created_at, updated_at")
    .single()

  if (error) {
    throw normalizeError(error, { source: "supabase_db", operation: "update_review_reply" })
  }
  return mapReplyRow(data)
}

export async function reportReview(input: {
  reviewId: string
  reason: string
}): Promise<void> {
  const trimmed = input.reason.trim()
  if (!trimmed || trimmed.length > 500) {
    throw normalizeError("Provide a reason between 1 and 500 characters.", {
      source: "ui",
      operation: "validate_review_report",
      httpStatus: 400,
      log: false,
    })
  }
  const supabase = getSupabaseBrowserClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    throw normalizeError(authError ?? "Please sign in to report a review.", {
      source: "supabase_auth",
      operation: "report_review_auth",
    })
  }

  const { error } = await supabase.from("venue_review_reports").insert({
    review_id: input.reviewId,
    reporter_id: user.id,
    reason: trimmed,
  })
  if (error) {
    throw normalizeError(error, { source: "supabase_db", operation: "report_review" })
  }
}

export function useVenueReviews(venueId: string | null | undefined) {
  const queryClient = useQueryClient()
  const enabled = Boolean(venueId)
  const key = venueReviewsQueryKey(venueId ?? "")

  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchVenueReviews(venueId!),
    enabled,
  })

  const mutation = useMutation({
    mutationFn: (input: Omit<UpsertVenueReviewInput, "venueId">) => {
      if (!venueId) throw new Error("Missing venue ID.")
      return upsertVenueReview({ venueId, ...input })
    },
    onMutate: async (input) => {
      if (!venueId) return { previous: [] as VenueReview[] }
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<VenueReview[]>(key) ?? []
      const now = new Date().toISOString()
      const existing = previous.find((r) => r.authorId === input.authorId) ?? null
      const optimistic: VenueReview = existing
        ? {
            ...existing,
            authorName: input.authorName.trim() || existing.authorName,
            rating: input.rating,
            tags: Array.from(new Set(input.tags)).slice(0, 6),
            comment: input.comment.trim(),
            updatedAt: now,
          }
        : {
            id: `optimistic-${Date.now()}`,
            venueId,
            authorId: input.authorId,
            authorName: input.authorName.trim() || "Player",
            rating: input.rating,
            tags: Array.from(new Set(input.tags)).slice(0, 6),
            comment: input.comment.trim(),
            createdAt: now,
            updatedAt: now,
            ownerReply: null,
          }
      const next = existing
        ? previous.map((r) => (r.id === existing.id ? optimistic : r))
        : [optimistic, ...previous]
      queryClient.setQueryData<VenueReview[]>(key, next)
      return { previous }
    },
    onError: (_err, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData<VenueReview[]>(key, context.previous)
      }
    },
    onSettled: () => {
      if (!venueId) return
      void queryClient.invalidateQueries({ queryKey: key })
      void queryClient.invalidateQueries({ queryKey: ["venue"] })
      void queryClient.invalidateQueries({ queryKey: ["partner", "venues"] })
    },
  })

  const replyMutation = useMutation({
    mutationFn: (input: { reviewId: string; body: string }) => replyToReview(input),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<VenueReview[]>(key) ?? []
      const now = new Date().toISOString()
      queryClient.setQueryData<VenueReview[]>(
        key,
        previous.map((r) =>
          r.id === input.reviewId
            ? {
                ...r,
                ownerReply: {
                  id: `optimistic-reply-${Date.now()}`,
                  reviewId: input.reviewId,
                  authorId: "me",
                  body: input.body.trim(),
                  createdAt: now,
                  updatedAt: now,
                },
              }
            : r,
        ),
      )
      return { previous }
    },
    onError: (_err, _input, context) => {
      if (context?.previous) queryClient.setQueryData<VenueReview[]>(key, context.previous)
    },
    onSettled: () => {
      if (!venueId) return
      void queryClient.invalidateQueries({ queryKey: key })
    },
  })

  const editReplyMutation = useMutation({
    mutationFn: (input: { reviewId: string; replyId: string; body: string }) =>
      updateReviewReply({ replyId: input.replyId, body: input.body }),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<VenueReview[]>(key) ?? []
      const now = new Date().toISOString()
      queryClient.setQueryData<VenueReview[]>(
        key,
        previous.map((r) =>
          r.id === input.reviewId && r.ownerReply
            ? {
                ...r,
                ownerReply: {
                  ...r.ownerReply,
                  body: input.body.trim(),
                  updatedAt: now,
                },
              }
            : r,
        ),
      )
      return { previous }
    },
    onError: (_err, _input, context) => {
      if (context?.previous) queryClient.setQueryData<VenueReview[]>(key, context.previous)
    },
    onSettled: () => {
      if (!venueId) return
      void queryClient.invalidateQueries({ queryKey: key })
    },
  })

  return {
    reviews: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    submitReview: mutation.mutateAsync,
    isSubmitting: mutation.isPending,
    submitReply: replyMutation.mutateAsync,
    isReplying: replyMutation.isPending,
    editReply: editReplyMutation.mutateAsync,
    isEditingReply: editReplyMutation.isPending,
  }
}
