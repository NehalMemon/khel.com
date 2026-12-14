import type { TypedSupabaseClient } from "./supabase-env.ts";

export class FixtureTracker {
  private readonly admin: TypedSupabaseClient;
  readonly bookingIds: string[] = [];
  readonly holdIds: string[] = [];
  readonly resourceIds: string[] = [];
  readonly venueIds: string[] = [];
  readonly applicationIds: string[] = [];
  readonly userIds: string[] = [];

  constructor(admin: TypedSupabaseClient) {
    this.admin = admin;
  }

  async createVenue(options: {
    ownerId: string;
    name: string;
    status?: "draft" | "published";
  }): Promise<string> {
    const slug = `${options.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;
    const { data, error } = await this.admin
      .from("venues")
      .insert({
        owner_id: options.ownerId,
        name: options.name,
        slug,
        address: "Test Address, Karachi",
        coordinates: "POINT(67.0673 24.8825)",
        status: options.status ?? "published",
      })
      .select("id")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create fixture venue: ${error?.message ?? "unknown"}`);
    }

    this.venueIds.push(data.id);
    return data.id;
  }

  async createResource(options: {
    venueId: string;
    name: string;
    category?: string;
    hourlyRate?: number;
    parentId?: string | null;
    isZone?: boolean;
  }): Promise<string> {
    const { data, error } = await this.admin
      .from("resources")
      .insert({
        venue_id: options.venueId,
        name: options.name,
        category: options.category ?? "Futsal",
        hourly_rate: options.hourlyRate ?? 3000,
        parent_id: options.parentId ?? null,
        is_zone: options.isZone ?? false,
      })
      .select("id")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create fixture resource: ${error?.message ?? "unknown"}`);
    }

    this.resourceIds.push(data.id);
    return data.id;
  }

  async cleanup(): Promise<void> {
    if (this.bookingIds.length > 0) {
      await this.admin.from("bookings").delete().in("id", this.bookingIds);
    }

    if (this.holdIds.length > 0) {
      await this.admin.from("hold_logs").delete().in("id", this.holdIds);
    }

    if (this.resourceIds.length > 0) {
      await this.admin.from("hold_logs").delete().in("resource_id", this.resourceIds);
      await this.admin.from("bookings").delete().in("resource_id", this.resourceIds);
      await this.admin.from("resources").delete().in("id", this.resourceIds);
    }

    if (this.venueIds.length > 0) {
      await this.admin.from("venue_team").delete().in("venue_id", this.venueIds);
      await this.admin.from("bookings").delete().in("venue_id", this.venueIds);
      await this.admin.from("venues").delete().in("id", this.venueIds);
    }

    if (this.applicationIds.length > 0) {
      await this.admin.from("venue_applications").delete().in("id", this.applicationIds);
    }

    for (const userId of this.userIds) {
      await this.admin.auth.admin.deleteUser(userId);
    }
  }
}
