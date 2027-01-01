"use client"

import Link from "next/link"
import { useMemo, useState, type FormEvent } from "react"
import { LoaderCircle, MessageSquare, Star } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import {
  REVIEW_QUICK_TAGS,
  computeReviewSummary,
  filterAndSortReviews,
  useVenueReviews,
  validateReviewInput,
  type ReviewRating,
} from "@/lib/venue-reviews"
import { cn } from "@/lib/utils"

const PAGE_SIZE = 5
const STAR_LEVELS: readonly ReviewRating[] = [5, 4, 3, 2, 1]

export interface VenueReviewsSectionProps {
  venueId: string
  venueName: string
}

function formatReviewDate(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ""
  return parsed.toLocaleDateString("en-PK", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

export function VenueReviewsSection({ venueId, venueName }: VenueReviewsSectionProps) {
  const { profile, isAuthenticated } = useAuth()
  const { reviews, isLoading, error: queryError, submitReview, isSubmitting } =
    useVenueReviews(venueId)

  const currentAuthorId = profile?.id ?? null
  const currentAuthorName = profile?.name?.trim() || "Player"
  const existingMine = useMemo(
    () => (currentAuthorId ? (reviews.find((r) => r.authorId === currentAuthorId) ?? null) : null),
    [reviews, currentAuthorId],
  )

  const [rating, setRating] = useState<ReviewRating>(existingMine?.rating ?? 5)
  const [selectedTags, setSelectedTags] = useState<string[]>(existingMine?.tags ?? [])
  const [comment, setComment] = useState(existingMine?.comment ?? "")
  const [syncedReviewId, setSyncedReviewId] = useState<string | null>(existingMine?.id ?? null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if ((existingMine?.id ?? null) !== syncedReviewId) {
    setSyncedReviewId(existingMine?.id ?? null)
    if (existingMine) {
      setRating(existingMine.rating)
      setSelectedTags(existingMine.tags)
      setComment(existingMine.comment)
    }
  }

  const summary = useMemo(() => computeReviewSummary(reviews), [reviews])
  const sortedReviews = useMemo(
    () => filterAndSortReviews(reviews, "all", "newest"),
    [reviews],
  )
  const visibleReviews = sortedReviews.slice(0, visibleCount)

  const displayError =
    error ??
    (queryError
      ? normalizeError(queryError, {
          source: "supabase_db",
          operation: "fetch_venue_reviews",
        })
      : null)

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
    )
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!currentAuthorId || isSubmitting) return
    setError(null)
    setNotice(null)

    const check = validateReviewInput({ rating, comment })
    if (!check.valid) {
      setError(
        normalizeError(check.error ?? "Please check your review details.", {
          source: "ui",
          operation: "validate_venue_review",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    try {
      const result = await submitReview({
        authorId: currentAuthorId,
        authorName: currentAuthorName,
        rating,
        tags: selectedTags,
        comment,
      })
      setNotice(
        result.isUpdate
          ? "Your review has been updated."
          : `Thanks for reviewing ${venueName}.`,
      )
    } catch (err) {
      setError(
        normalizeError(err, {
          source: "supabase_db",
          operation: "save_venue_review",
        }),
      )
    }
  }

  return (
    <section id="reviews" className="mt-14 space-y-6 border-t border-white/[0.08] pt-10">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Player Feedback
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight">Reviews for {venueName}</h2>
        </div>
        <div className="flex items-center gap-2 text-sm tabular-nums text-muted-foreground">
          <Star className="size-4 fill-amber-400 text-amber-400" />
          <span className="font-bold text-foreground">
            {summary.total > 0 ? summary.average.toFixed(1) : "—"}
          </span>
          <span>
            ({summary.total} {summary.total === 1 ? "review" : "reviews"})
          </span>
        </div>
      </div>

      {displayError ? (
        <ErrorAlert
          error={displayError}
          operation={displayError.operation}
          onDismiss={error ? () => setError(null) : undefined}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[0.42fr_1fr]">
        {/* Distribution + Summary Card */}
        <div className="space-y-5 rounded-2xl border border-white/[0.08] bg-[#18181B] p-5">
          <div className="flex items-baseline gap-3">
            <span className="text-4xl font-black tracking-tight tabular-nums text-foreground">
              {summary.total > 0 ? summary.average.toFixed(1) : "0.0"}
            </span>
            <div>
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    className={cn(
                      "size-3.5",
                      summary.average >= n - 0.25
                        ? "fill-amber-400 text-amber-400"
                        : "text-white/20",
                    )}
                  />
                ))}
              </div>
              <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                Based on {summary.total} {summary.total === 1 ? "player review" : "player reviews"}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {STAR_LEVELS.map((star) => {
              const count = summary.distribution[star]
              const pct = summary.total > 0 ? Math.round((count / summary.total) * 100) : 0
              return (
                <div key={star} className="flex items-center gap-2.5 text-xs">
                  <span className="w-6 shrink-0 font-medium tabular-nums text-muted-foreground">
                    {star}★
                  </span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className="h-full rounded-full bg-[#a21c78] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-6 shrink-0 text-right tabular-nums text-muted-foreground">
                    {count}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        {/* Review Form */}
        {isAuthenticated && currentAuthorId ? (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#18181B] p-5"
          >
            <h3 className="text-sm font-semibold text-foreground">
              {existingMine ? "Update your review" : "Write a review"}
            </h3>

            {notice ? (
              <Notice
                tone="success"
                title="Saved"
                autoDismissMs={5000}
                onDismiss={() => setNotice(null)}
              >
                {notice}
              </Notice>
            ) : null}

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Your rating</p>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Star rating">
                {([1, 2, 3, 4, 5] as const).map((star) => {
                  const active = star <= rating
                  return (
                    <button
                      key={star}
                      type="button"
                      role="radio"
                      aria-checked={rating === star}
                      aria-label={`${star} ${star === 1 ? "star" : "stars"}`}
                      disabled={isSubmitting}
                      onClick={() => setRating(star)}
                      className="cursor-pointer rounded-md p-1 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]"
                    >
                      <Star
                        className={cn(
                          "size-6 transition-colors",
                          active ? "fill-amber-400 text-amber-400" : "text-white/25",
                        )}
                      />
                    </button>
                  )
                })}
                <span className="ml-2 text-xs font-semibold tabular-nums text-foreground">
                  {rating} / 5
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Quick tags (optional)</p>
              <div className="flex flex-wrap gap-1.5">
                {REVIEW_QUICK_TAGS.map((tag) => {
                  const active = selectedTags.includes(tag)
                  return (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={active}
                      disabled={isSubmitting}
                      onClick={() => toggleTag(tag)}
                      className={cn(
                        "cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                        active
                          ? "border-[#a21c78] bg-[#a21c78]/20 text-white"
                          : "border-white/10 bg-[#121212] text-muted-foreground hover:border-[#a21c78]/50 hover:text-foreground",
                      )}
                    >
                      {tag}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="venue-review-comment"
                  className="font-medium text-muted-foreground"
                >
                  Share your experience
                </label>
                <span className="tabular-nums text-muted-foreground">
                  {comment.trim().length}/500
                </span>
              </div>
              <Textarea
                id="venue-review-comment"
                rows={3}
                maxLength={500}
                disabled={isSubmitting}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="How were the setups, cleanliness, and staff?"
                className="border-white/10 bg-[#121212] text-sm focus-visible:ring-[#a21c78]/40"
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting}
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                {isSubmitting ? <LoaderCircle className="size-3.5 animate-spin" /> : null}
                {existingMine ? "Update Review" : "Submit Review"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col items-start justify-center gap-3 rounded-2xl border border-white/[0.08] bg-[#18181B] p-6">
            <h3 className="text-sm font-semibold text-foreground">Share your experience</h3>
            <p className="max-w-md text-xs text-muted-foreground">
              Sign in with your player account to rate {venueName} and post a verified review.
            </p>
            <Button asChild size="sm" className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90">
              <Link href="/auth/sign-in">Sign in to review</Link>
            </Button>
          </div>
        )}
      </div>

      {/* Review List */}
      {isLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-white/[0.08] bg-[#18181B] py-10 text-xs text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin text-[#a21c78]" />
          Loading reviews...
        </div>
      ) : visibleReviews.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-white/10 bg-[#18181B]/60 px-6 py-10 text-center">
          <MessageSquare className="size-6 text-muted-foreground/70" />
          <p className="text-sm font-medium text-foreground">No reviews yet</p>
          <p className="text-xs text-muted-foreground">
            Be the first player to share feedback about {venueName}.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleReviews.map((review) => (
            <article
              key={review.id}
              className="rounded-2xl border border-white/[0.08] bg-[#18181B] p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">{review.authorName}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatReviewDate(review.updatedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-amber-400">
                  <Star className="size-3 fill-amber-400 text-amber-400" />
                  {review.rating}.0
                </div>
              </div>
              {review.tags.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {review.tags.map((tag) => (
                    <Badge
                      key={tag}
                      variant="outline"
                      className="border-[#a21c78]/35 bg-[#a21c78]/10 text-[11px] font-medium text-foreground"
                    >
                      {tag}
                    </Badge>
                  ))}
                </div>
              ) : null}
              <p className="mt-2.5 whitespace-pre-line text-sm leading-relaxed text-foreground/90">
                {review.comment}
              </p>
              {review.ownerReply ? (
                <div className="mt-3 space-y-1 rounded-xl border border-[#a21c78]/30 bg-[#a21c78]/[0.08] p-3 text-xs">
                  <div className="flex items-center gap-2">
                    <Badge className="bg-[#a21c78] px-1.5 py-0 text-[10px] font-semibold text-white">
                      Owner
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      {venueName} &middot; {formatReviewDate(review.ownerReply.updatedAt)}
                    </span>
                  </div>
                  <p className="whitespace-pre-line text-xs leading-relaxed text-foreground/90">
                    {review.ownerReply.body}
                  </p>
                </div>
              ) : null}
            </article>
          ))}

          {sortedReviews.length > PAGE_SIZE ? (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setVisibleCount((prev) =>
                    prev < sortedReviews.length ? prev + PAGE_SIZE : PAGE_SIZE,
                  )
                }
                className="border-white/10 bg-[#18181B] hover:border-[#a21c78] hover:text-[#a21c78]"
              >
                {visibleCount < sortedReviews.length
                  ? `Show more (${sortedReviews.length - visibleCount} remaining)`
                  : "Show fewer"}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
