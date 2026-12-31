const DEFAULT_SUPABASE_URL = "http://127.0.0.1:54321"
const DEFAULT_APP_URL = "http://localhost:3000"
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"])
const DUMMY_UUID = "00000000-0000-0000-0000-000000000000"

function assertLocalUrl(rawUrl, name) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`${name} is not a valid URL: ${rawUrl}`)
  }
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `${name} must point to local Supabase/app only (localhost, 127.0.0.1, or ::1). Refusing host: ${parsed.hostname}`,
    )
  }
  return parsed.toString().replace(/\/+$/, "")
}

function requireEnv(name) {
  const value = process.env[name]?.trim()
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`)
  }
  return value
}

async function signInLocal(supabaseUrl, anonKey, email, password, label) {
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  })

  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.access_token) {
    const detail = data?.error_description || data?.msg || data?.error || `HTTP ${res.status}`
    throw new Error(`Failed to sign in ${label} (${email}): ${detail}`)
  }
  return data.access_token
}

async function postNotify(appUrl, body, token) {
  const headers = { "Content-Type": "application/json" }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  const res = await fetch(`${appUrl}/api/admin/applications/notify`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  })

  const json = await res.json().catch(() => null)
  return { status: res.status, json }
}

function runCheck(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"} - ${name}: ${detail}`)
  return ok
}

async function main() {
  const supabaseUrl = assertLocalUrl(
    process.env.SUPABASE_URL?.trim() || DEFAULT_SUPABASE_URL,
    "SUPABASE_URL",
  )
  const appUrl = assertLocalUrl(
    process.env.APP_URL?.trim() || DEFAULT_APP_URL,
    "APP_URL",
  )

  const anonKey = requireEnv("SUPABASE_ANON_KEY")
  const ownerEmail = requireEnv("OWNER_EMAIL")
  const ownerPassword = requireEnv("OWNER_PASSWORD")
  const adminEmail = requireEnv("SUPER_ADMIN_EMAIL")
  const adminPassword = requireEnv("SUPER_ADMIN_PASSWORD")
  const applicationId = requireEnv("TEST_APPLICATION_ID")
  const notifyStatus = process.env.TEST_NOTIFY_STATUS?.trim() || "rejected"

  console.log(`Target app: ${appUrl}`)
  console.log(`Target Supabase (local only): ${supabaseUrl}\n`)

  const ownerToken = await signInLocal(supabaseUrl, anonKey, ownerEmail, ownerPassword, "venue owner")
  const adminToken = await signInLocal(supabaseUrl, anonKey, adminEmail, adminPassword, "super admin")

  const results = []

  const noTokenRes = await postNotify(appUrl, {
    applicationId,
    status: notifyStatus,
  })
  results.push(
    runCheck(
      "No token rejected",
      noTokenRes.status === 401 && noTokenRes.json?.code === "UNAUTHORIZED",
      `expected 401 UNAUTHORIZED, got ${noTokenRes.status} ${JSON.stringify(noTokenRes.json)}`,
    ),
  )

  const ownerRes = await postNotify(
    appUrl,
    {
      applicationId,
      status: notifyStatus,
    },
    ownerToken,
  )
  results.push(
    runCheck(
      "Venue owner rejected",
      ownerRes.status === 403 && ownerRes.json?.code === "FORBIDDEN",
      `expected 403 FORBIDDEN, got ${ownerRes.status} ${JSON.stringify(ownerRes.json)}`,
    ),
  )

  const invalidBodyRes = await postNotify(
    appUrl,
    {
      applicationId: "not-a-uuid",
      status: "invalid_status",
    },
    adminToken,
  )
  results.push(
    runCheck(
      "Super admin invalid body rejected",
      invalidBodyRes.status === 400,
      `expected 400, got ${invalidBodyRes.status} ${JSON.stringify(invalidBodyRes.json)}`,
    ),
  )

  const adminExpectedStatus = applicationId === DUMMY_UUID ? 404 : 200
  const adminRes = await postNotify(
    appUrl,
    {
      applicationId,
      status: notifyStatus,
      ...(notifyStatus === "rejected" ? { reason: "Automated local auth test" } : {}),
    },
    adminToken,
  )
  results.push(
    runCheck(
      `Super admin valid request (${applicationId === DUMMY_UUID ? "dummy UUID -> 404" : "existing app -> 200"})`,
      adminRes.status === adminExpectedStatus,
      `expected ${adminExpectedStatus}, got ${adminRes.status} ${JSON.stringify(adminRes.json)}`,
    ),
  )

  const passed = results.filter(Boolean).length
  console.log(`\nSummary: ${passed}/${results.length} passed`)
  if (passed !== results.length) {
    process.exitCode = 1
  }
}

main().catch((err) => {
  console.error(`FAIL - Setup/runtime error: ${err instanceof Error ? err.message : String(err)}`)
  process.exitCode = 1
})
