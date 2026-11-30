import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs"
import { dirname, extname, join, resolve } from "node:path"
import { homedir } from "node:os"
import { findOnPath, runCommand, type RunResult } from "./command.js"
import { HarmonyError, toHarmonyError } from "./errors.js"
import { asArray, asRecord, parseJsonLoose, stringValue } from "./json.js"
import { imageSize } from "./image-size.js"
import { detectProject, type HarmonyProject } from "./project.js"
import { resolveDevEcoStudio, resolveDevEcoToolchain, type ResolvedDevEcoToolchain } from "./studio.js"
import { hdcProbe, type HdcProbe } from "./hdc.js"
import { harmonyDocsStatus } from "./docs.js"
import { readHarmonyConfig } from "./config.js"

export interface ResolvedDevecoCli {
  executable: string
  path: string
  source: "env" | "config" | "path" | "deveco-code" | "offline" | "candidate"
}

export interface DevecoCliOptions {
  executable?: string
  env?: NodeJS.ProcessEnv
  cwd?: string
  timeoutMs?: number
}

export interface DeviceInfo {
  serial: string
  status: string
  name?: string
  model?: string
  manufacturer?: string
  connection?: string
  kind?: string
  deviceType?: string
  apiVersion?: string
  osVersion?: string
  raw?: unknown
}

export interface ScreenshotResult {
  path: string
  device?: string
  width?: number
  height?: number
  bytes: number
  source: "devecocli" | "hdc"
}

export interface DevecoUiTarget {
  device?: string
  selector?: string
  id?: string
  window?: string
}

export interface DevecoUiFindInput extends DevecoUiTarget {
  selector: string
  all?: boolean
  timeoutMs?: number
  signal?: AbortSignal
}

export interface DevecoUiWaitInput extends DevecoUiTarget {
  selector?: string
  timeoutMs?: number
  disappear?: boolean
  signal?: AbortSignal
}

export interface DevecoUiPathInput {
  device?: string
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  start?: string
  end?: string
  speed?: number
  window?: string
  signal?: AbortSignal
}

function scriptPath(candidate: string): string {
  if (extname(candidate).toLowerCase() === ".js") return candidate
  return join(candidate, "cli.js")
}

function devecoCodeRoots(env: NodeJS.ProcessEnv): string[] {
  const roots: string[] = []
  const add = (value: string | undefined) => {
    if (value && existsSync(value)) roots.push(resolve(value))
  }
  add(env.DEVECO_CODE_HOME)
  for (const name of ["/opt/homebrew/lib/node_modules/@deveco/deveco-code", "/usr/local/lib/node_modules/@deveco/deveco-code"]) {
    add(name)
  }
  const home = env.HOME ?? homedir()
  for (const name of [
    join(home, ".npm-global", "lib", "node_modules", "@deveco", "deveco-code"),
    join(home, "Library", "pnpm", "global", "5", "node_modules", "@deveco", "deveco-code"),
    join(home, ".local", "share", "pnpm", "global", "5", "node_modules", "@deveco", "deveco-code"),
  ]) {
    add(name)
  }
  const launcher = findOnPath("deveco", env)
  if (launcher) {
    try {
      const real = resolve(launcher)
      const packageRoot = dirname(dirname(real))
      if (existsSync(join(packageRoot, "package.json"))) roots.push(packageRoot)
    } catch {
      // ignore
    }
  }
  return [...new Set(roots)]
}

function fromDevecoCode(root: string): string | undefined {
  const entry = join(root, "vendor", ".deveco-cli-entry")
  if (existsSync(entry)) {
    const value = readFileSync(entry, "utf8").trim()
    if (value && existsSync(value)) return value
  }
  const nested = join(root, "node_modules", "@deveco", "deveco-cli", "cli.js")
  if (existsSync(nested)) return nested
  return undefined
}

