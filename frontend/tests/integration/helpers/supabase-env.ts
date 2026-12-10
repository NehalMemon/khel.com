import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database, UserRole } from "../../../src/lib/database.types.ts";

export type TypedSupabaseClient = SupabaseClient<Database>;

export interface LocalSupabaseEnv {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  safepaySecretKey: string;
}

const DEFAULT_LOCAL_URL = "http://127.0.0.1:54321";
const DEFAULT_LOCAL_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
const DEFAULT_LOCAL_SERVICE_ROLE_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU";

function parseDotEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) {
    return {};
  }

  const parsed: Record<string, string> = {};
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim().replace(/^["']|["']$/g, "");
    if (key) {
      parsed[key] = value;
    }
  }
  return parsed;
}

let cachedEnv: LocalSupabaseEnv | null = null;

export function getLocalSupabaseEnv(): LocalSupabaseEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(currentDir, "../../../..");
  const supabaseEnv = parseDotEnvFile(path.join(repoRoot, "supabase/.env.local"));
  const functionsEnv = parseDotEnvFile(path.join(repoRoot, "supabase/functions/.env"));

  const url = process.env.SUPABASE_URL ?? DEFAULT_LOCAL_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY ?? DEFAULT_LOCAL_ANON_KEY;
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? DEFAULT_LOCAL_SERVICE_ROLE_KEY;
  const safepaySecretKey =
    process.env.SAFEPAY_WEBHOOK_SECRET ??
    process.env.SAFEPAY_SECRET_KEY ??
    functionsEnv.SAFEPAY_WEBHOOK_SECRET ??
    functionsEnv.SAFEPAY_SECRET_KEY ??
    supabaseEnv.SAFEPAY_SECRET_KEY ??
    "";

  if (!safepaySecretKey) {
    throw new Error(
      "Missing SAFEPAY_WEBHOOK_SECRET / SAFEPAY_SECRET_KEY in environment or supabase/.env.local",
    );
  }

  cachedEnv = { url, anonKey, serviceRoleKey, safepaySecretKey };
  return cachedEnv;
}

export function createAnonClient(): TypedSupabaseClient {
  const env = getLocalSupabaseEnv();
  return createClient<Database>(env.url, env.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function createAdminClient(): TypedSupabaseClient {
  const env = getLocalSupabaseEnv();
  return createClient<Database>(env.url, env.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export interface ProvisionedUser {
  id: string;
  email: string;
  password: string;
  role: UserRole;
  client: TypedSupabaseClient;
  accessToken: string;
}

export async function provisionTestUser(
  admin: TypedSupabaseClient,
  options: {
    prefix: string;
    role: UserRole;
    name?: string;
  },
): Promise<ProvisionedUser> {
  const env = getLocalSupabaseEnv();
  const suffix = crypto.randomUUID().slice(0, 8);
  const email = `${options.prefix}.${suffix}@khel-test.local`;
  const password = `TestPass!${suffix}`;
  const phone = `+923${Math.floor(100000000 + Math.random() * 899999999)}`;

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      name: options.name ?? `Test ${options.prefix}`,
      role: options.role,
      phone,
    },
  });

  if (createError || !created.user) {
    throw new Error(`Failed to create test user (${email}): ${createError?.message ?? "unknown"}`);
  }

  const userId = created.user.id;

  const { error: profileError } = await admin
    .from("profiles")
    .update({ role: options.role })
    .eq("id", userId);

  if (profileError) {
    throw new Error(`Failed to set profile role for ${email}: ${profileError.message}`);
  }

  const authClient = createClient<Database>(env.url, env.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: signInData, error: signInError } = await authClient.auth.signInWithPassword({
    email,
    password,
  });

  if (signInError || !signInData.session) {
    throw new Error(`Failed to sign in test user (${email}): ${signInError?.message ?? "no session"}`);
  }

  const authedClient = createClient<Database>(env.url, env.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      headers: {
        Authorization: `Bearer ${signInData.session.access_token}`,
      },
    },
  });

  return {
    id: userId,
    email,
    password,
    role: options.role,
    client: authedClient,
    accessToken: signInData.session.access_token,
  };
}
