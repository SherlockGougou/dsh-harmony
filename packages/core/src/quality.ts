import { existsSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import JSON5 from "json5"
import { runCommand } from "./command.js"
import { HarmonyError } from "./errors.js"
import { resolveDevEcoStudio, resolveDevEcoToolchain } from "./studio.js"
import { asRecord, parseJsonLoose, stringValue } from "./json.js"

export interface QualityToolInput {
  project: string
  env?: NodeJS.ProcessEnv
  signal?: AbortSignal
  timeoutMs?: number
}

export interface CheckLintInput extends QualityToolInput {
  paths?: string[]
  product?: string
  fix?: boolean
  incremental?: boolean
  configPath?: string
  outputPath?: string
  format?: "default" | "json" | "xml" | "html"
}

export interface CheckLintResult {
  provider: "direct"
  tool: string
  output: string
  report?: unknown
}

export interface CheckCompatInput extends QualityToolInput {
  startVersion: string
  endVersion: string
  modulePaths?: string[]
  outputPath?: string
}

export interface CheckCompatResult {
  provider: "direct"
  tool: string
  output: string
}

function isFile(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isFile()
  } catch {
    return false
  }
}

function isDirectory(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isDirectory()
  } catch {
    return false
  }
}

function studioBase(env: NodeJS.ProcessEnv): string | undefined {
  const studio = resolveDevEcoStudio(env)?.path
  if (!studio) return undefined
  return process.platform === "darwin" ? join(studio, "Contents") : studio
}

function toolchainBase(env: NodeJS.ProcessEnv): string | undefined {
  const root = resolveDevEcoToolchain(env)?.root
  return root
}

function codelinterCandidates(env: NodeJS.ProcessEnv): string[] {
  const result: string[] = []
  const studio = studioBase(env)
  if (studio) {
    result.push(
      join(studio, "plugins", "codelinter", "run", "index.js"),
      join(studio, "plugins", "codelinter", "index.js"),
      join(studio, "tools", "codelinter", "bin", "codelinter.js"),
      join(studio, "tools", "codelinter", "codelinter.js"),
    )
  }
  const root = toolchainBase(env)
  if (root) {
    result.push(
      join(root, "codelinter", "index.js"),
      join(root, "codelinter", "run", "index.js"),
      join(root, "tool", "codelinter", "bin", "codelinter.js"),
      join(root, "tool", "codelinter", "codelinter.js"),
    )
  }
  for (const value of [env.DEVECO_CLI_CLT_PATH, env.DEVECO_CLI_STUDIO_PATH, env.DEVECO_HOME, env.DEVECO_PATH]) {
    if (!value?.trim()) continue
    const base = resolve(value)
    result.push(
      join(base, "codelinter", "index.js"),
      join(base, "codelinter", "run", "index.js"),
      join(base, "Contents", "plugins", "codelinter", "run", "index.js"),
      join(base, "tools", "codelinter", "bin", "codelinter.js"),
    )
  }
  return [...new Set(result)]
}

function apiscanCandidates(env: NodeJS.ProcessEnv): string[] {
  const result: string[] = []
  const studio = studioBase(env)
  if (studio) {
    result.push(
      join(studio, "plugins", "harmony", "arkanalyzer-apiscan", "api-change-scan.js"),
      join(studio, "apicompat", "api-change-scan.js"),
    )
  }
  const root = toolchainBase(env)
  if (root) {
    result.push(
      join(root, "apicompat", "api-change-scan.js"),
      join(root, "plugins", "harmony", "arkanalyzer-apiscan", "api-change-scan.js"),
    )
  }
  for (const value of [env.DEVECO_CLI_CLT_PATH, env.DEVECO_CLI_STUDIO_PATH, env.DEVECO_HOME, env.DEVECO_PATH]) {
    if (!value?.trim()) continue
    const base = resolve(value)
    result.push(
      join(base, "apicompat", "api-change-scan.js"),
      join(base, "plugins", "harmony", "arkanalyzer-apiscan", "api-change-scan.js"),
      join(base, "Contents", "plugins", "harmony", "arkanalyzer-apiscan", "api-change-scan.js"),
    )
  }
  return [...new Set(result)]
}

function firstFile(candidates: string[], name: string): string {
  const found = candidates.find(isFile)
  if (!found) {
    throw new HarmonyError("EXECUTABLE_NOT_FOUND", `找不到 ${name}。请安装完整 DevEco Studio/CLT 并确认组件存在。`)
  }
  return found
}

function nodePath(env: NodeJS.ProcessEnv): string {
  return resolveDevEcoToolchain(env)?.node ?? process.execPath
}

function sdkPath(env: NodeJS.ProcessEnv): string | undefined {
  const toolchain = resolveDevEcoToolchain(env)
  return toolchain?.sdk ?? env.DEVECO_SDK_HOME ?? env.OHOS_SDK_HOME ?? env.HOS_SDK_HOME
}

