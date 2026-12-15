"use client"

import { useMemo, useState } from "react"
import { CheckCircle2, Eye, LoaderCircle, XCircle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Sheet,
  SheetContent,
  SheetDescription,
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Notice } from "@/components/app/notice"
import { VenueMapPicker } from "@/components/partner/venue-map-picker"
import {
  useApproveApplicationMutation,
  useMyPlatformAdminContext,
  usePlatformApplications,
  useRejectApplicationMutation,
} from "@/hooks/use-admin-data"
import type { VenueApplicationRow } from "@/lib/database.types"
import { getErrorMessage } from "@/lib/utils"

type StatusFilter = "pending" | "approved" | "rejected" | "all"

export default function AdminApplicationsPage() {
  const ctxQuery = useMyPlatformAdminContext()
  const appsQuery = usePlatformApplications()
  const approveMutation = useApproveApplicationMutation()
  const rejectMutation = useRejectApplicationMutation()

  const [filter, setFilter] = useState<StatusFilter>("pending")
  const [selected, setSelected] = useState<VenueApplicationRow | null>(null)
  const [notes, setNotes] = useState("")
  const [rejectReason, setRejectReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const canReview = Boolean(ctxQuery.data?.permissions.includes("review_applications"))

  const filtered = useMemo(() => {
    const all = appsQuery.data ?? []
    if (filter === "all") return all
    return all.filter((a) => a.status === filter)
  }, [appsQuery.data, filter])

  async function handleApprove() {
    if (!selected) return
    setError(null)
    setNotice(null)
    try {
      await approveMutation.mutateAsync({
        applicationId: selected.id,
        notes: notes.trim() || undefined,
      })
      setNotice(`Approved "${selected.venue_name}" and created draft venue.`)
      setSelected(null)
      setNotes("")
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  async function handleReject() {
    if (!selected) return
    setError(null)
    setNotice(null)
    if (!rejectReason.trim()) {
      setError("Enter a rejection reason before rejecting.")
      return
    }
    try {
      await rejectMutation.mutateAsync({
        applicationId: selected.id,
        reason: rejectReason.trim(),
      })
      setNotice(`Rejected "${selected.venue_name}".`)
      setSelected(null)
      setRejectReason("")
    } catch (err) {
      setError(getErrorMessage(err))
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Venue Applications</h1>
          <p className="text-sm text-muted-foreground">
            Verify business contact details, map coordinates, and venue photos.
          </p>
        </div>

        <Tabs value={filter} onValueChange={(v) => setFilter(v as StatusFilter)}>
          <TabsList>
            <TabsTrigger value="pending">Pending</TabsTrigger>
            <TabsTrigger value="approved">Approved</TabsTrigger>
            <TabsTrigger value="rejected">Rejected</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {error ? <Notice tone="error" title="Action failed">{error}</Notice> : null}
      {notice ? <Notice tone="success" title="Done">{notice}</Notice> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Queue ({filtered.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No applications in this view.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Venue</TableHead>
                  <TableHead>Business Contact</TableHead>
                  <TableHead>City</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Inspect</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((app) => (
                  <TableRow key={app.id}>
                    <TableCell className="font-medium">
                      <div>{app.venue_name}</div>
                      <div className="text-xs text-muted-foreground">
                        {app.primary_category ?? "General"}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div>{app.email}</div>
                      <div className="text-muted-foreground">{app.phone}</div>
                    </TableCell>
                    <TableCell className="text-xs">{app.city ?? "—"}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          app.status === "approved"
                            ? "default"
                            : app.status === "rejected"
                              ? "destructive"
                              : "secondary"
                        }
                        className="capitalize"
                      >
                        {app.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setError(null)
                          setNotes("")
                          setRejectReason("")
                          setSelected(app)
                        }}
                      >
                        <Eye className="size-3.5" />
                        Review
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          {selected ? (
            <>
              <SheetHeader>
                <SheetTitle>{selected.venue_name}</SheetTitle>
                <SheetDescription>
                  Submitted {new Date(selected.created_at).toLocaleString("en-PK")}
                </SheetDescription>
              </SheetHeader>

              <div className="mt-4 space-y-4 pb-6 text-sm">
                <div className="grid gap-1.5 rounded-xl border border-border p-3.5 text-xs">
                  <div><strong>Email:</strong> {selected.email}</div>
                  <div><strong>Phone:</strong> {selected.phone}</div>
                  {selected.business_whatsapp ? (
                    <div><strong>WhatsApp:</strong> {selected.business_whatsapp}</div>
                  ) : null}
                  <div>
                    <strong>Address:</strong> {selected.venue_address}
                    {selected.city ? `, ${selected.city}` : ""}
                  </div>
                  {selected.description ? (
                    <div className="pt-1 text-muted-foreground">{selected.description}</div>
                  ) : null}
                </div>

                {selected.latitude !== null && selected.longitude !== null ? (
                  <VenueMapPicker
                    readOnly
                    latitude={selected.latitude}
                    longitude={selected.longitude}
                  />
                ) : null}

                {selected.verification_images.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Venue Photos ({selected.verification_images.length})
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {selected.verification_images.map((url, idx) => (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          key={url}
                          src={url}
                          alt={`Verification ${idx + 1}`}
                          className="aspect-[4/3] w-full rounded-lg border border-border object-cover"
                        />
                      ))}
                    </div>
                  </div>
                ) : null}

                {selected.status === "pending" && canReview ? (
                  <div className="space-y-3 border-t border-border pt-4">
                    <Textarea
                      placeholder="Optional approval notes..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      rows={2}
                    />
                    <Button
                      className="w-full"
                      disabled={approveMutation.isPending || rejectMutation.isPending}
                      onClick={() => void handleApprove()}
                    >
                      {approveMutation.isPending ? (
                        <LoaderCircle className="size-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="size-4" />
                      )}
                      Approve & Create Venue
                    </Button>

                    <div className="space-y-2 pt-2">
                      <Textarea
                        placeholder="Rejection reason (required to reject)..."
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        rows={2}
                      />
                      <Button
                        variant="destructive"
                        className="w-full"
                        disabled={approveMutation.isPending || rejectMutation.isPending}
                        onClick={() => void handleReject()}
                      >
                        {rejectMutation.isPending ? (
                          <LoaderCircle className="size-4 animate-spin" />
                        ) : (
                          <XCircle className="size-4" />
                        )}
                        Reject with Reason
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}
