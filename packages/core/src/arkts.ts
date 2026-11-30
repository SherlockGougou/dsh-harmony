import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { homedir } from "node:os"
import { runCommand } from "./command.js"
import { HarmonyError } from "./errors.js"
import { asRecord, stringValue } from "./json.js"
import { detectProject } from "./project.js"

const DOCS_PACKAGE_NAME = "@dsh-harmony/harmony-docs"
const ARKTS_SCRIPT_NAME = "arkts-check.cjs"
const DEFAULT_TIMEOUT_MS = 10 * 60_000

export interface ResolvedArktsCheckAssets {
  assetsRoot: string
  scriptPath: string
  source: "env" | "package"
  packageJsonPath?: string
}

export interface ResolveArktsCheckAssetsOptions {
  env?: NodeJS.ProcessEnv
  packageJsonPath?: string
}

export type DirectToolchainSource = "env" | "studio" | "clt"

export interface ResolvedDirectToolchain {
  toolchainRoot: string
  nodePath: string
  devecoHome: string
  sdkPath: string
  source: DirectToolchainSource
}

export interface ResolveDirectToolchainOptions {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  appRoots?: string[]
}

export interface CheckArktsDirectOptions {
  project?: string
  files?: string[]
  fix?: boolean
  cwd?: string
  signal?: AbortSignal
  timeoutMs?: number
  env?: NodeJS.ProcessEnv
  assets?: ResolvedArktsCheckAssets
  toolchain?: ResolvedDirectToolchain
}

export interface CheckArktsDirectResult {
  output: string
  provider: "direct"
  command: string
}

interface PackageAssets {
  packageRoot: string
  assetsRoot?: string
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"))
  } catch (error) {
    throw new HarmonyError(
      "INVALID_OUTPUT",
      `无法解析 ${path}: ${error instanceof Error ? error.message : String(error)}`,
      error,
    )
  }
}

function findPackageJsonUp(start: string): string | undefined {
  let current = resolve(start)
  for (;;) {
    const candidate = join(current, "package.json")
    if (isFile(candidate)) {
      try {
        const record = asRecord(readJson(candidate))
        if (stringValue(record?.name) === DOCS_PACKAGE_NAME) return candidate
      } catch {
        // 继续向上查找；父目录的无 JSON 文件不应阻断包定位。
      }
    }
    const parent = dirname(current)
    if (parent === current) return undefined
    current = parent
  }
}

function resolvePackageJsonPath(): string | undefined {
  const require = createRequire(import.meta.url)
  try {
    return require.resolve(`${DOCS_PACKAGE_NAME}/package.json`)
  } catch {
    // package 的 exports 可能不暴露 package.json，继续尝试解析入口再向上找。
  }
  try {
    const entry = require.resolve(DOCS_PACKAGE_NAME)
    return findPackageJsonUp(dirname(entry))
  } catch {
    return undefined
  }
}

function readPackageAssets(packageJsonPath: string): PackageAssets {
  if (!isFile(packageJsonPath)) {
    throw new HarmonyError("EXECUTABLE_NOT_FOUND", `找不到 docs 包清单：${packageJsonPath}`)
  }
  const record = asRecord(readJson(packageJsonPath))
  if (!record || stringValue(record.name) !== DOCS_PACKAGE_NAME) {
    throw new HarmonyError(
      "INVALID_OUTPUT",
      `${packageJsonPath} 不是 ${DOCS_PACKAGE_NAME} 的 package.json`,
    )
  }
  const metadata = asRecord(record.dshHarmonyDocs)
  const assets = metadata?.assets
  if (assets === undefined) return { packageRoot: dirname(packageJsonPath) }
  if (typeof assets !== "string" || !assets.trim()) {
    throw new HarmonyError(
      "INVALID_OUTPUT",
      `${packageJsonPath} 的 dshHarmonyDocs.assets 必须是非空字符串`,
    )
  }
  return {
    packageRoot: dirname(packageJsonPath),
    assetsRoot: isAbsolute(assets) ? resolve(assets) : resolve(dirname(packageJsonPath), assets),
  }
}

function findArktsScript(root: string): string | undefined {
  if (!isDirectory(root) && !isFile(root)) return undefined
  const candidates = isFile(root)
    ? [root]
    : [
        join(root, ARKTS_SCRIPT_NAME),
        join(root, "assets", ARKTS_SCRIPT_NAME),
        join(root, "src", "resources", ARKTS_SCRIPT_NAME),
      ]
  return candidates.find((candidate) => isFile(candidate) && candidate.endsWith(ARKTS_SCRIPT_NAME))
}