export function resolveDevecoCli(env: NodeJS.ProcessEnv = process.env): ResolvedDevecoCli | undefined {
  const envPath = env.DEVECO_CLI_PATH?.trim()
  if (envPath) {
    if (existsSync(envPath)) {
      const isFile = (() => {
        try {
          return statSync(envPath).isFile()
        } catch {
          return false
        }
      })()
      const candidate = isFile ? envPath : scriptPath(envPath)
      if (existsSync(candidate)) {
        return {
          executable: [".js", ".mjs", ".cjs"].includes(extname(candidate).toLowerCase()) ? process.execPath : candidate,
          path: candidate,
          source: "env",
        }
      }
    }
  }

  const configPath = readHarmonyConfig(env).config.devecoCliPath
  if (configPath) {
    const isFile = (() => {
      try {
        return statSync(configPath).isFile()
      } catch {
        return false
      }
    })()
    const candidate = isFile ? configPath : scriptPath(configPath)
    if (existsSync(candidate)) {
      return {
        executable: [".js", ".mjs", ".cjs"].includes(extname(candidate).toLowerCase()) ? process.execPath : candidate,
        path: candidate,
        source: "config",
      }
    }
  }

  const onPath = findOnPath("devecocli", env)
  if (onPath) return { executable: onPath, path: onPath, source: "path" }

  for (const root of devecoCodeRoots(env)) {
    const entry = fromDevecoCode(root)
    if (entry) return { executable: process.execPath, path: entry, source: "deveco-code" }
  }

  const offlineRoots = [
    join(env.HOME ?? homedir(), "Library", "Application Support", "DevEco Code Desktop"),
    join(env.HOME ?? homedir(), ".local", "share", "deveco", "offline"),
  ]
  for (const root of offlineRoots) {
    const candidate = join(root, "deveco-cli", "cli.js")
    if (existsSync(candidate)) return { executable: process.execPath, path: candidate, source: "offline" }
  }

  return undefined
}

function normalizeDevice(value: unknown): DeviceInfo | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const serial =
    stringValue(record.serial) ??
    stringValue(record.Serial) ??
    stringValue(record.target) ??
    stringValue(record.id)
  if (!serial) return undefined
  const device: DeviceInfo = {
    serial,
    status:
      stringValue(record.status) ??
      stringValue(record.state) ??
      (stringValue(record.kind) === "device" ? "Connected" : "unknown"),
    name: stringValue(record.name) ?? stringValue(record.deviceName),
    model: stringValue(record.model) ?? stringValue(record.productModel),
    manufacturer: stringValue(record.manufacturer),
    connection: stringValue(record.connection) ?? stringValue(record.connectType),
    apiVersion: stringValue(record.apiVersion) ?? stringValue(record.api),
    osVersion: stringValue(record.osVersion) ?? stringValue(record.version),
    raw: value,
  }
  const kind = stringValue(record.kind)
  const deviceType = stringValue(record.deviceType)
  if (kind) device.kind = kind
  if (deviceType) device.deviceType = deviceType
  return device
}

function appendUiTarget(args: string[], input: DevecoUiTarget): void {
  if (input.selector) args.push("--selector", input.selector)
  if (input.id) args.push("--id", input.id)
  if (input.window) args.push("--window", input.window)
  if (input.device) args.push("--device", input.device)
}

export class DevecoCli {
  readonly resolved: ResolvedDevecoCli
  readonly cwd: string
  readonly env: NodeJS.ProcessEnv
  readonly timeoutMs: number

  constructor(options: DevecoCliOptions = {}) {
    const resolved = options.executable
      ? {
          executable: [".js", ".mjs", ".cjs"].includes(extname(options.executable).toLowerCase())
            ? process.execPath
            : options.executable,
          path: options.executable,
          source: "candidate" as const,
        }
      : resolveDevecoCli(options.env)
    if (!resolved) {
      throw new HarmonyError(
        "EXECUTABLE_NOT_FOUND",
        "找不到 devecocli。请设置 DEVECO_CLI_PATH，或安装 @deveco/deveco-code / @deveco/deveco-cli。",
      )
    }
    this.resolved = resolved
    this.cwd = options.cwd ?? process.cwd()
    this.env = options.env ?? process.env
    this.timeoutMs = options.timeoutMs ?? 10 * 60_000
  }

  async run(args: readonly string[], options: { timeoutMs?: number; cwd?: string; signal?: AbortSignal; allowNonZero?: boolean } = {}): Promise<RunResult> {
    return await runCommand(this.resolved.path === this.resolved.executable ? this.resolved.executable : process.execPath, this.resolved.path === this.resolved.executable ? args : [this.resolved.path, ...args], {
      cwd: options.cwd ?? this.cwd,
      env: this.env,
      timeoutMs: options.timeoutMs ?? this.timeoutMs,
      signal: options.signal,
      allowNonZero: options.allowNonZero,
    })
  }