function inside(root: string, path: string): boolean {
  const value = resolve(path)
  const base = resolve(root)
  return value === base || value.startsWith(`${base}/`) || value.startsWith(`${base}\\`)
}

function resolveProjectPath(project: string, path: string): string {
  const value = resolve(project, path)
  if (!inside(project, value) || !existsSync(value)) {
    throw new HarmonyError("INVALID_ARGUMENT", `检查路径必须位于工程目录内且存在：${value}`)
  }
  return value
}

function readModules(project: string): string[] {
  const path = join(project, "build-profile.json5")
  if (!existsSync(path)) return []
  try {
    const profile = asRecord(JSON5.parse(readFileSync(path, "utf8")))
    const modules = Array.isArray(profile?.modules) ? profile.modules : []
    return modules
      .map((item) => stringValue(asRecord(item)?.srcPath))
      .filter((item): item is string => Boolean(item))
      .map((item) => resolve(project, item))
      .filter(isDirectory)
  } catch {
    return []
  }
}

function environmentFor(env: NodeJS.ProcessEnv, sdk?: string): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = { ...env }
  if (sdk) result.DEVECO_SDK_HOME = sdk
  return result
}

function stripAnsi(value: string): string {
  return value.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
}

function parseLastJsonLine(value: string): unknown {
  const lines = stripAnsi(value)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (!lines[index].startsWith("[") && !lines[index].startsWith("{")) continue
    try {
      return JSON.parse(lines[index])
    } catch {
      // 继续尝试上一行。
    }
  }
  try {
    return parseJsonLoose(value)
  } catch {
    return undefined
  }
}

export async function checkLintDirect(input: CheckLintInput): Promise<CheckLintResult> {
  const project = resolve(input.project)
  if (!isDirectory(project)) throw new HarmonyError("PROJECT_NOT_FOUND", `工程目录不存在：${project}`)
  const tool = firstFile(codelinterCandidates(input.env ?? process.env), "DevEco Code Linter")
  const paths = (input.paths?.length ? input.paths : [project]).map((path) => resolveProjectPath(project, path))
  const args = [tool, ...paths, "--product", input.product ?? "default"]
  if (input.fix) args.push("--fix")
  if (input.incremental) args.push("--incremental")
  if (input.configPath) args.push("--config", resolveProjectPath(project, input.configPath))
  if (input.outputPath) args.push("--output", resolve(input.outputPath))
  if (input.format) args.push("--format", input.format)
  const result = await runCommand(nodePath(input.env ?? process.env), args, {
    cwd: project,
    env: environmentFor(input.env ?? process.env, sdkPath(input.env ?? process.env)),
    signal: input.signal,
    timeoutMs: input.timeoutMs ?? 10 * 60_000,
  })
  const output = stripAnsi(result.stdout + result.stderr)
  let report: unknown
  if (input.format === "json") {
    try {
      report = parseLastJsonLine(result.stdout)
    } catch {
      // 保留原始输出，不把报告的格式问题误报成检查失败。
    }
  }
  return { provider: "direct", tool, output, ...(report === undefined ? {} : { report }) }
}

export async function checkCompatDirect(input: CheckCompatInput): Promise<CheckCompatResult> {
  const project = resolve(input.project)
  if (!isDirectory(project)) throw new HarmonyError("PROJECT_NOT_FOUND", `工程目录不存在：${project}`)
  if (!input.startVersion?.trim() || !input.endVersion?.trim()) {
    throw new HarmonyError("INVALID_ARGUMENT", "check compat 需要 startVersion 和 endVersion")
  }
  const tool = firstFile(apiscanCandidates(input.env ?? process.env), "DevEco API 兼容检查器")
  const modules = input.modulePaths?.length
    ? input.modulePaths.map((path) => resolveProjectPath(project, path))
    : readModules(project)
  if (!modules.length) throw new HarmonyError("INVALID_ARGUMENT", "没有可扫描的模块路径")
  const args = [
    tool,
    "--startVersion",
    input.startVersion,
    "--endVersion",
    input.endVersion,
    "--modulePaths",
    modules.join(","),
  ]
  const sdk = sdkPath(input.env ?? process.env)
  if (sdk) args.push("--sdkPath", sdk)
  if (input.outputPath) args.push("--outputPath", resolve(input.outputPath))
  const result = await runCommand(nodePath(input.env ?? process.env), args, {
    cwd: project,
    env: environmentFor(input.env ?? process.env, sdk),
    signal: input.signal,
    timeoutMs: input.timeoutMs ?? 10 * 60_000,
  })
  return { provider: "direct", tool, output: result.stdout + result.stderr }
}
