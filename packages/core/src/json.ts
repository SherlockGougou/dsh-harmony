import { HarmonyError } from "./errors.js"

export function parseJsonLoose(text: string): unknown {
  const trimmed = text
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
    .trim()
  if (!trimmed) throw new HarmonyError("INVALID_OUTPUT", "命令没有返回 JSON")
  try {
    return JSON.parse(trimmed)
  } catch {
    const starts = [trimmed.indexOf("["), trimmed.indexOf("{")].filter((value) => value >= 0)
    const start = starts.length ? Math.min(...starts) : -1
    if (start < 0) throw new HarmonyError("INVALID_OUTPUT", "返回内容中没有 JSON")
    const opener = trimmed[start]
    const closer = opener === "[" ? "]" : "}"
    const end = trimmed.lastIndexOf(closer)
    if (end <= start) throw new HarmonyError("INVALID_OUTPUT", "返回内容中的 JSON 不完整")
    try {
      return JSON.parse(trimmed.slice(start, end + 1))
    } catch (error) {
      throw new HarmonyError("INVALID_OUTPUT", "无法解析命令返回的 JSON", { text, error })
    }
  }
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

export function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  const record = asRecord(value)
  if (!record) return []
  for (const key of ["devices", "items", "data", "list", "result"]) {
    if (Array.isArray(record[key])) return record[key] as unknown[]
  }
  return []
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : value === undefined || value === null ? undefined : String(value)
}
