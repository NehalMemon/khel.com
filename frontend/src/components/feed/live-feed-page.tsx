"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  CheckCircle2,
  ClipboardList,
  Heart,
  LoaderCircle,
  MessageSquare,
  Pencil,
  Radio,
  Send,
  Share2,
  Trash2,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import {
  createPostComment,
  deletePostComment,
  fetchLiveFeed,
  submitPostRegistration,
  togglePostLike,
  updatePostComment,
} from "@/lib/queries/feed"
import {
  formatFeedRelativeTime,
  validateRegistrationResponses,
  type FeedCommentView,
  type FeedPostView,
} from "@/lib/venue-feed"
import { cn } from "@/lib/utils"

const PUBLIC_FEED_KEY = ["live-feed", "public"] as const

function countCommentSubtree(node: FeedCommentView): number {
  return 1 + node.replies.reduce((sum, child) => sum + countCommentSubtree(child), 0)
}

function updateCommentNode(
  nodes: readonly FeedCommentView[],
  commentId: string,
  body: string,
): FeedCommentView[] {
  return nodes.map((node) =>
    node.id === commentId
      ? { ...node, body, updated_at: new Date().toISOString() }
      : node.replies.length > 0
        ? { ...node, replies: updateCommentNode(node.replies, commentId, body) }
        : node,
  )
}

function removeCommentNode(
  nodes: readonly FeedCommentView[],
  commentId: string,
): { nodes: FeedCommentView[]; removedCount: number } {
  let removedCount = 0
  const next: FeedCommentView[] = []
  for (const node of nodes) {
    if (node.id === commentId) {
      removedCount += countCommentSubtree(node)
      continue
    }
    if (node.replies.length > 0) {
      const nested = removeCommentNode(node.replies, commentId)
      removedCount += nested.removedCount
      next.push(nested.removedCount > 0 ? { ...node, replies: nested.nodes } : node)
    } else {
      next.push(node)
    }
  }
  return { nodes: next, removedCount }
}

