import {
  AppError,
  type AppErrorContext,
  type ErrorCode,
  type ErrorSource,
} from "./types"

export const SERVICE_UNAVAILABLE_MESSAGE =
  "Server or database is unreachable right now. Check your connection or try again."
const AUTH_EXPIRED_MESSAGE =
  "Your session has expired. Please sign in again."
const FORBIDDEN_MESSAGE =
  "You do not have permission to perform this action."
const SCHEMA_MISMATCH_MESSAGE =
  "The app and database schema are out of sync. Please refresh or contact support."
const CONFLICT_MESSAGE =
  "This record already exists or conflicts with existing data."
const NOT_FOUND_MESSAGE =
  "The requested record could not be found."
const VALIDATION_MESSAGE =
  "Please check your input and try again."
const DEFAULT_FALLBACK_MESSAGE =
  "Something went wrong. Please try again."

const GENERIC_NON_2XX = "edge function returned a non-2xx status code"
const MAX_MESSAGE_LENGTH = 280

const UNSAFE_PATTERNS = [
  /\bat\s+[\w.<>]+\s*\(/i,
  /\bsqlstate\b/i,
  /\b(select|insert\s+into|update\s+\w+\s+set|delete\s+from|create\s+table|alter\s+table)\b/i,
  /\b(service_role|supabase_service_role_key|api_secret|bearer\s+[a-z0-9._-]+|eyJ[a-zA-Z0-9_-]{10,})\b/i,
  /node_modules[\\/]/i,
  /\brelation\s+"[^"]+"\s+does\s+not\s+exist\b/i,
  /\bcolumn\s+"?[\w.]+"?\s+does\s+not\s+exist\b/i,
  /\bschema\s+cache\b/i,
]

function sanitizeUserMessage(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const lower = trimmed.toLowerCase()
  if (lower.includes(GENERIC_NON_2XX)) return undefined
  if (UNSAFE_PATTERNS.some((pattern) => pattern.test(trimmed))) return undefined
  return trimmed.length > MAX_MESSAGE_LENGTH
    ? `${trimmed.slice(0, MAX_MESSAGE_LENGTH - 1)}…`
    : trimmed
}

function getString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key]
  if (typeof val === "string" && val.trim()) return val.trim()
  if (typeof val === "number" && Number.isFinite(val)) return String(val)
  return undefined
}

