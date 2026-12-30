"use client"

import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { ErrorAlert } from "@/components/app/error-alert"
import { BranchEditorView } from "@/components/partner/branch-editor-view"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { AppError } from "@/lib/errors"

export default function PartnerBranchDetailPage() {
  const params = useParams<{ branchId: string }>()
  const router = useRouter()
  const branchId = typeof params?.branchId === "string" ? decodeURIComponent(params.branchId) : ""
  const { venues, isMultiBranch, removeLocalBranch } = useVenuePermissions()

  const branch = venues.find((v) => v.id === branchId) ?? null

  if (!branch) {
    return (
      <div className="space-y-4">
        <Link
          href="/partner/dashboard/venues"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-[#a21c78]"
        >
          <ArrowLeft className="size-3.5" />
          Back to {isMultiBranch ? "Venues & Branches" : "Venue"}
        </Link>
        <ErrorAlert
          error={
            new AppError({
              code: "NOT_FOUND",
              source: "ui",
              operation: "load_branch_detail",
              httpStatus: 404,
              userMessage:
                "This location could not be found or you do not have access to manage it.",
              retryable: false,
            })
          }
          title="Location Unavailable"
        />
      </div>
    )
  }

  return (
    <BranchEditorView
      branch={branch}
      singleVenueMode={!isMultiBranch}
      onRequestDeleteLocal={(target) => {
        removeLocalBranch(target.id)
        router.replace("/partner/dashboard/venues")
      }}
    />
  )
}
