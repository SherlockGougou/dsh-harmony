import { existsSync, readFileSync } from "node:fs"
import { dirname, delimiter, join, resolve } from "node:path"
import JSON5 from "json5"
import { runCommand } from "./command.js"
import { HarmonyError } from "./errors.js"
import { asRecord, stringValue } from "./json.js"
import { detectProject, type HarmonyProject } from "./project.js"
import { resolveDevEcoToolchain, type ResolvedDevEcoToolchain } from "./studio.js"

export interface DirectBuildOptions {
  project: string
  product?: string
  modules?: string[]
  buildMode?: string
  signingConfig?: string
  debugLine?: boolean
  clean?: boolean
  signal?: AbortSignal
  env?: NodeJS.ProcessEnv
  toolchain?: ResolvedDevEcoToolchain
  skipInstall?: boolean
  timeoutMs?: number
}

export interface DirectBuildResult {
  project: string
  projectInfo: HarmonyProject
  output: string
  provider: "direct"
  command: string[]
}

interface ModuleProfile {
  name: string
  srcPath: string
}

function readJson5(path: string): Record<string, unknown> | undefined {
  try {
    return asRecord(JSON5.parse(readFileSync(path, "utf8")))
  } catch {
    return undefined
  }
}

function modulesOf(root: string): ModuleProfile[] {
  const profile = readJson5(join(root, "build-profile.json5"))
  const modules = profile?.modules
  if (!Array.isArray(modules)) return []
  return modules
    .map((value) => {
      const record = asRecord(value)
      const name = stringValue(record?.name)
      const srcPath = stringValue(record?.srcPath)
      return name && srcPath ? { name, srcPath } : undefined
    })
    .filter((value): value is ModuleProfile => Boolean(value))
}

function moduleType(root: string, module: ModuleProfile): "entry" | "shared" | "har" {
  const profile = readJson5(join(root, module.srcPath, "src", "main", "module.json5"))
  const type = stringValue(asRecord(profile?.module)?.type)
  return type === "shared" || type === "har" ? type : "entry"
}

function taskFor(type: "entry" | "shared" | "har"): string {
  return type === "shared" ? "assembleHsp" : type === "har" ? "assembleHar" : "assembleHap"
}

function toolchainFor(env: NodeJS.ProcessEnv, explicit?: ResolvedDevEcoToolchain): ResolvedDevEcoToolchain {
  const toolchain = explicit ?? resolveDevEcoToolchain(env)
  if (!toolchain) {
    throw new HarmonyError(
      "EXECUTABLE_NOT_FOUND",
      "找不到 DevEco Studio / Command Line Tools。请安装 DevEco Studio，或设置 DEVECO_CLI_STUDIO_PATH / DEVECO_CLI_CLT_PATH；也可以运行 `dsh-harmony config set studio <path>`。",
    )
  }
  const missing = [
    ["node", toolchain.node],
    ["hvigor", toolchain.hvigor],
    ["ohpm", toolchain.ohpm],
    ["sdk", toolchain.sdk],
  ].filter(([, value]) => !value)
  if (missing.length) {
    throw new HarmonyError(
      "EXECUTABLE_NOT_FOUND",
      `DevEco 工具链不完整（缺少 ${missing.map(([name]) => name).join("、")}）：${toolchain.root}`,
    )
  }
  return toolchain
}

function buildEnv(toolchain: ResolvedDevEcoToolchain, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = { ...env, DEVECO_SDK_HOME: toolchain.sdk }
  if (toolchain.java) {
    const bin = dirname(toolchain.java)
    result.PATH = `${bin}${delimiter}${result.PATH ?? ""}`
    if (toolchain.source === "clt") result.JAVA_HOME = dirname(bin)
  }
  return result
}

