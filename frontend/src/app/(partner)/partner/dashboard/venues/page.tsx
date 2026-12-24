"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react"
import {
  Building2,
  Clock,
  ImageIcon,
  Layers,
  LoaderCircle,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Send,
} from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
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
import { Textarea } from "@/components/ui/textarea"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import {
  getBranchPublishReadiness,
  isLocalBranchId,
  slugifyBranchName,
} from "@/lib/partner-branches"
import type { VenueWithResources } from "@/lib/queries/partner"
import { getSupabaseBrowserClient } from "@/lib/supabase-browser"
import { cn, readVenueImages } from "@/lib/utils"

function CreateBranchQuerySync({ onOpen }: { onOpen: () => void }) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const shouldOpen = searchParams.get("create") === "1"

  useEffect(() => {
    if (!shouldOpen) return
    onOpen()
    router.replace("/partner/dashboard/venues", { scroll: false })
  }, [shouldOpen, onOpen, router])

  return null
}

export default function PartnerVenuesPage() {
  const queryClient = useQueryClient()
  const {
    venues,
    branchesById,
    brandProfile,
    can,
    isOwner,
    isLocalBranch,
    setSelectedBranchId,
    createBranch,
    updateLocalBranch,
  } = useVenuePermissions()
  const canEdit = isOwner || can("edit_venue_profile")

  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState("")
  const [newSlug, setNewSlug] = useState("")
  const [newAddress, setNewAddress] = useState("")
  const [newEmail, setNewEmail] = useState("")
  const [newPhone, setNewPhone] = useState("")
  const [newWhatsapp, setNewWhatsapp] = useState("")
  const [newLat, setNewLat] = useState("")
  const [newLng, setNewLng] = useState("")
  const [newDescription, setNewDescription] = useState("")
  const [createError, setCreateError] = useState<AppError | null>(null)

  const [publishingId, setPublishingId] = useState<string | null>(null)
  const [pageError, setPageError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const openAddBranchModal = useCallback(() => {
    if (!isOwner) return
    setCreateError(null)
    setCreateOpen(true)
  }, [isOwner])

  async function handleTogglePublish(venue: VenueWithResources) {
    if (!canEdit) return
    setPageError(null)
    setNotice(null)
    const nextStatus = venue.status === "published" ? "draft" : "published"

    if (nextStatus === "published") {
      const readiness = getBranchPublishReadiness(venue)
      if (!readiness.canPublish) {
        setPageError(
          normalizeError(
            `Cannot publish "${venue.name}" yet. Complete: ${readiness.blockers.map((b) => b.label).join(", ")}.`,
            {
              source: "ui",
              operation: "publish_guardrail_check",
              httpStatus: 400,
              log: false,
            },
          ),
        )
        return
      }
    }

    setPublishingId(venue.id)
    try {
      if (isLocalBranch(venue.id)) {
        updateLocalBranch(venue.id, { status: nextStatus })
        setNotice(
          nextStatus === "published"
            ? `"${venue.name}" is now published.`
            : `"${venue.name}" moved back to draft.`,
        )
        return
      }
      const supabase = getSupabaseBrowserClient()
      const { error: updateErr } = await supabase
        .from("venues")
        .update({ status: nextStatus })
        .eq("id", venue.id)
      if (updateErr) throw updateErr
      await queryClient.invalidateQueries({ queryKey: ["partner", "venues"] })
      setNotice(
        nextStatus === "published"
          ? `"${venue.name}" published live.`
          : `"${venue.name}" moved back to draft.`,
      )
    } catch (err) {
      setPageError(normalizeError(err, { source: "supabase_db", operation: "toggle_venue_publish" }))
    } finally {
      setPublishingId(null)
    }
  }

  function handleCreateBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreateError(null)
    if (!newName.trim() || !newAddress.trim()) {
      setCreateError(
        normalizeError("Branch name and street address are required to create a draft.", {
          source: "ui",
          operation: "validate_create_branch",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    const latVal = newLat.trim() ? Number(newLat) : null
    const lngVal = newLng.trim() ? Number(newLng) : null
    if (
      (latVal !== null && (!Number.isFinite(latVal) || latVal < -90 || latVal > 90)) ||
      (lngVal !== null && (!Number.isFinite(lngVal) || lngVal < -180 || lngVal > 180))
    ) {
      setCreateError(
        normalizeError("Latitude must be -90 to 90 and longitude must be -180 to 180.", {
          source: "ui",
          operation: "validate_create_branch_coords",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    if ((latVal === null) !== (lngVal === null)) {
      setCreateError(
        normalizeError("Enter both latitude and longitude, or leave both empty.", {
          source: "ui",
          operation: "validate_create_branch_coords",
          httpStatus: 400,
          log: false,
        }),
      )
      return
    }
    try {
      const created = createBranch({
        name: newName.trim(),
        slug: newSlug.trim() || slugifyBranchName(newName),
        address: newAddress.trim(),
        businessEmail: newEmail.trim() || brandProfile.supportEmail,
        businessPhone: newPhone.trim() || brandProfile.supportPhone,
        businessWhatsapp: newWhatsapp.trim() || undefined,
        latitude: latVal,
        longitude: lngVal,
        description: newDescription.trim() || undefined,
        status: "draft",
      })
      setCreateOpen(false)
      setNewName("")
      setNewSlug("")
      setNewAddress("")
      setNewEmail("")
      setNewPhone("")
      setNewWhatsapp("")
      setNewLat("")
      setNewLng("")
      setNewDescription("")
      setNotice(
        `Draft branch "${created.name}" created. Complete timings and at least one active room/unit to publish.`,
      )
    } catch (err) {
      setCreateError(normalizeError(err, { source: "ui", operation: "create_branch" }))
    }
  }

  const publishedCount = venues.filter((v) => v.status === "published").length

  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <CreateBranchQuerySync onOpen={openAddBranchModal} />
      </Suspense>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <Building2 className="size-5 text-[#a21c78]" />
            Venues &amp; Branches
          </h1>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium tabular-nums text-foreground">{venues.length}</span>{" "}
            {venues.length === 1 ? "branch" : "branches"} ·{" "}
            <span className="tabular-nums">{publishedCount} published</span> ·{" "}
            <span className="tabular-nums">{venues.length - publishedCount} draft</span>
          </p>
        </div>

        {isOwner ? (
          <Button
            type="button"
            size="sm"
            onClick={openAddBranchModal}
            className="w-fit bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
          >
            <Plus className="size-4" />
            Add Branch
          </Button>
        ) : null}
      </div>

      {pageError ? (
        <ErrorAlert
          error={pageError}
          operation={pageError.operation}
          onDismiss={() => setPageError(null)}
        />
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

      {venues.length === 0 ? (
        <Card className="border-border bg-card text-foreground">
          <CardContent className="py-12 text-center">
            <Building2 className="mx-auto size-10 text-muted-foreground/70" />
            <h2 className="mt-3 text-base font-semibold">No branches yet</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Create your first branch to configure timings, layout, and media.
            </p>
            {isOwner ? (
              <Button
                type="button"
                size="sm"
                onClick={openAddBranchModal}
                className="mt-4 bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                <Plus className="size-4" />
                Add Branch
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {venues.map((branch) => {
            const summary = branchesById[branch.id]
            const readiness = getBranchPublishReadiness(branch)
            const typed = branch as VenueWithResources & { banner_url?: string | null }
            const galleryCount = readVenueImages(branch.amenities).length
            const local = isLocalBranchId(branch.id)
            const isPublishing = publishingId === branch.id
            const detailHref = `/partner/dashboard/venues/${encodeURIComponent(branch.id)}`

            return (
              <Card
                key={branch.id}
                className="group flex flex-col overflow-hidden border-border bg-card text-foreground transition-colors hover:border-[#a21c78]/40"
              >
                <Link
                  href={detailHref}
                  onClick={() => setSelectedBranchId(branch.id)}
                  className="relative block h-32 w-full bg-gradient-to-r from-[#121420] via-[#1f1626] to-[#3f1635]"
                >
                  {typed.banner_url ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={typed.banner_url}
                      alt={`${branch.name} cover`}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-white/60">
                      <ImageIcon className="size-5" />
                    </div>
                  )}
                  <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
                    <Badge
                      className={
                        branch.status === "published"
                          ? "bg-emerald-500/90 text-[10px] font-semibold text-white capitalize shadow-xs hover:bg-emerald-500/90"
                          : "bg-amber-500/90 text-[10px] font-semibold text-white capitalize shadow-xs hover:bg-amber-500/90"
                      }
                    >
                      {branch.status}
                    </Badge>
                    {branch.status !== "published" ? (
                      <Badge className="bg-black/65 text-[10px] font-medium tabular-nums text-white backdrop-blur-xs hover:bg-black/65">
                        {readiness.completedCount}/{readiness.totalCount} ready
                      </Badge>
                    ) : null}
                    {local ? (
                      <Badge className="bg-black/65 text-[10px] font-medium text-white backdrop-blur-xs hover:bg-black/65">
                        Local Draft
                      </Badge>
                    ) : null}
                  </div>
                  <div className="absolute bottom-2 right-2.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium tabular-nums text-white backdrop-blur-xs">
                    {galleryCount} photos
                  </div>
                </Link>

                <CardContent className="flex flex-1 flex-col justify-between gap-4 p-4">
                  <div className="space-y-3">
                    <div>
                      <Link
                        href={detailHref}
                        onClick={() => setSelectedBranchId(branch.id)}
                        className="block truncate text-base font-bold text-foreground transition-colors hover:text-[#a21c78]"
                      >
                        {branch.name}
                      </Link>
                      <p className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground">
                        <MapPin className="mt-0.5 size-3.5 shrink-0 text-[#a21c78]" />
                        <span className="line-clamp-2">{branch.address}</span>
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg border border-border bg-background py-1.5">
                        <p className="text-sm font-bold tabular-nums text-foreground">
                          {summary?.roomCount ?? 0}
                        </p>
                        <p className="text-[10px] text-muted-foreground">Rooms</p>
                      </div>
                      <div className="rounded-lg border border-border bg-background py-1.5">
                        <p className="text-sm font-bold tabular-nums text-foreground">
                          {summary?.unitCount ?? 0}
                        </p>
                        <p className="text-[10px] text-muted-foreground">Units</p>
                      </div>
                      <div className="rounded-lg border border-border bg-background py-1.5">
                        <p className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {summary?.activeUnitCount ?? 0}
                        </p>
                        <p className="text-[10px] text-muted-foreground">Active</p>
                      </div>
                    </div>

                    <div className="space-y-1 text-[11px] text-muted-foreground">
                      <p className="flex items-center gap-1.5 break-all">
                        <Mail className="size-3 shrink-0" />
                        <span>{branch.business_email || "No email set"}</span>
                      </p>
                      <p className="flex items-center gap-1.5 tabular-nums">
                        <Phone className="size-3 shrink-0" />
                        <span>{branch.business_phone || "No phone set"}</span>
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-border pt-3">
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        asChild
                        size="xs"
                        variant="outline"
                        className="border-border bg-card hover:border-[#a21c78]/50 hover:text-[#a21c78]"
                        onClick={() => setSelectedBranchId(branch.id)}
                      >
                        <Link href="/partner/dashboard/hours">
                          <Clock className="size-3" />
                          Timings
                        </Link>
                      </Button>
                      <Button
                        asChild
                        size="xs"
                        variant="outline"
                        className="border-border bg-card hover:border-[#a21c78]/50 hover:text-[#a21c78]"
                        onClick={() => setSelectedBranchId(branch.id)}
                      >
                        <Link href="/partner/dashboard/resources">
                          <Layers className="size-3" />
                          Layout
                        </Link>
                      </Button>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className="flex-1 border-border bg-card text-xs hover:border-[#a21c78] hover:text-[#a21c78]"
                        onClick={() => setSelectedBranchId(branch.id)}
                      >
                        <Link href={detailHref}>
                          <Pencil className="size-3.5" />
                          {canEdit ? "Manage Branch" : "View Details"}
                        </Link>
                      </Button>
                      {canEdit ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isPublishing}
                          onClick={() => void handleTogglePublish(branch)}
                          className={cn(
                            "text-xs",
                            branch.status === "published"
                              ? "border border-border bg-background text-foreground hover:bg-muted"
                              : "bg-[#a21c78] text-white hover:bg-[#a21c78]/90",
                          )}
                        >
                          {isPublishing ? (
                            <LoaderCircle className="size-3.5 animate-spin" />
                          ) : (
                            <Send className="size-3.5" />
                          )}
                          {branch.status === "published" ? "Unpublish" : "Publish"}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Lightweight Add Branch Draft Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="bg-card text-foreground sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Branch</DialogTitle>
            <DialogDescription>
              Create a Draft branch with just a name and address. Media, operating timings, and
              rooms/units can be added anytime before publishing.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateBranch} className="space-y-4">
            {createError ? (
              <ErrorAlert
                error={createError}
                operation={createError.operation}
                onDismiss={() => setCreateError(null)}
              />
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-branch-name">Branch Name</Label>
                <Input
                  id="new-branch-name"
                  required
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value)
                    if (!newSlug) setNewSlug(slugifyBranchName(e.target.value))
                  }}
                  placeholder="e.g. Clifton Arena"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-branch-slug">URL Slug</Label>
                <Input
                  id="new-branch-slug"
                  value={newSlug}
                  onChange={(e) => setNewSlug(slugifyBranchName(e.target.value))}
                  placeholder="clifton-arena"
                  className="font-mono text-xs"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-branch-address">Street Address</Label>
              <Input
                id="new-branch-address"
                required
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                placeholder="Plot 4, Block 2, Clifton"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-branch-lat">Latitude (optional)</Label>
                <Input
                  id="new-branch-lat"
                  type="number"
                  step="any"
                  value={newLat}
                  onChange={(e) => setNewLat(e.target.value)}
                  placeholder="24.813800"
                  className="tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-branch-lng">Longitude (optional)</Label>
                <Input
                  id="new-branch-lng"
                  type="number"
                  step="any"
                  value={newLng}
                  onChange={(e) => setNewLng(e.target.value)}
                  placeholder="67.030000"
                  className="tabular-nums"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-branch-email">Business Email (optional)</Label>
                <Input
                  id="new-branch-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder={brandProfile.supportEmail || "clifton@venue.pk"}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-branch-phone">Business Phone (optional)</Label>
                <Input
                  id="new-branch-phone"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder={brandProfile.supportPhone || "021-35890123"}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-branch-wa">WhatsApp (optional)</Label>
              <Input
                id="new-branch-wa"
                value={newWhatsapp}
                onChange={(e) => setNewWhatsapp(e.target.value)}
                placeholder="0300-1234567"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-branch-desc">Description (optional)</Label>
              <Textarea
                id="new-branch-desc"
                rows={2}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Short branch overview..."
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                <Plus className="size-4" />
                Add Draft Branch
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
