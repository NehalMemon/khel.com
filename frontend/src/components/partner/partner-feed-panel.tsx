"use client"

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardList,
  Flag,
  ImagePlus,
  LoaderCircle,
  MessageSquare,
  Pencil,
  Plus,
  Reply,
  Send,
  Trash2,
  X,
} from "lucide-react"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import { uploadImageToCloudinary } from "@/lib/queries/partner"
import {
  createPostComment,
  createVenuePost,
  deleteVenuePost,
  fetchLiveFeed,
  fetchPostRegistrations,
  reportPostComment,
  updateVenuePost,
} from "@/lib/queries/feed"
import {
  formatFeedRelativeTime,
  getDefaultRegistrationFields,
  validateFeedImageFile,
  validateRegistrationFields,
  type FeedCommentView,
  type FeedPostView,
  type RegistrationField,
  type RegistrationFieldType,
  type VenuePostRegistrationRecord,
} from "@/lib/venue-feed"
import { cn } from "@/lib/utils"

const FIELD_TYPES: ReadonlyArray<{ id: RegistrationFieldType; label: string }> = [
  { id: "text", label: "Short Text" },
  { id: "phone", label: "Phone" },
  { id: "number", label: "Number" },
  { id: "dropdown", label: "Dropdown" },
]

interface DraftField extends RegistrationField {
  optionsDraft: string
}

function toDraftFields(fields: RegistrationField[]): DraftField[] {
  return fields.map((f) => ({
    ...f,
    optionsDraft: (f.options ?? []).join(", "),
  }))
}

function fromDraftFields(drafts: DraftField[]): RegistrationField[] {
  return drafts.map((d) => ({
    id: d.id,
    label: d.label.trim(),
    type: d.type,
    required: d.required,
    ...(d.type === "dropdown"
      ? {
          options: d.optionsDraft
            .split(",")
            .map((o) => o.trim())
            .filter(Boolean),
        }
      : {}),
  }))
}

