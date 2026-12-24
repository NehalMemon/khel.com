import Link from "next/link"
import { ArrowRight, Dumbbell, MapPin, Star, Users } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { PublicVenueWithCourts } from "@/lib/queries/customer"
import { formatCurrency, readVenueImages } from "@/lib/utils"

function getAmenityCount(amenities: unknown): number {
  if (!amenities || typeof amenities !== "object" || Array.isArray(amenities)) return 0
  return Object.keys(amenities).filter((key) => {
    if (key === "images") return false
    const value = (amenities as Record<string, unknown>)[key]
    return value === true || value === "true" || value === 1
  }).length
}

export function VenueCard({
  venue,
  images,
  distanceKm,
  selectedDate,
}: {
  venue: PublicVenueWithCourts
  images?: string[]
  distanceKm?: number
  selectedDate?: string
}) {
  const sportTypes = Array.from(
    new Set(
      venue.resources
        .map((resource) => resource.category)
        .filter((sport): sport is string => Boolean(sport)),
    ),
  )
  const lowestRate = venue.resources.length
    ? Math.min(...venue.resources.map((resource) => resource.hourly_rate))
    : null
  const cover = (images ?? readVenueImages(venue.amenities)).find(
    (image) => typeof image === "string" && image.length > 0,
  )
  const href = selectedDate
    ? `/venues/${venue.slug}?date=${encodeURIComponent(selectedDate)}`
    : `/venues/${venue.slug}`

  return (
    <article className="group relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-border/80 bg-card shadow-xs transition-[border-color,box-shadow] duration-200 hover:border-primary/35 hover:shadow-md">
      <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-border/80 bg-surface-2">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover}
            alt={venue.name}
            loading="lazy"
            className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center">
            <Dumbbell className="size-8 text-primary/20" aria-hidden />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
          <Badge
            variant="outline"
            className="border-emerald-300/25 bg-black/60 px-2.5 text-[10px] font-medium text-emerald-100 backdrop-blur-sm"
          >
            {venue.status === "published" ? "Open now" : venue.status}
          </Badge>
          {distanceKm !== undefined ? (
            <Badge
              variant="outline"
              className="border-white/15 bg-black/60 px-2.5 text-[10px] font-medium tabular-nums text-zinc-100 backdrop-blur-sm"
            >
              {distanceKm < 1
                ? `${Math.round(distanceKm * 1000)} m`
                : `${distanceKm.toFixed(1)} km`}
            </Badge>
          ) : null}
        </div>

        <h2 className="absolute inset-x-0 bottom-0 line-clamp-1 px-3 pb-2.5 text-base font-semibold tracking-tight text-white">
          {venue.name}
        </h2>
      </div>

      <div className="flex flex-1 flex-col gap-2.5 p-3.5 sm:p-4">
        <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
          <MapPin className="size-3.5 shrink-0 text-primary/80" />
          <span className="min-w-0 truncate">{venue.address}</span>
        </p>

        <div className="flex flex-wrap items-center gap-1.5">
          {sportTypes.slice(0, 3).map((sport) => (
            <Badge
              key={sport}
              variant="outline"
              className="border-primary/15 bg-primary/[0.06] font-medium text-primary"
            >
              {sport}
            </Badge>
          ))}
          {sportTypes.length > 3 ? (
            <span className="text-[11px] tabular-nums text-muted-foreground">
              +{sportTypes.length - 3}
            </span>
          ) : null}
          {sportTypes.length === 0 ? (
            <span className="text-[11px] text-muted-foreground">Resources listed at venue</span>
          ) : null}
        </div>

        <div className="mt-auto flex items-end justify-between gap-3 border-t border-border/80 pt-3">
          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-foreground">
              <Star className="size-3.5 fill-warning text-warning" />
              {Number(venue.avg_rating).toFixed(1)}
            </span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Users className="size-3.5" />
              {getAmenityCount(venue.amenities)}
            </span>
          </div>
          {lowestRate !== null ? (
            <p className="text-right text-[11px] text-muted-foreground">
              <span className="tabular-nums">from </span>
              <span className="text-sm font-semibold tabular-nums text-foreground">
                {formatCurrency(lowestRate)}
              </span>
              <span className="tabular-nums">/hr</span>
            </p>
          ) : null}
        </div>

        <Link
          href={href}
          className="inline-flex h-9 w-full items-center justify-between rounded-lg border border-border bg-surface-2/60 px-3 text-[13px] font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-primary/[0.06] hover:text-primary focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25 focus-visible:outline-none"
        >
          View slots
          <ArrowRight className="size-4 text-muted-foreground transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-primary" />
        </Link>
      </div>
    </article>
  )
}
