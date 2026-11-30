import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import JSON5 from "json5"
import { runCommand } from "./command.js"
import { HarmonyError } from "./errors.js"
import { hdcProbe, type HdcProbe } from "./hdc.js"
import { buildDirect } from "./hvigor.js"
import { asRecord, stringValue } from "./json.js"
import { detectProject } from "./project.js"

export interface DirectRunOptions {
  project: string
  module?: string
  device?: string
  product?: string
  buildMode?: string
  ability?: string
  uninstall?: boolean
  skipBuild?: boolean
  apply?: string
  hotreload?: string
  hotreloadApply?: string
  debugLine?: boolean
  signal?: AbortSignal
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
}

export interface DirectRunResult {
  project: string
  output: string
  provider: "direct"
  hap?: string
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

function bundleNameOf(root: string): string {
  const app = readJson5(join(root, "AppScope", "app.json5"))
  const bundleName = stringValue(asRecord(app?.app)?.bundleName)
  if (!bundleName) throw new HarmonyError("PROJECT_NOT_FOUND", `无法从 AppScope/app.json5 读取 bundleName：${root}`)
  return bundleName
}

function abilityOf(root: string, module: ModuleProfile): string {
  const profile = readJson5(join(resolve(root, module.srcPath), "src", "main", "module.json5"))
  const abilities = asRecord(profile?.module)?.abilities
  if (!Array.isArray(abilities)) return "EntryAbility"
  for (const ability of abilities) {
    const name = stringValue(asRecord(ability)?.name)
    if (name) return name
  }
  return "EntryAbility"
}

function findFiles(root: string, extension: string): string[] {
  if (!existsSync(root)) return []
  const result: string[] = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) result.push(...findFiles(path, extension))
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(extension)) result.push(path)
  }
  return result
}

export function findHap(root: string, moduleName: string, product = "default"): string | undefined {
  const module = modulesOf(root).find((item) => item.name === moduleName)
  if (!module) return undefined
  const outputs = join(resolve(root, module.srcPath), "build", product, "outputs")
  const files = findFiles(outputs, ".hap").sort((left, right) => {
    const signed = Number(right.includes("signed")) - Number(left.includes("signed"))
    return signed || right.localeCompare(left)
  })
  return files[0]
}

function connectedDevice(probe: HdcProbe, requested?: string): string {
  const devices = probe.devices.filter((device) => device.status === "Connected")
  if (requested) {
    const match = probe.devices.find((device) => device.serial === requested || device.name === requested)
    if (!match) {
      throw new HarmonyError("NO_DEVICE", `没有找到设备 ${requested}。可用设备：${probe.devices.map((device) => device.serial).join(", ") || "无"}`)
    }
    if (match.status !== "Connected") {
      throw new HarmonyError("COMMAND_FAILED", `设备 ${match.serial} 当前状态为 ${match.status}`)
    }
    return match.serial
  }
  if (!devices.length) {
    throw new HarmonyError("NO_DEVICE", "HDC 已找到，但没有已连接的 HarmonyOS 设备。请连接设备或启动模拟器。")
  }
  return devices[0].serial
}

/**
 * 常规 run：hvigor 构建，HDC 安装并启动。
 *
 * apply/hotreload 依赖 devecocli 的 quickfix/hot-reload 协议，不在直接路径中实现。
 */
export async function runDirect(options: DirectRunOptions): Promise<DirectRunResult> {
  if (options.apply || options.hotreload || options.hotreloadApply || options.debugLine) {
    throw new HarmonyError(
      "INVALID_ARGUMENT",
      "直接 run 不支持 --apply / --hotreload / --hotreload-apply / --debug-line；请改用 devecocli 后端。",
    )
  }
  const env = options.env ?? process.env
  const projectInfo = detectProject(options.project)
  const root = projectInfo.root
  const product = options.product ?? "default"
  const buildMode = options.buildMode ?? "debug"
  const modules = modulesOf(root)
  const requestedModule = options.module?.split("@")[0] || modules[0]?.name
  if (!requestedModule) throw new HarmonyError("PROJECT_NOT_FOUND", `工程没有可运行模块：${root}`)
  const module = modules.find((item) => item.name === requestedModule)
  if (!module) throw new HarmonyError("PROJECT_NOT_FOUND", `模块不存在：${requestedModule}`)

  const build = options.skipBuild
    ? undefined
    : await buildDirect({
        project: root,
        modules: [requestedModule],
        product,
        buildMode,
        signal: options.signal,
        env,
        timeoutMs: options.timeoutMs,
      })
  const hap = findHap(root, requestedModule, product)
  if (!hap) {
    throw new HarmonyError("PROJECT_NOT_FOUND", `没有找到构建产物 .hap：${requestedModule} (${product})`)
  }

  const probe = await hdcProbe({ env, signal: options.signal })
  const hdc = probe.executable?.path
  if (!hdc) throw new HarmonyError("HDC_NOT_FOUND", "找不到 HDC，无法安装或启动应用。")
  const serial = connectedDevice(probe, options.device)
  const bundleName = bundleNameOf(root)
  const ability = options.ability ?? abilityOf(root, module)
  const output: string[] = [build?.output ?? ""]

  if (options.uninstall) {
    const result = await runCommand(hdc, ["-t", serial, "uninstall", bundleName], {
      timeoutMs: 120_000,
      signal: options.signal,
      env,
      allowNonZero: true,
    })
    output.push(result.stdout + result.stderr)
  }
  const install = await runCommand(hdc, ["-t", serial, "install", "-r", hap], {
    timeoutMs: 5 * 60_000,
    signal: options.signal,
    env,
  })
  output.push(install.stdout + install.stderr)
  const start = await runCommand(
    hdc,
    ["-t", serial, "shell", "aa", "start", "-a", ability, "-b", bundleName],
    { timeoutMs: 120_000, signal: options.signal, env },
  )
  output.push(start.stdout + start.stderr)

  return {
    project: root,
    output: output.filter(Boolean).join("\n"),
    provider: "direct",
    hap,
  }
}
