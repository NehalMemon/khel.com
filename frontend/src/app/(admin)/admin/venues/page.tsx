"use client"

import Link from "next/link"
import { Building2, ExternalLink } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { useAllVenues } from "@/hooks/use-admin-data"

export default function AdminVenuesPage() {
  const venuesQuery = useAllVenues()
  const venues = venuesQuery.data ?? []

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#121420]">
          <Building2 className="size-5 text-[#B0228C]" />
          Venues Directory
        </h1>
        <p className="text-sm text-slate-500">
          All onboarded venues across Khel.com ({venues.length} total).
        </p>
      </div>

      <Card className="border-slate-200 bg-white text-[#121420]">
        <CardHeader>
          <CardTitle className="text-base">Venues ({venues.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {venues.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">No venues onboarded yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Venue</TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">View</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {venues.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-medium">{v.name}</TableCell>
                    <TableCell className="text-xs text-slate-500">{v.address}</TableCell>
                    <TableCell>
                      <Badge
                        className={
                          v.status === "published"
                            ? "bg-[#10B981]/15 text-[#10B981]"
                            : "bg-slate-100 text-slate-600"
                        }
                      >
                        {v.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button asChild size="xs" variant="ghost">
                        <Link href={`/venues/${v.slug}`}>
                          <ExternalLink className="size-3.5" />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
