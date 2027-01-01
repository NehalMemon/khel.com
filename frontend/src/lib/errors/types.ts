export type ErrorCode =
  | "SERVICE_UNAVAILABLE"
  | "EDGE_FUNCTION_ERROR"
  | "AUTH_SESSION_EXPIRED"
  | "FORBIDDEN_RLS"
  | "SCHEMA_MISMATCH"
  | "CONFLICT_DUPLICATE"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "UNKNOWN_ERROR"

export type ErrorSource =
  | "edge_function"
  | "supabase_db"
  | "supabase_auth"
  | "fetch"
  | "server_action"
  | "ui"

export interface AppErrorContext {
  source?: ErrorSource
  operation?: string
  httpStatus?: number
  requestId?: string
  fallbackMessage?: string
  /** Set false to suppress automatic console logging (e.g., unit tests). */
  log?: boolean
}

export interface AppErrorInit {
  code: ErrorCode
  source: ErrorSource
  operation: string
  httpStatus?: number
  providerCode?: string
  requestId?: string
  userMessage: string
  devMessage?: string
  rawBody?: unknown
  retryable: boolean
  cause?: unknown
}

export class AppError extends Error {
  readonly code: ErrorCode
  readonly source: ErrorSource
  readonly operation: string
  readonly httpStatus?: number
  readonly providerCode?: string
  readonly requestId?: string
  readonly userMessage: string
  readonly devMessage?: string
  readonly rawBody?: unknown
  readonly retryable: boolean
  readonly timestamp: string

  constructor(init: AppErrorInit) {
    super(init.userMessage, init.cause !== undefined ? { cause: init.cause } : undefined)
    this.name = "AppError"
    this.code = init.code
    this.source = init.source
    this.operation = init.operation
    this.httpStatus = init.httpStatus
    this.providerCode = init.providerCode
    this.requestId = init.requestId
    this.userMessage = init.userMessage
    this.devMessage = init.devMessage
    this.rawBody = init.rawBody
    this.retryable = init.retryable
    this.timestamp = new Date().toISOString()
  }

  get diagnosticTag(): string {
    return this.requestId ? `${this.code} · #${this.requestId}` : this.code
  }

  toDiagnosticText(): string {
    const lines = [
      `Code: ${this.code}`,
      `Source: ${this.source}`,
      `Operation: ${this.operation}`,
      ...(this.httpStatus !== undefined ? [`HTTP Status: ${this.httpStatus}`] : []),
      ...(this.providerCode ? [`Provider Code: ${this.providerCode}`] : []),
      ...(this.requestId ? [`Request ID: ${this.requestId}`] : []),
      `Retryable: ${this.retryable ? "yes" : "no"}`,
      `Message: ${this.userMessage}`,
      ...(this.devMessage && this.devMessage !== this.userMessage
        ? [`Detail: ${this.devMessage}`]
        : []),
      `Timestamp: ${this.timestamp}`,
    ]
    return lines.join("\n")
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError
}

export function getErrorHeadline(code: ErrorCode): string {
  switch (code) {
    case "SERVICE_UNAVAILABLE":
      return "Service unavailable"
    case "AUTH_SESSION_EXPIRED":
      return "Session expired"
    case "FORBIDDEN_RLS":
      return "Permission denied"
    case "SCHEMA_MISMATCH":
      return "System out of sync"
    case "CONFLICT_DUPLICATE":
      return "Duplicate or conflict"
    case "VALIDATION_ERROR":
      return "Check your input"
    case "NOT_FOUND":
      return "Not found"
    case "EDGE_FUNCTION_ERROR":
      return "Request failed"
    case "UNKNOWN_ERROR":
    default:
      return "Something went wrong"
  }
}