export function LiveFeedPage() {
  const { user, profile, isAuthenticated } = useAuth()
  const router = useRouter()
  const queryClient = useQueryClient()

  const feedQuery = useQuery({
    queryKey: [...PUBLIC_FEED_KEY, user?.id ?? "anon"],
    queryFn: () =>
      fetchLiveFeed({
        currentUserId: user?.id ?? null,
        currentUserName: profile?.name ?? null,
      }),
  })
  const queryKey = [...PUBLIC_FEED_KEY, user?.id ?? "anon"] as const

  const [expandedPosts, setExpandedPosts] = useState<Record<string, boolean>>({})
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({})
  const [sendingCommentFor, setSendingCommentFor] = useState<string | null>(null)
  const [editingComment, setEditingComment] = useState<{ id: string; body: string } | null>(null)
  const [savingCommentEdit, setSavingCommentEdit] = useState(false)
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null)

  const [registerPost, setRegisterPost] = useState<FeedPostView | null>(null)
  const [regResponses, setRegResponses] = useState<Record<string, string>>({})
  const [regError, setRegError] = useState<AppError | null>(null)
  const [submittingReg, setSubmittingReg] = useState(false)

  const [signInPromptOpen, setSignInPromptOpen] = useState(false)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const posts = feedQuery.data ?? []
  const displayError =
    error ??
    (feedQuery.error
      ? normalizeError(feedQuery.error, {
          source: "supabase_db",
          operation: "fetch_live_feed",
        })
      : null)

  function requireSignIn(): boolean {
    if (isAuthenticated && user?.id) return true
    setSignInPromptOpen(true)
    return false
  }

  async function handleLike(post: FeedPostView) {
    if (!requireSignIn() || !user?.id) return
    setError(null)
    const previous = queryClient.getQueryData<FeedPostView[]>(queryKey) ?? []
    queryClient.setQueryData<FeedPostView[]>(
      queryKey,
      previous.map((item) =>
        item.id === post.id
          ? {
              ...item,
              likedByMe: !item.likedByMe,
              likeCount: Math.max(0, item.likeCount + (item.likedByMe ? -1 : 1)),
            }
          : item,
      ),
    )
    try {
      await togglePostLike({
        postId: post.id,
        userId: user.id,
        currentlyLiked: post.likedByMe,
      })
    } catch (err) {
      queryClient.setQueryData<FeedPostView[]>(queryKey, previous)
      setError(normalizeError(err, { source: "supabase_db", operation: "toggle_post_like" }))
    }
  }

  async function handleSubmitComment(postId: string, e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!requireSignIn() || !user?.id) return
    const body = (commentDrafts[postId] ?? "").trim()
    if (!body) return
    setSendingCommentFor(postId)
    setError(null)
    try {
      const created = await createPostComment({ postId, userId: user.id, body })
      const newComment: FeedCommentView = {
        ...created,
        authorName: profile?.name?.trim() || "You",
        isOwnerReply: false,
        replies: [],
      }
      queryClient.setQueryData<FeedPostView[]>(queryKey, (prev = []) =>
        prev.map((post) => {
          if (post.id !== postId) return post
          if (post.comments.some((c) => c.id === newComment.id)) return post
          return {
            ...post,
            commentCount: post.commentCount + 1,
            comments: [...post.comments, newComment],
          }
        }),
      )
      setCommentDrafts((prev) => ({ ...prev, [postId]: "" }))
      setNotice("Comment posted.")
      void queryClient.invalidateQueries({ queryKey })
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "create_post_comment" }))
    } finally {
      setSendingCommentFor(null)
    }
  }

  async function handleSaveCommentEdit() {
    if (!editingComment || savingCommentEdit) return
    const trimmed = editingComment.body.trim()
    if (!trimmed) return
    setSavingCommentEdit(true)
    setError(null)
    try {
      await updatePostComment({ commentId: editingComment.id, body: trimmed })
      const targetId = editingComment.id
      queryClient.setQueryData<FeedPostView[]>(queryKey, (prev = []) =>
        prev.map((post) => ({
          ...post,
          comments: updateCommentNode(post.comments, targetId, trimmed),
        })),
      )
      setEditingComment(null)
      setNotice("Comment updated.")
      void queryClient.invalidateQueries({ queryKey })
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "update_post_comment" }))
    } finally {
      setSavingCommentEdit(false)
    }
  }

  async function handleDeleteComment(commentId: string) {
    setDeletingCommentId(commentId)
    setError(null)
    try {
      await deletePostComment(commentId)
      queryClient.setQueryData<FeedPostView[]>(queryKey, (prev = []) =>
        prev.map((post) => {
          const result = removeCommentNode(post.comments, commentId)
          if (result.removedCount === 0) return post
          return {
            ...post,
            commentCount: Math.max(0, post.commentCount - result.removedCount),
            comments: result.nodes,
          }
        }),
      )
      setNotice("Comment deleted.")
      void queryClient.invalidateQueries({ queryKey })
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "delete_post_comment" }))
    } finally {
      setDeletingCommentId(null)
    }
  }

  async function handleShare(post: FeedPostView) {
    const shareUrl = `${window.location.origin}/feed#post-${post.id}`
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: `${post.venueName} on Khel.com`,
          text: post.content.slice(0, 140),
          url: shareUrl,
        })
        return
      }
      await navigator.clipboard.writeText(shareUrl)
      setNotice("Post link copied!")
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return
      try {
        await navigator.clipboard.writeText(shareUrl)
        setNotice("Post link copied!")
      } catch (copyErr) {
        setError(normalizeError(copyErr, { source: "ui", operation: "share_feed_post" }))
      }
    }
  }

  function openRegisterModal(post: FeedPostView) {
    if (!requireSignIn()) return
    setRegError(null)
    const defaults: Record<string, string> = {}
    for (const field of post.registration_fields) {
      if (field.id === "name" && profile?.name) defaults[field.id] = profile.name
      else if (field.id === "contact" && profile?.phone && !profile.phone.startsWith("pending-")) {
        defaults[field.id] = profile.phone
      } else {
        defaults[field.id] = ""
      }
    }
    setRegResponses(defaults)
    setRegisterPost(post)
  }

  async function handleSubmitRegistration(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!registerPost || !user?.id || submittingReg) return
    setRegError(null)

    const validation = validateRegistrationResponses(
      registerPost.registration_fields,
      regResponses,
    )
    if (!validation.valid) {
      setRegError(
        normalizeError(validation.error ?? "Please complete required fields.", {
          source: "ui",
          operation: "validate_registration_responses",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    setSubmittingReg(true)
    try {
      const targetPostId = registerPost.id
      await submitPostRegistration({
        postId: targetPostId,
        userId: user.id,
        responses: regResponses,
      })
      queryClient.setQueryData<FeedPostView[]>(queryKey, (prev = []) =>
        prev.map((post) =>
          post.id === targetPostId
            ? {
                ...post,
                alreadyRegistered: true,
                registrationCount: post.registrationCount + 1,
              }
            : post,
        ),
      )
      setRegisterPost(null)
      setRegResponses({})
      setNotice("You're registered! The venue owner can now see your submission.")
      void queryClient.invalidateQueries({ queryKey })
    } catch (err) {
      setRegError(
        normalizeError(err, { source: "supabase_db", operation: "submit_post_registration" }),
      )
    } finally {
      setSubmittingReg(false)
    }
  }

  function renderCommentNode(comment: FeedCommentView) {
    const isMine = Boolean(user?.id && comment.user_id === user.id)
    const isEditing = editingComment?.id === comment.id
    return (
      <div
        key={comment.id}
        className="space-y-1.5 rounded-xl border border-border bg-background p-3 text-xs"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-foreground">{comment.authorName}</span>
            {comment.isOwnerReply ? (
              <Badge className="bg-[#a21c78] px-1.5 py-0 text-[9px] font-semibold text-white">
                Owner
              </Badge>
            ) : null}
            <span className="text-[10px] text-muted-foreground">
              {formatFeedRelativeTime(comment.created_at)}
            </span>
          </div>
          {isMine && !isEditing ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Edit comment"
                onClick={() => setEditingComment({ id: comment.id, body: comment.body })}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Pencil className="size-3" />
              </button>
              <button
                type="button"
                aria-label="Delete comment"
                disabled={deletingCommentId === comment.id}
                onClick={() => void handleDeleteComment(comment.id)}
                className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          ) : null}
        </div>

        {isEditing ? (
          <div className="space-y-2">
            <Input
              value={editingComment.body}
              onChange={(e) => setEditingComment({ id: comment.id, body: e.target.value })}
              className="h-8 bg-card text-xs"
            />
            <div className="flex justify-end gap-1.5">
              <Button size="xs" variant="ghost" onClick={() => setEditingComment(null)}>
                Cancel
              </Button>
              <Button
                size="xs"
                disabled={savingCommentEdit || !editingComment.body.trim()}
                onClick={() => void handleSaveCommentEdit()}
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                Save
              </Button>
            </div>
          </div>
        ) : (
          <p className="whitespace-pre-line text-foreground/90">{comment.body}</p>
        )}

        {comment.replies.length > 0 ? (
          <div className="mt-2 space-y-2 border-l-2 border-[#a21c78]/30 pl-3">
            {comment.replies.map((reply) => renderCommentNode(reply))}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#a21c78]">
          <Radio className="size-3.5" />
          Live Venue Feed
        </p>
        <h1 className="text-3xl font-black tracking-tight text-foreground">
          Updates &amp; Tournaments
        </h1>
        <p className="text-sm text-muted-foreground">
          Follow announcements, events, and open signups straight from Khel.com venues.
        </p>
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
          title="Done"
          autoDismissMs={5000}
          onDismiss={() => setNotice(null)}
        >
          {notice}
        </Notice>
      ) : null}

      {feedQuery.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <LoaderCircle className="size-5 animate-spin text-[#a21c78]" />
          Loading live feed...
        </div>
      ) : posts.length === 0 ? (
        <Card className="border-dashed border-border bg-card text-foreground">
          <CardContent className="py-16 text-center text-sm text-muted-foreground">
            No venue updates posted yet. Check back soon!
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          {posts.map((post) => {
            const expanded = Boolean(expandedPosts[post.id])
            const venueHref = post.venueSlug ? `/venues/${post.venueSlug}` : "/"
            return (
              <Card
                key={post.id}
                id={`post-${post.id}`}
                className="overflow-hidden border-border bg-card text-foreground"
              >
                <CardContent className="space-y-4 pt-5">
                  <div className="flex items-center justify-between gap-3">
                    <Link href={venueHref} className="group flex min-w-0 items-center gap-3">
                      {post.venueAvatarUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={post.venueAvatarUrl}
                          alt={post.venueName}
                          className="size-10 shrink-0 rounded-full border border-border object-cover"
                        />
                      ) : (
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#a21c78]/15 text-sm font-bold text-[#a21c78]">
                          {post.venueName.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-foreground group-hover:text-[#a21c78]">
                          {post.venueName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatFeedRelativeTime(post.created_at)}
                        </p>
                      </div>
                    </Link>

                    {post.has_registration ? (
                      post.alreadyRegistered ? (
                        <Badge className="shrink-0 gap-1 bg-emerald-500/15 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400">
                          <CheckCircle2 className="size-3.5" />
                          Already Registered
                        </Badge>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => openRegisterModal(post)}
                          className="shrink-0 bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                        >
                          <ClipboardList className="size-3.5" />
                          Register
                        </Button>
                      )
                    ) : null}
                  </div>

                  <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/95">
                    {post.content}
                  </p>

                  {post.image_url ? (
                    <div className="overflow-hidden rounded-xl border border-border">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={post.image_url}
                        alt={`${post.venueName} update`}
                        className="max-h-[460px] w-full object-cover"
                      />
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleLike(post)}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                          post.likedByMe
                            ? "border-[#a21c78]/50 bg-[#a21c78]/12 text-[#a21c78]"
                            : "border-border bg-background text-muted-foreground hover:border-[#a21c78]/40 hover:text-foreground",
                        )}
                      >
                        <Heart className={cn("size-3.5", post.likedByMe && "fill-current")} />
                        <span className="tabular-nums">{post.likeCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPosts((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                        }
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-[#a21c78]/40 hover:text-foreground"
                      >
                        <MessageSquare className="size-3.5" />
                        <span className="tabular-nums">{post.commentCount}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleShare(post)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-[#a21c78]/40 hover:text-foreground"
                    >
                      <Share2 className="size-3.5" />
                      Share
                    </button>
                  </div>

                  {expanded ? (
                    <div className="space-y-3 border-t border-border/70 pt-3">
                      {isAuthenticated ? (
                        <form
                          onSubmit={(e) => void handleSubmitComment(post.id, e)}
                          className="flex gap-2"
                        >
                          <Input
                            value={commentDrafts[post.id] ?? ""}
                            onChange={(e) =>
                              setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                            }
                            maxLength={1000}
                            placeholder="Write a comment..."
                            className="h-9 bg-background text-xs"
                          />
                          <Button
                            type="submit"
                            size="sm"
                            disabled={
                              sendingCommentFor === post.id ||
                              !(commentDrafts[post.id] ?? "").trim()
                            }
                            className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                          >
                            {sendingCommentFor === post.id ? (
                              <LoaderCircle className="size-3.5 animate-spin" />
                            ) : (
                              <Send className="size-3.5" />
                            )}
                          </Button>
                        </form>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          <Link
                            href="/auth/sign-in"
                            className="font-semibold text-[#a21c78] hover:underline"
                          >
                            Sign in
                          </Link>{" "}
                          to join the conversation.
                        </p>
                      )}

                      {post.comments.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No comments yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {post.comments.map((comment) => renderCommentNode(comment))}
                        </div>
                      )}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Dynamic Registration Modal */}
      <Dialog
        open={registerPost !== null}
        onOpenChange={(open) => !open && !submittingReg && setRegisterPost(null)}
      >
        <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{registerPost?.registration_title || "Event Registration"}</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Submitting to <strong>{registerPost?.venueName}</strong>. One registration per account.
            </DialogDescription>
          </DialogHeader>

          {registerPost ? (
            <form onSubmit={(e) => void handleSubmitRegistration(e)} className="space-y-3.5">
              {regError ? (
                <ErrorAlert
                  error={regError}
                  operation={regError.operation}
                  onDismiss={() => setRegError(null)}
                />
              ) : null}

              {registerPost.registration_fields.map((field) => (
                <div key={field.id} className="space-y-1.5">
                  <Label htmlFor={`reg-${field.id}`} className="text-xs">
                    {field.label}
                    {field.required ? <span className="ml-0.5 text-destructive">*</span> : null}
                  </Label>
                  {field.type === "dropdown" ? (
                    <Select
                      value={regResponses[field.id] ?? ""}
                      onValueChange={(value) =>
                        setRegResponses((prev) => ({ ...prev, [field.id]: value }))
                      }
                    >
                      <SelectTrigger id={`reg-${field.id}`} className="h-9 bg-background text-xs">
                        <SelectValue placeholder="Select an option" />
                      </SelectTrigger>
                      <SelectContent>
                        {(field.options ?? []).map((option) => (
                          <SelectItem key={option} value={option}>
                            {option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id={`reg-${field.id}`}
                      type={
                        field.type === "number"
                          ? "number"
                          : field.type === "phone"
                            ? "tel"
                            : "text"
                      }
                      value={regResponses[field.id] ?? ""}
                      onChange={(e) =>
                        setRegResponses((prev) => ({ ...prev, [field.id]: e.target.value }))
                      }
                      className="h-9 bg-background text-xs"
                    />
                  )}
                </div>
              ))}

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submittingReg}
                  onClick={() => setRegisterPost(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={submittingReg}
                  className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                >
                  {submittingReg ? <LoaderCircle className="size-4 animate-spin" /> : null}
                  Submit Registration
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Sign-in Prompt Dialog */}
      <Dialog open={signInPromptOpen} onOpenChange={setSignInPromptOpen}>
        <DialogContent className="border-border bg-card text-foreground sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Sign in required</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Sign in with your Khel.com account to like posts, comment, or register for events.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSignInPromptOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => router.push("/auth/sign-in")}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              Sign in
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
