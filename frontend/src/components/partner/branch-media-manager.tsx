"use client"

import { useState } from "react"
import { ImageIcon, LoaderCircle, Trash2, Upload, Building2 } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { fetchJson, normalizeError, type AppError } from "@/lib/errors"
import { isLocalBranchId } from "@/lib/partner-branches"
import type { VenueWithResources } from "@/lib/queries/partner"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"
import { readVenueImages } from "@/lib/utils"

const MAX_GALLERY_IMAGES = 15

export interface BranchMediaManagerProps {
  venue: VenueWithResources
  canEdit: boolean
}

export function BranchMediaManager({ venue, canEdit }: BranchMediaManagerProps) {
  const queryClient = useQueryClient()
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const local = isLocalBranchId(venue.id)
  const typedVenue = venue as VenueWithResources & { banner_url?: string | null }
  const avatarUrl = typedVenue.avatar_url ?? null
  const bannerUrl = typedVenue.banner_url ?? null
  const galleryImages = readVenueImages(venue.amenities)
  const isGalleryFull = galleryImages.length >= MAX_GALLERY_IMAGES

  if (local) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/30 p-5 text-center text-xs text-muted-foreground">
        <ImageIcon className="mx-auto mb-2 size-6 text-[#a21c78]" />
        <p className="font-medium text-foreground">Media uploads unlock after backend sync</p>
        <p className="mt-1">
          This branch is saved locally. Once synced to the database, you can upload a branch cover
          banner, thumbnail avatar, and up to {MAX_GALLERY_IMAGES} gallery photos here.
        </p>
      </div>
    )
  }

  async function callBrandingApi(formData: FormData, operation: string) {
    const { data: sessionData } = await getSupabaseBrowserClient().auth.getSession()
    const token = sessionData.session?.access_token
    await fetchJson<{ ok?: boolean; error?: string }>(
      "/api/partner/venue-branding",
      {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      },
      {
        source: "fetch",
        operation,
        fallbackMessage: "Could not update branch media. Please try again.",
      },
    )
    await queryClient.invalidateQueries({ queryKey: ["partner", "venues"] })
  }

  async function handleUploadSingle(kind: "avatar" | "banner", file: File | null) {
    if (!file) return
    setError(null)
    setNotice(null)
    setBusyKey(kind)
    try {
      const fd = new FormData()
      fd.append("venueId", venue.id)
      fd.append("kind", kind)
      fd.append("action", "upload")
      fd.append("file", file)
      await callBrandingApi(fd, `upload_branch_${kind}`)
      setNotice(`Branch ${kind === "avatar" ? "thumbnail" : "banner"} updated.`)
    } catch (err) {
      setError(normalizeError(err, { source: "fetch", operation: `upload_branch_${kind}` }))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleRemoveSingle(kind: "avatar" | "banner") {
    setError(null)
    setNotice(null)
    setBusyKey(kind)
    try {
      const fd = new FormData()
      fd.append("venueId", venue.id)
      fd.append("kind", kind)
      fd.append("action", "remove")
      await callBrandingApi(fd, `remove_branch_${kind}`)
      setNotice(`Branch ${kind === "avatar" ? "thumbnail" : "banner"} removed.`)
    } catch (err) {
      setError(normalizeError(err, { source: "fetch", operation: `remove_branch_${kind}` }))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleGalleryUpload(files: FileList | null) {
    if (!files || files.length === 0) return
    setError(null)
    setNotice(null)
    const remaining = MAX_GALLERY_IMAGES - galleryImages.length
    if (remaining <= 0) {
      setError(
        normalizeError(`Maximum ${MAX_GALLERY_IMAGES} gallery photos reached.`, {
          source: "ui",
          operation: "upload_branch_gallery",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    const toUpload = Array.from(files).slice(0, remaining)
    setBusyKey("gallery")
    let uploaded = 0
    try {
      for (const file of toUpload) {
        const fd = new FormData()
        fd.append("venueId", venue.id)
        fd.append("kind", "gallery")
        fd.append("action", "upload")
        fd.append("file", file)
        await callBrandingApi(fd, "upload_branch_gallery")
        uploaded += 1
      }
      setNotice(`Uploaded ${uploaded} photo(s) to branch gallery.`)
    } catch (err) {
      setError(normalizeError(err, { source: "fetch", operation: "upload_branch_gallery" }))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleRemoveGalleryImage(url: string) {
    setError(null)
    setNotice(null)
    setBusyKey(url)
    try {
      const fd = new FormData()
      fd.append("venueId", venue.id)
      fd.append("kind", "gallery")
      fd.append("action", "remove")
      fd.append("url", url)
      await callBrandingApi(fd, "remove_branch_gallery")
      setNotice("Photo removed from branch gallery.")
    } catch (err) {
      setError(normalizeError(err, { source: "fetch", operation: "remove_branch_gallery" }))
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="space-y-4">
      {error ? (
        <ErrorAlert error={error} operation={error.operation} onDismiss={() => setError(null)} />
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

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <div className="relative h-32 w-full bg-gradient-to-r from-[#18181B] via-[#27272A] to-[#3f1635]">
          {bannerUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={bannerUrl} alt={`${venue.name} banner`} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-white/70">
              <ImageIcon className="mr-1.5 size-4" />
              No branch cover banner
            </div>
          )}
          {canEdit ? (
            <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xs hover:bg-black/90">
                {busyKey === "banner" ? (
                  <LoaderCircle className="size-3 animate-spin" />
                ) : (
                  <Upload className="size-3" />
                )}
                <span>{bannerUrl ? "Replace Banner" : "Upload Banner"}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={busyKey !== null}
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null
                    e.currentTarget.value = ""
                    void handleUploadSingle("banner", f)
                  }}
                />
              </label>
              {bannerUrl ? (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="secondary"
                  disabled={busyKey !== null}
                  onClick={() => void handleRemoveSingle("banner")}
                  aria-label="Remove banner"
                >
                  <Trash2 className="size-3" />
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3 p-3">
          <div className="flex items-center gap-3">
            <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-card">
              {avatarUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={avatarUrl} alt={`${venue.name} thumbnail`} className="h-full w-full object-cover" />
              ) : (
                <Building2 className="size-5 text-muted-foreground" />
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-foreground">Branch Thumbnail</p>
              <p className="text-[11px] text-muted-foreground">Shown on discovery cards</p>
            </div>
          </div>

          {canEdit ? (
            <div className="flex items-center gap-1.5">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-[#a21c78]/50">
                {busyKey === "avatar" ? (
                  <LoaderCircle className="size-3 animate-spin" />
                ) : (
                  <Upload className="size-3" />
                )}
                <span>{avatarUrl ? "Replace" : "Upload"}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={busyKey !== null}
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null
                    e.currentTarget.value = ""
                    void handleUploadSingle("avatar", f)
                  }}
                />
              </label>
              {avatarUrl ? (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  className="text-destructive"
                  disabled={busyKey !== null}
                  onClick={() => void handleRemoveSingle("avatar")}
                  aria-label="Remove thumbnail"
                >
                  <Trash2 className="size-3" />
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <p className="text-xs font-semibold text-foreground">Branch Gallery</p>
            <Badge variant="outline" className="text-[10px] tabular-nums">
              {galleryImages.length} / {MAX_GALLERY_IMAGES}
            </Badge>
          </div>
          {canEdit ? (
            <label
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium text-white ${
                isGalleryFull || busyKey !== null
                  ? "cursor-not-allowed bg-slate-400"
                  : "cursor-pointer bg-[#a21c78] hover:bg-[#a21c78]/90"
              }`}
            >
              {busyKey === "gallery" ? (
                <LoaderCircle className="size-3 animate-spin" />
              ) : (
                <Upload className="size-3" />
              )}
              <span>{isGalleryFull ? "Limit Reached" : "Add Photos"}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                disabled={isGalleryFull || busyKey !== null}
                onChange={(e) => {
                  const files = e.target.files
                  void handleGalleryUpload(files).finally(() => {
                    e.currentTarget.value = ""
                  })
                }}
              />
            </label>
          ) : null}
        </div>

        {galleryImages.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-background py-6 text-center text-xs text-muted-foreground">
            No branch gallery photos uploaded yet.
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {galleryImages.map((url, idx) => (
              <div
                key={url}
                className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-border bg-background"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`${venue.name} photo ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                {canEdit ? (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleRemoveGalleryImage(url)}
                    aria-label={`Remove photo ${idx + 1}`}
                    className="absolute right-1 top-1 inline-flex size-6 items-center justify-center rounded-full bg-black/75 text-white transition-opacity hover:bg-destructive sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    {busyKey === url ? (
                      <LoaderCircle className="size-3 animate-spin" />
                    ) : (
                      <Trash2 className="size-3" />
                    )}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
