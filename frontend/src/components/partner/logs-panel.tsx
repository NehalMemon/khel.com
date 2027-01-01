"use client"

import { useMemo, useState } from "react"
import { Eye, FileText, ShieldAlert } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { ErrorAlert } from "@/components/app/error-alert"
import { Notice } from "@/components/app/notice"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { useVenueAuditLogs } from "@/hooks/use-partner-data"
import { normalizeError } from "@/lib/errors"
import { isLocalBranchId } from "@/lib/partner-branches"
import type { VenueAuditLogEntry } from "@/lib/queries/partner"

type ActionCategory = "all" | "bookings" | "resources" | "team"

export default function PartnerLogsPage() {
  const { activeVenue, isCombinedView, can } = useVenuePermissions()
  const isLocal = isLocalBranchId(activeVenue?.id)
  const queryVenueId = !isCombinedView && !isLocal ? (activeVenue?.id ?? null) : null
  const logsQuery = useVenueAuditLogs(queryVenueId)

  const [category, setCategory] = useState<ActionCategory>("all")
  const [actorQuery, setActorQuery] = useState("")
  const [selectedLog, setSelectedLog] = useState<VenueAuditLogEntry | null>(null)

  const filteredLogs = useMemo(() => {
    const rows = logsQuery.data ?? []
    return rows.filter((row) => {
      if (category === "bookings" && row.entity_type !== "booking") return false
      if (category === "resources" && row.entity_type !== "resource") return false
      if (
        category === "team" &&
        row.entity_type !== "venue_member" &&
        row.entity_type !== "venue_role"
      ) {
        return false
      }
      if (actorQuery.trim()) {
        const needle = actorQuery.trim().toLowerCase()
        const hay = `${row.actor_name ?? ""} ${row.actor_email ?? ""} ${row.action}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
  }, [logsQuery.data, category, actorQuery])

  if (!can("view_logs")) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <ShieldAlert className="size-5 text-destructive" />
          You do not have permission to view audit logs for this branch.
        </CardContent>
      </Card>
    )
  }

  if (isCombinedView) {
    return (
      <Notice tone="info" title="Select a specific branch" autoDismissMs={false}>
        Audit logs are recorded per branch. Choose a single branch to inspect its activity trail.
      </Notice>
    )
  }

  if (!activeVenue) return null

  if (isLocal) {
    return (
      <Notice tone="info" title="No remote audit trail yet" autoDismissMs={false}>
        This draft branch is stored locally. Once synced to Supabase, immutable audit events will
        appear here.
      </Notice>
    )
  }

  return (
    <div className="space-y-6">
      {logsQuery.isError ? (
        <ErrorAlert
          error={normalizeError(logsQuery.error, {
            source: "supabase_db",
            operation: "fetch_venue_audit_logs",
          })}
          operation="fetch_venue_audit_logs"
        />
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <FileText className="size-5 text-primary" />
            Immutable Audit Logs
          </h1>
          <p className="text-sm text-muted-foreground">
            Append-only activity trail for {activeVenue.name}.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Select
            value={category}
            onValueChange={(v) => setCategory(v as ActionCategory)}
          >
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Actions</SelectItem>
              <SelectItem value="bookings">Bookings & Discounts</SelectItem>
              <SelectItem value="resources">Zones & Maintenance</SelectItem>
              <SelectItem value="team">Team & Roles</SelectItem>
            </SelectContent>
          </Select>

          <Input
            placeholder="Filter by actor or action..."
            value={actorQuery}
            onChange={(e) => setActorQuery(e.target.value)}
            className="w-56"
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Events ({filteredLogs.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {logsQuery.isPending ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : filteredLogs.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No audit events match your current filters.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead className="text-right">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLogs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                      {new Date(log.created_at).toLocaleString("en-PK")}
                    </TableCell>
                    <TableCell>
                      <div className="text-sm font-medium">
                        {log.actor_name ?? log.actor_email ?? "System"}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {log.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs capitalize text-muted-foreground">
                      {log.entity_type.replaceAll("_", " ")}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => setSelectedLog(log)}
                      >
                        <Eye className="size-3.5" />
                        Inspect
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Sheet open={selectedLog !== null} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <SheetContent side="right" className="w-full sm:max-w-md">
          {selectedLog ? (
            <>
              <SheetHeader>
                <SheetTitle className="font-mono text-base">{selectedLog.action}</SheetTitle>
                <SheetDescription className="tabular-nums">
                  {new Date(selectedLog.created_at).toLocaleString("en-PK")}
                </SheetDescription>
              </SheetHeader>
              <div className="mt-4 space-y-3 text-sm">
                <div className="rounded-lg border border-border p-3">
                  <p className="text-xs text-muted-foreground">Actor</p>
                  <p className="font-medium">
                    {selectedLog.actor_name ?? selectedLog.actor_email ?? "System"}
                  </p>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <p className="mb-2 text-xs text-muted-foreground">Metadata Diff</p>
                  <pre className="overflow-x-auto rounded bg-muted p-2.5 font-mono text-xs">
                    {JSON.stringify(selectedLog.metadata, null, 2)}
                  </pre>
                </div>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}
