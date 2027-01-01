"use client"

import { useEffect, useRef, useState } from "react"
import jsQR from "jsqr"
import { Camera, CameraOff, LoaderCircle } from "lucide-react"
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
import { normalizeError, type AppError } from "@/lib/errors"

interface QrScannerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onScan: (rawValue: string) => void
}

function getCameraErrorMessage(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : ""
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera access is blocked. Allow camera permission in your browser settings, or close this dialog and type the 6-character code instead."
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found on this device. Type the 6-character code instead."
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Your camera is currently in use by another app or tab. Close it and try again, or type the code instead."
  }
  if (name === "OverconstrainedError") {
    return "Could not start the rear camera on this device. Type the 6-character code instead."
  }
  return "Could not access the camera. Type the 6-character check-in code instead."
}

export function QrScannerDialog({ open, onOpenChange, onScan }: QrScannerDialogProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)
  const handledScanRef = useRef(false)
  const onScanRef = useRef(onScan)

  const [status, setStatus] = useState<"starting" | "scanning" | "error">("starting")
  const [error, setError] = useState<AppError | null>(null)

  useEffect(() => {
    onScanRef.current = onScan
  }, [onScan])

  useEffect(() => {
    if (!open) return

    let cancelled = false
    handledScanRef.current = false

    function stopCamera() {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop()
        }
        streamRef.current = null
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null
      }
    }

    async function startCamera() {
      setStatus("starting")
      setError(null)

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setStatus("error")
        setError(
          normalizeError(
            "Camera scanning is not available in this browser or context (requires HTTPS or localhost). Type the 6-character code instead.",
            {
              source: "ui",
              operation: "qr_scanner_camera_unavailable",
              httpStatus: 400,
              log: false,
            },
          ),
        )
        return
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        })

        if (cancelled) {
          for (const track of stream.getTracks()) {
            track.stop()
          }
          return
        }

        streamRef.current = stream
        const video = videoRef.current
        if (!video) return

        video.srcObject = stream
        await video.play()
        if (cancelled) return

        setStatus("scanning")

        let lastScanAt = 0
        const scanFrame = (timestamp: number) => {
          if (cancelled || handledScanRef.current) return
          const activeVideo = videoRef.current
          const canvas = canvasRef.current

          if (
            activeVideo &&
            canvas &&
            activeVideo.readyState >= activeVideo.HAVE_CURRENT_DATA &&
            activeVideo.videoWidth > 0 &&
            activeVideo.videoHeight > 0 &&
            timestamp - lastScanAt >= 120
          ) {
            lastScanAt = timestamp
            canvas.width = activeVideo.videoWidth
            canvas.height = activeVideo.videoHeight
            const ctx = canvas.getContext("2d", { willReadFrequently: true })
            if (ctx) {
              ctx.drawImage(activeVideo, 0, 0, canvas.width, canvas.height)
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
              const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: "dontInvert",
              })
              const value = decoded?.data?.trim()
              if (value) {
                handledScanRef.current = true
                stopCamera()
                onScanRef.current(value)
                return
              }
            }
          }

          rafRef.current = window.requestAnimationFrame(scanFrame)
        }

        rafRef.current = window.requestAnimationFrame(scanFrame)
      } catch (err) {
        if (cancelled) return
        stopCamera()
        setStatus("error")
        setError(
          normalizeError(getCameraErrorMessage(err), {
            source: "ui",
            operation: "qr_scanner_camera_error",
            httpStatus: 403,
            log: false,
          }),
        )
      }
    }

    void startCamera()

    return () => {
      cancelled = true
      stopCamera()
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="size-4 text-[#a21c78]" />
            Scan Ticket QR
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Point the camera at the player&apos;s ticket QR code to verify and confirm check-in.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {status === "error" && error ? (
            <div className="space-y-3">
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-background px-4 py-8 text-center text-muted-foreground">
                <CameraOff className="size-8" />
                <p className="text-xs font-medium text-foreground">Camera unavailable</p>
              </div>
              <ErrorAlert error={error} operation={error.operation} />
            </div>
          ) : (
            <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-[#a21c78]/35 bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
              {status === "starting" ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-white">
                  <LoaderCircle className="size-6 animate-spin text-[#F0ABDC]" />
                  <p className="text-xs font-medium">Starting camera…</p>
                </div>
              ) : (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="size-52 rounded-2xl border-2 border-[#F0ABDC] shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