async function runHvigor(
  toolchain: ResolvedDevEcoToolchain,
  project: string,
  args: string[],
  options: DirectBuildOptions,
): Promise<string> {
  const result = await runCommand(toolchain.node as string, [toolchain.hvigor as string, ...args], {
    cwd: project,
    env: buildEnv(toolchain, options.env ?? process.env),
    timeoutMs: options.timeoutMs ?? 30 * 60_000,
    signal: options.signal,
  })
  return result.stdout + result.stderr
}

async function installDependencies(
  toolchain: ResolvedDevEcoToolchain,
  project: string,
  options: DirectBuildOptions,
): Promise<void> {
  if (options.skipInstall) return
  await runCommand(toolchain.node as string, [toolchain.ohpm as string, "install", "--all"], {
    cwd: project,
    env: buildEnv(toolchain, options.env ?? process.env),
    timeoutMs: options.timeoutMs ?? 10 * 60_000,
    signal: options.signal,
  })
}

function moduleSpecs(modules: string[], product: string): string[] {
  return modules.map((module) => (module.includes("@") ? module : `${module}@${product}`))
}

/**
 * 直接用 DevEco Studio/CLT 的 hvigor + ohpm 构建，不启动 devecocli。
 */
export async function buildDirect(options: DirectBuildOptions): Promise<DirectBuildResult> {
  const env = options.env ?? process.env
  if (options.signingConfig) {
    throw new HarmonyError(
      "INVALID_ARGUMENT",
      "直接 hvigor 构建不覆盖 signing-config；请使用 devecocli 回退。",
    )
  }
  const projectInfo = detectProject(options.project)
  const toolchain = toolchainFor(env, options.toolchain)
  const product = options.product ?? "default"
  const buildMode = options.buildMode ?? "debug"
  const root = projectInfo.root

  if (options.clean) {
    const args = ["clean", "--analyze=normal", "--parallel", "--no-daemon"]
    return {
      project: root,
      projectInfo,
      output: await runHvigor(toolchain, root, args, options),
      provider: "direct",
      command: args,
    }
  }

  await installDependencies(toolchain, root, options)

  let args: string[]
  if (options.product && !options.modules?.length) {
    args = [
      "assembleApp",
      "-p",
      `product=${product}`,
      "-p",
      `buildMode=${buildMode}`,
      "--analyze=normal",
      "--parallel",
      "--incremental",
    ]
  } else {
    const profiles = modulesOf(root)
    const requested = options.modules?.length ? options.modules : projectInfo.modules
    if (!requested.length) {
      throw new HarmonyError("PROJECT_NOT_FOUND", `工程没有可构建模块：${root}`)
    }
    const tasks = new Set<string>()
    for (const requestedModule of requested) {
      const name = requestedModule.split("@")[0]
      const profile = profiles.find((item) => item.name === name)
      if (!profile) {
        throw new HarmonyError("PROJECT_NOT_FOUND", `模块不存在：${name}。可用模块：${profiles.map((item) => item.name).join(", ")}`)
      }
      tasks.add(taskFor(moduleType(root, profile)))
    }
    args = [
      ...tasks,
      "--mode",
      "module",
      "-p",
      `module=${moduleSpecs(requested, product).join(",")}`,
      "-p",
      `product=${product}`,
      "-p",
      `buildMode=${buildMode}`,
      "--analyze=normal",
      "--parallel",
      "--incremental",
    ]
  }

  if (options.debugLine) args.push("-p", "debugLine=true")

  return {
    project: root,
    projectInfo,
    output: await runHvigor(toolchain, root, args, options),
    provider: "direct",
    command: args,
  }
}

export function directBuildAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    toolchainFor(env)
    return true
  } catch {
    return false
  }
}

export function moduleOutputHint(root: string, module: string, product = "default"): string {
  const profile = modulesOf(root).find((item) => item.name === module)
  if (!profile) return join(root, module, "build", product, "outputs", product)
  return join(resolve(root, profile.srcPath), "build", product, "outputs", product)
}