function resolvedAssets(
  scriptPath: string,
  source: "env" | "package",
  packageJsonPath?: string,
): ResolvedArktsCheckAssets {
  return {
    assetsRoot: dirname(scriptPath),
    scriptPath,
    source,
    ...(packageJsonPath ? { packageJsonPath } : {}),
  }
}

function missingAssetsError(attempted: string[], cause?: unknown): HarmonyError {
  const suffix = attempted.length ? `；已检查：${attempted.join("、")}` : ""
  return new HarmonyError(
    "EXECUTABLE_NOT_FOUND",
    `找不到 ${ARKTS_SCRIPT_NAME}。请安装 ${DOCS_PACKAGE_NAME}，或设置 DSH_HARMONY_DOCS_ROOT${suffix}`,
    cause,
  )
}

/**
 * 解析离线 ArkTS 检查脚本。
 *
 * 优先使用 DSH_HARMONY_DOCS_ROOT；该目录可以是 assets 根目录、docs 包根目录，
 * 也可以直接指向 arkts-check.cjs。未配置时读取 @dsh-harmony/harmony-docs 的
 * package.json 中 dshHarmonyDocs.assets。
 */
export function resolveArktsCheckAssets(
  options: ResolveArktsCheckAssetsOptions = {},
): ResolvedArktsCheckAssets {
  const env = options.env ?? process.env
  const attempted: string[] = []
  const envRoot = env.DSH_HARMONY_DOCS_ROOT?.trim()

  if (envRoot) {
    const root = resolve(envRoot)
    attempted.push(root)

    const packageJsonPath = join(root, "package.json")
    if (isFile(packageJsonPath)) {
      const metadata = readPackageAssets(packageJsonPath)
      if (metadata.assetsRoot) {
        const script = findArktsScript(metadata.assetsRoot)
        if (script) return resolvedAssets(script, "env", packageJsonPath)
        attempted.push(metadata.assetsRoot)
      }
    }

    const script = findArktsScript(root)
    if (script) return resolvedAssets(script, "env")
  }

  const packageJsonPath = options.packageJsonPath ?? resolvePackageJsonPath()
  if (!packageJsonPath) throw missingAssetsError(attempted)

  const metadata = readPackageAssets(packageJsonPath)
  if (!metadata.assetsRoot) {
    throw new HarmonyError(
      "INVALID_OUTPUT",
      `${packageJsonPath} 缺少 dshHarmonyDocs.assets`,
    )
  }
  const script = findArktsScript(metadata.assetsRoot)
  if (!script) {
    attempted.push(metadata.assetsRoot)
    throw missingAssetsError(attempted)
  }
  return resolvedAssets(script, "package", packageJsonPath)
}

function nodeExecutable(root: string, platform: NodeJS.Platform, layout: "studio" | "clt"): string {
  if (platform === "win32") {
    return layout === "studio"
      ? join(root, "tools", "node", "node.exe")
      : join(root, "tool", "node", "node.exe")
  }
  return layout === "studio"
    ? join(root, "tools", "node", "bin", "node")
    : join(root, "tool", "node", "bin", "node")
}

function normalizeStudioRoot(value: string): string {
  const root = resolve(value)
  if (isDirectory(join(root, "Contents", "tools"))) return join(root, "Contents")
  if (isDirectory(join(root, "Contents", "sdk"))) return join(root, "Contents")
  return root
}

function studioToolchain(
  value: string,
  platform: NodeJS.Platform,
  source: DirectToolchainSource,
): ResolvedDirectToolchain | undefined {
  const root = normalizeStudioRoot(value)
  const nodePath = nodeExecutable(root, platform, "studio")
  const sdkPath = join(root, "sdk")
  if (!isFile(nodePath) || !isDirectory(sdkPath)) return undefined
  return {
    toolchainRoot: root,
    nodePath,
    devecoHome: root,
    sdkPath,
    source,
  }
}

function cltToolchain(
  value: string,
  platform: NodeJS.Platform,
): ResolvedDirectToolchain | undefined {
  const root = resolve(value)
  const nodePath = nodeExecutable(root, platform, "clt")
  const sdkPath = join(root, "sdk")
  if (!isFile(nodePath) || !isDirectory(sdkPath)) return undefined
  return {
    toolchainRoot: root,
    nodePath,
    devecoHome: root,
    sdkPath,
    source: "clt",
  }
}

function studioName(platform: NodeJS.Platform, name: string): boolean {
  return platform === "win32"
    ? /^DevEco(?:[- ]Studio)(?:[- ].*)?$/i.test(name)
    : /^DevEco(?:[- ]Studio)(?:[- ].*)?\.app$/i.test(name)
}

