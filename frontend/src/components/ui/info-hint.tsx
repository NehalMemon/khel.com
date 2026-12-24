"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { ArrowRight, Info } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

export interface InfoHintProps {
  title?: string
  description: string
  learnMoreHref?: string
  side?: "top" | "right" | "bottom" | "left"
  className?: string
}

export function InfoHint({
  title,
  description,
  learnMoreHref,
  side = "top",
  className,
}: InfoHintProps) {
  const [open, setOpen] = useState(false)
  const overContentRef = useRef(false)
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function clearLeaveTimer() {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
  }

  function closeImmediately() {
    clearLeaveTimer()
    overContentRef.current = false
    setOpen(false)
  }

  function scheduleClose() {
    clearLeaveTimer()
    leaveTimerRef.current = setTimeout(() => {
      if (!overContentRef.current) {
        setOpen(false)
      }
    }, 60)
  }

  useEffect(() => {
    return () => clearLeaveTimer()
  }, [])

  return (
    <Popover open={open} onOpenChange={(next) => (next ? setOpen(true) : closeImmediately())}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={title ? `About ${title}` : "More information"}
          onMouseEnter={() => {
            clearLeaveTimer()
            setOpen(true)
          }}
          onMouseLeave={scheduleClose}
          onBlur={closeImmediately}
          className={cn(
            "inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
            className,
          )}
        >
          <Info className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        sideOffset={6}
        onMouseEnter={() => {
          overContentRef.current = true
          clearLeaveTimer()
        }}
        onMouseLeave={closeImmediately}
        onEscapeKeyDown={closeImmediately}
        onOpenAutoFocus={(event) => event.preventDefault()}
        className="w-72 rounded-xl border-border bg-card p-3.5 text-left text-foreground shadow-lg"
      >
        <div className="space-y-1.5">
          {title ? <p className="text-xs font-semibold text-foreground">{title}</p> : null}
          <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
          {learnMoreHref ? (
            <Link
              href={learnMoreHref}
              onClick={closeImmediately}
              className="inline-flex items-center gap-1 pt-1 text-xs font-medium text-primary hover:underline"
            >
              <span>Learn more</span>
              <ArrowRight className="size-3" />
            </Link>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
