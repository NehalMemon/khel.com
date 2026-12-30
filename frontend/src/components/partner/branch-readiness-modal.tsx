"use client"

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  LoaderCircle,
  Send,
  XCircle,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type {
  BranchReadinessReport,
  ReadinessTargetTab,
} from "@/lib/partner-readiness"
import { cn } from "@/lib/utils"

export interface BranchReadinessModalProps {
  open: boolean
  branchName: string
  isPublished: boolean
  report: BranchReadinessReport
  isPublishing: boolean
  onClose: () => void
  onJumpToTab: (tab: ReadinessTargetTab) => void
  onConfirmPublish: () => void
}

export function BranchReadinessModal({
  open,
  branchName,
  isPublished,
  report,
  isPublishing,
  onClose,
  onJumpToTab,
  onConfirmPublish,
}: BranchReadinessModalProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !isPublishing && onClose()}>
      <DialogContent className="border-border bg-card text-foreground sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle className="text-base font-bold">
              Publish Readiness · {branchName}
            </DialogTitle>
            <Badge
              className={cn(
                "text-[10px] font-semibold",
                report.status === "ready"
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                  : report.status === "ready_with_warnings"
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : "bg-destructive/15 text-destructive",
              )}
            >
              {report.badgeLabel}
            </Badge>
          </div>
          <DialogDescription className="text-xs text-muted-foreground">
            {report.completedBlockingCount}/{report.totalBlockingCount} required checks complete.
            {report.warnings.length > 0
              ? ` ${report.warnings.length} advisory ${report.warnings.length === 1 ? "warning" : "warnings"} found.`
              : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Required to Publish
            </p>
            <div className="space-y-2">
              {report.blockingChecks.map((check) => {
                const passed = check.status === "pass"
                return (
                  <div
                    key={check.id}
                    className={cn(
                      "flex items-start justify-between gap-3 rounded-xl border p-3 text-xs",
                      passed
                        ? "border-emerald-500/25 bg-emerald-500/[0.05]"
                        : "border-destructive/40 bg-destructive/[0.06]",
                    )}
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      {passed ? (
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">{check.label}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{check.detail}</p>
                      </div>
                    </div>
                    {!passed ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => onJumpToTab(check.targetTab)}
                        className="shrink-0 border-border bg-card hover:border-[#a21c78] hover:text-[#a21c78]"
                      >
                        {check.actionLabel}
                        <ArrowRight className="size-3" />
                      </Button>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>

          {report.warnings.length > 0 ? (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Advisory Warnings (Non-blocking)
              </p>
              <div className="space-y-2">
                {report.warnings.map((warning) => (
                  <div
                    key={warning.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/[0.07] p-3 text-xs"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">{warning.label}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{warning.detail}</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => onJumpToTab(warning.targetTab)}
                      className="shrink-0 border-border bg-card hover:border-[#a21c78] hover:text-[#a21c78]"
                    >
                      {warning.actionLabel}
                      <ArrowRight className="size-3" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {!report.canPublish ? (
            <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              Resolve the required {report.failedBlockers.length === 1 ? "item" : "items"} above
              before publishing <strong>{branchName}</strong>.
            </p>
          ) : report.warnings.length > 0 && !isPublished ? (
            <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              All required checks pass. You can publish now with these advisory warnings, or jump to
              review them first.
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={isPublishing}
            onClick={onClose}
            className="border-border bg-background"
          >
            Close
          </Button>
          {!isPublished ? (
            <Button
              type="button"
              disabled={!report.canPublish || isPublishing}
              onClick={onConfirmPublish}
              className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90 disabled:opacity-50"
            >
              {isPublishing ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              {report.warnings.length > 0 ? "Publish with Warnings" : "Publish Now"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
