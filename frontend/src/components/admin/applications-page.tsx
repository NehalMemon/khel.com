"use client"

import { useMemo, useState } from "react"
import {
  Building2,
  Check,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  ImageIcon,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Search,
  ShieldCheck,
  Tag,
  User,
  X,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { EmptyState, LoadingState } from "@/components/app/loading-state"
import { Notice } from "@/components/app/notice"
import { useAuth } from "@/components/auth/auth-provider"
import {
  useApproveVenueApplicationMutation,
  useMyPlatformAdminContext,
  useUpdateVenueApplicationStatusMutation,
  useVenueApplications,
} from "@/hooks/use-admin-data"
import type { ApplicationStatus, VenueApplicationRow } from "@/lib/database.types"
import { formatDateTime, getErrorMessage } from "@/lib/utils"

function getApplicationMapsUrl(app: {
  latitude?: number | null
  longitude?: number | null
  venue_address?: string | null
  city?: string | null
}): string | null {
  if (
    typeof app.latitude === "number" &&
    Number.isFinite(app.latitude) &&
    typeof app.longitude === "number" &&
    Number.isFinite(app.longitude)
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${app.latitude},${app.longitude}`
  }
  const addressQuery = [app.venue_address, app.city].filter(Boolean).join(", ").trim()
  if (!addressQuery) return null
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressQuery)}`
}

export function ApplicationsPage() {
  const { profile } = useAuth()
  const [statusFilter, setStatusFilter] = useState<"all" | ApplicationStatus>("pending")
  const [search, setSearch] = useState("")
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [notesDialogOpen, setNotesDialogOpen] = useState(false)
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null)
  const [selectedStatus, setSelectedStatus] = useState<ApplicationStatus | null>(null)
  const [adminNotes, setAdminNotes] = useState("")
  const [detailApp, setDetailApp] = useState<VenueApplicationRow | null>(null)

  const ctxQuery = useMyPlatformAdminContext()
  const applicationsQuery = useVenueApplications(
    statusFilter === "all" ? undefined : statusFilter,
  )
  const updateMutation = useUpdateVenueApplicationStatusMutation()
  // Approval is orchestrated server-side: the `approve-venue` Edge Function
  // sends the invite, provisions the venue owner account, and flips the
  // application status. Rejection has nothing to orchestrate, so it stays on
  // the direct status mutation below.
  const approveMutation = useApproveVenueApplicationMutation()

  // Admin RAM verification: requires "manage_applications" or "all"
  // (Computed inline so the React Compiler doesn't flag manual memoization.)
  const perms = ctxQuery.data?.permissions ?? []
  const canManageApplications =
    Boolean(ctxQuery.data?.is_admin) &&
    (ctxQuery.data?.role_name === "Super Admin" ||
      perms.includes("all" as never) ||
      perms.includes("manage_applications" as never) ||
      perms.includes("review_applications" as never))

  const filteredApplications = useMemo(() => {
    const rows = applicationsQuery.data ?? []
    const query = search.trim().toLowerCase()
    if (!query) return rows

    return rows.filter((app) => {
      return (
        app.applicant_name.toLowerCase().includes(query) ||
        app.email.toLowerCase().includes(query) ||
        app.phone.toLowerCase().includes(query) ||
        (app.cnic ?? "").toLowerCase().includes(query) ||
        app.venue_name.toLowerCase().includes(query) ||
        app.venue_address.toLowerCase().includes(query) ||
        (app.city ?? "").toLowerCase().includes(query) ||
        (app.primary_category ?? "").toLowerCase().includes(query)
      )
    })
  }, [applicationsQuery.data, search])

  function openNotesDialog(id: string, status: ApplicationStatus) {
    setSelectedAppId(id)
    setSelectedStatus(status)
    setAdminNotes(`Updated to ${status} by ${profile?.name || "admin"}`)
    setNotesDialogOpen(true)
  }

  async function confirmUpdateStatus() {
    if (!selectedAppId || !selectedStatus || !canManageApplications) return
    setActionError(null)
    setActionSuccess(null)
    setProcessingId(selectedAppId)
    try {
      await updateMutation.mutateAsync({
        id: selectedAppId,
        status: selectedStatus,
        adminNotes: adminNotes.trim() || undefined,
      })
      setActionSuccess(`Application ${selectedStatus}.`)
      setNotesDialogOpen(false)
      setDetailApp(null)
    } catch (err) {
      setActionError(getErrorMessage(err))
    } finally {
      setProcessingId(null)
    }
  }

  async function handleUpdateStatus(id: string, newStatus: ApplicationStatus) {
    if (!canManageApplications) return
    openNotesDialog(id, newStatus)
  }

  /**
   * Approve goes through the `approve-venue` Edge Function, which owns the
   * whole orchestration (invite email → venue owner account → venue + status
   * flip) and reports back its message for the success notice.
   */
  async function handleApprove(id: string) {
    if (!canManageApplications) return
    setSelectedAppId(id)
    setSelectedStatus("approved")
    setAdminNotes(`Approved by ${profile?.name || "admin"}`)
    setNotesDialogOpen(true)
  }

  async function confirmApprove() {
    if (!selectedAppId || !canManageApplications) return
    setActionError(null)
    setActionSuccess(null)
    setProcessingId(selectedAppId)
    try {
      const result = await approveMutation.mutateAsync(selectedAppId)
      if (adminNotes.trim()) {
        try {
          await updateMutation.mutateAsync({
            id: selectedAppId,
            status: "approved",
            adminNotes: adminNotes.trim(),
          })
        } catch {
          // ignore
        }
      }
      setActionSuccess(result.message ?? "Application approved.")
      setNotesDialogOpen(false)
      setDetailApp(null)
    } catch (err) {
      setActionError(getErrorMessage(err))
    } finally {
      setProcessingId(null)
    }
  }

  function getStatusBadge(status: ApplicationStatus) {
    switch (status) {
      case "pending":
        return (
          <Badge
            variant="outline"
            className="h-6 gap-1.5 border-amber-500/30 bg-amber-500/10 px-2.5 font-medium text-amber-700"
          >
            <Clock /> Pending
          </Badge>
        )
      case "approved":
        return (
          <Badge
            variant="outline"
            className="h-6 gap-1.5 border-emerald-500/30 bg-emerald-500/10 px-2.5 font-medium text-emerald-700"
          >
            <Check /> Approved
          </Badge>
        )
      case "rejected":
        return (
          <Badge
            variant="outline"
            className="h-6 gap-1.5 border-destructive/30 bg-destructive/10 px-2.5 font-medium text-destructive"
          >
            <X /> Rejected
          </Badge>
        )
      default:
        return (
          <Badge variant="secondary" className="h-6 px-2.5 font-medium">
            {status}
          </Badge>
        )
    }
  }

  const detailImages = Array.isArray(detailApp?.verification_images)
    ? detailApp.verification_images.filter((url): url is string => typeof url === "string" && url.length > 0)
    : []

  return (
    <div className="grid min-w-0 gap-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
            Partner Operations
          </p>
          <h1 className="mt-1 text-2xl font-black tracking-[-0.04em] sm:text-3xl lg:text-4xl">
            Venue Applications
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Review partner identity, verification photos, and approve new venue owner registrations.
          </p>
        </div>

        {/* RAM Status Pill */}
        <div className="flex shrink-0 items-center gap-2">
          {canManageApplications ? (
            <Badge
              variant="outline"
              className="h-7 gap-1.5 border-primary/20 bg-primary/[0.07] px-2.5 text-xs font-medium text-primary"
            >
              <ShieldCheck className="text-primary" />
              <span>Full Manager Access</span>
            </Badge>
          ) : null}
        </div>
      </div>

      {actionError ? (
        <Notice tone="error" title="Action failed">
          {actionError}
        </Notice>
      ) : null}
      {actionSuccess ? (
        <Notice tone="success" title="Done">
          {actionSuccess}
        </Notice>
      ) : null}

      {/* Filter and Search Bar */}
      <Card className="min-w-0 border-border/80 shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="shrink-0 text-base font-semibold">Application Pipeline</CardTitle>
            <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative w-full min-w-0 sm:w-64">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search applicants, CNIC, city..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-9 pl-9 text-sm focus-visible:border-primary/50 focus-visible:ring-primary/20"
                />
              </div>

              {/* Status Filter Buttons */}
              <div className="no-scrollbar inline-flex w-full max-w-full overflow-x-auto rounded-lg border border-border/80 bg-muted/40 p-0.5 sm:w-auto">
                {(["pending", "approved", "rejected", "all"] as const).map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setStatusFilter(filter)}
                    className={`flex-1 whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors ${
                      statusFilter === filter
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:bg-background/70 hover:text-foreground"
                    }`}
                  >
                    {filter}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {applicationsQuery.isPending ? (
            <div className="p-8">
              <LoadingState label="Loading applications..." />
            </div>
          ) : applicationsQuery.isError ? (
            <div className="p-6">
              <Notice tone="error" title="Could not load applications">
                {applicationsQuery.error.message}
              </Notice>
            </div>
          ) : filteredApplications.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title={
                  statusFilter === "pending"
                    ? "No pending applications"
                    : "No applications found"
                }
                description={
                  statusFilter === "pending"
                    ? "Great job! All incoming venue partnership requests have been processed."
                    : "Try adjusting your search query or filter selection."
                }
              />
            </div>
          ) : (
            <div className="min-w-0 overflow-x-auto">
              <Table className="min-w-[880px]">
                <TableHeader>
                  <TableRow className="bg-primary/[0.04] hover:bg-primary/[0.04]">
                    <TableHead className="w-[210px] py-2.5 pl-4 pr-3">Applicant</TableHead>
                    <TableHead className="w-[220px] px-3 py-2.5">Contact Info</TableHead>
                    <TableHead className="min-w-[260px] px-3 py-2.5">Proposed Venue</TableHead>
                    <TableHead className="w-[140px] px-3 py-2.5">Submitted</TableHead>
                    <TableHead className="w-[120px] px-3 py-2.5">Status</TableHead>
                    <TableHead className="w-[240px] py-2.5 pl-3 pr-4 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredApplications.map((app) => {
                    const isProcessing = processingId === app.id
                    const imageCount = Array.isArray(app.verification_images)
                      ? app.verification_images.length
                      : 0
                    return (
                      <TableRow key={app.id} className="transition-colors hover:bg-primary/[0.035]">
                        {/* Applicant Name & CNIC */}
                        <TableCell className="py-3.5 pl-4 pr-3">
                          <div className="flex items-start gap-2.5">
                            <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                              <User className="size-4" />
                            </div>
                            <div className="grid gap-0.5">
                              <span className="font-semibold text-foreground">
                                {app.applicant_name}
                              </span>
                              {app.cnic ? (
                                <span className="text-xs text-muted-foreground">
                                  CNIC: {app.cnic}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>

                        {/* Contact Details */}
                        <TableCell className="px-3 py-3.5">
                          <div className="grid gap-1 text-xs">
                            <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
                              <Mail className="size-3.5 shrink-0 text-primary/80" />
                              <a
                                href={`mailto:${app.email}`}
                                className="truncate transition-colors hover:text-primary hover:underline"
                              >
                                {app.email}
                              </a>
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                              <Phone className="size-3.5 shrink-0 text-primary/80" />
                              <span>{app.phone}</span>
                            </span>
                          </div>
                        </TableCell>

                        {/* Venue Name, Category, City & Photos */}
                        <TableCell className="px-3 py-3.5">
                          <div className="grid gap-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-foreground">
                                {app.venue_name}
                              </span>
                              {app.primary_category ? (
                                <Badge
                                  variant="outline"
                                  className="h-5 border-primary/15 bg-primary/[0.06] px-2 text-[10px] font-medium text-primary"
                                >
                                  {app.primary_category}
                                </Badge>
                              ) : null}
                            </div>
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                              <MapPin className="size-3 shrink-0 text-primary/80" />
                              <span className="truncate">
                                {app.venue_address}
                                {app.city ? `, ${app.city}` : ""}
                              </span>
                            </span>
                            {imageCount > 0 ? (
                              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                <ImageIcon className="size-3 shrink-0 text-primary/80" />
                                {imageCount} verification {imageCount === 1 ? "photo" : "photos"}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>

                        {/* Created At */}
                        <TableCell className="whitespace-nowrap px-3 py-3.5 text-xs text-muted-foreground">
                          {formatDateTime(app.created_at)}
                        </TableCell>

                        {/* Status */}
                        <TableCell className="px-3 py-3.5">{getStatusBadge(app.status)}</TableCell>

                        {/* Actions (Inspect + RAM Protected Approve/Reject) */}
                        <TableCell className="py-3.5 pl-3 pr-4 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2.5 text-muted-foreground transition-colors hover:bg-primary/[0.07] hover:text-primary"
                              onClick={() => setDetailApp(app)}
                            >
                              <Eye className="mr-1 size-3.5" />
                              Inspect
                            </Button>

                            {canManageApplications && app.status === "pending" ? (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 border-destructive/30 text-destructive transition-colors hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive"
                                  disabled={isProcessing}
                                  onClick={() => handleUpdateStatus(app.id, "rejected")}
                                >
                                  <X className="mr-1 size-3.5" />
                                  Reject
                                </Button>
                                <Button
                                  size="sm"
                                  className="h-8 bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-700 dark:hover:bg-emerald-600"
                                  disabled={isProcessing}
                                  onClick={() => handleApprove(app.id)}
                                >
                                  {isProcessing ? (
                                    <Loader2 className="mr-1 size-3.5 animate-spin" />
                                  ) : (
                                    <Check className="mr-1 size-3.5" />
                                  )}
                                  Approve
                                </Button>
                              </>
                            ) : app.status !== "pending" && app.admin_notes ? (
                              <span
                                className="max-w-[120px] truncate text-xs text-muted-foreground"
                                title={app.admin_notes}
                              >
                                <MessageSquare className="mr-1 inline size-3" />
                                {app.admin_notes}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Application Verification Inspection Dialog */}
      <Dialog open={detailApp !== null} onOpenChange={(open) => !open && setDetailApp(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {detailApp ? (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                  <DialogTitle className="flex items-center gap-2">
                    <Building2 className="size-4 text-primary" />
                    {detailApp.venue_name}
                  </DialogTitle>
                  {getStatusBadge(detailApp.status)}
                </div>
                <DialogDescription>
                  Submitted {formatDateTime(detailApp.created_at)}
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-4 py-1 text-sm">
                {/* Owner Identity */}
                <section className="grid gap-2 rounded-lg border border-border/80 bg-muted/20 p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Owner Identity
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <span className="text-xs text-muted-foreground">Applicant Name</span>
                      <p className="font-medium text-foreground">{detailApp.applicant_name}</p>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">CNIC Number</span>
                      <p className="font-mono font-medium text-foreground">
                        {detailApp.cnic || "Not provided"}
                      </p>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">Email</span>
                      <p className="font-medium text-foreground">{detailApp.email}</p>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">Phone</span>
                      <p className="font-medium text-foreground">{detailApp.phone}</p>
                    </div>
                  </div>
                </section>

                {/* Venue Overview & Location */}
                <section className="grid gap-2.5 rounded-lg border border-border/80 bg-muted/20 p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Venue Overview & Location
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Tag className="size-3" /> Primary Category
                      </span>
                      <p className="font-medium text-foreground">
                        {detailApp.primary_category || "Not specified"}
                      </p>
                    </div>
                    <div>
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="size-3" /> City
                      </span>
                      <p className="font-medium text-foreground">
                        {detailApp.city || "Not specified"}
                      </p>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-xs text-muted-foreground">Street Address</span>
                      <p className="font-medium text-foreground">{detailApp.venue_address}</p>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-xs text-muted-foreground">Map Coordinates</span>
                      {typeof detailApp.latitude === "number" &&
                      Number.isFinite(detailApp.latitude) &&
                      typeof detailApp.longitude === "number" &&
                      Number.isFinite(detailApp.longitude) ? (
                        <div className="mt-0.5 flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                            {detailApp.latitude.toFixed(6)}, {detailApp.longitude.toFixed(6)}
                          </span>
                          <a
                            href={getApplicationMapsUrl(detailApp) ?? "#"}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary transition-colors hover:text-primary/80 hover:underline"
                          >
                            <ExternalLink className="size-3" />
                            Open in Maps
                          </a>
                        </div>
                      ) : (
                        <div className="mt-0.5 flex flex-wrap items-center gap-2">
                          <span className="text-xs text-muted-foreground">
                            Coordinates not saved
                          </span>
                          {getApplicationMapsUrl(detailApp) ? (
                            <a
                              href={getApplicationMapsUrl(detailApp)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-primary transition-colors hover:text-primary/80 hover:underline"
                            >
                              <ExternalLink className="size-3" />
                              Search Address in Maps
                            </a>
                          ) : null}
                        </div>
                      )}
                    </div>
                    <div className="sm:col-span-2">
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <FileText className="size-3" /> Description
                      </span>
                      <p className="mt-0.5 whitespace-pre-line text-foreground">
                        {detailApp.description || "No description provided."}
                      </p>
                    </div>
                  </div>
                </section>

                {/* Verification Proof Photos */}
                <section className="grid gap-2.5 rounded-lg border border-border/80 bg-muted/20 p-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Verification Photos ({detailImages.length})
                    </p>
                  </div>
                  {detailImages.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No verification photos were uploaded with this application.
                    </p>
                  ) : (
                    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {detailImages.map((url, index) => (
                        <li key={url} className="group relative overflow-hidden rounded-lg border border-border/80 bg-background transition-colors hover:border-primary/30">
                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="block"
                            title="Open full-size image"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={url}
                              alt={`Verification photo ${index + 1}`}
                              className="aspect-[4/3] w-full object-cover transition-transform group-hover:scale-105"
                            />
                            <span className="absolute right-1.5 top-1.5 rounded-full bg-background/85 p-1 text-foreground shadow-sm">
                              <ExternalLink className="size-3" />
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {detailApp.admin_notes ? (
                  <section className="rounded-lg border border-border/80 bg-muted/20 p-3.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Admin Notes
                    </p>
                    <p className="mt-1 text-foreground">{detailApp.admin_notes}</p>
                  </section>
                ) : null}
              </div>

              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setDetailApp(null)}>
                  Close
                </Button>
                {canManageApplications && detailApp.status === "pending" ? (
                  <>
                    <Button
                      variant="outline"
                      className="border-destructive/30 text-destructive transition-colors hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => handleUpdateStatus(detailApp.id, "rejected")}
                    >
                      <X className="mr-1 size-4" />
                      Reject
                    </Button>
                    <Button
                      className="bg-emerald-600 text-white hover:bg-emerald-700"
                      onClick={() => handleApprove(detailApp.id)}
                    >
                      <Check className="mr-1 size-4" />
                      Approve
                    </Button>
                  </>
                ) : null}
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Approve / Reject Notes Dialog */}
      <Dialog open={notesDialogOpen} onOpenChange={setNotesDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="size-4" />
              {selectedStatus === "approved" ? "Approve Application" : "Reject Application"}
            </DialogTitle>
            <DialogDescription>
              Add admin notes for this application review. These notes will be saved with the status update.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <label htmlFor="admin-notes" className="text-sm font-medium">Admin Notes</label>
            <Textarea
              id="admin-notes"
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              placeholder="Add review notes..."
              rows={4}
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setNotesDialogOpen(false)} disabled={processingId !== null}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (selectedStatus === "approved") {
                  void confirmApprove()
                } else if (selectedStatus && selectedAppId) {
                  void confirmUpdateStatus()
                }
              }}
              disabled={processingId !== null}
              className={
                selectedStatus === "approved"
                  ? "bg-emerald-600 hover:bg-emerald-700"
                  : "bg-primary hover:bg-primary/90"
              }
            >
              {processingId ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              Confirm {selectedStatus}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
