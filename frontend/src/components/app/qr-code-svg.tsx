"use client"

import { useEffect, useState } from "react"
import { LoaderCircle } from "lucide-react"
import { cn } from "@/lib/utils"

export interface QrCodeSvgProps {
  value: string
  size?: number
  className?: string
  darkColor?: string
  lightColor?: string
  ariaLabel?: string
}

export function QrCodeSvg({
  value,
  size = 192,
  className,
  darkColor = "#111118",
  lightColor = "#FFFFFF",
  ariaLabel = "QR Code",
}: QrCodeSvgProps) {
  const [svgMarkup, setSvgMarkup] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    if (!value) return

    void import("qrcode")
      .then((QRCode) =>
        QRCode.toString(value, {
          type: "svg",
          width: size,
          margin: 2,
          errorCorrectionLevel: "M",
          color: {
            dark: darkColor,
            light: lightColor,
          },
        }),
      )
      .then((svg) => {
        if (!active) return
        setFailed(false)
        setSvgMarkup(svg)
      })
      .catch(() => {
        if (!active) return
        setFailed(true)
      })

    return () => {
      active = false
    }
  }, [value, size, darkColor, lightColor])

  if (failed) {
    return (
      <div
        style={{ width: size, height: size }}
        className={cn(
          "flex items-center justify-center rounded-xl border border-border bg-muted p-3 text-center text-[11px] text-muted-foreground",
          className,
        )}
      >
        QR unavailable
      </div>
    )
  }

  if (!svgMarkup) {
    return (
      <div
        style={{ width: size, height: size }}
        className={cn(
          "flex items-center justify-center rounded-xl border border-border bg-white",
          className,
        )}
      >
        <LoaderCircle className="size-5 animate-spin text-[#a21c78]" />
      </div>
    )
  }

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      style={{ maxWidth: size + 24 }}
      className={cn(
        "inline-flex w-full items-center justify-center rounded-xl border border-border bg-white p-3 [&_svg]:block [&_svg]:h-auto [&_svg]:w-full [&_svg]:max-w-full",
        className,
      )}
      // Generated deterministically from `qrcode` SVG output.
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  )
}
