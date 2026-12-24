import { normalizeErrorAsync } from "@/lib/errors"

export interface ParsedEdgeFunctionError {
  message: string
  status?: number
  code?: string
  requestId?: string
}

export async function parseEdgeFunctionError(
  error: unknown,
  fallback = "Action failed",
): Promise<ParsedEdgeFunctionError> {
  const normalized = await normalizeErrorAsync(error, {
    source: "edge_function",
    operation: "parse_edge_function_error",
    fallbackMessage: fallback,
  })
  return {
    message: normalized.userMessage,
    status: normalized.httpStatus,
    code: normalized.providerCode ?? normalized.code,
    requestId: normalized.requestId,
  }
}
