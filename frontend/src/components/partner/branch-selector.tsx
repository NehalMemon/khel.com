"use client"

import { useMemo, useState } from "react"
import { Building2, Check, ChevronDown, Layers, Plus, Search } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useNewLocationModal } from "@/components/partner/new-location-modal"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import { ALL_BRANCHES_ID } from "@/lib/partner-branches"
import { cn } from "@/lib/utils"

export interface BranchSelectorProps {
  allowCombined?: boolean
  align?: "start" | "center" | "end"
  className?: string
  onBeforeChange?: (nextId: string) => void
}

export function BranchSelector({
  allowCombined = true,
  align = "start",
  className,
  onBeforeChange,
}: BranchSelectorProps) {
  const { venues, branchesById, selectedBranchId, setSelectedBranchId, canUseCombined, isOwner } =
    useVenuePermissions()
  const { openNewLocationModal } = useNewLocationModal()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")

  const showCombined = allowCombined && canUseCombined && venues.length > 1
  const currentValue =
    selectedBranchId === ALL_BRANCHES_ID && showCombined
      ? ALL_BRANCHES_ID
      : venues.some((v) => v.id === selectedBranchId)
        ? selectedBranchId
        : (venues[0]?.id ?? "")

  const selectedSummary = currentValue && currentValue !== ALL_BRANCHES_ID ? branchesById[currentValue] : null

  const filteredVenues = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return venues
    return venues.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.address.toLowerCase().includes(q) ||
        b.status.toLowerCase().includes(q) ||
        (branchesById[b.id]?.areaLabel?.toLowerCase().includes(q) ?? false),
    )
  }, [venues, branchesById, query])

  if (venues.length <= 1) return null

  function handleSelect(nextId: string) {
    onBeforeChange?.(nextId)
    setSelectedBranchId(nextId)
    setOpen(false)
    setQuery("")
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) setQuery("")
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Select branch"
          aria-expanded={open}
          className={cn(
            "inline-flex h-9 w-full min-w-[210px] max-w-[300px] items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 text-left text-xs font-medium text-foreground shadow-xs transition-colors hover:border-[#a21c78]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78]/30",
            open && "border-[#a21c78] ring-2 ring-[#a21c78]/20",
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            {currentValue === ALL_BRANCHES_ID ? (
              <>
                <Layers className="size-3.5 shrink-0 text-[#a21c78]" />
                <span className="truncate font-semibold text-[#a21c78] dark:text-[#F0ABDC]">
                  Consolidated View
                </span>
                <span className="shrink-0 rounded-full bg-[#a21c78]/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#a21c78] dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]">
                  {venues.length}
                </span>
              </>
            ) : (
              <>
                <Building2 className="size-3.5 shrink-0 text-[#a21c78]" />
                <span
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    selectedSummary?.status === "published" ? "bg-emerald-500" : "bg-amber-500",
                  )}
                />
                <span className="truncate">
                  {selectedSummary?.name ?? "Select branch"}
                  {selectedSummary?.areaLabel ? (
                    <span className="ml-1 text-muted-foreground">· {selectedSummary.areaLabel}</span>
                  ) : null}
                </span>
              </>
            )}
          </span>
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
              open && "rotate-180 text-[#a21c78]",
            )}
          />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align={align}
        sideOffset={6}
        className="z-50 w-72 border-border bg-card p-1.5 text-foreground shadow-lg"
      >
        {venues.length > 4 ? (
          <div className="relative mb-1.5 px-0.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter branches..."
              className="h-8 border-border bg-background pl-8 text-xs"
            />
          </div>
        ) : null}

        <div role="listbox" aria-label="Branches" className="max-h-72 space-y-0.5 overflow-y-auto">
          {showCombined && !query.trim() ? (
            <>
              <button
                type="button"
                role="option"
                aria-selected={currentValue === ALL_BRANCHES_ID}
                onClick={() => handleSelect(ALL_BRANCHES_ID)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors",
                  currentValue === ALL_BRANCHES_ID
                    ? "bg-[#a21c78]/10 text-[#a21c78] dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]"
                    : "text-foreground hover:bg-muted/70",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-[#a21c78]/12 text-[#a21c78] dark:text-[#F0ABDC]">
                    <Layers className="size-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">Consolidated View</span>
                    <span className="block truncate text-[10px] text-muted-foreground">
                      All {venues.length} accessible branches
                    </span>
                  </span>
                </span>
                {currentValue === ALL_BRANCHES_ID ? (
                  <Check className="size-3.5 shrink-0 text-[#a21c78]" />
                ) : null}
              </button>
              <div className="my-1 border-t border-border/70" />
            </>
          ) : null}

          {filteredVenues.length === 0 ? (
            <p className="px-2.5 py-4 text-center text-xs text-muted-foreground">
              No matching branches.
            </p>
          ) : (
            filteredVenues.map((branch) => {
              const summary = branchesById[branch.id]
              const isSelected = currentValue === branch.id
              return (
                <button
                  key={branch.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleSelect(branch.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors",
                    isSelected
                      ? "bg-[#a21c78]/10 text-[#a21c78] dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]"
                      : "text-foreground hover:bg-muted/70",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        branch.status === "published" ? "bg-emerald-500" : "bg-amber-500",
                      )}
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-foreground">
                        {branch.name}
                        {summary?.areaLabel ? (
                          <span className="ml-1 text-[11px] font-normal text-[#a21c78] dark:text-[#F0ABDC]">
                            · {summary.areaLabel}
                          </span>
                        ) : null}
                      </span>
                      <span className="block truncate text-[10px] capitalize text-muted-foreground">
                        {branch.status} · {summary?.roomCount ?? 0} rooms · {summary?.unitCount ?? 0} units
                      </span>
                    </span>
                  </span>
                  {isSelected ? (
                    <Check className="size-3.5 shrink-0 text-[#a21c78]" />
                  ) : null}
                </button>
              )
            })
          )}
        </div>

        {isOwner ? (
          <div className="mt-1.5 border-t border-border/70 pt-1.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                setQuery("")
                openNewLocationModal()
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-semibold text-[#a21c78] transition-colors hover:bg-[#a21c78]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a21c78] dark:text-[#F0ABDC]"
            >
              <Plus className="size-3.5 shrink-0" />
              <span>Add Branch</span>
            </button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
