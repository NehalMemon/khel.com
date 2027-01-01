"use client"

import { useMemo, useState } from "react"
import { Flag, LoaderCircle, MessageSquare, Pencil, Reply, Star } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { ErrorAlert } from "@/components/app/error-alert"
import { ExportMenu } from "@/components/app/export-menu"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import { formatExportTimestamp, type ExportColumn } from "@/lib/export-data"
import {
  computeReviewSummary,
  filterAndSortReviews,
  reportReview,
  useVenueReviews,
  type ReviewFilter,
  type ReviewRating,
  type ReviewSort,
  type VenueReview,
} from "@/lib/venue-reviews"
import { cn } from "@/lib/utils"

const FILTER_OPTIONS: ReadonlyArray<{ id: ReviewFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "unreplied", label: "Unreplied" },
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
  const { user } = useAuth()
  const {
    reviews,
    isLoading,
    error: queryError,
    submitReply,
    isReplying,
    editReply,
    isEditingReply,
  } = useVenueReviews(venueId)

  const [filter, setFilter] = useState<ReviewFilter>("all")
  const [sort, setSort] = useState<ReviewSort>("newest")

  const [activeReplyId, setActiveReplyId] = useState<string | null>(null)
  const [replyDraft, setReplyDraft] = useState("")

  const [reportTarget, setReportTarget] = useState<VenueReview | null>(null)
  const [reportReason, setReportReason] = useState("")
  const [reportError, setReportError] = useState<AppError | null>(null)
  const [submittingReport, setSubmittingReport] = useState(false)

  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const summary = useMemo(() => computeReviewSummary(reviews), [reviews])
  const visibleReviews = useMemo(
    () => filterAndSortReviews(reviews, filter, sort),
    [reviews, filter, sort],
  )
  const reviewExportColumns = useMemo<ExportColumn<VenueReview>[]>(
    () => [
      { header: "Branch", value: () => venueName },
      { header: "Date", value: (r) => formatExportTimestamp(r.updatedAt), asText: true },
      { header: "Rating", value: (r) => r.rating },
      { header: "Author", value: (r) => r.authorName },
      { header: "Tags", value: (r) => r.tags.join(", ") },
      { header: "Comment", value: (r) => r.comment },
      { header: "Owner Reply", value: (r) => r.ownerReply?.body ?? "" },
      {
        header: "Replied At",
        value: (r) => formatExportTimestamp(r.ownerReply?.updatedAt ?? null),
        asText: true,
      },
    ],
    [venueName],
  )
  const displayError =
    error ??
    (queryError
      ? normalizeError(queryError, {
          source: "supabase_db",
          operation: "fetch_partner_venue_reviews",
        })
      : null)

  function openReplyForm(review: VenueReview) {
    setError(null)
    setActiveReplyId(review.id)
    setReplyDraft(review.ownerReply?.body ?? "")
  }

  async function handleSaveReply(review: VenueReview) {
    const body = replyDraft.trim()
    if (!body || isReplying || isEditingReply) return
    setError(null)
    setNotice(null)
    try {
      if (review.ownerReply) {
        await editReply({ reviewId: review.id, replyId: review.ownerReply.id, body })
        setNotice("Owner reply updated.")
      } else {
        await submitReply({ reviewId: review.id, body })
        setNotice("Reply posted.")
      }
      setActiveReplyId(null)
      setReplyDraft("")
    } catch (err) {
      setError(
        normalizeError(err, {
          source: "supabase_db",
          operation: review.ownerReply ? "update_review_reply" : "reply_to_review",
        }),
      )
    }
  }

  async function handleConfirmReport() {
    if (!reportTarget || submittingReport) return
    const reason = reportReason.trim()
    if (!reason) {
      setReportError(
        normalizeError("Enter a brief reason before flagging this review.", {
          source: "ui",
          operation: "validate_review_report",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    setSubmittingReport(true)
    setReportError(null)
    setNotice(null)
    try {
      await reportReview({ reviewId: reportTarget.id, reason })
      setReportTarget(null)
      setReportReason("")
      setNotice("Review flagged for admin review.")
    } catch (err) {
      setReportError(normalizeError(err, { source: "supabase_db", operation: "report_review" }))
    } finally {
      setSubmittingReport(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-foreground">
            <Star className="size-4 fill-amber-400 text-amber-400" />
            Reviews Inbox
          </h2>
          <p className="text-xs text-muted-foreground">
            Respond to player feedback for <strong>{venueName}</strong>. Customer reviews cannot be
            deleted by owners — flag inappropriate entries for moderation.
          </p>
        </div>
        <ExportMenu
          filename={`${venueName}-reviews`}
          sheetName="Reviews"
          columns={reviewExportColumns}
          rows={visibleReviews}
          disabled={isLoading}
          onExported={(format, count) =>
            setNotice(`Exported ${count} review(s) as ${format.toUpperCase()}.`)
          }
          onError={(err) => setError(err)}
        />
      </div>

      {/* Compact Branch-Scoped KPI Counters */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="border-border bg-card text-foreground">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium text-muted-foreground">Average Rating</p>
            <p className="mt-1 flex items-baseline gap-1 text-2xl font-bold tabular-nums">
              {summary.total > 0 ? summary.average.toFixed(1) : "—"}
              <span className="text-xs font-normal text-muted-foreground">/ 5.0</span>
            </p>
          </CardContent>
        </Card>
        <Card className="border-border bg-card text-foreground">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium text-muted-foreground">Total Reviews</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{summary.total}</p>
          </CardContent>
        </Card>
        <Card className="border-border bg-card text-foreground">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium text-muted-foreground">Unreplied</p>
            <p
              className={cn(
                "mt-1 text-2xl font-bold tabular-nums",
                summary.unrepliedCount > 0 ? "text-[#a21c78] dark:text-[#F0ABDC]" : "text-foreground",
              )}
            >
              {summary.unrepliedCount}
            </p>
          </CardContent>
        </Card>
        <Card className="border-border bg-card text-foreground">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium text-muted-foreground">&le; 3★</p>
            <p
              className={cn(
                "mt-1 text-2xl font-bold tabular-nums",
                summary.lowRatingCount > 0 ? "text-amber-600 dark:text-amber-400" : "text-foreground",
              )}
            >
              {summary.lowRatingCount}
            </p>
          </CardContent>
        </Card>
      </div>

      {displayError ? (
        <ErrorAlert
          error={displayError}
          operation={displayError.operation}
          onDismiss={error ? () => setError(null) : undefined}
        />
      ) : null}
      {notice ? (
        <Notice
          tone="success"
          title="Updated"
          autoDismissMs={5000}
          onDismiss={() => setNotice(null)}
          className="border-[#a21c78]/35 bg-[#a21c78]/[0.07] text-[#7e155d] dark:border-[#a21c78]/50 dark:bg-[#a21c78]/15 dark:text-[#f5c2e7]"
        >
          {notice}
        </Notice>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card className="self-start border-border bg-card text-foreground">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Rating Breakdown
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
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
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                      active
                        ? "border-[#a21c78] bg-[#a21c78] text-white"
                        : "border-border bg-background text-muted-foreground hover:border-[#a21c78]/50 hover:text-foreground",
                    )}
                  >
                    <span>{option.label}</span>
                    {option.id === "unreplied" && summary.unrepliedCount > 0 ? (
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0 text-[10px] font-semibold tabular-nums",
                          active
                            ? "bg-white/20 text-white"
                            : "bg-[#a21c78]/12 text-[#a21c78] dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]",
                        )}
                      >
                        {summary.unrepliedCount}
                      </span>
                    ) : null}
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
                  No reviews match the selected filter.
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
              <div className="max-h-[540px] space-y-3 overflow-y-auto pr-1">
                {visibleReviews.map((review) => {
                  const isEditingThis = activeReplyId === review.id
                  const savingThis = isEditingThis && (isReplying || isEditingReply)
                  return (
                    <div
                      key={review.id}
                      className="space-y-2.5 rounded-xl border border-border bg-background p-3.5 text-xs"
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
                        <div className="flex flex-wrap gap-1.5">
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

                      <p className="whitespace-pre-line text-xs leading-relaxed text-foreground/90">
                        {review.comment}
                      </p>

                      {review.ownerReply && !isEditingThis ? (
                        <div className="space-y-1 rounded-lg border border-[#a21c78]/25 bg-[#a21c78]/[0.06] p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <Badge className="bg-[#a21c78] px-1.5 py-0 text-[9px] font-semibold text-white">
                                Owner
                              </Badge>
                              <span className="text-[10px] text-muted-foreground">
                                {formatDate(review.ownerReply.updatedAt)}
                              </span>
                            </div>
                            {user?.id && review.ownerReply.authorId === user.id ? (
                              <button
                                type="button"
                                onClick={() => openReplyForm(review)}
                                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#a21c78] hover:bg-[#a21c78]/10"
                              >
                                <Pencil className="size-3" />
                                Edit Reply
                              </button>
                            ) : null}
                          </div>
                          <p className="whitespace-pre-line text-xs text-foreground/90">
                            {review.ownerReply.body}
                          </p>
                        </div>
                      ) : null}

                      {isEditingThis ? (
                        <div className="space-y-2 rounded-lg border border-border bg-card p-2.5">
                          <Textarea
                            rows={2}
                            maxLength={1000}
                            value={replyDraft}
                            disabled={savingThis}
                            onChange={(e) => setReplyDraft(e.target.value)}
                            placeholder="Write your official owner response..."
                            className="bg-background text-xs focus-visible:ring-[#a21c78]/40"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] tabular-nums text-muted-foreground">
                              {replyDraft.trim().length}/1000
                            </span>
                            <div className="flex gap-1.5">
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                disabled={savingThis}
                                onClick={() => {
                                  setActiveReplyId(null)
                                  setReplyDraft("")
                                }}
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                disabled={savingThis || !replyDraft.trim()}
                                onClick={() => void handleSaveReply(review)}
                                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                              >
                                {savingThis ? <LoaderCircle className="size-3 animate-spin" /> : null}
                                {review.ownerReply ? "Save Reply" : "Post Reply"}
                              </Button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 border-t border-border/60 pt-2">
                          {!review.ownerReply ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() => openReplyForm(review)}
                              className="border-[#a21c78]/35 text-[#a21c78] hover:border-[#a21c78] hover:bg-[#a21c78]/10"
                            >
                              <Reply className="size-3" />
                              Reply
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => {
                              setReportError(null)
                              setReportTarget(review)
                              setReportReason("")
                            }}
                            className="text-muted-foreground hover:bg-amber-500/10 hover:text-amber-600"
                          >
                            <Flag className="size-3" />
                            Flag
                          </Button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Report / Flag Review Modal (no owner hard-delete) */}
      <Dialog
        open={reportTarget !== null}
        onOpenChange={(open) => {
          if (!open && !submittingReport) {
            setReportTarget(null)
            setReportError(null)
          }
        }}
      >
        <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Flag Review for Moderation</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Owners cannot delete customer reviews directly. Explain why this review should be
              reviewed by platform moderators.
            </DialogDescription>
          </DialogHeader>
          {reportError ? (
            <ErrorAlert
              error={reportError}
              operation={reportError.operation}
              onDismiss={() => setReportError(null)}
            />
          ) : null}
          <Textarea
            rows={3}
            maxLength={500}
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder="e.g., Spam, abusive language, or unrelated venue..."
            className="bg-background text-sm focus-visible:ring-[#a21c78]/40"
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submittingReport}
              onClick={() => {
                setReportTarget(null)
                setReportError(null)
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={submittingReport || !reportReason.trim()}
              onClick={() => void handleConfirmReport()}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              {submittingReport ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <Flag className="size-3.5" />
              )}
              Submit Flag
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
