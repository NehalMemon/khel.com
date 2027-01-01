export type RegistrationFieldType = "text" | "phone" | "number" | "dropdown"
export type PostStatus = "draft" | "scheduled" | "published"

export interface RegistrationField {
  id: string
  label: string
  type: RegistrationFieldType
  required: boolean
  options?: string[]
}

export interface VenuePostRecord {
  id: string
  venue_id: string
  author_id: string
  content: string
  image_url: string | null
  image_public_id: string | null
  has_registration: boolean
  registration_title: string | null
  registration_fields: RegistrationField[]
  status: PostStatus
  scheduled_for: string | null
  published_at: string | null
  created_at: string
  updated_at: string
}

export interface VenuePostLikeRecord {
  post_id: string
  user_id: string
  created_at: string
}

export interface VenuePostCommentRecord {
  id: string
  post_id: string
  user_id: string
  parent_comment_id: string | null
  body: string
  created_at: string
  updated_at: string
}

export interface VenuePostCommentReportRecord {
  id: string
  comment_id: string
  reporter_id: string
  reason: string
  status: "pending" | "reviewed" | "dismissed"
  created_at: string
}

export interface VenuePostRegistrationRecord {
  id: string
  post_id: string
  user_id: string
  responses: Record<string, string>
  created_at: string
  playerName?: string | null
  playerEmail?: string | null
  playerPhone?: string | null
}

export interface FeedCommentView extends VenuePostCommentRecord {
  authorName: string
  isOwnerReply: boolean
  replies: FeedCommentView[]
}

export interface FeedPostView extends VenuePostRecord {
  venueName: string
  venueSlug: string
  venueAvatarUrl: string | null
  likeCount: number
  likedByMe: boolean
  commentCount: number
  registrationCount: number
  alreadyRegistered: boolean
  comments: FeedCommentView[]
}

export const ALLOWED_FEED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const
export const MAX_FEED_IMAGE_BYTES = 5 * 1024 * 1024

export const VALID_REGISTRATION_FIELD_TYPES: readonly RegistrationFieldType[] = [
  "text",
  "phone",
  "number",
  "dropdown",
]

export function getDefaultRegistrationFields(): RegistrationField[] {
  return [
    { id: "name", label: "Name", type: "text", required: true },
    { id: "contact", label: "Phone / Contact", type: "phone", required: true },
  ]
}

export function normalizeRegistrationFields(raw: unknown): RegistrationField[] {
  if (!Array.isArray(raw)) return []
  const out: RegistrationField[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue
    const obj = item as Record<string, unknown>
    const id = typeof obj.id === "string" ? obj.id.trim() : ""
    const label = typeof obj.label === "string" ? obj.label.trim() : ""
    const type = obj.type
    if (!id || !VALID_REGISTRATION_FIELD_TYPES.includes(type as RegistrationFieldType)) continue
    const options = Array.isArray(obj.options)
      ? obj.options.map((opt) => String(opt).trim()).filter(Boolean)
      : undefined
    out.push({
      id,
      label,
      type: type as RegistrationFieldType,
      required: Boolean(obj.required),
      ...(type === "dropdown" ? { options: options ?? [] } : {}),
    })
  }
  return out
}

export interface ValidationOutcome {
  valid: boolean
  error: string | null
}

export function validateRegistrationFields(fields: readonly RegistrationField[]): ValidationOutcome {
  if (fields.length === 0) {
    return { valid: false, error: "Add at least one field to the registration form." }
  }

  const seenIds = new Set<string>()
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i]
    if (!field.id.trim()) {
      return { valid: false, error: `Field #${i + 1} is missing an ID.` }
    }
    if (seenIds.has(field.id)) {
      return { valid: false, error: `Duplicate field ID "${field.id}".` }
    }
    seenIds.add(field.id)

    if (!field.label.trim()) {
      return { valid: false, error: `Field #${i + 1} needs a label.` }
    }
    if (!VALID_REGISTRATION_FIELD_TYPES.includes(field.type)) {
      return { valid: false, error: `Field "${field.label}" has an invalid type.` }
    }
    if (field.type === "dropdown") {
      const cleanOptions = (field.options ?? []).map((o) => o.trim()).filter(Boolean)
      if (cleanOptions.length < 2) {
        return {
          valid: false,
          error: `Dropdown field "${field.label}" needs at least 2 options.`,
        }
      }
    }
  }

  return { valid: true, error: null }
}

