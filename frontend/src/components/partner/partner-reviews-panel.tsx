"use client"

import { useMemo, useState } from "react"
import { LoaderCircle, MessageSquare, Star } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorAlert } from "@/components/app/error-alert"
import { normalizeError } from "@/lib/errors"
import {
  computeReviewSummary,
  filterAndSortReviews,
  useVenueReviews,
  type ReviewFilter,
  type ReviewRating,
  type ReviewSort,
} from "@/lib/venue-reviews"
import { cn } from "@/lib/utils"

const FILTER_OPTIONS: ReadonlyArray<{ id: ReviewFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "5", label: "5★" },
  { id: "4", label: "4★" },
  { id: "lte3", label: "≤3★" },
]

const SORT_OPTIONS: ReadonlyArray<{ id: ReviewSort; label: string }> = [
  { id: "newest", label: "Newest" },
  { id: "highest", label: "Highest" },
  { id: "lowest", label: "Lowest" },
]

const STAR_LEVELS: readonly ReviewRating[] = [5, 4, 3, 2, 1]

export interface PartnerReviewsPanelProps {
  venueId: string
  venueName: string
}

function formatDate(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ""
  return parsed.toLocaleDateString("en-PK", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

export function PartnerReviewsPanel({ venueId, venueName }: PartnerReviewsPanelProps) {
  const { reviews, isLoading, error: queryError } = useVenueReviews(venueId)
  const [filter, setFilter] = useState<ReviewFilter>("all")
  const [sort, setSort] = useState<ReviewSort>("newest")

  const summary = useMemo(() => computeReviewSummary(reviews), [reviews])
  const visibleReviews = useMemo(
    () => filterAndSortReviews(reviews, filter, sort),
    [reviews, filter, sort],
  )
  const displayError = queryError
    ? normalizeError(queryError, {
        source: "supabase_db",
        operation: "fetch_partner_venue_reviews",
      })
    : null

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-foreground">
            <Star className="size-4 fill-amber-400 text-amber-400" />
            Reviews
          </h2>
          <p className="text-xs text-muted-foreground">
            Read player feedback and ratings for <strong>{venueName}</strong>.
          </p>
        </div>
        <Badge className="w-fit bg-[#a21c78]/12 text-xs font-semibold tabular-nums text-[#a21c78] hover:bg-[#a21c78]/12 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]">
          {summary.total} {summary.total === 1 ? "review" : "reviews"}
        </Badge>
      </div>

      {displayError ? (
        <ErrorAlert error={displayError} operation={displayError.operation} />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card className="border-border bg-card text-foreground">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Average Rating
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tabular-nums">
                {summary.total > 0 ? summary.average.toFixed(1) : "—"}
              </span>
              <span className="text-xs text-muted-foreground">/ 5.0</span>
            </div>
            <div className="space-y-1.5">
              {STAR_LEVELS.map((star) => {
                const count = summary.distribution[star]
                const pct = summary.total > 0 ? Math.round((count / summary.total) * 100) : 0
                return (
                  <div key={star} className="flex items-center gap-2 text-[11px]">
                    <span className="w-5 shrink-0 font-medium tabular-nums text-muted-foreground">
                      {star}★
                    </span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-[#a21c78]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-5 shrink-0 text-right tabular-nums text-muted-foreground">
                      {count}
                    </span>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card text-foreground">
          <CardHeader className="flex flex-col gap-3 border-b border-border/70 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {FILTER_OPTIONS.map((option) => {
                const active = filter === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(option.id)}
                    className={cn(
                      "cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                      active
                        ? "border-[#a21c78] bg-[#a21c78] text-white"
                        : "border-border bg-background text-muted-foreground hover:border-[#a21c78]/50 hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>

            <div className="inline-flex w-fit rounded-lg border border-border bg-background p-0.5">
              {SORT_OPTIONS.map((option) => {
                const active = sort === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSort(option.id)}
                    className={cn(
                      "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                      active
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </CardHeader>

          <CardContent className="pt-4">
            {isLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin text-[#a21c78]" />
                Loading reviews...
              </div>
            ) : reviews.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <MessageSquare className="size-7 text-muted-foreground/60" />
                <p className="text-sm font-medium text-foreground">No reviews yet</p>
                <p className="max-w-sm text-xs text-muted-foreground">
                  Player reviews submitted on the public page for{" "}
                  <strong>{venueName}</strong> will appear here.
                </p>
              </div>
            ) : visibleReviews.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <p className="text-xs text-muted-foreground">
                  No reviews match the selected rating filter.
                </p>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setFilter("all")}
                  className="border-border bg-background hover:border-[#a21c78] hover:text-[#a21c78]"
                >
                  Reset filter
                </Button>
              </div>
            ) : (
              <div className="max-h-[480px] space-y-3 overflow-y-auto pr-1">
                {visibleReviews.map((review) => (
                  <div
                    key={review.id}
                    className="rounded-xl border border-border bg-background p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {review.authorName}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {formatDate(review.updatedAt)}
                        </p>
                      </div>
                      <Badge
                        className={cn(
                          "gap-1 text-[11px] font-semibold tabular-nums",
                          review.rating <= 3
                            ? "bg-amber-500/15 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
                            : "bg-[#a21c78]/12 text-[#a21c78] hover:bg-[#a21c78]/12 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]",
                        )}
                      >
                        <Star className="size-3 fill-current" />
                        {review.rating}.0
                      </Badge>
                    </div>
                    {review.tags.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {review.tags.map((tag) => (
                          <Badge
                            key={tag}
                            variant="outline"
                            className="border-border bg-card text-[10px] font-medium"
                          >
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                    <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-foreground/90">
                      {review.comment}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
