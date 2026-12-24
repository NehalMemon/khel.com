import { getSupabaseBrowserClient } from "@/lib/supabase-browser"
import {
  extractErrorPayload,
  isSoftErrorPayload,
  logAppError,
  normalizeErrorAsync,
  readResponseErrorBody,
} from "./normalize"
import { AppError, type ErrorSource } from "./types"

export interface InvokeEdgeFunctionOptions {
  body?: Record<string, unknown> | FormData | string
  headers?: Record<string, string>
  operation?: string
  fallbackMessage?: string
}

export async function invokeEdgeFunction<T>(
  functionName: string,
  options: InvokeEdgeFunctionOptions = {},
): Promise<T> {
  const operation = options.operation ?? functionName
  const client = getSupabaseBrowserClient()

  let data: unknown
  let error: unknown
  try {
    const response = await client.functions.invoke(functionName, {
      body: options.body,
      headers: options.headers,
    })
    data = response.data
    error = response.error
  } catch (err) {
    throw await normalizeErrorAsync(err, {
      source: "edge_function",
      operation,
      fallbackMessage: options.fallbackMessage,
    })
  }

  if (error) {
    throw await normalizeErrorAsync(error, {
      source: "edge_function",
      operation,
      fallbackMessage: options.fallbackMessage,
    })
  }

  if (isSoftErrorPayload(data)) {
    const payload = extractErrorPayload(data)
    const appError = new AppError({
      code: "EDGE_FUNCTION_ERROR",
      source: "edge_function",
      operation,
      httpStatus: 200,
      providerCode: payload.providerCode,
      requestId: payload.requestId,
      userMessage:
        payload.message ??
        options.fallbackMessage ??
        "The request could not be completed.",
      devMessage: payload.rawMessage,
      rawBody: data,
      retryable: false,
    })
    logAppError(appError)
    throw appError
  }

  return data as T
}

export interface FetchJsonContext {
  operation?: string
  fallbackMessage?: string
  source?: ErrorSource
}

export async function fetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
  context: FetchJsonContext = {},
): Promise<T> {
  const operation =
    context.operation ??
    (typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url)
  const source = context.source ?? "fetch"

  let response: Response
  try {
    response = await fetch(input, init)
  } catch (err) {
    throw await normalizeErrorAsync(err, {
      source,
      operation,
      fallbackMessage: context.fallbackMessage,
    })
  }

  if (!response.ok) {
    throw await normalizeErrorAsync(response, {
      source,
      operation,
      httpStatus: response.status,
      fallbackMessage: context.fallbackMessage,
    })
  }

  const parsed = await readResponseErrorBody(response)
  const data = parsed.rawBody

  if (isSoftErrorPayload(data)) {
    const appError = new AppError({
      code: "VALIDATION_ERROR",
      source,
      operation,
      httpStatus: response.status,
      providerCode: parsed.payload.providerCode,
      requestId: parsed.payload.requestId ?? parsed.requestId,
      userMessage:
        parsed.payload.message ??
        context.fallbackMessage ??
        "The request could not be completed.",
      devMessage: parsed.payload.rawMessage,
      rawBody: data,
      retryable: false,
    })
    logAppError(appError)
    throw appError
  }

  return data as T
}
