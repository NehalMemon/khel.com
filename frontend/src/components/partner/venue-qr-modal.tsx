"use client"

import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Copy, LoaderCircle, Printer, QrCode, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ErrorAlert } from "@/components/app/error-alert"
import { QrCodeSvg } from "@/components/app/qr-code-svg"
import { normalizeError, type AppError } from "@/lib/errors"
import {
  buildCheckInUrl,
  fetchVenueCheckInToken,
  regenerateVenueCheckInQr,
} from "@/lib/queries/tickets"

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

export interface VenueQrModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  venueId: string | null
  venueName: string
  venueAddress?: string
  canRegenerate: boolean
  onNotice?: (message: string) => void
}

export function VenueQrModal({
  open,
  onOpenChange,
  venueId,
  venueName,
  venueAddress,
  canRegenerate,
  onNotice,
}: VenueQrModalProps) {
  const queryClient = useQueryClient()
  const [regenerating, setRegenerating] = useState(false)
  const [confirmRegen, setConfirmRegen] = useState(false)
  const [actionError, setActionError] = useState<AppError | null>(null)

  const qrQuery = useQuery({
    queryKey: ["partner", "checkin-qr", venueId],
    queryFn: () => fetchVenueCheckInToken(venueId as string),
    enabled: Boolean(open && venueId),
  })

  const token = qrQuery.data ?? null
  const loading = qrQuery.isPending
  const error =
    actionError ??
    (qrQuery.isError
      ? normalizeError(qrQuery.error, {
          source: "supabase_db",
          operation: "fetch_venue_checkin_qr",
        })
      : null)

  const checkInUrl = token ? buildCheckInUrl(token) : ""

  async function handleCopy() {
    if (!checkInUrl) return
    try {
      await navigator.clipboard.writeText(checkInUrl)
      onNotice?.("Check-in link copied.")
    } catch (err) {
      setActionError(
        normalizeError(err, {
          source: "ui",
          operation: "copy_checkin_url",
          fallbackMessage: "Could not copy the check-in link.",
        }),
      )
    }
  }

  function handlePrint() {
    if (!checkInUrl) return
    const printable = document.getElementById("khel-printable-qr-poster")
    if (!printable) {
      window.print()
      return
    }
    const win = window.open("", "_blank", "width=600,height=760")
    if (!win) {
      window.print()
      return
    }
    const safeName = escapeHtml(venueName)
    const safeAddress = venueAddress ? escapeHtml(venueAddress) : ""
    const safeUrl = escapeHtml(checkInUrl)
    win.document.write(
      `<!doctype html><html><head><title>${safeName} Check-In QR</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#fff;color:#111} .poster{border:3px solid #a21c78;border-radius:20px;padding:36px;text-align:center;max-width:420px} h1{margin:8px 0 4px;font-size:26px} p{margin:6px 0;color:#555;font-size:13px} .tag{display:inline-block;background:#a21c78;color:#fff;padding:4px 12px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase} .qr{margin:20px auto;display:flex;justify-content:center} .url{font-family:monospace;font-size:11px;color:#666;word-break:break-all;margin-top:12px}</style></head><body><div class="poster"><span class="tag">Khel.com Self Check-In</span><h1>${safeName}</h1>${safeAddress ? `<p>${safeAddress}</p>` : ""}<div class="qr">${printable.innerHTML}</div><p><strong>Scan with your phone camera</strong></p><p>Check-in opens 15 minutes before your booking starts.</p><div class="url">${safeUrl}</div></div><script>window.onload=()=>{window.print()}</script></body></html>`,
    )
    win.document.close()
  }

  async function handleRegenerate() {
    if (!venueId || regenerating) return
    setRegenerating(true)
    setActionError(null)
    try {
      const fresh = await regenerateVenueCheckInQr(venueId)
      queryClient.setQueryData(["partner", "checkin-qr", venueId], fresh)
      setConfirmRegen(false)
      onNotice?.("Venue check-in QR regenerated. Print the updated poster.")
    } catch (err) {
      setActionError(
        normalizeError(err, {
          source: "supabase_db",
          operation: "regenerate_venue_checkin_qr",
        }),
      )
    } finally {
      setRegenerating(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="size-4 text-[#a21c78]" />
            Venue Check-In QR
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Print and place this static QR poster at your front desk for{" "}
            <strong>{venueName}</strong>. Players scan it to self-check-in within 15 min of start
            time.
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <ErrorAlert
            error={error}
            operation={error.operation}
            onDismiss={actionError ? () => setActionError(null) : undefined}
          />
        ) : null}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin text-[#a21c78]" />
            Loading branch QR code...
          </div>
        ) : token ? (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#a21c78]/30 bg-[#a21c78]/[0.04] p-5 text-center">
              <div id="khel-printable-qr-poster">
                <QrCodeSvg
                  value={checkInUrl}
                  size={208}
                  ariaLabel={`Static check-in QR code for ${venueName}`}
                />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-bold text-foreground">{venueName}</p>
                {venueAddress ? (
                  <p className="text-[11px] text-muted-foreground">{venueAddress}</p>
                ) : null}
                <p className="break-all font-mono text-[10px] text-muted-foreground">
                  {checkInUrl}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopy()}
                className="border-border bg-background hover:border-[#a21c78] hover:text-[#a21c78]"
              >
                <Copy className="size-3.5" />
                Copy Link
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handlePrint}
                className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
              >
                <Printer className="size-3.5" />
                Print Poster
              </Button>
            </div>

            {canRegenerate ? (
              <div className="rounded-xl border border-border bg-background p-3 text-xs">
                {confirmRegen ? (
                  <div className="space-y-2">
                    <p className="text-muted-foreground">
                      Regenerating immediately invalidates previously printed posters for{" "}
                      <strong>{venueName}</strong>.
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={regenerating}
                        onClick={() => setConfirmRegen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="xs"
                        disabled={regenerating}
                        onClick={() => void handleRegenerate()}
                      >
                        {regenerating ? (
                          <LoaderCircle className="size-3 animate-spin" />
                        ) : (
                          <RefreshCw className="size-3" />
                        )}
                        Confirm Regenerate
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Need to replace a leaked poster?</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setConfirmRegen(true)}
                      className="border-border bg-card hover:border-destructive hover:text-destructive"
                    >
                      <RefreshCw className="size-3" />
                      Regenerate
                    </Button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