  async version(): Promise<string> {
    const result = await this.run(["--version"], { timeoutMs: 20_000 })
    return result.stdout.trim() || result.stderr.trim()
  }

  async deviceList(): Promise<DeviceInfo[]> {
    const result = await this.run(["device", "list", "--format", "json"], { timeoutMs: 60_000 })
    const parsed = parseJsonLoose(result.stdout)
    return asArray(parsed)
      .map(normalizeDevice)
      .filter((value): value is DeviceInfo => Boolean(value))
  }

  async screenshot(input: { device?: string; output: string }): Promise<ScreenshotResult> {
    let output = resolve(input.output)
    if (existsSync(output)) {
      const stat = statSync(output)
      if (stat.isDirectory()) output = join(output, `device-${Date.now()}.png`)
    }
    mkdirSync(dirname(output), { recursive: true })
    const args = ["ui", "screenshot", "--path", output]
    if (input.device) args.push("--device", input.device)
    await this.run(args, { timeoutMs: 90_000 })
    if (!existsSync(output)) {
      throw new HarmonyError("INVALID_OUTPUT", `devecocli 返回成功但截图不存在：${output}`)
    }
    const stat = statSync(output)
    const buffer = readFileSync(output)
    const size = imageSize(buffer)
    return {
      path: output,
      device: input.device,
      width: size?.width,
      height: size?.height,
      bytes: stat.size,
      source: "devecocli",
    }
  }

  async build(input: {
    project: string
    product?: string
    modules?: string[]
    buildMode?: string
    signingConfig?: string
    debugLine?: boolean
    clean?: boolean
    signal?: AbortSignal
  }): Promise<{ project: string; projectInfo: HarmonyProject; output: string }> {
    const projectInfo = detectProject(input.project)
    const args = input.clean ? ["build", "clean"] : ["build"]
    if (!input.clean) {
      if (input.product) args.push("--product", input.product)
      if (input.modules?.length) args.push("--modules", ...input.modules)
      if (input.buildMode) args.push("--build-mode", input.buildMode)
      if (input.signingConfig) args.push("--signing-config", input.signingConfig)
      if (input.debugLine) args.push("--debug-line")
    }
    const result = await this.run(args, {
      cwd: projectInfo.root,
      timeoutMs: 30 * 60_000,
      signal: input.signal,
    })
    return { project: projectInfo.root, projectInfo, output: result.stdout + result.stderr }
  }

  async runApp(input: {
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
  }): Promise<{ project: string; output: string }> {
    const projectInfo = detectProject(input.project)
    const args = ["run"]
    if (input.module) args.push("--module", input.module)
    if (input.device) args.push("--device", input.device)
    if (input.product) args.push("--product", input.product)
    if (input.buildMode) args.push("--build-mode", input.buildMode)
    if (input.ability) args.push("--ability", input.ability)
    if (input.uninstall) args.push("--uninstall")
    if (input.skipBuild) args.push("--skip-build")
    if (input.apply) args.push("--apply", input.apply)
    if (input.hotreload) {
      args.push("--hotreload")
      if (input.hotreload !== "start") args.push(input.hotreload)
    }
    if (input.hotreloadApply) args.push("--hotreload-apply", input.hotreloadApply)
    if (input.debugLine) args.push("--debug-line")
    const result = await this.run(args, {
      cwd: projectInfo.root,
      timeoutMs: 20 * 60_000,
      signal: input.signal,
    })
    return { project: projectInfo.root, output: result.stdout + result.stderr }
  }

