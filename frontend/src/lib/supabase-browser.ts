import { createBrowserClient } from "@supabase/ssr"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/types/database.types"

const globalForSupabase = globalThis as typeof globalThis & {
  __khelSupabaseBrowserClient?: SupabaseClient<Database>
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  )
}

export function getSupabaseBrowserClient(): SupabaseClient<Database> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase is not configured for this environment.")
  }
  if (!globalForSupabase.__khelSupabaseBrowserClient) {
    globalForSupabase.__khelSupabaseBrowserClient = createBrowserClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL as string,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
    )
  }
  return globalForSupabase.__khelSupabaseBrowserClient
}