function getHeader(
  source: Record<string, unknown> | null,
  names: string[],
): string | undefined {
  if (!source) return undefined
  const headers = source.headers
  if (!headers || typeof headers !== "object") return undefined
  const getter = (headers as { get?: (name: string) => string | null }).get
  if (typeof getter !== "function") return undefined
  for (const name of names) {
    const val = getter.call(headers, name)
    if (typeof val === "string" && val.trim()) return val.trim()
  }
  return undefined
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export interface ExtractedPayload {
  message?: string
  rawMessage?: string
  providerCode?: string
  requestId?: string
}

export function extractErrorPayload(value: unknown): ExtractedPayload {
  const record = asRecord(value)
  if (!record) {
    if (typeof value === "string") {
      return {
        message: sanitizeUserMessage(value),
        rawMessage: value.trim() || undefined,
      }
    }
    return {}
  }

  const nestedError = asRecord(record.error)
  const rawMessage =
    getString(record, "message") ??
    (typeof record.error === "string" ? getString(record, "error") : undefined) ??
    (nestedError ? getString(nestedError, "message") : undefined) ??
    getString(record, "details") ??
    getString(record, "error_description") ??
    getString(record, "hint")

  const safeMessage =
    sanitizeUserMessage(record.message) ??
    sanitizeUserMessage(record.error) ??
    (nestedError ? sanitizeUserMessage(nestedError.message) : undefined) ??
    sanitizeUserMessage(record.details) ??
    sanitizeUserMessage(record.error_description)

  const providerCode =
    getString(record, "code") ??
    (nestedError ? getString(nestedError, "code") : undefined) ??
    getString(record, "error_code")

  const requestId =
    getString(record, "requestId") ??
    getString(record, "request_id") ??
    getString(record, "referenceId") ??
    getString(record, "reference_id")

  return { message: safeMessage, rawMessage, providerCode, requestId }
}

const POSITIVE_ENVELOPE_KEYS = [
  "data",
  "id",
  "booking_id",
  "secure_url",
  "signature",
  "items",
  "venues",
  "url",
  "result",
  "records",
]

/**
 * Detects 2xx JSON envelopes that still signal failure (e.g. `{ ok: false }`,
 * `{ success: false }`, or error-only objects).
 */
export function isSoftErrorPayload(data: unknown): boolean {
  const record = asRecord(data)
  if (!record) return false
  if (record.ok === false || record.success === false) return true
  if (record.ok === true || record.success === true) return false
  const hasError =
    (typeof record.error === "string" && record.error.trim().length > 0) ||
    asRecord(record.error) !== null
  if (!hasError) return false
  const hasPositiveValue = POSITIVE_ENVELOPE_KEYS.some(
    (key) => record[key] !== undefined && record[key] !== null,
  )
  return !hasPositiveValue
}

function isNetworkOrOfflineError(
  errName: string | undefined,
  combinedMessage: string,
  httpStatus: number | undefined,
): boolean {
  if (httpStatus === 502 || httpStatus === 503 || httpStatus === 504) return true
  if (
    errName === "AbortError" ||
    errName === "FunctionsFetchError" ||
    errName === "FunctionsRelayError"
  ) {
    return true
  }
  const lower = combinedMessage.toLowerCase()
  return (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network request failed") ||
    lower.includes("load failed") ||
    lower.includes("err_network") ||
    lower.includes("econnrefused") ||
    lower.includes("enotfound") ||
    lower.includes("fetch failed") ||
    lower.includes("offline")
  )
}

function classifyError(params: {
  source: ErrorSource
  errName?: string
  httpStatus?: number
  providerCode?: string
  rawMessage?: string
}): { code: ErrorCode; retryable: boolean; defaultMessage?: string } {
  const { source, errName, httpStatus, providerCode, rawMessage } = params
  const lowerMsg = (rawMessage ?? "").toLowerCase()
  const codeUpper = (providerCode ?? "").toUpperCase()

  if (!providerCode && isNetworkOrOfflineError(errName, rawMessage ?? "", httpStatus)) {
    return {
      code: "SERVICE_UNAVAILABLE",
      retryable: true,
      defaultMessage: SERVICE_UNAVAILABLE_MESSAGE,
    }
  }

  if (
    httpStatus === 401 ||
    codeUpper === "PGRST301" ||
    codeUpper === "INVALID_JWT" ||
    codeUpper === "SESSION_NOT_FOUND" ||
    codeUpper === "INVALID_GRANT" ||
    errName === "AuthSessionMissingError" ||
    lowerMsg.includes("jwt expired") ||
    lowerMsg.includes("not authenticated") ||
    lowerMsg.includes("invalid jwt") ||
    lowerMsg.includes("auth session missing")
  ) {
    return {
      code: "AUTH_SESSION_EXPIRED",
      retryable: false,
      defaultMessage: AUTH_EXPIRED_MESSAGE,
    }
  }

  if (
    httpStatus === 403 ||
    codeUpper === "42501" ||
    lowerMsg.includes("row-level security") ||
    lowerMsg.includes("permission denied")
  ) {
    return {
      code: "FORBIDDEN_RLS",
      retryable: false,
      defaultMessage: FORBIDDEN_MESSAGE,
    }
  }

  if (
    codeUpper === "42703" ||
    codeUpper === "42P01" ||
    codeUpper === "PGRST204" ||
    codeUpper === "PGRST205" ||
    codeUpper === "PGRST202" ||
    lowerMsg.includes("schema cache") ||
    (lowerMsg.includes("column ") && lowerMsg.includes("does not exist")) ||
    (lowerMsg.includes("relation ") && lowerMsg.includes("does not exist")) ||
    (lowerMsg.includes("function ") && lowerMsg.includes("does not exist"))
  ) {
    return {
      code: "SCHEMA_MISMATCH",
      retryable: false,
      defaultMessage: SCHEMA_MISMATCH_MESSAGE,
    }
  }

  if (
    httpStatus === 409 ||
    codeUpper === "23505" ||
    lowerMsg.includes("duplicate key") ||
    lowerMsg.includes("already exists") ||
    lowerMsg.includes("unique constraint")
  ) {
    return {
      code: "CONFLICT_DUPLICATE",
      retryable: false,
      defaultMessage: CONFLICT_MESSAGE,
    }
  }

  if (httpStatus === 404 || codeUpper === "PGRST116") {
    return {
      code: "NOT_FOUND",
      retryable: false,
      defaultMessage: NOT_FOUND_MESSAGE,
    }
  }

  if (
    httpStatus === 400 ||
    httpStatus === 422 ||
    codeUpper === "22P02" ||
    codeUpper === "23502" ||
    codeUpper === "23514" ||
    codeUpper === "23503" ||
    codeUpper === "P0001"
  ) {
    return {
      code: "VALIDATION_ERROR",
      retryable: false,
      defaultMessage: VALIDATION_MESSAGE,
    }
  }

  if (source === "edge_function" || errName === "FunctionsHttpError") {
    return {
      code: "EDGE_FUNCTION_ERROR",
      retryable: httpStatus !== undefined && httpStatus >= 500,
    }
  }

  return {
    code: "UNKNOWN_ERROR",
    retryable: httpStatus !== undefined && httpStatus >= 500,
  }
}

function inferSource(raw: unknown, explicit?: ErrorSource): ErrorSource {
  if (explicit) return explicit
  const record = asRecord(raw)
  const name = record ? getString(record, "name") : undefined
  if (
    name === "FunctionsHttpError" ||
    name === "FunctionsFetchError" ||
    name === "FunctionsRelayError"
  ) {
    return "edge_function"
  }
  if (name && name.startsWith("Auth")) return "supabase_auth"
  if (record && (typeof record.code === "string" && /^(PGRST|2[0-3]|42|P0)/.test(record.code))) {
    return "supabase_db"
  }
  if (name === "TypeError" || name === "AbortError") return "fetch"
  return "ui"
}

export function logAppError(error: AppError): void {
  const reqPart = error.requestId ? `[${error.requestId}]` : ""
  const prefix = `[KHEL_ERR][${error.code}][${error.source}][${error.operation}]${reqPart}`
  console.error(prefix, {
    httpStatus: error.httpStatus,
    providerCode: error.providerCode,
    userMessage: error.userMessage,
    devMessage: error.devMessage,
    retryable: error.retryable,
  })
}

function buildAppError(params: {
  raw: unknown
  context?: AppErrorContext
  bodyPayload?: ExtractedPayload
  rawBody?: unknown
  headerRequestId?: string
  responseStatus?: number
}): AppError {
  const { raw, context, bodyPayload, rawBody, headerRequestId, responseStatus } = params
  const operation = context?.operation ?? "unknown_operation"
  const source = inferSource(raw, context?.source)

  const record = asRecord(raw)
  const errObj = raw instanceof Error ? raw : null
  const errName = errObj?.name ?? (record ? getString(record, "name") : undefined)
  const ctxRecord = record ? asRecord(record.context) : null

  const httpStatus =
    context?.httpStatus ??
    responseStatus ??
    (ctxRecord && typeof ctxRecord.status === "number" ? ctxRecord.status : undefined) ??
    (record && typeof record.status === "number" ? record.status : undefined)

  const rawPayload = extractErrorPayload(raw)
  const providerCode = bodyPayload?.providerCode ?? rawPayload.providerCode
  const requestId =
    context?.requestId ??
    bodyPayload?.requestId ??
    headerRequestId ??
    rawPayload.requestId

  const devMessage =
    bodyPayload?.rawMessage ??
    rawPayload.rawMessage ??
    errObj?.message

  const classified = classifyError({
    source,
    errName,
    httpStatus,
    providerCode,
    rawMessage: devMessage,
  })

  const fallback =
    classified.defaultMessage ??
    context?.fallbackMessage ??
    DEFAULT_FALLBACK_MESSAGE

  let userMessage: string
  if (classified.code === "SERVICE_UNAVAILABLE") {
    userMessage = SERVICE_UNAVAILABLE_MESSAGE
  } else if (classified.code === "SCHEMA_MISMATCH") {
    userMessage = SCHEMA_MISMATCH_MESSAGE
  } else if (
    source === "supabase_db" &&
    providerCode !== "P0001" &&
    (classified.code === "FORBIDDEN_RLS" ||
      classified.code === "CONFLICT_DUPLICATE" ||
      classified.code === "AUTH_SESSION_EXPIRED")
  ) {
    userMessage = classified.defaultMessage ?? fallback
  } else if (
    source === "supabase_db" &&
    providerCode === "PGRST116"
  ) {
    userMessage = NOT_FOUND_MESSAGE
  } else {
    userMessage = bodyPayload?.message ?? rawPayload.message ?? fallback
  }

  const appError = new AppError({
    code: classified.code,
    source,
    operation,
    httpStatus,
    providerCode,
    requestId,
    userMessage,
    devMessage,
    rawBody,
    retryable: classified.retryable,
    cause: raw,
  })

  if (context?.log !== false) {
    logAppError(appError)
  }

  return appError
}

export function normalizeError(raw: unknown, context?: AppErrorContext): AppError {
  if (raw instanceof AppError) {
    return raw
  }
  return buildAppError({ raw, context })
}

export async function readResponseErrorBody(responseLike: unknown): Promise<{
  payload: ExtractedPayload
  rawBody?: unknown
  status?: number
  requestId?: string
}> {
  const record = asRecord(responseLike)
  if (!record) return { payload: {} }

  const status = typeof record.status === "number" ? record.status : undefined
  const requestId = getHeader(record, ["x-request-id", "sb-request-id", "cf-ray"])

  if (typeof record.text !== "function") {
    return { payload: {}, status, requestId }
  }

  try {
    const readable =
      typeof record.clone === "function"
        ? (record.clone() as Response)
        : (record as unknown as Response)
    const rawText = (await readable.text()).trim()
    if (!rawText) return { payload: {}, status, requestId }

    try {
      const parsed = JSON.parse(rawText) as unknown
      return {
        payload: extractErrorPayload(parsed),
        rawBody: parsed,
        status,
        requestId,
      }
    } catch {
      return {
        payload: extractErrorPayload(rawText),
        rawBody: rawText.slice(0, 500),
        status,
        requestId,
      }
    }
  } catch {
    return { payload: {}, status, requestId }
  }
}

export async function normalizeErrorAsync(
  raw: unknown,
  context?: AppErrorContext,
): Promise<AppError> {
  if (raw instanceof AppError) {
    return raw
  }

  const record = asRecord(raw)
  const responseLike =
    record && typeof record.text === "function"
      ? raw
      : record?.context && typeof (record.context as Record<string, unknown>).text === "function"
        ? record.context
        : null

  if (responseLike) {
    const body = await readResponseErrorBody(responseLike)
    return buildAppError({
      raw,
      context,
      bodyPayload: body.payload,
      rawBody: body.rawBody,
      headerRequestId: body.requestId,
      responseStatus: body.status,
    })
  }

  return buildAppError({ raw, context })
}