  async log(input: {
    device?: string
    crash?: boolean
    level?: string
    bundleName?: string
    keyword?: string
    tail?: number
    from?: string
    to?: string
    signal?: AbortSignal
  }): Promise<{ output: string }> {
    const args = ["log"]
    if (input.device) args.push("--device", input.device)
    if (input.crash) args.push("--crash")
    if (input.level) args.push("--level", input.level)
    if (input.bundleName) args.push("--bundle-name", input.bundleName)
    if (input.keyword) args.push("--keyword", input.keyword)
    if (input.tail) args.push("--tail", String(input.tail))
    if (input.from) args.push("--from", input.from)
    if (input.to) args.push("--to", input.to)
    const result = await this.run(args, { timeoutMs: 90_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async docsSearch(keywords: string[], options: { catalog?: string; limit?: number; signal?: AbortSignal } = {}): Promise<unknown> {
    if (!keywords.length) throw new HarmonyError("INVALID_ARGUMENT", "docs search 至少需要一个关键词")
    const args = ["docs", "search", ...keywords, "--format", "json"]
    if (options.catalog) args.push("--catalog", options.catalog)
    if (options.limit) args.push("--limit", String(options.limit))
    const result = await this.run(args, { timeoutMs: 60_000, signal: options.signal })
    return parseJsonLoose(result.stdout)
  }

  async docsRead(documentId: string, options: { signal?: AbortSignal } = {}): Promise<string> {
    if (!documentId.trim()) throw new HarmonyError("INVALID_ARGUMENT", "documentId 不能为空")
    const result = await this.run(["docs", "read", documentId], { timeoutMs: 60_000, signal: options.signal })
    return result.stdout
  }

  async docsCatalog(options: { signal?: AbortSignal } = {}): Promise<unknown> {
    const result = await this.run(["docs", "catalog", "--format", "json"], {
      timeoutMs: 30_000,
      signal: options.signal,
    })
    return parseJsonLoose(result.stdout)
  }

  async checkArkts(input: { files?: string[]; project?: string; fix?: boolean; signal?: AbortSignal } = {}): Promise<{ output: string }> {
    const args = ["check", "arkts"]
    if (input.fix) args.push("--fix")
    if (input.project) args.push("--project", input.project)
    if (input.files?.length) args.push(...input.files)
    const result = await this.run(args, { timeoutMs: 10 * 60_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async checkLint(input: {
    path?: string
    fix?: boolean
    incremental?: boolean
    configPath?: string
    product?: string
    format?: "default" | "json" | "xml" | "html"
    outputPath?: string
    signal?: AbortSignal
  } = {}): Promise<{ output: string; report?: unknown }> {
    const args = ["check", "lint"]
    if (input.path) args.push(input.path)
    if (input.fix) args.push("--fix")
    if (input.incremental) args.push("--incremental")
    if (input.configPath) args.push("--config-path", input.configPath)
    if (input.product) args.push("--product", input.product)
    if (input.format) args.push("--format", input.format)
    if (input.outputPath) args.push("--output-path", input.outputPath)
    const result = await this.run(args, { timeoutMs: 10 * 60_000, signal: input.signal })
    const output = result.stdout + result.stderr
    let report: unknown
    if (input.format === "json") {
      try {
        report = parseJsonLoose(result.stdout)
      } catch {
        // 报告格式异常时保留原始输出。
      }
    }
    return { output, ...(report === undefined ? {} : { report }) }
  }

  async checkCompat(input: {
    files?: string[]
    modules?: string[]
    sourceVersion: string
    targetVersion: string
    format?: "default" | "json"
    outputPath?: string
    limit?: number
    signal?: AbortSignal
  }): Promise<{ output: string }> {
    if (!input.sourceVersion || !input.targetVersion) {
      throw new HarmonyError("INVALID_ARGUMENT", "check compat 需要 sourceVersion 和 targetVersion")
    }
    const args = [
      "check",
      "compat",
      ...(input.files ?? []),
      "--source-version",
      input.sourceVersion,
      "--target-version",
      input.targetVersion,
    ]
    if (input.modules?.length) args.push("--modules", ...input.modules)
    if (input.format) args.push("--format", input.format)
    if (input.outputPath) args.push("--output-path", input.outputPath)
    if (input.limit !== undefined) args.push("--limit", String(input.limit))
    const result = await this.run(args, { timeoutMs: 10 * 60_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async uiLayout(input: { device?: string; format?: "default" | "json"; signal?: AbortSignal } = {}): Promise<unknown> {
    const args = ["ui", "layout", "--format", input.format ?? "json"]
    if (input.device) args.push("--device", input.device)
    const result = await this.run(args, { timeoutMs: 60_000, signal: input.signal })
    return input.format === "default" ? result.stdout : parseJsonLoose(result.stdout)
  }

  async uiFind(input: DevecoUiFindInput): Promise<unknown> {
    if (!input.selector.trim()) throw new HarmonyError("INVALID_ARGUMENT", "selector 不能为空")
    const args = ["ui", "find", input.selector, "--format", "json"]
    if (input.all) args.push("--all")
    if (input.timeoutMs !== undefined) {
      if (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 0 || input.timeoutMs > 360_000) {
        throw new HarmonyError("INVALID_ARGUMENT", "timeoutMs 必须是 0..360000 的整数")
      }
      args.push("--timeout", String(input.timeoutMs))
    }
    if (input.window) args.push("--window", input.window)
    if (input.device) args.push("--device", input.device)
    const result = await this.run(args, { timeoutMs: 90_000, signal: input.signal })
    return parseJsonLoose(result.stdout)
  }

  async uiWait(input: DevecoUiWaitInput = {}): Promise<{ output: string }> {
    const args = ["ui", "wait"]
    if (input.selector) {
      args.push(input.selector)
      if (input.timeoutMs !== undefined) {
        if (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 0 || input.timeoutMs > 360_000) {
          throw new HarmonyError("INVALID_ARGUMENT", "timeoutMs 必须是 0..360000 的整数")
        }
        args.push(String(input.timeoutMs))
      }
      if (input.disappear) args.push("--disappear")
    } else if (input.timeoutMs !== undefined) {
      if (!Number.isInteger(input.timeoutMs) || input.timeoutMs < 0 || input.timeoutMs > 360_000) {
        throw new HarmonyError("INVALID_ARGUMENT", "timeoutMs 必须是 0..360000 的整数")
      }
      args.push(String(input.timeoutMs))
    }
    if (input.window) args.push("--window", input.window)
    if (input.device) args.push("--device", input.device)
    const result = await this.run(args, { timeoutMs: 90_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async uiClick(input: DevecoUiTarget & { x?: number; y?: number; signal?: AbortSignal }): Promise<{ output: string }> {
    const args = ["ui", "click"]
    if (input.x !== undefined || input.y !== undefined) {
      if (input.x === undefined || input.y === undefined) {
        throw new HarmonyError("INVALID_ARGUMENT", "x 和 y 必须同时提供")
      }
      args.push(String(input.x), String(input.y))
    }
    appendUiTarget(args, input)
    const result = await this.run(args, { timeoutMs: 60_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async uiText(input: DevecoUiTarget & { text: string; x?: number; y?: number; signal?: AbortSignal }): Promise<{ output: string }> {
    const args = ["ui", "text", input.text]
    if (input.x !== undefined && input.y !== undefined) args.push(String(input.x), String(input.y))
    appendUiTarget(args, input)
    const result = await this.run(args, { timeoutMs: 60_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async uiDoubleClick(input: DevecoUiTarget & { x?: number; y?: number; signal?: AbortSignal }): Promise<{ output: string }> {
    const args = ["ui", "doubleclick"]
    if (input.x !== undefined || input.y !== undefined) {
      if (input.x === undefined || input.y === undefined) {
        throw new HarmonyError("INVALID_ARGUMENT", "x 和 y 必须同时提供")
      }
      args.push(String(input.x), String(input.y))
    }
    appendUiTarget(args, input)
    const result = await this.run(args, { timeoutMs: 60_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async uiLongClick(input: DevecoUiTarget & { x?: number; y?: number; durationMs?: number; signal?: AbortSignal }): Promise<{ output: string }> {
    const args = ["ui", "longclick"]
    if (input.x !== undefined || input.y !== undefined) {
      if (input.x === undefined || input.y === undefined) {
        throw new HarmonyError("INVALID_ARGUMENT", "x 和 y 必须同时提供")
      }
      args.push(String(input.x), String(input.y))
    }
    if (input.durationMs !== undefined) {
      if (!Number.isInteger(input.durationMs) || input.durationMs < 500 || input.durationMs > 60_000) {
        throw new HarmonyError("INVALID_ARGUMENT", "durationMs 必须是 500..60000 的整数")
      }
      args.push("--duration", String(input.durationMs))
    }
    appendUiTarget(args, input)
    const result = await this.run(args, { timeoutMs: 90_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async uiSwipe(input: DevecoUiPathInput): Promise<{ output: string }> {
    const args = ["ui", "swipe"]
    if (input.start || input.end) {
      if (!input.start || !input.end) throw new HarmonyError("INVALID_ARGUMENT", "start 和 end 必须同时提供")
      args.push("--start", input.start, "--end", input.end)
    } else {
      const coords = [input.x1, input.y1, input.x2, input.y2]
      if (coords.some((value) => value === undefined)) {
        throw new HarmonyError("INVALID_ARGUMENT", "swipe 需要四个坐标，或同时提供 start/end selector")
      }
      args.push(...coords.map(String))
    }
    if (input.speed !== undefined) {
      if (!Number.isInteger(input.speed) || input.speed < 200 || input.speed > 40_000) {
        throw new HarmonyError("INVALID_ARGUMENT", "speed 必须是 200..40000 的整数")
      }
      args.push("--speed", String(input.speed))
    }
    if (input.window) args.push("--window", input.window)
    if (input.device) args.push("--device", input.device)
    const result = await this.run(args, { timeoutMs: 90_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async uiDrag(input: DevecoUiPathInput): Promise<{ output: string }> {
    const output = await this.runUiPath("drag", input)
    return output
  }

  async uiFling(input: {
    device?: string
    x1: number
    y1: number
    x2: number
    y2: number
    speed?: number
    signal?: AbortSignal
  }): Promise<{ output: string }> {
    const args = ["ui", "fling", String(input.x1), String(input.y1), String(input.x2), String(input.y2)]
    if (input.speed !== undefined) {
      if (!Number.isInteger(input.speed) || input.speed < 200 || input.speed > 40_000) {
        throw new HarmonyError("INVALID_ARGUMENT", "speed 必须是 200..40000 的整数")
      }
      args.push("--speed", String(input.speed))
    }
    if (input.device) args.push("--device", input.device)
    const result = await this.run(args, { timeoutMs: 90_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async uiDirFling(input: { device?: string; direction: "up" | "down" | "left" | "right"; signal?: AbortSignal }): Promise<{ output: string }> {
    const args = ["ui", "dircfling", input.direction]
    if (input.device) args.push("--device", input.device)
    const result = await this.run(args, { timeoutMs: 90_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async uiPressKey(input: { device?: string; keys: string[]; signal?: AbortSignal }): Promise<{ output: string }> {
    if (!input.keys.length || input.keys.length > 3) {
      throw new HarmonyError("INVALID_ARGUMENT", "press_key 需要 1..3 个按键")
    }
    for (const key of input.keys) {
      if (!/^[A-Za-z0-9_]+$/.test(key)) throw new HarmonyError("INVALID_ARGUMENT", `按键格式无效：${key}`)
    }
    const args = ["ui", "press_key", ...input.keys]
    if (input.device) args.push("--device", input.device)
    const result = await this.run(args, { timeoutMs: 60_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async emulatorList(input: { signal?: AbortSignal } = {}): Promise<unknown> {
    const result = await this.run(["emulator", "list", "--format", "json"], {
      timeoutMs: 60_000,
      signal: input.signal,
    })
    return parseJsonLoose(result.stdout)
  }

  async emulatorStart(input: {
    names: string[]
    hdcPort?: number
    bootMode?: "coldboot" | "snapshot" | "reset"
    noWindow?: boolean
    signal?: AbortSignal
  }): Promise<{ output: string }> {
    if (!input.names.length) throw new HarmonyError("INVALID_ARGUMENT", "emulator start 需要实例名称")
    const args = ["emulator", "start", ...input.names]
    if (input.hdcPort !== undefined) {
      if (!Number.isInteger(input.hdcPort) || input.hdcPort < 10_000 || input.hdcPort > 16_555) {
        throw new HarmonyError("INVALID_ARGUMENT", "hdcPort 必须是 10000..16555 的整数")
      }
      args.push("--hdcport", String(input.hdcPort))
    }
    if (input.bootMode) args.push("--boot-mode", input.bootMode)
    if (input.noWindow) args.push("--no-window")
    const result = await this.run(args, { timeoutMs: 10 * 60_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }

  async emulatorStop(input: { names: string[]; signal?: AbortSignal }): Promise<{ output: string }> {
    if (!input.names.length) throw new HarmonyError("INVALID_ARGUMENT", "emulator stop 需要实例名称")
    const result = await this.run(["emulator", "stop", ...input.names], {
      timeoutMs: 5 * 60_000,
      signal: input.signal,
    })
    return { output: result.stdout + result.stderr }
  }

  async authStatus(input: { signal?: AbortSignal } = {}): Promise<{ output: string; loggedIn: boolean }> {
    const result = await this.run(["auth", "status"], { timeoutMs: 30_000, signal: input.signal })
    const output = result.stdout + result.stderr
    return {
      output: output.trim(),
      loggedIn: !/not logged in|未登录/i.test(output),
    }
  }

  async signatureGenerate(input: {
    project: string
    force?: boolean
    teamId?: string
    product?: string
    type?: "debug" | "release"
    signal?: AbortSignal
  }): Promise<{ output: string }> {
    const projectInfo = detectProject(input.project)
    const args = ["signature", "generate"]
    if (input.force) args.push("--force")
    if (input.teamId) args.push("--team-id", input.teamId)
    if (input.product) args.push("--product", input.product)
    if (input.type) args.push("--type", input.type)
    const result = await this.run(args, {
      cwd: projectInfo.root,
      timeoutMs: 10 * 60_000,
      signal: input.signal,
    })
    return { output: result.stdout + result.stderr }
  }

  private async runUiPath(
    command: "drag",
    input: DevecoUiPathInput,
  ): Promise<{ output: string }> {
    const args = ["ui", command]
    if (input.start || input.end) {
      if (!input.start || !input.end) throw new HarmonyError("INVALID_ARGUMENT", "start 和 end 必须同时提供")
      args.push("--start", input.start, "--end", input.end)
    } else {
      const coords = [input.x1, input.y1, input.x2, input.y2]
      if (coords.some((value) => value === undefined)) {
        throw new HarmonyError("INVALID_ARGUMENT", `${command} 需要四个坐标，或同时提供 start/end selector`)
      }
      args.push(...coords.map(String))
    }
    if (input.speed !== undefined) {
      if (!Number.isInteger(input.speed) || input.speed < 200 || input.speed > 40_000) {
        throw new HarmonyError("INVALID_ARGUMENT", "speed 必须是 200..40000 的整数")
      }
      args.push("--speed", String(input.speed))
    }
    if (input.window) args.push("--window", input.window)
    if (input.device) args.push("--device", input.device)
    const result = await this.run(args, { timeoutMs: 90_000, signal: input.signal })
    return { output: result.stdout + result.stderr }
  }
}

export async function devecoDoctor(options: DevecoCliOptions & { project?: string; signal?: AbortSignal } = {}): Promise<{
  ok: boolean
  node: string
  cli?: { path: string; version: string; source: string }
  studio?: string
  toolchain?: ResolvedDevEcoToolchain
  hdc: HdcProbe
  docs: ReturnType<typeof harmonyDocsStatus>
  config: ReturnType<typeof readHarmonyConfig>
  project?: HarmonyProject
  errors: string[]
  warnings: string[]
}> {
  const errors: string[] = []
  const warnings: string[] = []
  const cwd = options.cwd ?? process.cwd()
  let cli: { path: string; version: string; source: string } | undefined
  try {
    const instance = new DevecoCli({ ...options, cwd })
    cli = { path: instance.resolved.path, version: await instance.version(), source: instance.resolved.source }
  } catch (error) {
    warnings.push(toHarmonyError(error, "EXECUTABLE_NOT_FOUND", "devecocli 可选后端不可用").message)
  }

  const env = options.env ?? process.env
  const studio = resolveDevEcoStudio(env)?.path
  let toolchain: ResolvedDevEcoToolchain | undefined
  try {
    toolchain = resolveDevEcoToolchain(env)
  } catch (error) {
    warnings.push(toHarmonyError(error, "EXECUTABLE_NOT_FOUND", "DevEco 工具链检查失败").message)
  }
  const hdc = await hdcProbe({ env, signal: options.signal })
  const docs = harmonyDocsStatus({ env })
  const config = readHarmonyConfig(env)
  warnings.push(...hdc.warnings, ...config.warnings)

  let project: HarmonyProject | undefined
  try {
    project = detectProject(options.project ?? cwd)
  } catch {
    // 当前目录不是工程不是错误
  }

  return {
    ok: hdc.state === "ready" || hdc.state === "no-device",
    node: process.version,
    cli,
    studio,
    toolchain,
    hdc,
    docs,
    config,
    project,
    errors,
    warnings,
  }
}
