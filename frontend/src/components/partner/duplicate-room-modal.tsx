"use client"

import { useMemo, useState } from "react"
import { Check, Copy, LoaderCircle, Minus, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { ResourceRow } from "@/lib/database.types"
import { generateDuplicateRoomNames } from "@/lib/partner-room-duplication"
import { cn } from "@/lib/utils"

const MIN_COPIES = 1
const MAX_COPIES = 20

export interface DuplicateRoomModalProps {
  open: boolean
  sourceRoom: ResourceRow | null
  existingRoomNames: string[]
  sourceUnitCount: number
  attachedRuleCount: number
  attachedExtraCount: number
  isBusy: boolean
  onClose: () => void
  onConfirm: (options: { count: number; attachRulesAndExtras: boolean; names: string[] }) => void
}

export function DuplicateRoomModal({
  open,
  sourceRoom,
  existingRoomNames,
  sourceUnitCount,
  attachedRuleCount,
  attachedExtraCount,
  isBusy,
  onClose,
  onConfirm,
}: DuplicateRoomModalProps) {
  const [count, setCount] = useState(1)
  const [attachRulesAndExtras, setAttachRulesAndExtras] = useState(false)

  const previewNames = useMemo(() => {
    if (!sourceRoom) return []
    return generateDuplicateRoomNames(sourceRoom.name, count, existingRoomNames)
  }, [sourceRoom, count, existingRoomNames])

  const previewDisplay = useMemo(() => {
    if (previewNames.length <= 6) return previewNames.join(", ")
    const shown = previewNames.slice(0, 6).join(", ")
    return `${shown}, +${previewNames.length - 6} more`
  }, [previewNames])

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && !isBusy) {
      setCount(1)
      setAttachRulesAndExtras(false)
      onClose()
    }
  }

  function updateCount(nextRaw: number) {
    if (!Number.isFinite(nextRaw)) return
    setCount(Math.min(MAX_COPIES, Math.max(MIN_COPIES, Math.floor(nextRaw))))
  }

  function handleSubmit() {
    if (!sourceRoom || isBusy) return
    onConfirm({
      count,
      attachRulesAndExtras,
      names: previewNames,
    })
  }

  const totalAttached = attachedRuleCount + attachedExtraCount

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="border-border bg-card text-foreground sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <span className="flex size-8 items-center justify-center rounded-lg bg-[#a21c78]/10 text-[#a21c78] dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]">
              <Copy className="size-4" />
            </span>
            Duplicate {sourceRoom ? `"${sourceRoom.name}"` : "Room"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Copies room settings and {sourceUnitCount}{" "}
            {sourceUnitCount === 1 ? "unit" : "units"} with fresh IDs, all set to{" "}
            <strong>Available</strong>. Active walk-ins and timers are never copied.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="duplicate-room-count" className="text-xs font-medium text-foreground">
              How many copies?
            </Label>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Decrease copy count"
                disabled={isBusy || count <= MIN_COPIES}
                onClick={() => updateCount(count - 1)}
                className="border-border bg-background hover:border-[#a21c78] hover:text-[#a21c78]"
              >
                <Minus className="size-3.5" />
              </Button>
              <Input
                id="duplicate-room-count"
                type="number"
                min={MIN_COPIES}
                max={MAX_COPIES}
                value={count}
                disabled={isBusy}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10)
                  if (Number.isNaN(parsed)) {
                    setCount(MIN_COPIES)
                  } else {
                    updateCount(parsed)
                  }
                }}
                className="h-8 w-20 text-center text-sm font-semibold tabular-nums focus-visible:ring-[#a21c78]/40"
              />
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Increase copy count"
                disabled={isBusy || count >= MAX_COPIES}
                onClick={() => updateCount(count + 1)}
                className="border-border bg-background hover:border-[#a21c78] hover:text-[#a21c78]"
              >
                <Plus className="size-3.5" />
              </Button>
              <span className="text-[11px] text-muted-foreground">Max {MAX_COPIES} copies</span>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs">
            <p className="font-medium text-muted-foreground">Will create:</p>
            <p className="mt-0.5 font-semibold text-foreground">{previewDisplay}</p>
          </div>

          <label
            htmlFor="duplicate-attach-mounts"
            className="flex cursor-pointer select-none items-start gap-2.5 rounded-xl border border-border bg-background p-3 transition-colors hover:border-[#a21c78]/40"
          >
            <input
              id="duplicate-attach-mounts"
              type="checkbox"
              checked={attachRulesAndExtras}
              disabled={isBusy}
              onChange={(e) => setAttachRulesAndExtras(e.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-md border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[#a21c78]/30 peer-focus-visible:ring-offset-1",
                attachRulesAndExtras
                  ? "border-[#a21c78] bg-[#a21c78] text-white"
                  : "border-black/20 bg-card hover:border-[#a21c78]/50 dark:border-white/25",
              )}
            >
              {attachRulesAndExtras ? <Check className="size-3" strokeWidth={3} /> : null}
            </span>
            <span className="space-y-0.5 text-xs">
              <span className="block font-medium text-foreground">
                Attach same discounts, peak rates, bundles &amp; add-ons
              </span>
              <span className="block text-[11px] text-muted-foreground">
                {totalAttached > 0
                  ? `${attachedRuleCount} pricing ${attachedRuleCount === 1 ? "rule" : "rules"} and ${attachedExtraCount} add-on ${attachedExtraCount === 1 ? "extra" : "extras"} currently linked.`
                  : "No pricing rules or add-ons currently attached to this room."}
              </span>
            </span>
          </label>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={isBusy}
            onClick={() => handleOpenChange(false)}
            className="border-border bg-background"
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={isBusy || !sourceRoom}
            onClick={handleSubmit}
            className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
          >
            {isBusy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Copy className="size-3.5" />}
            {count === 1 ? "Duplicate" : `Create ${count} Copies`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
