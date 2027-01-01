"use client"

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  ClipboardList,
  FileText,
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { ErrorAlert } from "@/components/app/error-alert"
import { ExportMenu } from "@/components/app/export-menu"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import { formatExportTimestamp, type ExportColumn } from "@/lib/export-data"
import { uploadImageToCloudinary } from "@/lib/queries/partner"
import {
  createPostComment,
  createVenuePost,
  deleteVenuePost,
  fetchLiveFeed,
  fetchPostRegistrations,
  promoteDueScheduledPostsOnServer,
  reportPostComment,
  setVenuePostStatus,
  updateVenuePost,
} from "@/lib/queries/feed"
import {
  formatFeedRelativeTime,
  formatScheduledLabel,
  getDefaultRegistrationFields,
  promoteDueScheduledPosts,
  validateFeedImageFile,
  validateRegistrationFields,
  validateScheduledFor,
  type FeedCommentView,
  type FeedPostView,
  type PostStatus,
  type RegistrationField,
  type RegistrationFieldType,
  type VenuePostRecord,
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

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

type StatusFilter = "all" | PostStatus

const STATUS_FILTER_OPTIONS: ReadonlyArray<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "published", label: "Published" },
  { id: "scheduled", label: "Scheduled" },
  { id: "draft", label: "Drafts" },
]

const STATUS_FILTER_LABEL: Record<PostStatus, string> = {
  published: "Published",
  scheduled: "Scheduled",
  draft: "Drafts",
}

function mergePostRecord(existing: FeedPostView, updated: VenuePostRecord): FeedPostView {
  return {
    ...existing,
    ...updated,
    venueName: existing.venueName,
    venueSlug: existing.venueSlug,
    venueAvatarUrl: existing.venueAvatarUrl,
    likeCount: existing.likeCount,
    likedByMe: existing.likedByMe,
    commentCount: existing.commentCount,
    registrationCount: existing.registrationCount,
    alreadyRegistered: existing.alreadyRegistered,
    comments: existing.comments,
  }
}

