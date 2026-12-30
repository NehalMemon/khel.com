"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState } from "react"
import {
  Building2,
  ChevronRight,
  FileText,
  Lock,
  MapPin,
  Plus,
  Settings,
  ShieldCheck,
  Shuffle,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Notice } from "@/components/app/notice"
import { BranchSelector } from "@/components/partner/branch-selector"
import PartnerLogsPanel from "@/components/partner/logs-panel"
import { useNewLocationModal } from "@/components/partner/new-location-modal"
import { useVenuePermissions } from "@/components/partner/venue-permissions-provider"
import {
  getPrivateRoomPolicyLabel,
  readVenueSettings,
  saveVenueSettings,
  type PrivateRoomOutOfServicePolicy,
} from "@/lib/partner-settings"
import { cn } from "@/lib/utils"

type SettingsSection = "general" | "locations" | "out-of-service" | "permissions" | "audit-logs"

function SettingsSectionQuerySync({ onSelect }: { onSelect: (section: SettingsSection) => void }) {
  const searchParams = useSearchParams()
  const raw = searchParams.get("section")

  useEffect(() => {
    if (
      raw === "general" ||
      raw === "locations" ||
      raw === "out-of-service" ||
      raw === "permissions" ||
      raw === "audit-logs"
    ) {
      onSelect(raw)
    }
  }, [raw, onSelect])

  return null
}

const SETTINGS_NAV_GROUPS: ReadonlyArray<{
  title: string
  items: ReadonlyArray<{
    id: SettingsSection
    label: string
    icon: typeof Settings
  }>
}> = [
  {
    title: "OPERATIONS",
    items: [
      { id: "general", label: "General", icon: Building2 },
      { id: "locations", label: "Locations", icon: MapPin },
      { id: "out-of-service", label: "Out-of-Service Policy", icon: Shuffle },
    ],
  },
  {
    title: "ACCESS & TEAM",
    items: [
      { id: "permissions", label: "Permissions", icon: ShieldCheck },
      { id: "audit-logs", label: "Audit Logs", icon: FileText },
    ],
  },
]

const POLICY_OPTIONS: ReadonlyArray<{
  id: PrivateRoomOutOfServicePolicy
  label: string
  badge?: string
  description: string
  icon: typeof Shuffle
}> = [
  {
    id: "downgrade_to_hybrid",
    label: "Switch room to Hybrid mode",
    description:
      "If a unit (e.g., PC-03) is marked Out of Service, this room automatically switches from Private Buyout to Hybrid so remaining units can still be booked individually. It will not automatically revert to Private Buyout when the unit is set back to Active.",
    icon: Shuffle,
  },
  {
    id: "keep_unbookable",
    label: "Keep room unbookable (Recommended)",
    badge: "Recommended",
    description:
      "If any unit is marked Out of Service, the Private Buyout room stays locked/unbookable for whole-room bookings instead of silently becoming Hybrid. When all units are Active again, the owner decides whether to restore Private Buyout.",
    icon: Lock,
  },
]