export function validateRegistrationResponses(
  fields: readonly RegistrationField[],
  responses: Record<string, string>,
): ValidationOutcome {
  for (const field of fields) {
    const raw = (responses[field.id] ?? "").trim()
    if (field.required && !raw) {
      return { valid: false, error: `"${field.label}" is required.` }
    }
    if (!raw) continue

    if (field.type === "number" && !Number.isFinite(Number(raw))) {
      return { valid: false, error: `"${field.label}" must be a valid number.` }
    }
    if (field.type === "dropdown") {
      const validOptions = (field.options ?? []).map((o) => o.trim()).filter(Boolean)
      if (validOptions.length > 0 && !validOptions.includes(raw)) {
        return { valid: false, error: `Select a valid option for "${field.label}".` }
      }
    }
  }

  return { valid: true, error: null }
}

export function validateFeedImageFile(file: { type: string; size: number }): ValidationOutcome {
  if (!ALLOWED_FEED_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_FEED_IMAGE_TYPES)[number])) {
    return {
      valid: false,
      error: "Only JPG, PNG, and WEBP images are supported.",
    }
  }
  if (file.size <= 0) {
    return {
      valid: false,
      error: "Selected image file is empty.",
    }
  }
  if (file.size > MAX_FEED_IMAGE_BYTES) {
    return {
      valid: false,
      error: "Image must be 5 MB or smaller.",
    }
  }
  return { valid: true, error: null }
}

export function formatFeedRelativeTime(iso: string, nowMs: number = Date.now()): string {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ""
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000))
  if (diffSec < 60) return "Just now"
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 7) return `${diffDays}d ago`
  return new Date(ts).toLocaleDateString("en-PK", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

export function buildCommentThreads(
  flatComments: readonly VenuePostCommentRecord[],
  postAuthorId: string,
  venueName: string,
  currentUserId: string | null,
  currentUserName: string | null,
  venueMemberUserIds?: ReadonlySet<string>,
): FeedCommentView[] {
  const mapped = new Map<string, FeedCommentView>()
  for (const row of flatComments) {
    const isOwnerReply =
      row.user_id === postAuthorId || Boolean(venueMemberUserIds?.has(row.user_id))
    const authorName = isOwnerReply
      ? venueName
      : currentUserId && row.user_id === currentUserId
        ? currentUserName?.trim() || "You"
        : "Player"
    mapped.set(row.id, {
      ...row,
      authorName,
      isOwnerReply,
      replies: [],
    })
  }

  const roots: FeedCommentView[] = []
  for (const row of flatComments) {
    const node = mapped.get(row.id)
    if (!node) continue
    if (row.parent_comment_id && mapped.has(row.parent_comment_id)) {
      mapped.get(row.parent_comment_id)!.replies.push(node)
    } else {
      roots.push(node)
    }
  }
  return roots
}

export function normalizePostStatus(value: unknown): PostStatus {
  if (value === "draft" || value === "scheduled") return value
  return "published"
}

export function validateScheduledFor(
  isoOrLocal: string | null | undefined,
  nowMs: number = Date.now(),
): ValidationOutcome {
  if (!isoOrLocal || !isoOrLocal.trim()) {
    return { valid: false, error: "Pick a date and time to schedule this post." }
  }
  const ts = Date.parse(isoOrLocal)
  if (!Number.isFinite(ts)) {
    return { valid: false, error: "Enter a valid schedule date and time." }
  }
  if (ts <= nowMs) {
    return { valid: false, error: "Scheduled time must be in the future." }
  }
  return { valid: true, error: null }
}

export function promoteDueScheduledPosts<
  T extends Pick<VenuePostRecord, "id" | "status" | "scheduled_for" | "published_at">,
>(
  posts: readonly T[],
  nowMs: number = Date.now(),
): { posts: T[]; promotedCount: number; promotedIds: string[] } {
  const promotedIds: string[] = []
  const next = posts.map((post): T => {
    if (post.status !== "scheduled" || !post.scheduled_for) return post
    const dueMs = Date.parse(post.scheduled_for)
    if (!Number.isFinite(dueMs) || dueMs > nowMs) return post
    promotedIds.push(post.id)
    return {
      ...post,
      status: "published",
      published_at: post.scheduled_for,
    }
  })
  return {
    posts: next,
    promotedCount: promotedIds.length,
    promotedIds,
  }
}

export function formatScheduledLabel(iso: string | null | undefined): string {
  if (!iso) return ""
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ""
  return parsed.toLocaleString("en-PK", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
}