function makeFieldId(): string {
  return `field_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

export interface PartnerFeedPanelProps {
  venueId: string
  venueName: string
  venueSlug: string
  venueAvatarUrl: string | null
}

export function PartnerFeedPanel({
  venueId,
  venueName,
  venueSlug,
  venueAvatarUrl,
}: PartnerFeedPanelProps) {
  const { user, profile } = useAuth()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const editFileInputRef = useRef<HTMLInputElement | null>(null)

  const feedKey = ["live-feed", venueId] as const
  const postsQuery = useQuery({
    queryKey: feedKey,
    queryFn: () =>
      fetchLiveFeed({
        venueId,
        currentUserId: user?.id ?? null,
        currentUserName: profile?.name ?? venueName,
      }),
  })

  const [content, setContent] = useState("")
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [publishing, setPublishing] = useState(false)

  const [hasRegistration, setHasRegistration] = useState(false)
  const [registrationTitle, setRegistrationTitle] = useState("")
  const [draftFields, setDraftFields] = useState<DraftField[]>(() =>
    toDraftFields(getDefaultRegistrationFields()),
  )

  const [expandedPostIds, setExpandedPostIds] = useState<Record<string, boolean>>({})
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const [activeReplyTarget, setActiveReplyTarget] = useState<{
    postId: string
    commentId: string
    authorLabel: string
  } | null>(null)
  const [sendingReply, setSendingReply] = useState(false)

  const [editTarget, setEditTarget] = useState<FeedPostView | null>(null)
  const [editContent, setEditContent] = useState("")
  const [editImageUrl, setEditImageUrl] = useState<string | null>(null)
  const [editImagePublicId, setEditImagePublicId] = useState<string | null>(null)
  const [editNewFile, setEditNewFile] = useState<File | null>(null)
  const [editPreviewUrl, setEditPreviewUrl] = useState<string | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)

  const [deleteTarget, setDeleteTarget] = useState<FeedPostView | null>(null)
  const [deletingPost, setDeletingPost] = useState(false)

  const [reportTarget, setReportTarget] = useState<FeedCommentView | null>(null)
  const [reportReason, setReportReason] = useState("")
  const [submittingReport, setSubmittingReport] = useState(false)

  const [submissionsPost, setSubmissionsPost] = useState<FeedPostView | null>(null)
  const [submissions, setSubmissions] = useState<VenuePostRegistrationRecord[]>([])
  const [loadingSubmissions, setLoadingSubmissions] = useState(false)

  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (imagePreviewUrl && imagePreviewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(imagePreviewUrl)
      }
    }
  }, [imagePreviewUrl])

  useEffect(() => {
    return () => {
      if (editPreviewUrl && editPreviewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(editPreviewUrl)
      }
    }
  }, [editPreviewUrl])

  const posts = postsQuery.data ?? []
  const displayError =
    error ??
    (postsQuery.error
      ? normalizeError(postsQuery.error, {
          source: "supabase_db",
          operation: "fetch_partner_feed",
        })
      : null)

  function pickImageFile(file: File | null, target: "create" | "edit") {
    if (!file) return
    setError(null)
    const validation = validateFeedImageFile(file)
    if (!validation.valid) {
      setError(
        normalizeError(validation.error ?? "Invalid image file.", {
          source: "ui",
          operation: "validate_feed_image",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    const blobUrl = URL.createObjectURL(file)
    if (target === "create") {
      if (imagePreviewUrl && imagePreviewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(imagePreviewUrl)
      }
      setImageFile(file)
      setImagePreviewUrl(blobUrl)
    } else {
      if (editPreviewUrl && editPreviewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(editPreviewUrl)
      }
      setEditNewFile(file)
      setEditPreviewUrl(blobUrl)
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>, target: "create" | "edit") {
    const file = e.target.files?.[0] ?? null
    pickImageFile(file, target)
    e.target.value = ""
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0] ?? null
    pickImageFile(file, "create")
  }

  function updateDraftField(index: number, patch: Partial<DraftField>) {
    setDraftFields((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    )
  }

  function moveDraftField(index: number, direction: -1 | 1) {
    setDraftFields((prev) => {
      const nextIdx = index + direction
      if (nextIdx < 0 || nextIdx >= prev.length) return prev
      const copy = [...prev]
      const [moved] = copy.splice(index, 1)
      copy.splice(nextIdx, 0, moved)
      return copy
    })
  }

  function addDraftField() {
    setDraftFields((prev) => [
      ...prev,
      { id: makeFieldId(), label: "", type: "text", required: false, optionsDraft: "" },
    ])
  }

  function removeDraftField(index: number) {
    setDraftFields((prev) => prev.filter((_, idx) => idx !== index))
  }

  async function handlePublish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!user?.id || publishing) return
    setError(null)
    setNotice(null)

    const trimmedContent = content.trim()
    if (!trimmedContent) {
      setError(
        normalizeError("Write a message before publishing.", {
          source: "ui",
          operation: "validate_feed_post",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (trimmedContent.length > 2000) {
      setError(
        normalizeError("Post content must be 2,000 characters or fewer.", {
          source: "ui",
          operation: "validate_feed_post",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    const builtFields = hasRegistration ? fromDraftFields(draftFields) : []
    if (hasRegistration) {
      if (!registrationTitle.trim()) {
        setError(
          normalizeError("Enter a registration form title.", {
            source: "ui",
            operation: "validate_registration_form",
            httpStatus: 400,
            log: false,
          }),
        )
        return
      }
      const fieldValidation = validateRegistrationFields(builtFields)
      if (!fieldValidation.valid) {
        setError(
          normalizeError(fieldValidation.error ?? "Invalid registration fields.", {
            source: "ui",
            operation: "validate_registration_form",
            httpStatus: 400,
            log: false,
          }),
        )
        return
      }
    }

    setPublishing(true)
    const previousPosts = queryClient.getQueryData<FeedPostView[]>(feedKey) ?? []
    const now = new Date().toISOString()
    const optimisticId = `optimistic-${Date.now()}`

    try {
      let uploadedUrl: string | null = null
      let uploadedPublicId: string | null = null
      if (imageFile) {
        setUploadingImage(true)
        const uploaded = await uploadImageToCloudinary(imageFile, `khel/feed/${venueId}`)
        uploadedUrl = uploaded.secure_url
        uploadedPublicId = uploaded.public_id ?? null
        setUploadingImage(false)
      }

      const optimisticPost: FeedPostView = {
        id: optimisticId,
        venue_id: venueId,
        author_id: user.id,
        content: trimmedContent,
        image_url: uploadedUrl,
        image_public_id: uploadedPublicId,
        has_registration: hasRegistration,
        registration_title: hasRegistration ? registrationTitle.trim() : null,
        registration_fields: builtFields,
        created_at: now,
        updated_at: now,
        venueName,
        venueSlug,
        venueAvatarUrl,
        likeCount: 0,
        likedByMe: false,
        commentCount: 0,
        registrationCount: 0,
        alreadyRegistered: false,
        comments: [],
      }

      queryClient.setQueryData<FeedPostView[]>(feedKey, [optimisticPost, ...previousPosts])

      await createVenuePost({
        venueId,
        authorId: user.id,
        content: trimmedContent,
        imageUrl: uploadedUrl,
        imagePublicId: uploadedPublicId,
        hasRegistration,
        registrationTitle: hasRegistration ? registrationTitle.trim() : null,
        registrationFields: builtFields,
      })

      setContent("")
      if (imagePreviewUrl && imagePreviewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(imagePreviewUrl)
      }
      setImageFile(null)
      setImagePreviewUrl(null)
      setHasRegistration(false)
      setRegistrationTitle("")
      setDraftFields(toDraftFields(getDefaultRegistrationFields()))
      setNotice("Post published to the Live Feed.")
      void queryClient.invalidateQueries({ queryKey: feedKey })
      void queryClient.invalidateQueries({ queryKey: ["live-feed", "public"] })
    } catch (err) {
      setUploadingImage(false)
      queryClient.setQueryData<FeedPostView[]>(feedKey, previousPosts)
      setError(
        normalizeError(err, {
          source: uploadingImage ? "fetch" : "supabase_db",
          operation: "create_venue_post",
        }),
      )
    } finally {
      setPublishing(false)
    }
  }

  function openEditPost(post: FeedPostView) {
    setError(null)
    setEditTarget(post)
    setEditContent(post.content)
    setEditImageUrl(post.image_url)
    setEditImagePublicId(post.image_public_id)
    setEditNewFile(null)
    setEditPreviewUrl(null)
  }

  async function handleSaveEdit() {
    if (!editTarget || savingEdit) return
    const trimmed = editContent.trim()
    if (!trimmed) {
      setError(
        normalizeError("Caption cannot be empty.", {
          source: "ui",
          operation: "validate_edit_post",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    setSavingEdit(true)
    setError(null)
    try {
      let nextUrl = editImageUrl
      let nextPublicId = editImagePublicId
      if (editNewFile) {
        const uploaded = await uploadImageToCloudinary(editNewFile, `khel/feed/${venueId}`)
        nextUrl = uploaded.secure_url
        nextPublicId = uploaded.public_id ?? null
      }
      await updateVenuePost({
        postId: editTarget.id,
        content: trimmed,
        imageUrl: nextUrl,
        imagePublicId: nextPublicId,
      })
      setEditTarget(null)
      setNotice("Post updated.")
      void queryClient.invalidateQueries({ queryKey: feedKey })
      void queryClient.invalidateQueries({ queryKey: ["live-feed", "public"] })
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "update_venue_post" }))
    } finally {
      setSavingEdit(false)
    }
  }

  async function handleConfirmDeletePost() {
    if (!deleteTarget || deletingPost) return
    setDeletingPost(true)
    setError(null)
    const previousPosts = queryClient.getQueryData<FeedPostView[]>(feedKey) ?? []
    queryClient.setQueryData<FeedPostView[]>(
      feedKey,
      previousPosts.filter((p) => p.id !== deleteTarget.id),
    )
    try {
      await deleteVenuePost(deleteTarget.id)
      setDeleteTarget(null)
      setNotice("Post deleted.")
      void queryClient.invalidateQueries({ queryKey: feedKey })
      void queryClient.invalidateQueries({ queryKey: ["live-feed", "public"] })
    } catch (err) {
      queryClient.setQueryData<FeedPostView[]>(feedKey, previousPosts)
      setError(normalizeError(err, { source: "supabase_db", operation: "delete_venue_post" }))
    } finally {
      setDeletingPost(false)
    }
  }

  async function handleSendReply(postId: string, parentCommentId: string) {
    if (!user?.id || sendingReply) return
    const key = `${postId}:${parentCommentId}`
    const body = (replyDrafts[key] ?? "").trim()
    if (!body) return
    setSendingReply(true)
    setError(null)
    try {
      await createPostComment({
        postId,
        userId: user.id,
        parentCommentId,
        body,
      })
      setReplyDrafts((prev) => ({ ...prev, [key]: "" }))
      setActiveReplyTarget(null)
      setNotice("Reply posted.")
      void queryClient.invalidateQueries({ queryKey: feedKey })
      void queryClient.invalidateQueries({ queryKey: ["live-feed", "public"] })
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "reply_feed_comment" }))
    } finally {
      setSendingReply(false)
    }
  }

  async function handleConfirmReport() {
    if (!reportTarget || !user?.id || submittingReport) return
    const reason = reportReason.trim()
    if (!reason) {
      setError(
        normalizeError("Please enter a brief reason for flagging this comment.", {
          source: "ui",
          operation: "validate_comment_report",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    setSubmittingReport(true)
    setError(null)
    try {
      await reportPostComment({
        commentId: reportTarget.id,
        reporterId: user.id,
        reason,
      })
      setReportTarget(null)
      setReportReason("")
      setNotice("Comment flagged for admin review.")
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "report_feed_comment" }))
    } finally {
      setSubmittingReport(false)
    }
  }

  async function openSubmissions(post: FeedPostView) {
    setSubmissionsPost(post)
    setLoadingSubmissions(true)
    setSubmissions([])
    setError(null)
    try {
      const rows = await fetchPostRegistrations(post.id)
      setSubmissions(rows)
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "fetch_post_submissions" }))
    } finally {
      setLoadingSubmissions(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold tracking-tight text-foreground">Live Venue Feed</h2>
        <p className="text-xs text-muted-foreground">
          Share updates, tournament promos, and optional signup forms for{" "}
          <strong>{venueName}</strong>.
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
          title="Updated"
          autoDismissMs={5000}
          onDismiss={() => setNotice(null)}
        >
          {notice}
        </Notice>
      ) : null}

      {/* Direct Post Composer (no category picker) */}
      <Card className="border-border bg-card text-foreground">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold">Create Post</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handlePublish(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Textarea
                rows={3}
                maxLength={2000}
                value={content}
                disabled={publishing}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Share an announcement, weekend bracket, or room upgrade..."
                className="border-border bg-background text-sm focus-visible:ring-[#a21c78]/40"
              />
              <div className="flex justify-end text-[11px] tabular-nums text-muted-foreground">
                {content.length}/2000
              </div>
            </div>

            {/* Drag/Drop Cloudinary Image Picker */}
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={cn(
                "rounded-xl border border-dashed p-3 transition-colors",
                isDragging
                  ? "border-[#a21c78] bg-[#a21c78]/[0.06]"
                  : "border-border bg-background/60",
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => handleFileChange(e, "create")}
              />
              {imagePreviewUrl ? (
                <div className="relative overflow-hidden rounded-lg border border-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imagePreviewUrl}
                    alt="Post preview"
                    className="max-h-64 w-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label="Remove image"
                    disabled={publishing}
                    onClick={() => {
                      if (imagePreviewUrl.startsWith("blob:")) {
                        URL.revokeObjectURL(imagePreviewUrl)
                      }
                      setImageFile(null)
                      setImagePreviewUrl(null)
                    }}
                    className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-2">
                    <ImagePlus className="size-4 text-[#a21c78]" />
                    Drag an image here or pick JPG, PNG, or WEBP (max 5 MB)
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={publishing}
                    onClick={() => fileInputRef.current?.click()}
                    className="border-border bg-card hover:border-[#a21c78] hover:text-[#a21c78]"
                  >
                    Add Photo
                  </Button>
                </div>
              )}
            </div>

            {/* Optional Registration Form Builder */}
            <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <span className="space-y-0.5">
                  <span className="block text-xs font-semibold text-foreground">
                    Attach Registration Form
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    Let players sign up directly from this post.
                  </span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hasRegistration}
                  onClick={() => setHasRegistration((prev) => !prev)}
                  className={cn(
                    "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/40",
                    hasRegistration ? "bg-[#a21c78]" : "bg-muted-foreground/30",
                  )}
                >
                  <span
                    className={cn(
                      "inline-block size-3.5 rounded-full bg-white shadow transition-transform",
                      hasRegistration ? "translate-x-[18px]" : "translate-x-1",
                    )}
                  />
                </button>
              </label>

              {hasRegistration ? (
                <div className="space-y-3 border-t border-border pt-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="feed-reg-title" className="text-xs">
                      Form Title
                    </Label>
                    <Input
                      id="feed-reg-title"
                      value={registrationTitle}
                      onChange={(e) => setRegistrationTitle(e.target.value)}
                      placeholder="e.g., CS2 Weekend Cup Signup"
                      className="h-9 bg-background text-xs"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        Fields
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={addDraftField}
                        className="border-[#a21c78]/40 text-[#a21c78] hover:bg-[#a21c78]/10"
                      >
                        <Plus className="size-3" />
                        Add Field
                      </Button>
                    </div>

                    {draftFields.map((field, idx) => (
                      <div
                        key={field.id}
                        className="space-y-2 rounded-lg border border-border bg-card p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            value={field.label}
                            onChange={(e) => updateDraftField(idx, { label: e.target.value })}
                            placeholder="Field label"
                            className="h-8 min-w-[140px] flex-1 bg-background text-xs"
                          />
                          <div className="flex flex-wrap gap-1">
                            {FIELD_TYPES.map((ft) => (
                              <button
                                key={ft.id}
                                type="button"
                                onClick={() => updateDraftField(idx, { type: ft.id })}
                                className={cn(
                                  "cursor-pointer rounded-md border px-2 py-1 text-[10px] font-medium transition-colors",
                                  field.type === ft.id
                                    ? "border-[#a21c78] bg-[#a21c78] text-white"
                                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                                )}
                              >
                                {ft.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {field.type === "dropdown" ? (
                          <Input
                            value={field.optionsDraft}
                            onChange={(e) =>
                              updateDraftField(idx, { optionsDraft: e.target.value })
                            }
                            placeholder="Comma-separated options (e.g., Solo, Duo, Squad)"
                            className="h-8 bg-background text-xs"
                          />
                        ) : null}

                        <div className="flex items-center justify-between gap-2">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px]">
                            <input
                              type="checkbox"
                              checked={field.required}
                              onChange={(e) =>
                                updateDraftField(idx, { required: e.target.checked })
                              }
                              className="peer sr-only"
                            />
                            <span
                              aria-hidden="true"
                              className={cn(
                                "flex size-4 items-center justify-center rounded border transition-colors",
                                field.required
                                  ? "border-[#a21c78] bg-[#a21c78] text-white"
                                  : "border-black/20 bg-background dark:border-white/25",
                              )}
                            >
                              {field.required ? <Check className="size-2.5" strokeWidth={3} /> : null}
                            </span>
                            Required
                          </label>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label="Move field up"
                              disabled={idx === 0}
                              onClick={() => moveDraftField(idx, -1)}
                              className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
                            >
                              <ArrowUp className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Move field down"
                              disabled={idx === draftFields.length - 1}
                              onClick={() => moveDraftField(idx, 1)}
                              className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
                            >
                              <ArrowDown className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Remove field"
                              disabled={draftFields.length <= 1}
                              onClick={() => removeDraftField(idx)}
                              className="rounded p-1 text-destructive hover:bg-destructive/10 disabled:opacity-30"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={publishing || !content.trim()}
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                {publishing ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
                {uploadingImage ? "Uploading image..." : publishing ? "Publishing..." : "Publish Post"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Posts Management List */}
      {postsQuery.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin text-[#a21c78]" />
          Loading venue posts...
        </div>
      ) : posts.length === 0 ? (
        <Card className="border-dashed border-border bg-card text-foreground">
          <CardContent className="py-10 text-center text-xs text-muted-foreground">
            No posts published yet. Use the composer above to post your first update.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => {
            const expanded = Boolean(expandedPostIds[post.id])
            return (
              <Card key={post.id} className="border-border bg-card text-foreground">
                <CardContent className="space-y-3 pt-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{venueName}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatFeedRelativeTime(post.created_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => openEditPost(post)}
                      >
                        <Pencil className="size-3.5" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setDeleteTarget(post)}
                      >
                        <Trash2 className="size-3.5" />
                        Delete
                      </Button>
                    </div>
                  </div>

                  <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/95">
                    {post.content}
                  </p>

                  {post.image_url ? (
                    <div className="overflow-hidden rounded-xl border border-border">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={post.image_url}
                        alt="Post attachment"
                        className="max-h-96 w-full object-cover"
                      />
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="tabular-nums">{post.likeCount} likes</span>
                      <span>&middot;</span>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPostIds((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                        }
                        className="inline-flex cursor-pointer items-center gap-1 font-medium text-foreground hover:text-[#a21c78]"
                      >
                        <MessageSquare className="size-3.5" />
                        {post.commentCount} {post.commentCount === 1 ? "comment" : "comments"}
                      </button>
                    </div>

                    {post.has_registration ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void openSubmissions(post)}
                        className="border-[#a21c78]/40 bg-[#a21c78]/[0.06] text-[#a21c78] hover:border-[#a21c78] hover:bg-[#a21c78]/12 dark:text-[#F0ABDC]"
                      >
                        <ClipboardList className="size-3.5" />
                        View Submissions ({post.registrationCount})
                      </Button>
                    ) : null}
                  </div>

                  {/* Anti-Censorship Comment Moderation: Reply & Report ONLY */}
                  {expanded ? (
                    <div className="space-y-3 border-t border-border/70 pt-3">
                      {post.comments.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No comments yet.</p>
                      ) : (
                        post.comments.map((comment) => {
                          const replyKey = `${post.id}:${comment.id}`
                          const isReplyingHere =
                            activeReplyTarget?.postId === post.id &&
                            activeReplyTarget?.commentId === comment.id
                          return (
                            <div
                              key={comment.id}
                              className="space-y-2 rounded-xl border border-border bg-background p-3 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-foreground">
                                    {comment.authorName}
                                  </span>
                                  {comment.isOwnerReply ? (
                                    <Badge className="bg-[#a21c78] px-1.5 py-0 text-[9px] font-semibold text-white">
                                      Owner
                                    </Badge>
                                  ) : null}
                                  <span className="text-[10px] text-muted-foreground">
                                    {formatFeedRelativeTime(comment.created_at)}
                                  </span>
                                </div>
                                {!comment.isOwnerReply ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setActiveReplyTarget({
                                          postId: post.id,
                                          commentId: comment.id,
                                          authorLabel: comment.authorName,
                                        })
                                      }
                                      className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-[#a21c78]"
                                    >
                                      <Reply className="size-3" />
                                      Reply
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReportTarget(comment)
                                        setReportReason("")
                                      }}
                                      className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-amber-500/10 hover:text-amber-600"
                                    >
                                      <Flag className="size-3" />
                                      Flag
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                              <p className="whitespace-pre-line text-foreground/90">{comment.body}</p>

                              {comment.replies.length > 0 ? (
                                <div className="space-y-1.5 border-l-2 border-[#a21c78]/30 pl-3">
                                  {comment.replies.map((reply) => (
                                    <div key={reply.id} className="space-y-0.5">
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-semibold">{reply.authorName}</span>
                                        {reply.isOwnerReply ? (
                                          <Badge className="bg-[#a21c78] px-1.5 py-0 text-[9px] font-semibold text-white">
                                            Owner
                                          </Badge>
                                        ) : null}
                                        <span className="text-[10px] text-muted-foreground">
                                          {formatFeedRelativeTime(reply.created_at)}
                                        </span>
                                      </div>
                                      <p className="whitespace-pre-line text-foreground/90">
                                        {reply.body}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              ) : null}

                              {isReplyingHere ? (
                                <div className="flex gap-2 pt-1">
                                  <Input
                                    value={replyDrafts[replyKey] ?? ""}
                                    onChange={(e) =>
                                      setReplyDrafts((prev) => ({
                                        ...prev,
                                        [replyKey]: e.target.value,
                                      }))
                                    }
                                    placeholder={`Reply to ${activeReplyTarget.authorLabel}...`}
                                    className="h-8 bg-card text-xs"
                                  />
                                  <Button
                                    type="button"
                                    size="xs"
                                    disabled={sendingReply || !(replyDrafts[replyKey] ?? "").trim()}
                                    onClick={() => void handleSendReply(post.id, comment.id)}
                                    className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                                  >
                                    Send
                                  </Button>
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="ghost"
                                    onClick={() => setActiveReplyTarget(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          )
                        })
                      )}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Edit Post Modal */}
      <Dialog open={editTarget !== null} onOpenChange={(open) => !open && !savingEdit && setEditTarget(null)}>
        <DialogContent className="border-border bg-card text-foreground sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Post</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Update caption or attached photo.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Textarea
              rows={4}
              maxLength={2000}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              className="bg-background text-sm"
            />
            <input
              ref={editFileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => handleFileChange(e, "edit")}
            />
            {editPreviewUrl || editImageUrl ? (
              <div className="relative overflow-hidden rounded-lg border border-border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={editPreviewUrl ?? editImageUrl ?? ""}
                  alt="Edited post preview"
                  className="max-h-56 w-full object-cover"
                />
                <button
                  type="button"
                  aria-label="Remove photo"
                  onClick={() => {
                    if (editPreviewUrl?.startsWith("blob:")) URL.revokeObjectURL(editPreviewUrl)
                    setEditPreviewUrl(null)
                    setEditNewFile(null)
                    setEditImageUrl(null)
                    setEditImagePublicId(null)
                  }}
                  className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-full bg-black/70 text-white"
                >
                  <X className="size-4" />
                </button>
              </div>
            ) : null}
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => editFileInputRef.current?.click()}
            >
              <ImagePlus className="size-3.5" />
              {editImageUrl || editPreviewUrl ? "Replace Photo" : "Add Photo"}
            </Button>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={savingEdit} onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={savingEdit}
              onClick={() => void handleSaveEdit()}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              {savingEdit ? <LoaderCircle className="size-4 animate-spin" /> : null}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Post Confirmation Modal */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && !deletingPost && setDeleteTarget(null)}
      >
        <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this post?</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              This removes the post along with its likes, comments, and any attached registrations.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={deletingPost} onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deletingPost}
              onClick={() => void handleConfirmDeletePost()}
            >
              {deletingPost ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              Delete Post
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Report / Flag Comment Modal */}
      <Dialog
        open={reportTarget !== null}
        onOpenChange={(open) => !open && !submittingReport && setReportTarget(null)}
      >
        <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Flag Comment for Review</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Venue owners cannot delete customer comments directly. Flag it for platform moderation.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={3}
            maxLength={500}
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder="Describe why this comment violates community guidelines..."
            className="bg-background text-sm"
          />
          <DialogFooter>
            <Button
              variant="outline"
              disabled={submittingReport}
              onClick={() => setReportTarget(null)}
            >
              Cancel
            </Button>
            <Button
              disabled={submittingReport || !reportReason.trim()}
              onClick={() => void handleConfirmReport()}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              {submittingReport ? <LoaderCircle className="size-4 animate-spin" /> : <Flag className="size-4" />}
              Submit Flag
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Submissions Drawer / Modal */}
      <Dialog
        open={submissionsPost !== null}
        onOpenChange={(open) => !open && setSubmissionsPost(null)}
      >
        <DialogContent className="border-border bg-card text-foreground sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {submissionsPost?.registration_title || "Registration Submissions"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {submissions.length} {submissions.length === 1 ? "submission" : "submissions"} received.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
            {loadingSubmissions ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin text-[#a21c78]" />
                Loading submissions...
              </div>
            ) : submissions.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No player registrations submitted yet.
              </p>
            ) : (
              submissions.map((sub, idx) => (
                <div
                  key={sub.id}
                  className="space-y-1.5 rounded-xl border border-border bg-background p-3 text-xs"
                >
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span className="font-semibold text-foreground">Submission #{idx + 1}</span>
                    <span>{formatFeedRelativeTime(sub.created_at)}</span>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {(submissionsPost?.registration_fields ?? []).map((field) => (
                      <div key={field.id}>
                        <span className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                          {field.label}
                        </span>
                        <span className="font-medium text-foreground">
                          {sub.responses[field.id] || "—"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSubmissionsPost(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