export default function PartnerSettingsPage() {
  const { venues, activeVenue, isCombinedView, isMultiBranch, setSelectedBranchId, can, isOwner } =
    useVenuePermissions()
  const { openNewLocationModal } = useNewLocationModal()
  const canEdit = isOwner || can("edit_venue_profile") || can("manage_zones")

  const [activeSection, setActiveSection] = useState<SettingsSection>("out-of-service")
  const [syncedVenueId, setSyncedVenueId] = useState<string | null>(activeVenue?.id ?? null)
  const [policy, setPolicy] = useState<PrivateRoomOutOfServicePolicy>(
    () => readVenueSettings(activeVenue?.id).privateRoomOutOfServicePolicy,
  )
  const [notice, setNotice] = useState<string | null>(null)

  if (activeVenue && activeVenue.id !== syncedVenueId) {
    setSyncedVenueId(activeVenue.id)
    setPolicy(readVenueSettings(activeVenue.id).privateRoomOutOfServicePolicy)
    setNotice(null)
  }

  if (!activeVenue && !isCombinedView) {
    return (
      <Card className="border-border bg-card text-foreground">
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Select a venue branch to manage its settings.
        </CardContent>
      </Card>
    )
  }

  function handleSelectPolicy(nextPolicy: PrivateRoomOutOfServicePolicy) {
    if (!activeVenue || !canEdit || nextPolicy === policy) return
    const updated = saveVenueSettings(activeVenue.id, {
      privateRoomOutOfServicePolicy: nextPolicy,
    })
    setPolicy(updated.privateRoomOutOfServicePolicy)
    setNotice(
      `Saved policy for ${activeVenue.name}: ${getPrivateRoomPolicyLabel(updated.privateRoomOutOfServicePolicy)}.`,
    )
  }

  const branchLabel = isCombinedView
    ? `All Branches (${venues.length})`
    : activeVenue?.name ?? (isMultiBranch ? "Branch" : "Venue")

  const sectionMeta: Record<SettingsSection, { title: string; description: string }> = {
    general: {
      title: "General",
      description: isCombinedView
        ? `Summary across ${venues.length} accessible branches. Pick a single branch to edit defaults.`
        : `${isMultiBranch ? "Branch" : "Venue"} summary and defaults for ${branchLabel}.`,
    },
    locations: {
      title: "Locations",
      description: isMultiBranch
        ? `${venues.length} active branches under your account.`
        : "1 active venue. Add another location whenever you expand.",
    },
    "out-of-service": {
      title: "Out-of-Service Policy",
      description: isCombinedView
        ? "Compare Out-of-Service policies across all branches. Select a branch to change its policy."
        : `Control how Private Buyout rooms behave when a unit goes offline at ${branchLabel}.`,
    },
    permissions: {
      title: "Permissions",
      description: `Role and staff access configuration for ${branchLabel}.`,
    },
    "audit-logs": {
      title: "Audit Logs",
      description: `Append-only activity history for ${branchLabel}.`,
    },
  }

  const currentMeta = sectionMeta[activeSection]

  return (
    <div className="-m-4 flex min-h-[calc(100vh-4rem)] flex-col sm:-m-6 md:flex-row">
      <Suspense fallback={null}>
        <SettingsSectionQuerySync onSelect={setActiveSection} />
      </Suspense>
      <nav
        aria-label="Settings navigation"
        className="w-full shrink-0 border-b border-border bg-card md:w-[220px] md:border-b-0 md:border-r"
      >
        <div className="border-b border-border px-4 py-3.5">
          <h1 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Settings className="size-4 text-[#a21c78]" />
            <span>Settings</span>
          </h1>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {branchLabel}
          </p>
        </div>

        <div className="space-y-5 p-3">
          {SETTINGS_NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              <p className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                {group.title}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon
                  const isActive = activeSection === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => setActiveSection(item.id)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors",
                        isActive
                          ? "bg-[#a21c78]/10 text-[#a21c78] dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]"
                          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Icon className="size-3.5 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <ChevronRight
                        className={cn(
                          "size-3.5 shrink-0 transition-opacity",
                          isActive ? "opacity-100" : "opacity-40",
                        )}
                      />
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </nav>

      <div className="min-w-0 flex-1 bg-background p-5 sm:p-6 lg:p-8">
        <div
          className={cn(
            "mx-auto space-y-6",
            activeSection === "audit-logs" ? "max-w-none" : "max-w-3xl",
          )}
        >
          <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-foreground">
                {currentMeta.title}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">{currentMeta.description}</p>
            </div>
            <BranchSelector />
          </div>

          {notice ? (
            <Notice
              tone="success"
              title="Saved"
              autoDismissMs={5000}
              onDismiss={() => setNotice(null)}
            >
              {notice}
            </Notice>
          ) : null}

          {activeSection === "general" ? (
            isCombinedView || !activeVenue ? (
              <div className="overflow-hidden rounded-xl border border-border bg-card">
                <div className="border-b border-border px-5 py-3.5">
                  <h3 className="text-sm font-semibold text-foreground">
                    All Branches Policy &amp; Status Overview
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Pick a branch to inspect or edit individual settings.
                  </p>
                </div>
                <div className="divide-y divide-border">
                  {venues.map((branch) => {
                    const branchPolicy = readVenueSettings(branch.id).privateRoomOutOfServicePolicy
                    return (
                      <div
                        key={branch.id}
                        className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-foreground">{branch.name}</p>
                            <Badge
                              className={
                                branch.status === "published"
                                  ? "bg-emerald-500/15 text-[10px] font-medium text-emerald-700 capitalize hover:bg-emerald-500/15 dark:text-emerald-400"
                                  : "bg-amber-500/15 text-[10px] font-medium text-amber-700 capitalize hover:bg-amber-500/15 dark:text-amber-400"
                              }
                            >
                              {branch.status}
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {getPrivateRoomPolicyLabel(branchPolicy)}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="w-fit border-border bg-card hover:border-[#a21c78] hover:text-[#a21c78]"
                          onClick={() => setSelectedBranchId(branch.id)}
                        >
                          Configure
                        </Button>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
            <div className="space-y-4">
              <div className="overflow-hidden rounded-xl border border-border bg-card">
                <div className="border-b border-border px-5 py-3.5">
                  <h3 className="text-sm font-semibold text-foreground">
                    {isMultiBranch ? "Branch Summary" : "Venue Summary"}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Active venue profile and operational defaults.
                  </p>
                </div>
                <dl className="divide-y divide-border text-sm">
                  <div className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <dt className="text-xs font-medium text-muted-foreground">
                      {isMultiBranch ? "Branch Name" : "Venue Name"}
                    </dt>
                    <dd className="font-medium text-foreground">{activeVenue.name}</dd>
                  </div>
                  <div className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <dt className="text-xs font-medium text-muted-foreground">Listing Status</dt>
                    <dd>
                      <Badge
                        className={
                          activeVenue.status === "published"
                            ? "bg-emerald-500/15 text-[11px] font-medium text-emerald-700 capitalize hover:bg-emerald-500/15 dark:text-emerald-400"
                            : "bg-amber-500/15 text-[11px] font-medium text-amber-700 capitalize hover:bg-amber-500/15 dark:text-amber-400"
                        }
                      >
                        {activeVenue.status}
                      </Badge>
                    </dd>
                  </div>
                  <div className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <dt className="text-xs font-medium text-muted-foreground">URL Slug</dt>
                    <dd className="font-mono text-xs text-foreground">{activeVenue.slug}</dd>
                  </div>
                  <div className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <dt className="text-xs font-medium text-muted-foreground">Business Email</dt>
                    <dd className="text-xs text-foreground">
                      {activeVenue.business_email || "Not set"}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <dt className="text-xs font-medium text-muted-foreground">Business Phone</dt>
                    <dd className="text-xs tabular-nums text-foreground">
                      {activeVenue.business_phone || "Not set"}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <dt className="text-xs font-medium text-muted-foreground">
                      Out-of-Service Policy
                    </dt>
                    <dd className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <span>{getPrivateRoomPolicyLabel(policy)}</span>
                      <button
                        type="button"
                        onClick={() => setActiveSection("out-of-service")}
                        className="text-[#a21c78] hover:underline dark:text-[#F0ABDC]"
                      >
                        Change
                      </button>
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline" className="border-border bg-card">
                  <Link href="/partner/dashboard/venues">
                    {isMultiBranch ? "Edit Venue Details" : "Edit Venue"}
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline" className="border-border bg-card">
                  <Link href="/partner/dashboard/venues?tab=hours">Manage Operating Timings</Link>
                </Button>
              </div>
            </div>
            )
          ) : activeSection === "locations" ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-card p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground tabular-nums">
                      Multiple Locations &mdash; Currently managing{" "}
                      {isMultiBranch ? `${venues.length} branches` : "1 venue"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {isMultiBranch
                        ? "Manage each branch's details, timings, layout, and media independently."
                        : "Add another location whenever you expand to unlock the location switcher and grid view automatically."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild size="sm" variant="outline" className="border-border bg-card">
                      <Link href="/partner/dashboard/venues">
                        {isMultiBranch ? "Manage Branches" : "Open Venue"}
                      </Link>
                    </Button>
                    {isOwner ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={openNewLocationModal}
                        className="bg-[#a21c78] text-white hover:bg-[#a21c78]/90"
                      >
                        <Plus className="size-3.5" />
                        New Branch
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          ) : activeSection === "out-of-service" ? (
            isCombinedView || !activeVenue ? (
              <div className="overflow-hidden rounded-xl border border-border bg-card">
                <div className="border-b border-border px-5 py-3.5">
                  <h3 className="text-sm font-semibold text-foreground">
                    Out-of-Service Policies by Branch
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Read-only consolidated summary. Click Configure to update a specific branch.
                  </p>
                </div>
                <div className="divide-y divide-border">
                  {venues.map((branch) => {
                    const branchPolicy = readVenueSettings(branch.id).privateRoomOutOfServicePolicy
                    return (
                      <div
                        key={branch.id}
                        className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">{branch.name}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {getPrivateRoomPolicyLabel(branchPolicy)}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="w-fit border-border bg-card hover:border-[#a21c78] hover:text-[#a21c78]"
                          onClick={() => setSelectedBranchId(branch.id)}
                        >
                          Configure
                        </Button>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
            <div className="space-y-4">
              <div
                role="radiogroup"
                aria-label="Private Room Out-of-Service Policy"
                className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
              >
                {POLICY_OPTIONS.map((option) => {
                  const Icon = option.icon
                  const isSelected = policy === option.id
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      disabled={!canEdit}
                      onClick={() => handleSelectPolicy(option.id)}
                      className={cn(
                        "flex w-full items-start gap-3.5 p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a21c78] disabled:cursor-not-allowed disabled:opacity-60",
                        isSelected
                          ? "bg-[#a21c78]/[0.05] shadow-[inset_3px_0_0_#a21c78] dark:bg-[#a21c78]/[0.12]"
                          : "hover:bg-muted/40",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-2",
                          isSelected ? "border-[#a21c78]" : "border-input",
                        )}
                      >
                        {isSelected ? (
                          <span className="size-2 rounded-full bg-[#a21c78]" />
                        ) : null}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Icon
                            className={cn(
                              "size-4 shrink-0",
                              isSelected
                                ? "text-[#a21c78] dark:text-[#F0ABDC]"
                                : "text-muted-foreground",
                            )}
                          />
                          <span className="text-sm font-semibold text-foreground">
                            {option.label}
                          </span>
                          {option.badge ? (
                            <Badge className="bg-[#a21c78]/10 text-[10px] font-semibold text-[#a21c78] hover:bg-[#a21c78]/10 dark:bg-[#a21c78]/25 dark:text-[#F0ABDC]">
                              {option.badge}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {option.description}
                        </p>
                      </div>
                    </button>
                  )
                })}
              </div>

              <p className="text-xs text-muted-foreground">
                {isMultiBranch
                  ? "Saved per branch locally for immediate testing."
                  : "Saved locally for immediate testing."}{" "}
                Toggling a unit in Venue Layout respects this policy and never auto-reverts a room
                back to Private Buyout.
              </p>
            </div>
            )
          ) : activeSection === "audit-logs" ? (
            <PartnerLogsPanel />
          ) : (
            <div className="rounded-xl border border-border bg-card px-6 py-14 text-center">
              <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#a21c78]/10 text-[#a21c78] dark:bg-[#a21c78]/20 dark:text-[#F0ABDC]">
                <ShieldCheck className="size-6" />
              </div>
              <h3 className="mt-3 text-base font-semibold text-foreground">Permissions</h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
                Role and staff permissions are being finalized and will be configurable here soon.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
