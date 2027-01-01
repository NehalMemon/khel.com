"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState } from "react"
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
  Trash2,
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
import { ErrorAlert } from "@/components/app/error-alert"
import { ExportMenu } from "@/components/app/export-menu"
import { Notice } from "@/components/app/notice"
import { BranchEditorView } from "@/components/partner/branch-editor-view"
import { useNewLocationModal } from "@/components/partner/new-location-modal"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { normalizeError, type AppError } from "@/lib/errors"
import type { ExportColumn } from "@/lib/export-data"
import { getBranchPublishReadiness, isLocalBranchId } from "@/lib/partner-branches"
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
    can,
    isOwner,
    isLocalBranch,
    setSelectedBranchId,
    updateLocalBranch,
    removeLocalBranch,
  } = useVenuePermissions()
  const { openNewLocationModal } = useNewLocationModal()
  const canEdit = isOwner || can("edit_venue_profile")

  const [deleteTarget, setDeleteTarget] = useState<VenueWithResources | null>(null)
  const [publishingId, setPublishingId] = useState<string | null>(null)
  const [pageError, setPageError] = useState<AppError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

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

  function handleConfirmDeleteLocal() {
    if (!deleteTarget) return
    const name = deleteTarget.name
    removeLocalBranch(deleteTarget.id)
    setDeleteTarget(null)
    setNotice(`Removed draft branch "${name}".`)
  }

  const publishedCount = venues.filter((v) => v.status === "published").length

  if (venues.length === 1) {
    return (
      <>
        <Suspense fallback={null}>
          <CreateBranchQuerySync onOpen={openNewLocationModal} />
        </Suspense>
        <BranchEditorView
          branch={venues[0]}
          singleVenueMode
          onRequestAddLocation={openNewLocationModal}
        />
      </>
    )
  }

  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <CreateBranchQuerySync onOpen={openNewLocationModal} />
      </Suspense>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <Building2 className="size-5 text-[#a21c78]" />
            Venues &amp; Branches
          </h1>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium tabular-nums text-foreground">{venues.length}</span>{" "}
            branches · <span className="tabular-nums">{publishedCount} published</span> ·{" "}
            <span className="tabular-nums">{venues.length - publishedCount} draft</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ExportMenu
            filename="khel-branches"
            sheetName="Branches"
            rows={venues}
            columns={[
              { header: "Branch Name", value: (v) => v.name },
              { header: "Area Label", value: (v) => branchesById[v.id]?.areaLabel ?? "" },
              { header: "Status", value: (v) => v.status },
              {
                header: "Operating Hours Summary",
                value: (v) => {
                  const hours = v.operating_hours
                  if (!hours || typeof hours !== "object" || Array.isArray(hours)) return "Not set"
                  const entries = Object.entries(hours as Record<string, unknown>)
                    .filter(([, val]) => val && typeof val === "object")
                    .map(([day, val]) => {
                      const rec = val as { open?: string; close?: string; is_24h?: boolean }
                      const short = day.slice(0, 3)
                      return rec.is_24h
                        ? `${short}: 24h`
                        : rec.open && rec.close
                          ? `${short}: ${rec.open}-${rec.close}`
                          : ""
                    })
                    .filter(Boolean)
                  return entries.length > 0 ? entries.join(" | ") : "Not set"
                },
              },
              { header: "Rooms Count", value: (v) => branchesById[v.id]?.roomCount ?? 0 },
              { header: "Units Count", value: (v) => branchesById[v.id]?.unitCount ?? 0 },
              { header: "Active Units", value: (v) => branchesById[v.id]?.activeUnitCount ?? 0 },
              { header: "Address", value: (v) => v.address ?? "" },
              { header: "Business Email", value: (v) => v.business_email ?? "" },
              { header: "Business Phone", value: (v) => v.business_phone ?? "", asText: true },
            ] satisfies ExportColumn<VenueWithResources>[]}
            onExported={(format, count) =>
              setNotice(`Exported ${count} branch(es) as ${format.toUpperCase()}.`)
            }
            onError={(err) => setPageError(err)}
          />
          {isOwner ? (
            <Button
              type="button"
              size="sm"
              onClick={openNewLocationModal}
              className="w-fit bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
            >
              <Plus className="size-4" />
              Add Branch
            </Button>
          ) : null}
        </div>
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
            <h2 className="mt-3 text-base font-semibold">No venue yet</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Add your first location to configure timings, layout, and media.
            </p>
            {isOwner ? (
              <Button
                type="button"
                size="sm"
                onClick={openNewLocationModal}
                className="mt-4 bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                <Plus className="size-4" />
                Add Location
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
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          href={detailHref}
                          onClick={() => setSelectedBranchId(branch.id)}
                          className="flex flex-wrap items-center gap-2 text-base font-bold text-foreground transition-colors hover:text-[#a21c78]"
                        >
                          <span className="truncate">{branch.name}</span>
                          {summary?.areaLabel ? (
                            <Badge
                              variant="outline"
                              className="border-[#a21c78]/30 bg-[#a21c78]/[0.06] text-[10px] font-medium text-[#a21c78] dark:text-[#F0ABDC]"
                            >
                              {summary.areaLabel}
                            </Badge>
                          ) : null}
                        </Link>
                        <p className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground">
                          <MapPin className="mt-0.5 size-3.5 shrink-0 text-[#a21c78]" />
                          <span className="line-clamp-2">{branch.address}</span>
                        </p>
                      </div>
                      {isOwner && local ? (
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Delete draft ${branch.name}`}
                          onClick={() => setDeleteTarget(branch)}
                          className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      ) : null}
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
                        <Link href={`${detailHref}?tab=hours`}>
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
                        <Link href={`${detailHref}?tab=layout`}>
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

      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="bg-card text-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete draft &ldquo;{deleteTarget?.name}&rdquo;?</DialogTitle>
            <DialogDescription>
              This removes the unsynced local draft branch. If only one venue remains, the portal
              will automatically simplify back to single-venue mode.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={handleConfirmDeleteLocal}>
              Delete Draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