function defaultAppRoots(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string,
): string[] {
  if (platform === "darwin") {
    return ["/Applications", join(home, "Applications")]
  }
  if (platform === "win32") {
    const roots = [
      env.ProgramFiles,
      env["ProgramFiles(x86)"],
      env.LOCALAPPDATA,
      home,
    ].filter((value): value is string => Boolean(value?.trim()))
    return roots.flatMap((root) => [join(root, "Huawei"), root])
  }
  return []
}

/**
 * 独立解析 DevEco Studio 或 Command Line Tools。
 *
 * macOS 下 Studio 的 toolchainRoot/devecoHome 必须指向 .app/Contents，
 * 因为 arkts-check.cjs 通过 DEVECO_HOME 查找 sdk 和 ets-loader。
 */
export function resolveDirectToolchain(
  options: ResolveDirectToolchainOptions = {},
): ResolvedDirectToolchain {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const home = env.HOME?.trim() || homedir()
  const attempted: string[] = []

  for (const value of [
    env.DEVECO_CLI_STUDIO_PATH,
    env.DEVECO_HOME,
    env.DEVECO_PATH,
  ]) {
    if (!value?.trim()) continue
    attempted.push(value)
    const toolchain = studioToolchain(value, platform, "env")
    if (toolchain) return toolchain
  }

  if (env.DEVECO_CLI_CLT_PATH?.trim()) {
    attempted.push(env.DEVECO_CLI_CLT_PATH)
    const toolchain = cltToolchain(env.DEVECO_CLI_CLT_PATH, platform)
    if (toolchain) return toolchain
  }

  const appRoots = options.appRoots ?? defaultAppRoots(platform, env, home)
  for (const appRoot of appRoots) {
    attempted.push(appRoot)
    let entries
    try {
      entries = readdirSync(appRoot, { withFileTypes: true })
    } catch {
      continue
    }
    const candidates = entries
      .filter((entry) => entry.isDirectory() && studioName(platform, entry.name))
      .map((entry) => join(appRoot, entry.name))
      .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }))

    for (const candidate of candidates) {
      attempted.push(candidate)
      const toolchain = studioToolchain(candidate, platform, "studio")
      if (toolchain) return toolchain
    }
  }

  throw new HarmonyError(
    "EXECUTABLE_NOT_FOUND",
    `找不到可用的 DevEco Studio 或 Command Line Tools。请设置 DEVECO_CLI_STUDIO_PATH / DEVECO_CLI_CLT_PATH，或安装 DevEco Studio。已检查：${attempted.join("、")}`,
  )
}

function quoteCommandArg(value: string): string {
  if (!value) return '""'
  if (/^[A-Za-z0-9_./:\\=+-]+$/.test(value)) return value
  return `'${value.replaceAll("'", "'\\''")}'`
}

function formatCommand(executable: string, args: readonly string[]): string {
  return [executable, ...args].map(quoteCommandArg).join(" ")
}

/**
 * 直接调用离线 arkts-check.cjs。
 *
 * 不读取或调用 devecocli；node 和 SDK 都来自 DevEco Studio/CLT。
 * 非零退出码、超时和取消由 runCommand 统一映射为 HarmonyError。
 */
export async function checkArktsDirect(
  options: CheckArktsDirectOptions = {},
): Promise<CheckArktsDirectResult> {
  const env = options.env ?? process.env
  const baseCwd = options.cwd ? resolve(options.cwd) : process.cwd()
  const requestedProject = options.project ? resolve(baseCwd, options.project) : baseCwd
  const project = detectProject(requestedProject)
  const commandCwd = options.cwd ? resolve(options.cwd) : project.root
  const assets = options.assets ?? resolveArktsCheckAssets({ env })
  const toolchain = options.toolchain ?? resolveDirectToolchain({ env })

  const args = [
    assets.scriptPath,
    "--project",
    project.root,
    options.fix ? "--fix" : "--no-fix",
  ]
  if (options.files?.length) args.push("--files", ...options.files)

  const result = await runCommand(toolchain.nodePath, args, {
    cwd: commandCwd,
    env: {
      ...env,
      DEVECO_HOME: toolchain.devecoHome,
      DEVECO_SDK_HOME: toolchain.sdkPath,
    },
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    signal: options.signal,
  })

  return {
    output: result.stdout + result.stderr,
    provider: "direct",
    command: formatCommand(toolchain.nodePath, args),
  }
}
