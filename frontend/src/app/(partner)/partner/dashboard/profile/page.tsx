"use client"

import Link from "next/link"
import { useState, type ChangeEvent } from "react"
import {
  Building2,
  Camera,
  Check,
  Globe,
  ImageIcon,
  LoaderCircle,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCircle2,
  X,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import { getBrandInitials, type BrandProfile } from "@/lib/partner-branches"

type BrandTextField =
  | "brandName"
  | "headquartersCity"
  | "supportEmail"
  | "supportPhone"
  | "website"
  | "tagline"

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"]

const FIELD_META: ReadonlyArray<{
  key: BrandTextField
  label: string
  placeholder: string
  type?: "text" | "email" | "url" | "textarea"
  icon: typeof Sparkles
  colSpan?: boolean
}> = [
  {
    key: "brandName",
    label: "Brand Name",
    placeholder: "e.g. The Gamer Republic",
    icon: Sparkles,
  },
  {
    key: "headquartersCity",
    label: "Headquarters City",
    placeholder: "e.g. Karachi",
    icon: MapPin,
  },
  {
    key: "supportEmail",
    label: "Brand Contact Email",
    placeholder: "hello@brand.pk",
    type: "email",
    icon: Mail,
  },
  {
    key: "supportPhone",
    label: "Brand Contact Phone",
    placeholder: "021-3456789",
    icon: Phone,
  },
  {
    key: "website",
    label: "Website / Social Link",
    placeholder: "https://thegamerrepublic.pk",
    type: "url",
    icon: Globe,
    colSpan: true,
  },
  {
    key: "tagline",
    label: "Brand Tagline",
    placeholder: "Short overview describing your brand across all branches...",
    type: "textarea",
    icon: Sparkles,
    colSpan: true,
  },
]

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
  const { user, profile } = useAuth()
  const {
    venues,
    branchesById,
    brandProfile,
    updateBrandProfile,
    isOwner,
    roleName,
    permissions,
    setSelectedBranchId,
  } = useVenuePermissions()

  const [editingField, setEditingField] = useState<BrandTextField | null>(null)
  const [fieldDraft, setFieldDraft] = useState("")
  const [busyMedia, setBusyMedia] = useState<"banner" | "avatar" | null>(null)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const activePermissions = Object.entries(permissions)
    .filter(([, allowed]) => Boolean(allowed))
    .map(([key]) => key)

  const publishedCount = venues.filter((v) => v.status === "published").length
  const brandInitials = getBrandInitials(brandProfile.brandName, profile?.name ?? user?.email)
  const canEditBrand = isOwner

  function startFieldEdit(key: BrandTextField) {
    setError(null)
    setEditingField(key)
    setFieldDraft(brandProfile[key] ?? "")
  }

  function cancelFieldEdit() {
    setError(null)
    setEditingField(null)
    setFieldDraft("")
  }

  function saveField(key: BrandTextField) {
    setError(null)
    const trimmed = fieldDraft.trim()
    if (key === "brandName" && !trimmed) {
      setError(
        normalizeError("Brand name cannot be empty.", {
          source: "ui",
          operation: "validate_brand_profile",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    try {
      const patch: Partial<Omit<BrandProfile, "updatedAt">> = { [key]: trimmed }
      updateBrandProfile(patch)
      setEditingField(null)
      setFieldDraft("")
      const label = FIELD_META.find((m) => m.key === key)?.label ?? "Brand profile"
      setNotice(`${label} updated.`)
    } catch (err) {
      setError(normalizeError(err, { source: "ui", operation: "save_brand_profile" }))
    }
  }

  async function handleMediaUpload(
    kind: "banner" | "avatar",
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0] ?? null
    event.currentTarget.value = ""
    if (!file) return

    setError(null)
    setNotice(null)

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError(
        normalizeError("Upload a JPG, PNG, or WebP image.", {
          source: "ui",
          operation: `upload_brand_${kind}`,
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
          operation: `upload_brand_${kind}`,
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }

    setBusyMedia(kind)
    try {
      const maxWidth = kind === "banner" ? 1200 : 320
      const dataUrl = await readFileAsCompressedDataUrl(file, maxWidth)
      updateBrandProfile(
        kind === "banner" ? { brandBannerUrl: dataUrl } : { brandAvatarUrl: dataUrl },
      )
      setNotice(
        kind === "banner"
          ? "Brand cover banner updated."
          : "Brand avatar updated across the sidebar and top bar.",
      )
    } catch (err) {
      setError(
        normalizeError(err, {
          source: "ui",
          operation: `upload_brand_${kind}`,
        }),
      )
    } finally {
      setBusyMedia(null)
    }
  }

  function handleMediaRemove(kind: "banner" | "avatar") {
    setError(null)
    setNotice(null)
    try {
      updateBrandProfile(
        kind === "banner" ? { brandBannerUrl: null } : { brandAvatarUrl: null },
      )
      setNotice(kind === "banner" ? "Brand cover banner removed." : "Brand avatar removed.")
    } catch (err) {
      setError(normalizeError(err, { source: "ui", operation: `remove_brand_${kind}` }))
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
          <UserCircle2 className="size-5 text-[#a21c78]" />
          Brand &amp; Account Profile
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage your brand cover banner, brand avatar, and identity details. Per-branch galleries
          and layouts live in{" "}
          <Link
            href="/partner/dashboard/venues"
            className="font-medium text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
          >
            Venues &amp; Branches
          </Link>
          .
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

      {/* Brand Cover Banner + Overlapping Brand Avatar + Inline Pencil Rows */}
      <Card className="overflow-hidden border-border bg-card text-foreground">
        <div className="group relative h-44 w-full bg-gradient-to-r from-[#121420] via-[#2b1329] to-[#a21c78]/75 sm:h-52">
          {brandProfile.brandBannerUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={brandProfile.brandBannerUrl}
              alt={`${brandProfile.brandName} cover banner`}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-white/75">
              <div className="flex items-center gap-2 text-xs font-medium">
                <ImageIcon className="size-4" />
                <span>No brand cover banner uploaded yet</span>
              </div>
            </div>
          )}

          {canEditBrand ? (
            <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-black/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-xs transition-colors hover:bg-black/85">
                {busyMedia === "banner" ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <Camera className="size-3.5" />
                )}
                <span>{brandProfile.brandBannerUrl ? "Change Banner" : "Upload Banner"}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={busyMedia !== null}
                  onChange={(e) => void handleMediaUpload("banner", e)}
                />
              </label>
              {brandProfile.brandBannerUrl ? (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="secondary"
                  disabled={busyMedia !== null}
                  onClick={() => handleMediaRemove("banner")}
                  aria-label="Remove brand cover banner"
                  className="bg-black/70 text-white hover:bg-destructive hover:text-white"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        <CardContent className="relative space-y-6 pb-6 pt-0">
          {/* Overlapping Brand Avatar / Logo */}
          <div className="-mt-12 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-end gap-4">
              <div className="relative size-24 shrink-0 sm:size-28">
                <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-4 border-card bg-[#a21c78] text-2xl font-extrabold text-white shadow-md">
                  {brandProfile.brandAvatarUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={brandProfile.brandAvatarUrl}
                      alt={`${brandProfile.brandName} avatar`}
                      className="h-full w-full rounded-full object-cover"
                    />
                  ) : (
                    <span>{brandInitials}</span>
                  )}
                </div>

                {canEditBrand ? (
                  <label
                    aria-label={brandProfile.brandAvatarUrl ? "Change brand avatar" : "Upload brand avatar"}
                    title={brandProfile.brandAvatarUrl ? "Change brand avatar" : "Upload brand avatar"}
                    className="absolute bottom-0 right-0 flex size-8 cursor-pointer items-center justify-center rounded-full border-2 border-card bg-[#a21c78] text-white shadow-sm transition-colors hover:bg-[#8e1869]"
                  >
                    {busyMedia === "avatar" ? (
                      <LoaderCircle className="size-3.5 animate-spin" />
                    ) : (
                      <Camera className="size-3.5" />
                    )}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={busyMedia !== null}
                      onChange={(e) => void handleMediaUpload("avatar", e)}
                    />
                  </label>
                ) : null}
              </div>

              <div className="pb-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Partner Brand
                </p>
                <h2 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                  {brandProfile.brandName}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                  <Badge className="bg-[#a21c78]/10 text-[#a21c78] hover:bg-[#a21c78]/10 dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]">
                    {isOwner ? "Brand Owner" : roleName}
                  </Badge>
                  <Badge className="bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/15 tabular-nums dark:text-emerald-400">
                    {publishedCount} / {venues.length} branches live
                  </Badge>
                </div>
              </div>
            </div>

            {canEditBrand && brandProfile.brandAvatarUrl ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => handleMediaRemove("avatar")}
                className="w-fit text-xs text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3.5" />
                Remove Avatar
              </Button>
            ) : null}
          </div>

          {/* Inline Pencil-Gated Brand Fields */}
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {FIELD_META.map((field) => {
              const Icon = field.icon
              const isEditing = editingField === field.key
              const currentValue = brandProfile[field.key] ?? ""
              const isDirty = isEditing && fieldDraft !== currentValue

              return (
                <div
                  key={field.key}
                  className={`rounded-xl border border-border bg-background p-3.5 ${
                    field.colSpan ? "sm:col-span-2" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <Icon className="size-3.5 text-[#a21c78]" />
                      {field.label}
                    </dt>
                    {canEditBrand && !isEditing ? (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Edit ${field.label}`}
                        onClick={() => startFieldEdit(field.key)}
                        className="text-muted-foreground hover:text-[#a21c78]"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    ) : null}
                  </div>

                  {!isEditing ? (
                    <dd className="mt-1 font-medium text-foreground">
                      {currentValue || (
                        <span className="font-normal text-muted-foreground">Not specified</span>
                      )}
                    </dd>
                  ) : (
                    <div className="mt-2 space-y-2.5">
                      {field.type === "textarea" ? (
                        <Textarea
                          rows={2}
                          autoFocus
                          value={fieldDraft}
                          onChange={(e) => setFieldDraft(e.target.value)}
                          placeholder={field.placeholder}
                          className="bg-card text-sm"
                        />
                      ) : (
                        <Input
                          type={field.type ?? "text"}
                          autoFocus
                          value={fieldDraft}
                          onChange={(e) => setFieldDraft(e.target.value)}
                          placeholder={field.placeholder}
                          className="h-9 bg-card text-sm"
                        />
                      )}

                      {isDirty ? (
                        <div className="flex items-center justify-end gap-2">
                          <Button type="button" size="xs" variant="outline" onClick={cancelFieldEdit}>
                            <X className="size-3.5" />
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            onClick={() => saveField(field.key)}
                            className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                          >
                            <Check className="size-3.5" />
                            Save
                          </Button>
                        </div>
                      ) : (
                        <div className="flex justify-end">
                          <Button type="button" size="xs" variant="ghost" onClick={cancelFieldEdit}>
                            Done
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </dl>
        </CardContent>
      </Card>

      {/* Managed Branches Preview */}
      <Card className="border-border bg-card text-foreground">
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="size-4 text-[#a21c78]" />
              Managed Branches ({venues.length})
            </CardTitle>
            <CardDescription>
              Per-branch photos, layouts, operating timings, and coordinates are managed per branch.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isOwner ? (
              <Button
                asChild
                size="sm"
                className="w-fit bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                <Link href="/partner/dashboard/venues?create=1">
                  <Plus className="size-3.5" />
                  Add Branch
                </Link>
              </Button>
            ) : null}
            <Button asChild size="sm" variant="outline" className="w-fit border-border bg-card">
              <Link href="/partner/dashboard/venues">Open Venues &amp; Branches</Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {venues.map((branch) => {
            const summary = branchesById[branch.id]
            return (
              <div
                key={branch.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-background p-3.5"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-foreground">{branch.name}</p>
                    <Badge
                      className={
                        branch.status === "published"
                          ? "bg-emerald-500/15 text-[10px] text-emerald-700 capitalize dark:text-emerald-400"
                          : "bg-amber-500/15 text-[10px] text-amber-700 capitalize dark:text-amber-400"
                      }
                    >
                      {branch.status}
                    </Badge>
                  </div>
                  <p className="line-clamp-1 text-xs text-muted-foreground">{branch.address}</p>
                  <p className="text-[11px] tabular-nums text-muted-foreground">
                    {summary?.roomCount ?? 0} rooms · {summary?.unitCount ?? 0} units
                  </p>
                </div>
                <Button
                  asChild
                  size="xs"
                  variant="outline"
                  className="w-fit border-border bg-card hover:border-[#a21c78]/50 hover:text-[#a21c78]"
                  onClick={() => setSelectedBranchId(branch.id)}
                >
                  <Link href={`/partner/dashboard/venues/${encodeURIComponent(branch.id)}`}>
                    Manage Branch &amp; Media
                  </Link>
                </Button>
              </div>
            )
          })}
        </CardContent>
      </Card>

      {/* Account & Session Details */}
      <Card className="border-border bg-card text-foreground">
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-[#a21c78]" />
            <CardTitle className="text-base">Account &amp; Session Details</CardTitle>
          </div>
          <CardDescription>Signed-in operator identity and active workspace permissions.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">Operator Name</p>
              <p className="mt-0.5 font-medium">{profile?.name ?? "—"}</p>
            </div>
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">Login Email</p>
              <p className="mt-0.5 truncate font-medium">{user?.email ?? "—"}</p>
            </div>
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="text-xs text-muted-foreground">Workspace Role</p>
              <p className="mt-0.5 font-medium">{isOwner ? "Owner" : roleName}</p>
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">Assigned Permissions</p>
            <div className="flex flex-wrap gap-1.5">
              {isOwner ? (
                <Badge className="bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400">
                  Full Brand &amp; Branch Owner Access
                </Badge>
              ) : activePermissions.length > 0 ? (
                activePermissions.map((perm) => (
                  <Badge key={perm} variant="outline" className="border-border text-[11px]">
                    {perm}
                  </Badge>
                ))
              ) : (
                <span className="text-xs text-muted-foreground">No granular permissions assigned.</span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
