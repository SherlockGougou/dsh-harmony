import { existsSync, readFileSync } from "node:fs"
import { dirname, join, parse, resolve } from "node:path"
import JSON5 from "json5"
import { HarmonyError } from "./errors.js"
import { asRecord, stringValue } from "./json.js"

export interface HarmonyProject {
  root: string
  bundleName?: string
  products: string[]
  modules: string[]
  appName?: string
  warnings: string[]
}

function fileExists(path: string): boolean {
  try {
    return existsSync(path)
  } catch {
    return false
  }
}

export function isHarmonyProject(root: string): boolean {
  return (
    fileExists(join(root, "AppScope", "app.json5")) ||
    (fileExists(join(root, "build-profile.json5")) &&
      (fileExists(join(root, "oh-package.json5")) || fileExists(join(root, "oh-package.json"))))
  )
}

export function findProjectRoot(start = process.cwd()): string | undefined {
  let current = resolve(start)
  const root = parse(current).root
  for (;;) {
    if (isHarmonyProject(current)) return current
    if (current === root) return undefined
    current = dirname(current)
  }
}

function readJson5(path: string, warnings: string[]): Record<string, unknown> | undefined {
  try {
    const parsed = JSON5.parse(readFileSync(path, "utf8"))
    return asRecord(parsed)
  } catch (error) {
    warnings.push(`无法解析 ${path}: ${error instanceof Error ? error.message : String(error)}`)
    return undefined
  }
}

function names(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  return values
    .map((value) => {
      const record = asRecord(value)
      return stringValue(record?.name) ?? stringValue(value)
    })
    .filter((value): value is string => Boolean(value))
}

export function detectProject(start = process.cwd()): HarmonyProject {
  const root = findProjectRoot(start)
  if (!root) {
    throw new HarmonyError("PROJECT_NOT_FOUND", `当前目录不是 HarmonyOS 工程：${resolve(start)}`)
  }
  const warnings: string[] = []
  const app = readJson5(join(root, "AppScope", "app.json5"), warnings)
  const appSection = asRecord(app?.app)
  const profile = readJson5(join(root, "build-profile.json5"), warnings)
  const profileApp = asRecord(profile?.app)
  const products = names(profileApp?.products)
  const modules = names(profile?.modules)
  const packageFile = fileExists(join(root, "oh-package.json5"))
    ? join(root, "oh-package.json5")
    : join(root, "oh-package.json")
  const packageJson = fileExists(packageFile) ? readJson5(packageFile, warnings) : undefined

  return {
    root,
    bundleName: stringValue(appSection?.bundleName),
    products,
    modules,
    appName: stringValue(appSection?.label) ?? stringValue(packageJson?.name),
    warnings,
  }
}

export function tryDetectProject(start = process.cwd()): HarmonyProject | undefined {
  try {
    return detectProject(start)
  } catch {
    return undefined
  }
}
