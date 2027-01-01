"use client"

import Link from "next/link"
import { useState, type ChangeEvent } from "react"
import {
  Camera,
  Check,
  KeyRound,
  LoaderCircle,
  LogOut,
  Mail,
  Pencil,
  Phone,
  ShieldCheck,
  Trash2,
  User,
  UserCircle2,
  X,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { useUpdateProfileMutation } from "@/hooks/use-partner-data"
import { normalizeError, type AppError } from "@/lib/errors"
import { getBrandInitials } from "@/lib/partner-branches"
import { formatPhone, isPendingPhone, normalizePhone } from "@/lib/utils"

type OperatorField = "fullName" | "phone"

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"]

function readFileAsCompressedDataUrl(file: File, maxWidth: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error("Failed to read the selected image file."))
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === "string" ? reader.result : ""
      if (!rawDataUrl) {
        reject(new Error("Selected file could not be decoded."))
        return
      }
      const img = new Image()
      img.onerror = () => resolve(rawDataUrl)
      img.onload = () => {
        try {
          const scale = img.width > maxWidth ? maxWidth / img.width : 1
          const width = Math.max(1, Math.round(img.width * scale))
          const height = Math.max(1, Math.round(img.height * scale))
          const canvas = document.createElement("canvas")
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext("2d")
          if (!ctx) {
            resolve(rawDataUrl)
            return
          }
          ctx.drawImage(img, 0, 0, width, height)
          const compressed = canvas.toDataURL("image/jpeg", 0.84)
          resolve(compressed.length < rawDataUrl.length ? compressed : rawDataUrl)
        } catch {
          resolve(rawDataUrl)
        }
      }
      img.src = rawDataUrl
    }
    reader.readAsDataURL(file)
  })
}

