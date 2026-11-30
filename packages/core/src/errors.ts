export type HarmonyErrorCode =
  | "EXECUTABLE_NOT_FOUND"
  | "COMMAND_FAILED"
  | "TIMEOUT"
  | "CANCELLED"
  | "INVALID_OUTPUT"
  | "PROJECT_NOT_FOUND"
  | "NO_DEVICE"
  | "DEVICE_UNAUTHORIZED"
  | "DEVICE_OFFLINE"
  | "HDC_NOT_FOUND"
  | "DOCS_ASSET_MISSING"
  | "DOCS_ASSET_INVALID"
  | "DOCUMENT_NOT_FOUND"
  | "UI_NODE_NOT_FOUND"
  | "CONFIG_INVALID"
  | "INVALID_ARGUMENT"

export class HarmonyError extends Error {
  readonly code: HarmonyErrorCode
  readonly details?: unknown

  constructor(code: HarmonyErrorCode, message: string, details?: unknown) {
    super(message)
    this.name = "HarmonyError"
    this.code = code
    this.details = details
  }
}

export function toHarmonyError(error: unknown, fallback: HarmonyErrorCode, message: string): HarmonyError {
  if (error instanceof HarmonyError) return error
  const detail = error instanceof Error ? error.message : String(error)
  return new HarmonyError(fallback, `${message}: ${detail}`, error)
}
