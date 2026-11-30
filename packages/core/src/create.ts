import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import JSON5 from "json5"
import { HarmonyError } from "./errors.js"
import { resolveHarmonyDocsAssets } from "./docs.js"

export interface CreateProjectInput {
  projectPath: string
  appName?: string
  bundleName?: string
  sdkVersion?: string
  deviceTypes?: string[]
  env?: NodeJS.ProcessEnv
}

export interface CreateProjectResult {
  project: string
  appName: string
  bundleName: string
  files: number
}

const DEVICE_TYPES = new Set(["phone", "tablet", "2in1", "car", "wearable", "tv"])
// 1x1 transparent PNG：补齐 DevEco 模板常见但未随 common 包同步分发的基础图标，
// 让新建工程在首次 build 时不会因 $media:background 等资源缺失而失败。
const TRANSPARENT_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
)

function assertBundleName(value: string): string {
  if (
    value.length < 3 ||
    value.length > 128 ||
    value.includes("..") ||
    !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(value)
  ) {
    throw new HarmonyError("INVALID_ARGUMENT", `bundleName 格式无效：${value}`)
  }
  return value
}

function sanitizeName(value: string, fallback: string): string {
  const normalized = value.trim().replace(/[^A-Za-z0-9_]/g, "_").replace(/^[^A-Za-z]+/, "")
  return normalized || fallback
}

function isDirectory(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isDirectory()
  } catch {
    return false
  }
}

function countFiles(root: string): number {
  try {
    return readdirSync(root, { withFileTypes: true }).reduce((count, entry) => {
      const path = join(root, entry.name)
      return count + (entry.isDirectory() ? countFiles(path) : 1)
    }, 0)
  } catch {
    return 0
  }
}

function updateJson5(path: string, update: (value: Record<string, unknown>) => void): void {
  const parsed = JSON5.parse(readFileSync(path, "utf8"))
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HarmonyError("INVALID_OUTPUT", `模板不是对象：${path}`)
  }
  update(parsed as Record<string, unknown>)
  writeFileSync(path, `${JSON5.stringify(parsed, null, 2)}\n`, "utf8")
}

function updateStringResource(path: string, values: Record<string, string>): void {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { string?: Array<{ name?: string; value?: string }> }
  for (const item of parsed.string ?? []) {
    if (item.name && values[item.name] !== undefined) item.value = values[item.name]
  }
  writeFileSync(path, `${JSON.stringify(parsed, null, 2)}\n`, "utf8")
}

function writeMissingMedia(project: string): void {
  for (const root of [
    join(project, "AppScope", "resources", "base", "media"),
    join(project, "entry", "src", "main", "resources", "base", "media"),
  ]) {
    mkdirSync(root, { recursive: true })
    for (const name of ["background.png", "foreground.png", "startIcon.png"]) {
      const path = join(root, name)
      if (!existsSync(path)) writeFileSync(path, TRANSPARENT_PNG)
    }
  }
}

export function createProject(input: CreateProjectInput): CreateProjectResult {
  if (!input.projectPath?.trim()) throw new HarmonyError("INVALID_ARGUMENT", "projectPath 不能为空")
  const project = resolve(input.projectPath)
  if (existsSync(project)) {
    if (!isDirectory(project)) {
      throw new HarmonyError("INVALID_ARGUMENT", `目标路径不是目录：${project}`)
    }
    if (readdirSync(project).length > 0) {
      throw new HarmonyError("INVALID_ARGUMENT", `目标目录已存在且不为空：${project}`)
    }
    rmdirSync(project)
  }

  const templates = join(
    resolveHarmonyDocsAssets({ env: input.env }).root,
    "templates",
    "application",
  )
  if (!isDirectory(templates)) {
    throw new HarmonyError("DOCS_ASSET_MISSING", `找不到应用模板：${templates}`)
  }

  const appName = input.appName?.trim() || basename(project) || "MyApplication"
  const namePart = sanitizeName(appName, "MyApplication").toLowerCase()
  const bundleName = assertBundleName(input.bundleName?.trim() || `com.example.${namePart}`)
  const deviceTypes = input.deviceTypes?.length ? [...new Set(input.deviceTypes)] : ["phone"]
  for (const type of deviceTypes) {
    if (!DEVICE_TYPES.has(type)) {
      throw new HarmonyError("INVALID_ARGUMENT", `不支持的 deviceType：${type}`)
    }
  }

  mkdirSync(dirname(project), { recursive: true })
  cpSync(templates, project, { recursive: true, force: false, errorOnExist: true })
  for (const gitignore of [join(project, "gitignore.txt"), join(project, "entry", "gitignore.txt")]) {
    if (existsSync(gitignore)) renameSync(gitignore, join(dirname(gitignore), ".gitignore"))
  }

  updateJson5(join(project, "AppScope", "app.json5"), (value) => {
    const app = value.app
    if (!app || typeof app !== "object" || Array.isArray(app)) {
      throw new HarmonyError("INVALID_OUTPUT", "模板 AppScope/app.json5 缺少 app")
    }
    ;(app as Record<string, unknown>).bundleName = bundleName
  })
  updateStringResource(join(project, "AppScope", "resources", "base", "element", "string.json"), {
    app_name: appName,
  })
  updateStringResource(join(project, "entry", "src", "main", "resources", "base", "element", "string.json"), {
    EntryAbility_label: appName,
  })
  updateJson5(join(project, "entry", "src", "main", "module.json5"), (value) => {
    const module = value.module
    if (!module || typeof module !== "object" || Array.isArray(module)) {
      throw new HarmonyError("INVALID_OUTPUT", "模板 module.json5 缺少 module")
    }
    ;(module as Record<string, unknown>).deviceTypes = deviceTypes
  })
  if (input.sdkVersion?.trim()) {
    updateJson5(join(project, "build-profile.json5"), (value) => {
      const app = value.app
      const products = app && typeof app === "object" && !Array.isArray(app)
        ? (app as Record<string, unknown>).products
        : undefined
      if (!Array.isArray(products)) {
        throw new HarmonyError("INVALID_OUTPUT", "模板 build-profile.json5 缺少 products")
      }
      for (const product of products) {
        if (!product || typeof product !== "object" || Array.isArray(product)) continue
        ;(product as Record<string, unknown>).targetSdkVersion = input.sdkVersion!.trim()
        ;(product as Record<string, unknown>).compatibleSdkVersion = input.sdkVersion!.trim()
      }
    })
  }
  writeMissingMedia(project)

  return {
    project,
    appName,
    bundleName,
    files: countFiles(project),
  }
}