export default function PartnerProfilePage() {
  const { user, profile, signOut, refreshProfile } = useAuth()
  const { brandProfile, updateBrandProfile, isOwner, roleName, permissions } =
    useVenuePermissions()
  const updateProfileMutation = useUpdateProfileMutation()

  const displayName = profile?.name?.trim() || user?.email?.split("@")[0] || "Operator"
  const displayPhone =
    profile?.phone && !isPendingPhone(profile.phone) ? formatPhone(profile.phone) : ""
  const fieldValues: Record<OperatorField, string> = {
    fullName: displayName,
    phone: displayPhone,
  }

  const [editingField, setEditingField] = useState<OperatorField | null>(null)
  const [fieldDraft, setFieldDraft] = useState("")
  const [busyAvatar, setBusyAvatar] = useState(false)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const avatarUrl = brandProfile.brandAvatarUrl || profile?.avatar_url || null
  const initials = getBrandInitials(displayName, user?.email)
  const activePermissions = Object.entries(permissions)
    .filter(([, allowed]) => Boolean(allowed))
    .map(([key]) => key)

  function startFieldEdit(field: OperatorField) {
    setError(null)
    setEditingField(field)
    setFieldDraft(fieldValues[field])
  }

  function cancelFieldEdit() {
    setError(null)
    setEditingField(null)
    setFieldDraft("")
  }

  async function saveField(field: OperatorField) {
    setError(null)
    setNotice(null)
    const trimmed = fieldDraft.trim()
    if (!user?.id) {
      setError(
        normalizeError("Your session expired. Sign in again to save changes.", {
          source: "supabase_auth",
          operation: "update_operator_profile",
          httpStatus: 401,
          log: false,
        }),
      )
      return
    }
    if (field === "fullName" && !trimmed) {
      setError(
        normalizeError("Full name cannot be empty.", {
          source: "ui",
          operation: "validate_operator_profile",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    let payload: { name: string } | { phone: string }
    if (field === "fullName") {
      payload = { name: trimmed }
    } else {
      const normalized = trimmed ? normalizePhone(trimmed) : null
      if (!normalized) {
        setError(
          normalizeError("Enter a valid Pakistani mobile number, such as 03001234567.", {
            source: "ui",
            operation: "validate_operator_profile",
            httpStatus: 400,
            log: false,
          }),
        )
        return
      }
      payload = { phone: normalized }
    }
    try {
      await updateProfileMutation.mutateAsync({ userId: user.id, values: payload })
      await refreshProfile()
      setEditingField(null)
      setFieldDraft("")
      setNotice(field === "fullName" ? "Name updated." : "Phone number updated.")
    } catch (err) {
      setError(normalizeError(err, { source: "supabase_db", operation: "update_operator_profile" }))
    }
  }

  async function handleAvatarUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    event.currentTarget.value = ""
    if (!file) return
    setError(null)
    setNotice(null)

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError(
        normalizeError("Upload a JPG, PNG, or WebP image.", {
          source: "ui",
          operation: "upload_operator_avatar",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(
        normalizeError("Image must be 5 MB or smaller.", {
          source: "ui",
          operation: "upload_operator_avatar",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    setBusyAvatar(true)
    try {
      const dataUrl = await readFileAsCompressedDataUrl(file, 320)
      updateBrandProfile({ brandAvatarUrl: dataUrl })
      setNotice("Saved. Profile photo updated.")
    } catch (err) {
      setError(normalizeError(err, { source: "ui", operation: "upload_operator_avatar" }))
    } finally {
      setBusyAvatar(false)
    }
  }

  function handleAvatarRemove() {
    setError(null)
    setNotice(null)
    try {
      updateBrandProfile({ brandAvatarUrl: null })
      setNotice("Saved. Profile photo removed.")
    } catch (err) {
      setError(normalizeError(err, { source: "ui", operation: "remove_operator_avatar" }))
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
          <UserCircle2 className="size-5 text-[#a21c78]" />
          Profile
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage your personal account details, security, and active session.
        </p>
      </div>

      {error ? (
        <ErrorAlert error={error} operation={error.operation} onDismiss={() => setError(null)} />
      ) : null}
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

      {/* Operator Account Details */}
      <Card className="border-border bg-card text-foreground">
        <CardHeader className="border-b border-border pb-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="relative size-16 shrink-0">
                <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-border bg-[#a21c78] text-lg font-extrabold text-white shadow-xs">
                  {avatarUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={avatarUrl}
                      alt={`${displayName} avatar`}
                      className="h-full w-full rounded-full object-cover"
                    />
                  ) : (
                    <span>{initials}</span>
                  )}
                </div>
                <label
                  aria-label={avatarUrl ? "Change profile photo" : "Upload profile photo"}
                  title={avatarUrl ? "Change profile photo" : "Upload profile photo"}
                  className="absolute -bottom-0.5 -right-0.5 flex size-6 cursor-pointer items-center justify-center rounded-full border-2 border-card bg-[#a21c78] text-white shadow-xs transition-colors hover:bg-[#8e1869]"
                >
                  {busyAvatar ? (
                    <LoaderCircle className="size-3 animate-spin" />
                  ) : (
                    <Camera className="size-3" />
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={busyAvatar}
                    onChange={(e) => void handleAvatarUpload(e)}
                  />
                </label>
              </div>

              <div>
                <h2 className="text-lg font-bold text-foreground">{displayName}</h2>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <Badge className="bg-[#a21c78]/10 text-[11px] font-medium text-[#a21c78] hover:bg-[#a21c78]/10 dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]">
                    {isOwner ? "Owner" : roleName}
                  </Badge>
                  {avatarUrl ? (
                    <button
                      type="button"
                      onClick={handleAvatarRemove}
                      className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3" />
                      Remove photo
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-5">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {/* Full Name */}
            <div className="rounded-xl border border-border bg-background p-3.5">
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <User className="size-3.5 text-[#a21c78]" />
                  Full Name
                </dt>
                {editingField !== "fullName" ? (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Edit full name"
                    disabled={!user?.id || updateProfileMutation.isPending}
                    onClick={() => startFieldEdit("fullName")}
                    className="text-muted-foreground hover:text-[#a21c78]"
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                ) : null}
              </div>
              {editingField !== "fullName" ? (
                <dd className="mt-1 font-medium text-foreground">{displayName}</dd>
              ) : (
                <div className="mt-2 space-y-2">
                  <Input
                    autoFocus
                    value={fieldDraft}
                    disabled={updateProfileMutation.isPending}
                    onChange={(e) => setFieldDraft(e.target.value)}
                    placeholder="Your full name"
                    className="h-8 bg-card text-sm"
                  />
                  {fieldDraft !== displayName ? (
                    <div className="flex justify-end gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={updateProfileMutation.isPending}
                        onClick={cancelFieldEdit}
                      >
                        <X className="size-3" />
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        disabled={updateProfileMutation.isPending}
                        onClick={() => void saveField("fullName")}
                        className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                      >
                        {updateProfileMutation.isPending ? (
                          <LoaderCircle className="size-3 animate-spin" />
                        ) : (
                          <Check className="size-3" />
                        )}
                        Save
                      </Button>
                    </div>
                  ) : (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={updateProfileMutation.isPending}
                        onClick={cancelFieldEdit}
                      >
                        Done
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Phone */}
            <div className="rounded-xl border border-border bg-background p-3.5">
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Phone className="size-3.5 text-[#a21c78]" />
                  Phone
                </dt>
                {editingField !== "phone" ? (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Edit phone"
                    disabled={!user?.id || updateProfileMutation.isPending}
                    onClick={() => startFieldEdit("phone")}
                    className="text-muted-foreground hover:text-[#a21c78]"
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                ) : null}
              </div>
              {editingField !== "phone" ? (
                <dd className="mt-1 font-medium tabular-nums text-foreground">
                  {displayPhone || (
                    <span className="font-normal text-muted-foreground">Not added</span>
                  )}
                </dd>
              ) : (
                <div className="mt-2 space-y-2">
                  <Input
                    autoFocus
                    type="tel"
                    value={fieldDraft}
                    disabled={updateProfileMutation.isPending}
                    onChange={(e) => setFieldDraft(e.target.value)}
                    placeholder="0300-1234567"
                    className="h-8 bg-card text-sm tabular-nums"
                  />
                  {fieldDraft !== displayPhone ? (
                    <div className="flex justify-end gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={updateProfileMutation.isPending}
                        onClick={cancelFieldEdit}
                      >
                        <X className="size-3" />
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        disabled={updateProfileMutation.isPending}
                        onClick={() => void saveField("phone")}
                        className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                      >
                        {updateProfileMutation.isPending ? (
                          <LoaderCircle className="size-3 animate-spin" />
                        ) : (
                          <Check className="size-3" />
                        )}
                        Save
                      </Button>
                    </div>
                  ) : (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={updateProfileMutation.isPending}
                        onClick={cancelFieldEdit}
                      >
                        Done
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Login Email */}
            <div className="rounded-xl border border-border bg-background p-3.5 sm:col-span-2">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Mail className="size-3.5 text-[#a21c78]" />
                Login Email
              </dt>
              <dd className="mt-1 break-all font-medium text-foreground">
                {user?.email ?? "—"}
              </dd>
            </div>
          </dl>

          <div className="border-t border-border pt-4">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <ShieldCheck className="size-3.5 text-[#a21c78]" />
              Workspace Access
            </p>
            <div className="flex flex-wrap gap-1.5">
              {isOwner ? (
                <Badge className="bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400">
                  Full Owner Access
                </Badge>
              ) : activePermissions.length > 0 ? (
                activePermissions.map((perm) => (
                  <Badge key={perm} variant="outline" className="border-border text-[11px]">
                    {perm.replaceAll("_", " ")}
                  </Badge>
                ))
              ) : (
                <span className="text-xs text-muted-foreground">No granular permissions assigned.</span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Password & Security */}
      <Card className="border-border bg-card text-foreground">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="size-4 text-[#a21c78]" />
            Password &amp; Security
          </CardTitle>
          <CardDescription>Keep your sign-in credentials secure.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            Update your password anytime. You will remain signed in on this device.
          </p>
          <Button asChild size="sm" variant="outline" className="w-fit border-border bg-background">
            <Link href="/auth/setup-password">Change Password</Link>
          </Button>
        </CardContent>
      </Card>

      {/* Session Controls */}
      <Card className="border-border bg-card text-foreground">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <LogOut className="size-4 text-[#a21c78]" />
            Session
          </CardTitle>
          <CardDescription>Signed in as {user?.email ?? "active user"}.</CardDescription>
        </CardHeader>
        <CardContent className="flex justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void signOut()}
            className="border-destructive/30 text-destructive hover:bg-destructive/10"
          >
            <LogOut className="size-3.5" />
            Sign Out
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