function appendReplyToComments(
  nodes: readonly FeedCommentView[],
  parentCommentId: string,
  reply: FeedCommentView,
): { nodes: FeedCommentView[]; inserted: boolean } {
  let inserted = false
  const next = nodes.map((node) => {
    if (node.id === parentCommentId) {
      inserted = true
      if (node.replies.some((r) => r.id === reply.id)) return node
      return { ...node, replies: [...node.replies, reply] }
    }
    if (node.replies.length === 0) return node
    const nested = appendReplyToComments(node.replies, parentCommentId, reply)
    if (!nested.inserted) return node
    inserted = true
    return { ...node, replies: nested.nodes }
  })
  return { nodes: next, inserted }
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
  const router = useRouter()
  const { user, profile } = useAuth()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const editFileInputRef = useRef<HTMLInputElement | null>(null)

  const feedKey = useMemo(() => ["live-feed", venueId] as const, [venueId])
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
  const [scheduleEnabled, setScheduleEnabled] = useState(false)
  const [scheduledForInput, setScheduledForInput] = useState("")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null)

  const [expandedPostIds, setExpandedPostIds] = useState<Record<string, boolean>>({})
  const [expandedBodyIds, setExpandedBodyIds] = useState<Record<string, boolean>>({})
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
  const [editStatus, setEditStatus] = useState<PostStatus>("published")
  const [editScheduledFor, setEditScheduledFor] = useState("")
  const [editError, setEditError] = useState<AppError | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)

  const [deleteTarget, setDeleteTarget] = useState<FeedPostView | null>(null)
  const [deleteError, setDeleteError] = useState<AppError | null>(null)
  const [deletingPost, setDeletingPost] = useState(false)

  const [reportTarget, setReportTarget] = useState<FeedCommentView | null>(null)
  const [reportReason, setReportReason] = useState("")
  const [reportError, setReportError] = useState<AppError | null>(null)
  const [submittingReport, setSubmittingReport] = useState(false)

  const [submissionsPost, setSubmissionsPost] = useState<FeedPostView | null>(null)
  const [submissions, setSubmissions] = useState<VenuePostRegistrationRecord[]>([])
  const [submissionsError, setSubmissionsError] = useState<AppError | null>(null)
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

  const posts = useMemo(() => postsQuery.data ?? [], [postsQuery.data])
  const hasScheduledPosts = posts.some((p) => p.status === "scheduled")

  useEffect(() => {
    if (!hasScheduledPosts) return
    let cancelled = false
    let inFlight = false
    const timer = window.setInterval(() => {
      if (inFlight) return
      const current = queryClient.getQueryData<FeedPostView[]>(feedKey) ?? []
      const nowMs = Date.now()
      const hasDuePost = current.some((post) => {
        if (post.status !== "scheduled" || !post.scheduled_for) return false
        const dueMs = Date.parse(post.scheduled_for)
        return Number.isFinite(dueMs) && dueMs <= nowMs
      })
      if (!hasDuePost) return

      inFlight = true
      void promoteDueScheduledPostsOnServer()
        .then((result) => {
          if (cancelled || !result.ok || result.promotedCount <= 0) return
          queryClient.setQueryData<FeedPostView[]>(feedKey, (prev) => {
            if (!prev || prev.length === 0) return prev
            const promoted = promoteDueScheduledPosts(prev)
            return promoted.promotedCount > 0 ? promoted.posts : prev
          })
          void queryClient.invalidateQueries({ queryKey: feedKey })
          void queryClient.invalidateQueries({ queryKey: ["live-feed", "public"] })
          router.refresh()
        })
        .finally(() => {
          inFlight = false
        })
    }, 30_000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [hasScheduledPosts, feedKey, queryClient, router])

  function hydrateNewPost(record: VenuePostRecord): FeedPostView {
    return {
      ...record,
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
  }

  function withTabHint(baseMessage: string, targetStatus: PostStatus): string {
    if (statusFilter === "all" || statusFilter === targetStatus) return baseMessage
    return `${baseMessage} Switch to ${STATUS_FILTER_LABEL[targetStatus]} to view it.`
  }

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

  async function submitPost(mode: PostStatus) {
    if (!user?.id || publishing) return
    setError(null)
    setNotice(null)

    const trimmedContent = content.trim()
    if (!trimmedContent) {
      setError(
        normalizeError("Write a message before saving.", {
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

    let scheduledIso: string | null = null
    if (mode === "scheduled") {
      const check = validateScheduledFor(scheduledForInput)
      if (!check.valid) {
        setError(
          normalizeError(check.error ?? "Pick a valid future date and time.", {
            source: "ui",
            operation: "validate_post_schedule",
            httpStatus: 400,
            log: false,
          }),
        )
        return
      }
      scheduledIso = new Date(scheduledForInput).toISOString()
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
    const now = new Date().toISOString()
    const optimisticId = `optimistic-${crypto.randomUUID()}`
    let previousPosts: FeedPostView[] | undefined
    let isUploading = false

    try {
      let uploadedUrl: string | null = null
      let uploadedPublicId: string | null = null
      if (imageFile) {
        isUploading = true
        setUploadingImage(true)
        const uploaded = await uploadImageToCloudinary(imageFile, `khel/feed/${venueId}`, venueId)
        uploadedUrl = uploaded.secure_url
        uploadedPublicId = uploaded.public_id ?? null
        setUploadingImage(false)
        isUploading = false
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
        status: mode,
        scheduled_for: scheduledIso,
        published_at: mode === "published" ? now : null,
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

      await queryClient.cancelQueries({ queryKey: feedKey })
      previousPosts = queryClient.getQueryData<FeedPostView[]>(feedKey)
      queryClient.setQueryData<FeedPostView[]>(feedKey, (prev = []) => [
        optimisticPost,
        ...prev.filter((p) => p.id !== optimisticId),
      ])

      const created = await createVenuePost({
        venueId,
        authorId: user.id,
        content: trimmedContent,
        imageUrl: uploadedUrl,
        imagePublicId: uploadedPublicId,
        hasRegistration,
        registrationTitle: hasRegistration ? registrationTitle.trim() : null,
        registrationFields: builtFields,
        status: mode,
        scheduledFor: scheduledIso,
      })

      const hydrated = hydrateNewPost(created)
      queryClient.setQueryData<FeedPostView[]>(feedKey, (prev = []) => [
        hydrated,
        ...prev.filter((p) => p.id !== optimisticId && p.id !== hydrated.id),
      ])

      setContent("")
      if (imagePreviewUrl && imagePreviewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(imagePreviewUrl)
      }
      setImageFile(null)
      setImagePreviewUrl(null)
      setHasRegistration(false)
      setRegistrationTitle("")
      setScheduleEnabled(false)
      setScheduledForInput("")
      setDraftFields(toDraftFields(getDefaultRegistrationFields()))
      setNotice(
        withTabHint(
          mode === "draft"
            ? "Saved as draft."
            : mode === "scheduled"
              ? `Post scheduled for ${formatScheduledLabel(created.scheduled_for ?? scheduledIso)}.`
              : "Post published to the Live Feed.",
          mode,
        ),
      )
      void queryClient.invalidateQueries({ queryKey: ["live-feed", "public"] })
      router.refresh()
    } catch (err) {
      setUploadingImage(false)
      if (previousPosts !== undefined) {
        queryClient.setQueryData<FeedPostView[]>(feedKey, previousPosts)
      }
      setError(
        normalizeError(err, {
          source: isUploading ? "edge_function" : "supabase_db",
          operation: "create_venue_post",
        }),
      )
    } finally {
      setPublishing(false)
    }
  }

  function handlePublish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    void submitPost(scheduleEnabled ? "scheduled" : "published")
  }

  function openEditPost(post: FeedPostView) {
    setError(null)
    setEditError(null)
    setEditTarget(post)
    setEditContent(post.content)
    setEditImageUrl(post.image_url)
    setEditImagePublicId(post.image_public_id)
    setEditNewFile(null)
    setEditPreviewUrl(null)
    setEditStatus(post.status)
    setEditScheduledFor(toDatetimeLocalValue(post.scheduled_for))
  }

  async function handleSaveEdit(overrideStatus?: PostStatus) {
    if (!editTarget || savingEdit) return
    const nextStatus = overrideStatus ?? editStatus
    const trimmed = editContent.trim()
    setEditError(null)
    if (!trimmed) {
      setEditError(
        normalizeError("Caption cannot be empty.", {
          source: "ui",
          operation: "validate_edit_post",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    let scheduledIso: string | null = null
    if (nextStatus === "scheduled") {
      const check = validateScheduledFor(editScheduledFor)
      if (!check.valid) {
        setEditError(
          normalizeError(check.error ?? "Pick a valid future date and time.", {
            source: "ui",
            operation: "validate_edit_post_schedule",
            httpStatus: 400,
            log: false,
          }),
        )
        return
      }
      scheduledIso = new Date(editScheduledFor).toISOString()
    }
    setSavingEdit(true)
    setError(null)
    try {
      let nextUrl = editImageUrl
      let nextPublicId = editImagePublicId
      if (editNewFile) {
        const uploaded = await uploadImageToCloudinary(editNewFile, `khel/feed/${venueId}`, venueId)
        nextUrl = uploaded.secure_url
        nextPublicId = uploaded.public_id ?? null
      }
      await queryClient.cancelQueries({ queryKey: feedKey })
      const updated = await updateVenuePost({
        postId: editTarget.id,
        content: trimmed,
        imageUrl: nextUrl,
        imagePublicId: nextPublicId,
        status: nextStatus,
        scheduledFor: scheduledIso,
      })
      queryClient.setQueryData<FeedPostView[]>(feedKey, (prev = []) =>
        prev.map((p) => (p.id === updated.id ? mergePostRecord(p, updated) : p)),
      )
      setEditTarget(null)
      setNotice(
        withTabHint(
          nextStatus === "draft"
            ? "Draft updated."
            : nextStatus === "scheduled"
              ? `Post scheduled for ${formatScheduledLabel(updated.scheduled_for ?? scheduledIso)}.`
              : "Post updated.",
          updated.status,
        ),
      )
      void queryClient.invalidateQueries({ queryKey: ["live-feed", "public"] })
      router.refresh()
    } catch (err) {
      setEditError(normalizeError(err, { source: "supabase_db", operation: "update_venue_post" }))
    } finally {
      setSavingEdit(false)
    }
  }

  async function handleQuickStatusChange(post: FeedPostView, nextStatus: PostStatus) {
    if (updatingStatusId) return
    setUpdatingStatusId(post.id)
    setError(null)
    await queryClient.cancelQueries({ queryKey: feedKey })
    const previousPosts = queryClient.getQueryData<FeedPostView[]>(feedKey)
    queryClient.setQueryData<FeedPostView[]>(feedKey, (prev = []) =>
      prev.map((p) =>
        p.id === post.id
          ? {
              ...p,
              status: nextStatus,
              scheduled_for: nextStatus === "scheduled" ? p.scheduled_for : null,
              published_at: nextStatus === "published" ? new Date().toISOString() : null,
            }
          : p,
      ),
    )
    try {
      const updated = await setVenuePostStatus({ postId: post.id, status: nextStatus })
      queryClient.setQueryData<FeedPostView[]>(feedKey, (prev = []) =>
        prev.map((p) => (p.id === updated.id ? mergePostRecord(p, updated) : p)),
      )
      setNotice(
        withTabHint(
          nextStatus === "published"
            ? "Post published to the Live Feed."
            : "Schedule cancelled — post moved back to drafts.",
          updated.status,
        ),
      )
      void queryClient.invalidateQueries({ queryKey: ["live-feed", "public"] })
      router.refresh()
    } catch (err) {
      if (previousPosts !== undefined) {
        queryClient.setQueryData<FeedPostView[]>(feedKey, previousPosts)
      }
      setError(
        normalizeError(err, { source: "supabase_db", operation: "update_venue_post_status" }),
      )
    } finally {
      setUpdatingStatusId(null)
    }
  }

  async function handleConfirmDeletePost() {
    if (!deleteTarget || deletingPost) return
    const targetId = deleteTarget.id
    setDeletingPost(true)
    setDeleteError(null)
    await queryClient.cancelQueries({ queryKey: feedKey })
    const previousPosts = queryClient.getQueryData<FeedPostView[]>(feedKey)
    queryClient.setQueryData<FeedPostView[]>(feedKey, (prev = []) =>
      prev.filter((p) => p.id !== targetId),
    )
    try {
      await deleteVenuePost(targetId)
      queryClient.setQueryData<FeedPostView[]>(feedKey, (prev = []) =>
        prev.filter((p) => p.id !== targetId),
      )
      setDeleteTarget(null)
      setNotice("Post deleted.")
      void queryClient.invalidateQueries({ queryKey: ["live-feed", "public"] })
      router.refresh()
    } catch (err) {
      if (previousPosts !== undefined) {
        queryClient.setQueryData<FeedPostView[]>(feedKey, previousPosts)
      }
      setDeleteError(normalizeError(err, { source: "supabase_db", operation: "delete_venue_post" }))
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
      const created = await createPostComment({
        postId,
        userId: user.id,
        parentCommentId,
        body,
      })
      const newReply: FeedCommentView = {
        ...created,
        authorName: venueName,
        isOwnerReply: true,
        replies: [],
      }
      queryClient.setQueryData<FeedPostView[]>(feedKey, (prev = []) =>
        prev.map((post) => {
          if (post.id !== postId) return post
          const updated = appendReplyToComments(post.comments, parentCommentId, newReply)
          if (!updated.inserted) return post
          return {
            ...post,
            commentCount: post.commentCount + 1,
            comments: updated.nodes,
          }
        }),
      )
      setReplyDrafts((prev) => ({ ...prev, [key]: "" }))
      setActiveReplyTarget(null)
      setNotice("Reply posted.")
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
      setReportError(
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
    setReportError(null)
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
      setReportError(normalizeError(err, { source: "supabase_db", operation: "report_feed_comment" }))
    } finally {
      setSubmittingReport(false)
    }
  }

  async function openSubmissions(post: FeedPostView) {
    setSubmissionsPost(post)
    setLoadingSubmissions(true)
    setSubmissions([])
    setSubmissionsError(null)
    try {
      const rows = await fetchPostRegistrations(post.id)
      setSubmissions(rows)
    } catch (err) {
      setSubmissionsError(
        normalizeError(err, { source: "supabase_db", operation: "fetch_post_submissions" }),
      )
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
          className="border-[#a21c78]/35 bg-[#a21c78]/[0.07] text-[#7e155d] dark:border-[#a21c78]/50 dark:bg-[#a21c78]/15 dark:text-[#f5c2e7]"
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

            {/* Compact 3-Column Composer Option Cards */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {/* Card 1: Photo Upload */}
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setIsDragging(true)
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={cn(
                  "flex min-h-[96px] flex-col justify-between gap-2 rounded-xl border p-3.5 transition-colors",
                  isDragging
                    ? "border-[#a21c78] bg-[#a21c78]/[0.06]"
                    : imagePreviewUrl
                      ? "border-[#a21c78]/40 bg-[#a21c78]/[0.03]"
                      : "border-dashed border-border bg-muted/20 hover:border-[#a21c78]/40",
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
                  <div className="flex items-center gap-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imagePreviewUrl}
                      alt="Post preview"
                      className="size-12 shrink-0 rounded-lg border border-border object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {imageFile?.name ?? "Attached image"}
                      </p>
                      <button
                        type="button"
                        disabled={publishing}
                        onClick={() => {
                          if (imagePreviewUrl.startsWith("blob:")) {
                            URL.revokeObjectURL(imagePreviewUrl)
                          }
                          setImageFile(null)
                          setImagePreviewUrl(null)
                        }}
                        className="mt-0.5 inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-destructive hover:underline"
                      >
                        <X className="size-3" />
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start gap-2">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#a21c78]/10 text-[#a21c78]">
                        <ImagePlus className="size-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground">Photo</p>
                        <p className="text-[11px] text-muted-foreground">
                          JPG, PNG, WEBP · max 5 MB
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={publishing}
                      onClick={() => fileInputRef.current?.click()}
                      className="w-fit border-border bg-card hover:border-[#a21c78] hover:text-[#a21c78]"
                    >
                      Add Photo
                    </Button>
                  </>
                )}
              </div>

              {/* Card 2: Registration Form Toggle */}
              <div
                className={cn(
                  "flex min-h-[96px] flex-col justify-between gap-2 rounded-xl border p-3.5 transition-colors",
                  hasRegistration
                    ? "border-[#a21c78]/45 bg-[#a21c78]/[0.05]"
                    : "border-border bg-muted/20",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#a21c78]/10 text-[#a21c78]">
                      <ClipboardList className="size-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">Registration Form</p>
                      <p className="text-[11px] text-muted-foreground">
                        Collect event signups inline
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-label="Attach Registration Form"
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
                </div>
                <p className="text-[10px] font-medium text-muted-foreground">
                  {hasRegistration
                    ? `${draftFields.length} ${draftFields.length === 1 ? "field" : "fields"} configured`
                    : "Off · announcement only"}
                </p>
              </div>

              {/* Card 3: Schedule Toggle */}
              <div
                className={cn(
                  "flex min-h-[96px] flex-col justify-between gap-2 rounded-xl border p-3.5 transition-colors",
                  scheduleEnabled
                    ? "border-[#a21c78]/45 bg-[#a21c78]/[0.05]"
                    : "border-border bg-muted/20",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#a21c78]/10 text-[#a21c78]">
                      <CalendarClock className="size-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">Schedule</p>
                      <p className="text-[11px] text-muted-foreground">
                        Auto-publish at a set time
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-label="Schedule for later"
                    aria-checked={scheduleEnabled}
                    onClick={() => setScheduleEnabled((prev) => !prev)}
                    className={cn(
                      "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/40",
                      scheduleEnabled ? "bg-[#a21c78]" : "bg-muted-foreground/30",
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block size-3.5 rounded-full bg-white shadow transition-transform",
                        scheduleEnabled ? "translate-x-[18px]" : "translate-x-1",
                      )}
                    />
                  </button>
                </div>
                <p className="truncate text-[10px] font-medium text-muted-foreground">
                  {scheduleEnabled && scheduledForInput
                    ? (() => {
                        const parsed = new Date(scheduledForInput)
                        return Number.isNaN(parsed.getTime())
                          ? "Enter a valid date & time"
                          : formatScheduledLabel(parsed.toISOString())
                      })()
                    : scheduleEnabled
                      ? "Pick date & time below"
                      : "Off · publishes immediately"}
                </p>
              </div>
            </div>

            {/* Bounded Expanded Sub-Panels (only when toggled ON) */}
            {hasRegistration || scheduleEnabled ? (
              <div
                className={cn(
                  "grid grid-cols-1 gap-3",
                  hasRegistration && scheduleEnabled ? "lg:grid-cols-12" : "",
                )}
              >
                {hasRegistration ? (
                  <div
                    className={cn(
                      "space-y-3 rounded-xl border border-border bg-muted/15 p-3.5",
                      scheduleEnabled ? "lg:col-span-8" : "",
                    )}
                  >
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
                                {field.required ? (
                                  <Check className="size-2.5" strokeWidth={3} />
                                ) : null}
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

                {scheduleEnabled ? (
                  <div
                    className={cn(
                      "self-start space-y-2 rounded-xl border border-border bg-muted/15 p-3.5",
                      hasRegistration ? "lg:col-span-4" : "max-w-sm",
                    )}
                  >
                    <Label htmlFor="feed-schedule-dt" className="text-xs font-semibold">
                      Publish Date &amp; Time
                    </Label>
                    <Input
                      id="feed-schedule-dt"
                      type="datetime-local"
                      value={scheduledForInput}
                      onChange={(e) => setScheduledForInput(e.target.value)}
                      className="h-9 bg-background text-xs"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Must be in the future. Promotes automatically when due.
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={publishing || !content.trim()}
                onClick={() => void submitPost("draft")}
                className="border-border bg-background hover:border-[#a21c78] hover:text-[#a21c78]"
              >
                <FileText className="size-4" />
                Save Draft
              </Button>
              <Button
                type="submit"
                disabled={publishing || !content.trim()}
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                {publishing ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : scheduleEnabled ? (
                  <CalendarClock className="size-4" />
                ) : (
                  <Send className="size-4" />
                )}
                {uploadingImage
                  ? "Uploading image..."
                  : publishing
                    ? "Saving..."
                    : scheduleEnabled
                      ? "Schedule Post"
                      : "Publish Post"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Owner Feed Status Filter Tabs */}
      {(() => {
        const counts: Record<StatusFilter, number> = {
          all: posts.length,
          published: posts.filter((p) => p.status === "published").length,
          scheduled: posts.filter((p) => p.status === "scheduled").length,
          draft: posts.filter((p) => p.status === "draft").length,
        }
        const filteredPosts =
          statusFilter === "all" ? posts : posts.filter((p) => p.status === statusFilter)

        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {STATUS_FILTER_OPTIONS.map((opt) => {
                const active = statusFilter === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(opt.id)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                      active
                        ? "border-[#a21c78] bg-[#a21c78] text-white"
                        : "border-border bg-card text-muted-foreground hover:border-[#a21c78]/40 hover:text-foreground",
                    )}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0 text-[10px] font-semibold tabular-nums",
                        active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {counts[opt.id]}
                    </span>
                  </button>
                )
              })}
            </div>

      {/* Posts Management List */}
      {postsQuery.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin text-[#a21c78]" />
          Loading venue posts...
        </div>
      ) : filteredPosts.length === 0 ? (
        <Card className="border-dashed border-border bg-card text-foreground">
          <CardContent className="py-10 text-center text-xs text-muted-foreground">
            {posts.length === 0
              ? "No posts published yet. Use the composer above to post your first update."
              : `No ${statusFilter} posts yet.`}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {filteredPosts.map((post) => {
            const expanded = Boolean(expandedPostIds[post.id])
            const bodyExpanded = Boolean(expandedBodyIds[post.id])
            const isLongBody = post.content.length > 160 || post.content.split("\n").length > 3
            return (
              <Card key={post.id} className="rounded-xl border-border bg-card text-foreground">
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold">{venueName}</p>
                        <Badge
                          className={cn(
                            "text-[10px] font-semibold",
                            post.status === "published"
                              ? "bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400"
                              : post.status === "scheduled"
                                ? "bg-amber-500/15 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
                                : "bg-muted text-muted-foreground hover:bg-muted",
                          )}
                        >
                          {post.status === "published"
                            ? "Published"
                            : post.status === "scheduled"
                              ? `Scheduled for ${formatScheduledLabel(post.scheduled_for)}`
                              : "Draft"}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {formatFeedRelativeTime(post.created_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {post.status !== "published" ? (
                        <Button
                          type="button"
                          size="xs"
                          disabled={updatingStatusId === post.id}
                          onClick={() => void handleQuickStatusChange(post, "published")}
                          className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                        >
                          <Send className="size-3" />
                          Publish Now
                        </Button>
                      ) : null}
                      {post.status === "scheduled" ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={updatingStatusId === post.id}
                          onClick={() => void handleQuickStatusChange(post, "draft")}
                          className="border-border bg-background"
                        >
                          Cancel Schedule
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  <div>
                    <p
                      className={cn(
                        "whitespace-pre-line text-sm leading-relaxed text-foreground/95",
                        !bodyExpanded && isLongBody ? "line-clamp-3" : "",
                      )}
                    >
                      {post.content}
                    </p>
                    {isLongBody ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBodyIds((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                        }
                        className="mt-1 cursor-pointer text-[11px] font-semibold text-[#a21c78] hover:underline"
                      >
                        {bodyExpanded ? "Show less" : "Show more"}
                      </button>
                    ) : null}
                  </div>

                  {post.image_url ? (
                    <div className="overflow-hidden rounded-xl border border-border">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={post.image_url}
                        alt="Post attachment"
                        className="h-44 w-full object-cover"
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

                    <div className="flex flex-wrap items-center gap-1">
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
                        onClick={() => {
                          setDeleteError(null)
                          setDeleteTarget(post)
                        }}
                      >
                        <Trash2 className="size-3.5" />
                        Delete
                      </Button>
                    </div>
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
                                        setReportError(null)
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
          </div>
        )
      })()}

      {/* Edit Post Modal */}
      <Dialog
        open={editTarget !== null}
        onOpenChange={(open) => {
          if (!open && !savingEdit) {
            setEditTarget(null)
            setEditError(null)
          }
        }}
      >
        <DialogContent className="border-border bg-card text-foreground sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Post</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Update caption, attached photo, or publishing status.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {editError ? (
              <ErrorAlert
                error={editError}
                operation={editError.operation}
                onDismiss={() => setEditError(null)}
              />
            ) : null}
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

            <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-[11px] font-semibold text-muted-foreground">Status</p>
              <div className="flex flex-wrap gap-1.5">
                {(["published", "scheduled", "draft"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={editStatus === st}
                    onClick={() => setEditStatus(st)}
                    className={cn(
                      "cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium capitalize transition-colors",
                      editStatus === st
                        ? "border-[#a21c78] bg-[#a21c78] text-white"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {st}
                  </button>
                ))}
              </div>
              {editStatus === "scheduled" ? (
                <Input
                  type="datetime-local"
                  value={editScheduledFor}
                  onChange={(e) => setEditScheduledFor(e.target.value)}
                  className="h-9 max-w-xs bg-background text-xs"
                />
              ) : null}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={savingEdit}
              onClick={() => {
                setEditTarget(null)
                setEditError(null)
              }}
            >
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
        onOpenChange={(open) => {
          if (!open && !deletingPost) {
            setDeleteTarget(null)
            setDeleteError(null)
          }
        }}
      >
        <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this post?</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              This removes the post along with its likes, comments, and any attached registrations.
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <ErrorAlert
              error={deleteError}
              operation={deleteError.operation}
              onDismiss={() => setDeleteError(null)}
            />
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={deletingPost}
              onClick={() => {
                setDeleteTarget(null)
                setDeleteError(null)
              }}
            >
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
        onOpenChange={(open) => {
          if (!open && !submittingReport) {
            setReportTarget(null)
            setReportError(null)
          }
        }}
      >
        <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Flag Comment for Review</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Venue owners cannot delete customer comments directly. Flag it for platform moderation.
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
            placeholder="Describe why this comment violates community guidelines..."
            className="bg-background text-sm"
          />
          <DialogFooter>
            <Button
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

      {/* Submissions Sheet Drawer */}
      <Sheet
        open={submissionsPost !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSubmissionsPost(null)
            setSubmissionsError(null)
          }
        }}
      >
        <SheetContent
          side="right"
          className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 text-foreground sm:max-w-3xl"
        >
          {(() => {
            const knownFields = submissionsPost?.registration_fields ?? []
            const knownIds = new Set(knownFields.map((f) => f.id))
            const extraKeys = Array.from(
              new Set(
                submissions.flatMap((sub) =>
                  Object.keys(sub.responses).filter((key) => !knownIds.has(key)),
                ),
              ),
            )
            const exportColumns: ExportColumn<VenuePostRegistrationRecord>[] = [
              { header: "Branch", value: () => venueName },
              {
                header: "Post Title",
                value: () => submissionsPost?.registration_title || "Registration Form",
              },
              {
                header: "Submitted At",
                value: (row) => formatExportTimestamp(row.created_at),
                asText: true,
              },
              { header: "Player Name", value: (row) => row.playerName ?? "" },
              { header: "Player Email", value: (row) => row.playerEmail ?? "", asText: true },
              { header: "Player Phone", value: (row) => row.playerPhone ?? "", asText: true },
              { header: "User ID", value: (row) => row.user_id, asText: true },
              ...knownFields.map((field): ExportColumn<VenuePostRegistrationRecord> => ({
                header: field.label,
                value: (row) => row.responses[field.id] ?? "",
                asText: field.type === "phone",
              })),
              ...extraKeys.map((key): ExportColumn<VenuePostRegistrationRecord> => ({
                header: `${key} (Legacy)`,
                value: (row) => row.responses[key] ?? "",
                asText: true,
              })),
            ]

            return (
              <>
                <SheetHeader className="border-b border-border/70 px-5 py-4 pr-12">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#a21c78]/12 text-[#a21c78] dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]">
                      <ClipboardList className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <SheetTitle className="truncate text-base font-bold text-foreground">
                        {submissionsPost?.registration_title || "Registration Submissions"}
                      </SheetTitle>
                      <SheetDescription className="text-xs text-muted-foreground">
                        {submissionsError
                          ? "Could not load submissions."
                          : `${submissions.length} ${submissions.length === 1 ? "submission" : "submissions"} received.`}
                      </SheetDescription>
                    </div>
                  </div>
                </SheetHeader>

                <div className="min-h-0 flex-1 overflow-auto p-5">
                  {submissionsError ? (
                    <ErrorAlert
                      error={submissionsError}
                      operation={submissionsError.operation}
                      onDismiss={() => setSubmissionsError(null)}
                    />
                  ) : loadingSubmissions ? (
                    <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                      <LoaderCircle className="size-4 animate-spin text-[#a21c78]" />
                      Loading submissions...
                    </div>
                  ) : submissions.length === 0 ? (
                    <p className="py-12 text-center text-xs text-muted-foreground">
                      No player registrations submitted yet.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {extraKeys.length > 0 ? (
                        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                          Showing {extraKeys.length} archived response{" "}
                          {extraKeys.length === 1 ? "column" : "columns"} from earlier versions of
                          this form so historical data stays visible.
                        </div>
                      ) : null}
                      <div className="overflow-x-auto rounded-xl border border-border bg-background">
                        <Table>
                          <TableHeader>
                            <TableRow className="border-border/70 bg-muted/30 hover:bg-muted/30">
                              <TableHead className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Player
                              </TableHead>
                              <TableHead className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Submitted
                              </TableHead>
                              {knownFields.map((field) => (
                                <TableHead
                                  key={field.id}
                                  className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
                                >
                                  {field.label}
                                </TableHead>
                              ))}
                              {extraKeys.map((key) => (
                                <TableHead
                                  key={key}
                                  className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300"
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    <span>{key}</span>
                                    <Badge
                                      variant="outline"
                                      className="border-amber-500/40 px-1 py-0 text-[9px] font-semibold normal-case text-amber-700 dark:text-amber-300"
                                    >
                                      Legacy
                                    </Badge>
                                  </span>
                                </TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {submissions.map((sub, idx) => {
                              const primaryLabel =
                                sub.playerName || sub.playerEmail || `Submission #${idx + 1}`
                              const secondaryParts = [
                                sub.playerName && sub.playerEmail ? sub.playerEmail : null,
                                sub.playerPhone ? sub.playerPhone : null,
                              ].filter((part): part is string => Boolean(part))
                              return (
                                <TableRow key={sub.id} className="border-border/60 text-xs">
                                  <TableCell className="min-w-[160px] align-top">
                                    <p className="font-semibold text-foreground">{primaryLabel}</p>
                                    {secondaryParts.length > 0 ? (
                                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        {secondaryParts.join(" · ")}
                                      </p>
                                    ) : null}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap align-top text-[11px] text-muted-foreground">
                                    {formatFeedRelativeTime(sub.created_at)}
                                  </TableCell>
                                  {knownFields.map((field) => (
                                    <TableCell
                                      key={field.id}
                                      className="min-w-[120px] align-top font-medium text-foreground"
                                    >
                                      {sub.responses[field.id] || "—"}
                                    </TableCell>
                                  ))}
                                  {extraKeys.map((key) => (
                                    <TableCell
                                      key={key}
                                      className="min-w-[120px] align-top text-amber-900/90 dark:text-amber-200/90"
                                    >
                                      {sub.responses[key] || "—"}
                                    </TableCell>
                                  ))}
                                </TableRow>
                              )
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    </div>
                  )}
                </div>

                <SheetFooter className="flex flex-row flex-wrap items-center justify-between gap-2 border-t border-border/70 px-5 py-3.5">
                  <ExportMenu
                    size="sm"
                    filename={`${venueSlug || venueName}-${submissionsPost?.registration_title || "submissions"}`}
                    sheetName="Submissions"
                    rows={submissions}
                    disabled={loadingSubmissions || Boolean(submissionsError)}
                    columns={exportColumns}
                    onExported={(format, count) =>
                      setNotice(`Exported ${count} submission(s) as ${format.toUpperCase()}.`)
                    }
                    onError={(err) => setSubmissionsError(err)}
                  />
                  <Button
                    variant="outline"
                    onClick={() => setSubmissionsPost(null)}
                    className="border-border bg-background hover:border-[#a21c78] hover:text-[#a21c78]"
                  >
                    Close
                  </Button>
                </SheetFooter>
              </>
            )
          })()}
        </SheetContent>
      </Sheet>
    </div>
  )
}
