import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs"
import { dirname, join, resolve } from "node:path"
import { homedir, tmpdir } from "node:os"
import { findOnPath, isExecutableFile, runCommand, runProcess, type RunResult } from "./command.js"
import { HarmonyError } from "./errors.js"
import { imageSize } from "./image-size.js"
import type { DeviceInfo, ScreenshotResult } from "./deveco-cli.js"
import { resolveDevEcoStudio } from "./studio.js"
import { readHarmonyConfig, type HarmonyConfig } from "./config.js"

export interface ResolvedHdc {
  path: string
  source: "env" | "config" | "path" | "sdk" | "studio" | "clt"
}

export type HdcState =
  | "ready"
  | "no-device"
  | "unauthorized"
  | "not-installed"
  | "broken"
  | "server-error"

export interface HdcCandidate {
  path: string
  source: ResolvedHdc["source"]
  exists: boolean
  executable: boolean
}

export interface HdcInstallHint {
  summary: string
  macos: string[]
  windows: string[]
  configure: string[]
}

export interface HdcProbe {
  state: HdcState
  executable?: ResolvedHdc & { version?: string }
  devices: DeviceInfo[]
  unauthorized: string[]
  candidates: HdcCandidate[]
  searched: string[]
  install: HdcInstallHint
  warnings: string[]
  error?: string
}

export interface HdcProbeOptions {
  env?: NodeJS.ProcessEnv
  config?: HarmonyConfig
  hdc?: ResolvedHdc
  signal?: AbortSignal
  includeSystemPaths?: boolean
  platform?: NodeJS.Platform
}

export interface HdcScreenshotInput {
  device?: string
  output: string
  env?: NodeJS.ProcessEnv
  config?: HarmonyConfig
  hdc?: ResolvedHdc
  signal?: AbortSignal
  includeSystemPaths?: boolean
  platform?: NodeJS.Platform
}

export interface HdcDeviceInput {
  device?: string
  env?: NodeJS.ProcessEnv
  config?: HarmonyConfig
  hdc?: ResolvedHdc
  signal?: AbortSignal
  includeSystemPaths?: boolean
  platform?: NodeJS.Platform
}

export interface HdcUiTextInput extends HdcDeviceInput {
  text: string
  x?: number
  y?: number
}

export interface HdcUiClickInput extends HdcDeviceInput {
  x: number
  y: number
}

export interface HdcUiInput extends HdcDeviceInput {
  args: string[]
}

export interface HdcDeviceCommand {
  args: string[]
  timeoutMs?: number
  allowNonZero?: boolean
}

export interface HdcDeviceBatchResult {
  device: DeviceInfo
  results: RunResult[]
}

export interface HdcLogInput extends HdcDeviceInput {
  crash?: boolean
  level?: string
  bundleName?: string
  keyword?: string
  tail?: number
  from?: string
  to?: string
}

export interface HdcBatteryInfo {
  charging: boolean
  plugged: boolean
  powered: boolean
  capacity?: number
  chargingStatus?: number
  pluggedType?: number
}

export interface HdcScreenTimeoutState {
  timeoutMs?: number
  overrideMs?: number
}

const HDC_INSTALL: HdcInstallHint = {
  summary: "HDC 随 HarmonyOS SDK 提供，不是单独 npm 包；请安装 DevEco Studio 或 DevEco Command Line Tools，并在 SDK Manager 安装 SDK。",
  macos: [
    "/Applications/DevEco-Studio*.app/Contents/sdk/default/hms/toolchains/hdc",
    "/Applications/DevEco-Studio*.app/Contents/sdk/default/openharmony/toolchains/hdc",
    "~/Library/OpenHarmony/Sdk/<api>/toolchains/hdc",
    "~/Library/Huawei/Sdk/<api>/toolchains/hdc",
  ],
  windows: [
    "C:\\Program Files\\Huawei\\DevEco Studio\\sdk\\default\\hms\\toolchains\\hdc.exe",
    "C:\\Program Files\\Huawei\\DevEco Studio\\sdk\\default\\openharmony\\toolchains\\hdc.exe",
    "%LOCALAPPDATA%\\OpenHarmony\\Sdk\\<api>\\toolchains\\hdc.exe",
    "%LOCALAPPDATA%\\Huawei\\Sdk\\<api>\\toolchains\\hdc.exe",
  ],
  configure: [
    "在 $DSH_HOME/plugin-data/dsh-harmony/config.json 设置 hdcPath（默认 ~/.dsh/...）",
    "export HDC_PATH=/path/to/hdc",
  ],
}

const CONNECTED = "Connected"
const OFFLINE = "Offline"
const UNAUTHORIZED = "Unauthorized"

function looksLikeHdcError(text: string): boolean {
  return /(connect server failed|failed to connect|cannot connect|connection refused|server.*not.*(start|running)|端口.*占用|无法连接)/i.test(text)
}

function envFor(options: HdcProbeOptions): NodeJS.ProcessEnv {
  return options.env ?? process.env
}

function platformFor(options: HdcProbeOptions): NodeJS.Platform {
  return options.platform ?? process.platform
}

function normalizePath(path: string): string {
  return resolve(path)
}

function addCandidate(
  result: Array<{ path: string; source: ResolvedHdc["source"] }>,
  seen: Set<string>,
  path: string | undefined,
  source: ResolvedHdc["source"],
  platform: NodeJS.Platform,
): void {
  if (!path) return
  const normalized = normalizePath(path)
  const key = platform === "win32" ? normalized.toLowerCase() : normalized
  if (seen.has(key)) return
  seen.add(key)
  result.push({ path: normalized, source })
}

function hdcSuffix(platform: NodeJS.Platform): string {
  return platform === "win32" ? ".exe" : ""
}

function addSdkCandidates(
  result: Array<{ path: string; source: ResolvedHdc["source"] }>,
  seen: Set<string>,
  root: string,
  source: ResolvedHdc["source"],
  platform: NodeJS.Platform,
): void {
  const suffix = hdcSuffix(platform)
  addCandidate(result, seen, join(root, "toolchains", `hdc${suffix}`), source, platform)
  addCandidate(result, seen, join(root, "openharmony", "toolchains", `hdc${suffix}`), source, platform)
  addCandidate(result, seen, join(root, "default", "hms", "toolchains", `hdc${suffix}`), source, platform)
  addCandidate(result, seen, join(root, "default", "openharmony", "toolchains", `hdc${suffix}`), source, platform)
}

function addStudioCandidates(
  result: Array<{ path: string; source: ResolvedHdc["source"] }>,
  seen: Set<string>,
  root: string,
  platform: NodeJS.Platform,
): void {
  const suffix = hdcSuffix(platform)
  const base = platform === "darwin" ? join(root, "Contents") : root
  addCandidate(result, seen, join(base, "toolchains", `hdc${suffix}`), "studio", platform)
  addSdkCandidates(result, seen, join(base, "sdk"), "studio", platform)
  addSdkCandidates(result, seen, join(root, "sdk"), "studio", platform)
}

function addCltCandidates(
  result: Array<{ path: string; source: ResolvedHdc["source"] }>,
  seen: Set<string>,
  root: string,
  platform: NodeJS.Platform,
): void {
  const suffix = hdcSuffix(platform)
  addCandidate(result, seen, join(root, "toolchains", `hdc${suffix}`), "clt", platform)
  addSdkCandidates(result, seen, join(root, "sdk"), "clt", platform)
  addSdkCandidates(result, seen, join(root, "Contents", "sdk"), "clt", platform)
}

function sdkRoots(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
  const home = env.HOME ?? homedir()
  const roots: string[] = []
  if (platform === "darwin") {
    roots.push(join(home, "Library", "OpenHarmony", "Sdk"))
    roots.push(join(home, "Library", "Huawei", "Sdk"))
  } else if (platform === "win32") {
    const local = env.LOCALAPPDATA ?? join(home, "AppData", "Local")
    const roaming = env.APPDATA ?? join(home, "AppData", "Roaming")
    roots.push(join(local, "OpenHarmony", "Sdk"))
    roots.push(join(local, "Huawei", "Sdk"))
    roots.push(join(roaming, "OpenHarmony", "Sdk"))
    roots.push(join(roaming, "Huawei", "Sdk"))
  } else {
    roots.push(join(home, ".local", "share", "OpenHarmony", "Sdk"))
    roots.push(join(home, ".local", "share", "Huawei", "Sdk"))
  }
  return roots
}

function versionedSdkPaths(root: string): string[] {
  const result: string[] = [join(root, "latest")]
  try {
    const versions = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }))
    for (const version of versions) result.push(join(root, version))
  } catch {
    // SDK 根目录不存在时仅保留 latest 候选
  }
  return result
}

export function hdcCandidates(
  env: NodeJS.ProcessEnv = process.env,
  config: HarmonyConfig = {},
  options: HdcProbeOptions = {},
): HdcCandidate[] {
  const platform = platformFor(options)
  const result: Array<{ path: string; source: ResolvedHdc["source"] }> = []
  const seen = new Set<string>()

  addCandidate(result, seen, env.HDC_PATH, "env", platform)
  addCandidate(result, seen, config.hdcPath, "config", platform)
  addCandidate(result, seen, findOnPath("hdc", env), "path", platform)

  for (const value of [env.DEVECO_SDK_HOME, env.OHOS_SDK_HOME, env.HOS_SDK_HOME]) {
    if (value) addSdkCandidates(result, seen, value, "sdk", platform)
  }

  for (const root of sdkRoots(env, platform)) {
    for (const directory of versionedSdkPaths(root)) {
      addSdkCandidates(result, seen, directory, "sdk", platform)
    }
  }

  const studio = resolveDevEcoStudio(env, {
    includeSystemPaths: options.includeSystemPaths,
    platform,
  })
  if (studio) addStudioCandidates(result, seen, studio.path, platform)

  if (env.DEVECO_CLI_CLT_PATH) {
    addCltCandidates(result, seen, env.DEVECO_CLI_CLT_PATH, platform)
  }

  return result.map((candidate) => ({
    ...candidate,
    exists: existsSync(candidate.path),
    executable: isExecutableFile(candidate.path),
  }))
}

export function resolveHdc(
  env: NodeJS.ProcessEnv = process.env,
  options: HdcProbeOptions = {},
): ResolvedHdc | undefined {
  if (options.hdc) return options.hdc
  const config = options.config ?? readHarmonyConfig(env).config
  const candidate = hdcCandidates(env, config, options).find((item) => item.executable)
  return candidate ? { path: candidate.path, source: candidate.source } : undefined
}

function firstLine(value: string): string | undefined {
  return (
    value
      .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
      .trim()
      .split(/\r?\n/)[0]
      ?.trim() || undefined
  )
}

function normalizeStatus(value: string | undefined): string {
  const normalized = value?.trim().toLowerCase()
  if (normalized === "offline") return OFFLINE
  if (normalized === "unauthorized") return UNAUTHORIZED
  return CONNECTED
}

function parseHdcTargets(output: string): { devices: DeviceInfo[]; empty: boolean } {
  const devices: DeviceInfo[] = []
  let empty = false
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    if (/^\[Empty\]/i.test(line) || /^empty\b/i.test(line)) {
      empty = true
      continue
    }
    if (looksLikeHdcError(line)) continue
    const fields = (line.includes("\t") ? line.split(/\t+/) : line.split(/\s+/))
      .map((field) => field.trim())
      .filter(Boolean)
    const serial = fields[0]
    if (!serial || serial.startsWith("[")) continue

    const statusField = fields.find((field) =>
      /^(connected|offline|unauthorized)$/i.test(field),
    )
    const connection = fields.find((field) =>
      /^(usb|tcp|wifi|wlan|uart)$/i.test(field),
    )
    const status = statusField ? normalizeStatus(statusField) : CONNECTED
    const name = fields
      .filter((field) => field !== serial && field !== statusField && field !== connection)
      .join(" ")
      .trim()
    const device: DeviceInfo = {
      serial,
      status,
      name: name || undefined,
      connection,
      raw: { fields },
    }
    devices.push(device)
  }
  return { devices, empty }
}

function stateFor(devices: DeviceInfo[]): HdcState {
  if (devices.some((device) => device.status === CONNECTED)) return "ready"
  if (devices.some((device) => device.status === UNAUTHORIZED)) return "unauthorized"
  return "no-device"
}

function installMessage(probe: HdcProbe): string {
  const parts = [probe.install.summary, ...probe.install.macos, ...probe.install.windows]
  if (probe.install.configure.length) {
    parts.push(`配置方式：${probe.install.configure.join("；")}`)
  }
  if (probe.warnings.length) parts.push(`配置警告：${probe.warnings.join("；")}`)
  return parts.join(" ")
}

function commandFailureMessage(probe: HdcProbe): string {
  return `HDC 已找到但无法使用：${probe.executable?.path ?? "unknown"}${probe.error ? `；${probe.error}` : ""}`
}

function unauthorizedMessage(probe: HdcProbe): string {
  const serials = probe.unauthorized.join(", ") || "unknown"
  return `HDC 找到设备但设备未授权：${serials}。请在设备上解锁并允许 USB 调试，然后重新插拔；必要时执行 hdc kill -r。`
}

function probeUnavailableMessage(probe: HdcProbe): string {
  switch (probe.state) {
    case "not-installed":
      return `找不到 HDC。${installMessage(probe)}`
    case "broken":
    case "server-error":
      return commandFailureMessage(probe)
    case "unauthorized":
      return unauthorizedMessage(probe)
    case "no-device":
      return "HDC 已找到，但没有已连接的 HarmonyOS 设备。请连接设备或启动模拟器，然后运行 hdc list targets -v。"
    case "ready":
      return ""
  }
}

function ensureProbeUsable(probe: HdcProbe): void {
  if (probe.state === "ready") return
  if (probe.state === "not-installed") {
    throw new HarmonyError("EXECUTABLE_NOT_FOUND", probeUnavailableMessage(probe), probe)
  }
  if (probe.state === "no-device") {
    throw new HarmonyError("NO_DEVICE", probeUnavailableMessage(probe), probe)
  }
  throw new HarmonyError("COMMAND_FAILED", probeUnavailableMessage(probe), probe)
}

function selectConnectedDevice(probe: HdcProbe, requested?: string): DeviceInfo {
  const devices = probe.devices.filter((device) => device.status === CONNECTED)
  if (requested) {
    const requestedLower = requested.toLowerCase()
    const match = probe.devices.find(
      (device) =>
        device.serial === requested ||
        device.name?.toLowerCase() === requestedLower,
    )
    if (!match) {
      throw new HarmonyError(
        "NO_DEVICE",
        `没有找到设备 ${requested}。可用设备：${probe.devices.map((device) => `${device.serial}(${device.status})`).join(", ") || "无"}`,
        probe,
      )
    }
    if (match.status !== CONNECTED) {
      throw new HarmonyError(
        "COMMAND_FAILED",
        `设备 ${match.serial} 当前状态为 ${match.status}，不能执行该操作。`,
        probe,
      )
    }
    return match
  }
  if (!devices.length) {
    throw new HarmonyError(
      probe.state === "unauthorized" ? "COMMAND_FAILED" : "NO_DEVICE",
      probeUnavailableMessage(probe),
      probe,
    )
  }
  return devices[0]
}

async function runHdc(
  hdcPath: string,
  args: readonly string[],
  options: HdcProbeOptions & { timeoutMs?: number; allowNonZero?: boolean } = {},
): Promise<Awaited<ReturnType<typeof runCommand>>> {
  return await runCommand(hdcPath, args, {
    timeoutMs: options.timeoutMs ?? 20_000,
    allowNonZero: options.allowNonZero,
    signal: options.signal,
    env: envFor(options),
  })
}

export async function hdcProbe(options: HdcProbeOptions = {}): Promise<HdcProbe> {
  const env = envFor(options)
  const configResult = options.config
    ? { config: options.config, warnings: [] as string[] }
    : readHarmonyConfig(env)
  const candidates = hdcCandidates(env, configResult.config, options)
  const warnings = [...configResult.warnings]
  const selected = options.hdc ?? candidates.find((candidate) => candidate.executable)
  const base = {
    candidates,
    searched: candidates.map((candidate) => candidate.path),
    install: HDC_INSTALL,
    warnings,
  }

  if (env.HDC_PATH && !candidates.some((candidate) => candidate.source === "env" && candidate.executable)) {
    warnings.push(`HDC_PATH 不存在或不可执行：${env.HDC_PATH}`)
  }
  if (
    configResult.config.hdcPath &&
    !candidates.some((candidate) => candidate.source === "config" && candidate.executable)
  ) {
    warnings.push(`配置的 hdcPath 不存在或不可执行：${configResult.config.hdcPath}`)
  }

  if (!selected) {
    return {
      ...base,
      state: "not-installed",
      devices: [],
      unauthorized: [],
    }
  }

  const executable: ResolvedHdc & { version?: string } = {
    path: selected.path,
    source: selected.source,
  }
  let version: string | undefined
  try {
    const result = await runHdc(selected.path, ["version"], {
      ...options,
      timeoutMs: 15_000,
      allowNonZero: true,
    })
    if (result.code !== 0) {
      return {
        ...base,
        state: "broken",
        executable,
        devices: [],
        unauthorized: [],
        error: (result.stderr || result.stdout).trim() || `hdc version 退出码 ${result.code}`,
      }
    }
    version = firstLine(result.stdout || result.stderr)
    if (!version) {
      return {
        ...base,
        state: "broken",
        executable,
        devices: [],
        unauthorized: [],
        error: "hdc version 没有返回版本信息",
      }
    }
    executable.version = version
  } catch (error) {
    return {
      ...base,
      state: "broken",
      executable,
      devices: [],
      unauthorized: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }

  let verbose: Awaited<ReturnType<typeof runCommand>>
  try {
    verbose = await runHdc(selected.path, ["list", "targets", "-v"], {
      ...options,
      timeoutMs: 20_000,
      allowNonZero: true,
    })
  } catch (error) {
    return {
      ...base,
      state: "server-error",
      executable,
      devices: [],
      unauthorized: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }

  let parsed = parseHdcTargets(verbose.stdout)
  if (
    verbose.code !== 0 ||
    (looksLikeHdcError(verbose.stdout || verbose.stderr) && !parsed.devices.length) ||
    (!parsed.devices.length && !parsed.empty && !verbose.stdout.trim())
  ) {
    let plain: Awaited<ReturnType<typeof runCommand>>
    try {
      plain = await runHdc(selected.path, ["list", "targets"], {
        ...options,
        timeoutMs: 20_000,
        allowNonZero: true,
      })
    } catch (error) {
      return {
        ...base,
        state: "server-error",
        executable,
        devices: [],
        unauthorized: [],
        error: error instanceof Error ? error.message : String(error),
      }
    }
    if (plain.code !== 0 || (looksLikeHdcError(plain.stdout || plain.stderr) && !parseHdcTargets(plain.stdout).devices.length)) {
      return {
        ...base,
        state: "server-error",
        executable,
        devices: [],
        unauthorized: [],
        error: (plain.stderr || plain.stdout || verbose.stderr || verbose.stdout).trim(),
      }
    }
    parsed = parseHdcTargets(plain.stdout)
  }

  const unauthorized = parsed.devices
    .filter((device) => device.status === UNAUTHORIZED)
    .map((device) => device.serial)
  return {
    ...base,
    state: stateFor(parsed.devices),
    executable,
    devices: parsed.devices,
    unauthorized,
  }
}

export async function hdcVersion(
  hdcPath?: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  const path = hdcPath ?? resolveHdc(env)?.path
  if (!path || !isExecutableFile(path)) return undefined
  try {
    const result = await runCommand(path, ["version"], {
      timeoutMs: 15_000,
      allowNonZero: true,
      env,
    })
    return result.code === 0 ? firstLine(result.stdout || result.stderr) : undefined
  } catch {
    return undefined
  }
}

export async function hdcDeviceList(options: HdcProbeOptions = {}): Promise<DeviceInfo[]> {
  const probe = await hdcProbe(options)
  if (probe.state === "not-installed") {
    throw new HarmonyError("EXECUTABLE_NOT_FOUND", probeUnavailableMessage(probe), probe)
  }
  if (probe.state === "broken" || probe.state === "server-error") {
    throw new HarmonyError("COMMAND_FAILED", probeUnavailableMessage(probe), probe)
  }
  return probe.devices
}

function nowMillis(): number {
  return Date.now()
}

export async function hdcScreenshot(input: HdcScreenshotInput): Promise<ScreenshotResult> {
  const probe = await hdcProbe({
    env: input.env,
    config: input.config,
    hdc: input.hdc,
    signal: input.signal,
    includeSystemPaths: input.includeSystemPaths,
    platform: input.platform,
  })
  ensureProbeUsable(probe)
  const device = selectConnectedDevice(probe, input.device)
  const hdcPath = probe.executable?.path
  if (!hdcPath) throw new HarmonyError("EXECUTABLE_NOT_FOUND", probeUnavailableMessage(probe), probe)

  const stamp = nowMillis()
  let output = resolve(input.output)
  if (existsSync(output)) {
    const stat = statSync(output)
    if (stat.isDirectory()) output = join(output, `device-${stamp}.jpeg`)
  }
  mkdirSync(dirname(output), { recursive: true })
  const remote = `/data/local/tmp/dsh-harmony-${stamp}.jpeg`
  try {
    await runHdc(hdcPath, ["-t", device.serial, "shell", "snapshot_display", "-f", remote], {
      env: input.env,
      signal: input.signal,
      timeoutMs: 20_000,
    })
    await runHdc(hdcPath, ["-t", device.serial, "file", "recv", remote, output], {
      env: input.env,
      signal: input.signal,
      timeoutMs: 20_000,
    })
    const buffer = readFileSync(output)
    const size = imageSize(buffer)
    return {
      path: output,
      device: device.serial,
      width: size?.width,
      height: size?.height,
      bytes: statSync(output).size,
      source: "hdc",
    }
  } finally {
    await runProcess(hdcPath, ["-t", device.serial, "shell", "rm", "-f", remote], {
      timeoutMs: 8_000,
      env: envFor({ env: input.env }),
    }).catch(() => undefined)
  }
}

async function prepareDevice(
  input: HdcDeviceInput,
): Promise<{ probe: HdcProbe; hdcPath: string; device: DeviceInfo }> {
  const probe = await hdcProbe({
    env: input.env,
    config: input.config,
    hdc: input.hdc,
    signal: input.signal,
    includeSystemPaths: input.includeSystemPaths,
    platform: input.platform,
  })
  ensureProbeUsable(probe)
  const hdcPath = probe.executable?.path
  if (!hdcPath) throw new HarmonyError("EXECUTABLE_NOT_FOUND", probeUnavailableMessage(probe), probe)
  return { probe, hdcPath, device: selectConnectedDevice(probe, input.device) }
}

/**
 * 在同一个已校验设备上批量执行 HDC 命令。
 *
 * 该接口只供 core 的设备/应用适配层使用；调用方必须自己生成受控参数，
 * 不能让模型直接传入原始 HDC argv。
 */
export async function hdcDeviceBatch(
  input: HdcDeviceInput,
  commands: HdcDeviceCommand[],
): Promise<HdcDeviceBatchResult> {
  const { hdcPath, device } = await prepareDevice(input)
  const results: RunResult[] = []
  for (const command of commands) {
    results.push(
      await runHdc(hdcPath, ["-t", device.serial, ...command.args], {
        env: input.env,
        signal: input.signal,
        timeoutMs: command.timeoutMs ?? 60_000,
        allowNonZero: command.allowNonZero,
      }),
    )
  }
  return { device, results }
}

export async function hdcUiLayout(input: HdcDeviceInput = {}): Promise<unknown> {
  const { hdcPath, device } = await prepareDevice(input)
  const directory = mkdtempSync(join(tmpdir(), "dsh-harmony-hdc-layout-"))
  const local = join(directory, "layout.json")
  const stamp = nowMillis()
  const remote = `/data/local/tmp/dsh-harmony-layout-${stamp}.json`
  try {
    await runHdc(hdcPath, ["-t", device.serial, "shell", "uitest", "dumpLayout", "-p", remote], {
      env: input.env,
      signal: input.signal,
      timeoutMs: 60_000,
    })
    await runHdc(hdcPath, ["-t", device.serial, "file", "recv", remote, local], {
      env: input.env,
      signal: input.signal,
      timeoutMs: 30_000,
    })
    let text: string
    try {
      text = readFileSync(local, "utf8")
    } catch (error) {
      throw new HarmonyError("INVALID_OUTPUT", `无法读取 HDC UI 布局文件：${local}`, error)
    }
    try {
      return JSON.parse(text)
    } catch (error) {
      throw new HarmonyError("INVALID_OUTPUT", "HDC UI 布局不是有效 JSON", { text, error })
    }
  } finally {
    await runProcess(hdcPath, ["-t", device.serial, "shell", "rm", "-f", remote], {
      timeoutMs: 8_000,
      env: envFor({ env: input.env }),
    }).catch(() => undefined)
    rmSync(directory, { recursive: true, force: true })
  }
}

/**
 * 执行一个已经校验过的 `uitest uiInput` 子命令。
 *
 * 该接口只供 core 内部的 UI 动作层使用，不直接暴露成 DSH 工具；参数仍需由
 * 调用方完成坐标、按键和 selector 解析，避免把原始 HDC 命令交给模型。
 */
export async function hdcUiInput(input: HdcUiInput): Promise<{ output: string }> {
  if (!input.args.length) throw new HarmonyError("INVALID_ARGUMENT", "uiInput 参数不能为空")
  const { hdcPath, device } = await prepareDevice(input)
  const result = await runHdc(
    hdcPath,
    ["-t", device.serial, "shell", "uitest", "uiInput", ...input.args],
    { env: input.env, signal: input.signal, timeoutMs: 60_000 },
  )
  return { output: result.stdout + result.stderr }
}

function assertCoordinate(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new HarmonyError("INVALID_ARGUMENT", `${name} 必须是非负整数`)
  }
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

function shellText(value: string): string {
  const encoded = Buffer.from(value, "utf8").toString("base64")
  return `"$(printf '%s' '${encoded}' | base64 -d)"`
}

export async function hdcUiClick(input: HdcUiClickInput): Promise<{ output: string }> {
  assertCoordinate(input.x, "x")
  assertCoordinate(input.y, "y")
  const { hdcPath, device } = await prepareDevice(input)
  const result = await runHdc(
    hdcPath,
    ["-t", device.serial, "shell", "uitest", "uiInput", "click", String(input.x), String(input.y)],
    { env: input.env, signal: input.signal, timeoutMs: 60_000 },
  )
  return { output: result.stdout + result.stderr }
}

export async function hdcUiText(input: HdcUiTextInput): Promise<{ output: string }> {
  if (!input.text) throw new HarmonyError("INVALID_ARGUMENT", "text 不能为空")
  const hasX = input.x !== undefined
  const hasY = input.y !== undefined
  if (hasX !== hasY) throw new HarmonyError("INVALID_ARGUMENT", "x 和 y 必须同时提供")
  if (hasX && hasY) {
    assertCoordinate(input.x as number, "x")
    assertCoordinate(input.y as number, "y")
  }
  const text = shellText(input.text)
  const args = hasX
    ? ["inputText", String(input.x), String(input.y), text]
    : ["text", text]
  const result = await hdcUiInput({ ...input, args })
  return result
}

function numberField(text: string, name: string): number | undefined {
  const match = text.match(new RegExp(`\\b${name}\\s*[:=]\\s*(-?\\d+)`, "i"))
  if (!match) return undefined
  const value = Number(match[1])
  return Number.isFinite(value) ? value : undefined
}

export async function hdcBatteryInfo(input: HdcDeviceInput = {}): Promise<HdcBatteryInfo> {
  const { hdcPath, device } = await prepareDevice(input)
  const result = await runHdc(
    hdcPath,
    ["-t", device.serial, "shell", "hidumper -s BatteryService -a -i"],
    { env: input.env, signal: input.signal, timeoutMs: 20_000 },
  )
  const text = result.stdout + result.stderr
  const chargingStatus = numberField(text, "chargingStatus")
  const pluggedType = numberField(text, "pluggedType")
  const capacity = numberField(text, "capacity")
  const plugged = (pluggedType ?? 0) > 0
  const charging = (chargingStatus ?? 0) > 0
  return {
    charging,
    plugged,
    powered: plugged || charging,
    ...(capacity === undefined ? {} : { capacity }),
    ...(chargingStatus === undefined ? {} : { chargingStatus }),
    ...(pluggedType === undefined ? {} : { pluggedType }),
  }
}

export async function hdcScreenTimeoutState(input: HdcDeviceInput = {}): Promise<HdcScreenTimeoutState> {
  const { hdcPath, device } = await prepareDevice(input)
  const result = await runHdc(
    hdcPath,
    ["-t", device.serial, "shell", "hidumper -s PowerManagerService -a -s"],
    { env: input.env, signal: input.signal, timeoutMs: 20_000 },
  )
  const text = result.stdout + result.stderr
  const timeoutMs = numberField(text, "Timeout")
  const overrideMs = numberField(text, "OverrideTimeout")
  return {
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(overrideMs === undefined ? {} : { overrideMs }),
  }
}

function screenTimeoutFailure(action: string, output: string): HarmonyError | undefined {
  if (!/(failed|error!)/i.test(output)) return undefined
  return new HarmonyError("COMMAND_FAILED", `${action}失败：${output.trim() || "设备未接受命令"}`)
}

export async function hdcOverrideScreenTimeout(
  milliseconds: number,
  input: HdcDeviceInput = {},
): Promise<void> {
  if (!Number.isInteger(milliseconds) || milliseconds <= 0 || milliseconds > 2_147_483_647) {
    throw new HarmonyError("INVALID_ARGUMENT", "屏幕熄屏覆盖时间必须是 1..2147483647 毫秒")
  }
  const { hdcPath, device } = await prepareDevice(input)
  const result = await runHdc(
    hdcPath,
    ["-t", device.serial, "shell", `power-shell timeout -o ${milliseconds}`],
    { env: input.env, signal: input.signal, timeoutMs: 20_000 },
  )
  const output = result.stdout + result.stderr
  const failure = screenTimeoutFailure("覆盖屏幕熄屏时间", output)
  if (failure) throw failure
}

export async function hdcRestoreScreenTimeout(input: HdcDeviceInput = {}): Promise<void> {
  const { hdcPath, device } = await prepareDevice(input)
  const result = await runHdc(
    hdcPath,
    ["-t", device.serial, "shell", "power-shell timeout -r"],
    { env: input.env, signal: input.signal, timeoutMs: 20_000 },
  )
  const output = result.stdout + result.stderr
  const failure = screenTimeoutFailure("恢复屏幕熄屏时间", output)
  if (failure) throw failure
}

function parseRelativeSeconds(value: string, name: string): number {
  const match = value.trim().match(/^(\d+(?:\.\d+)?)([smh]?)$/i)
  if (!match) {
    throw new HarmonyError("INVALID_ARGUMENT", `${name} 必须是 30s、5m 或 120 这样的时间偏移`)
  }
  const amount = Number(match[1])
  const unit = (match[2] || "s").toLowerCase()
  const multiplier = unit === "h" ? 3600 : unit === "m" ? 60 : 1
  return amount * multiplier
}

function filterHilog(output: string, input: HdcLogInput): string {
  let lines = output.split(/\r?\n/)
  if (input.from || input.to) {
    const now = Date.now()
    const fromSeconds = input.from ? parseRelativeSeconds(input.from, "from") : undefined
    const toSeconds = input.to ? parseRelativeSeconds(input.to, "to") : undefined
    if (fromSeconds !== undefined && toSeconds !== undefined && fromSeconds < toSeconds) {
      throw new HarmonyError("INVALID_ARGUMENT", "from 必须大于或等于 to")
    }
    const lower = fromSeconds === undefined ? undefined : now - fromSeconds * 1000
    const upper = toSeconds === undefined ? now : now - toSeconds * 1000
    lines = lines.filter((line) => {
      const timestamp = line.match(/^(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\.(\d{3})/)
      if (!timestamp) return true
      const date = new Date(
        new Date(now).getFullYear(),
        Number(timestamp[1]) - 1,
        Number(timestamp[2]),
        Number(timestamp[3]),
        Number(timestamp[4]),
        Number(timestamp[5]),
        Number(timestamp[6]),
      )
      let time = date.getTime()
      if (time > now + 24 * 60 * 60 * 1000) {
        date.setFullYear(date.getFullYear() - 1)
        time = date.getTime()
      }
      return (lower === undefined || time >= lower) && time <= upper
    })
  }
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  while (lines.length && !lines[0].trim()) lines.shift()
  if (input.tail !== undefined) {
    if (!Number.isInteger(input.tail) || input.tail <= 0) {
      throw new HarmonyError("INVALID_ARGUMENT", "tail 必须是正整数")
    }
    lines = lines.slice(-input.tail)
  }
  return lines.join("\n").trim()
}

async function hdcCrashLog(
  hdcPath: string,
  device: DeviceInfo,
  input: HdcDeviceInput,
): Promise<{ output: string }> {
  const listing = await runHdc(
    hdcPath,
    ["-t", device.serial, "shell", "ls -t /data/log/faultlog/faultlogger"],
    { env: input.env, signal: input.signal, timeoutMs: 20_000, allowNonZero: true },
  )
  const filename = firstLine(listing.stdout)
  if (!filename || !/^[A-Za-z0-9_.-]+$/.test(filename)) {
    return { output: "" }
  }
  const result = await runHdc(
    hdcPath,
    ["-t", device.serial, "shell", `cat ${shellQuote(`/data/log/faultlog/faultlogger/${filename}`)}`],
    { env: input.env, signal: input.signal, timeoutMs: 60_000 },
  )
  return { output: result.stdout + result.stderr }
}

function validateLogFilters(input: HdcLogInput): void {
  if (input.tail !== undefined && (!Number.isInteger(input.tail) || input.tail <= 0)) {
    throw new HarmonyError("INVALID_ARGUMENT", "tail 必须是正整数")
  }
  const fromSeconds = input.from ? parseRelativeSeconds(input.from, "from") : undefined
  const toSeconds = input.to ? parseRelativeSeconds(input.to, "to") : undefined
  if (fromSeconds !== undefined && toSeconds !== undefined && fromSeconds < toSeconds) {
    throw new HarmonyError("INVALID_ARGUMENT", "from 必须大于或等于 to")
  }
}

export async function hdcLog(input: HdcLogInput): Promise<{ output: string }> {
  validateLogFilters(input)
  const { hdcPath, device } = await prepareDevice(input)
  if (input.crash) return await hdcCrashLog(hdcPath, device, input)

  const parts = ["hilog", "-x"]
  if (input.level) {
    if (!/^[DIWEF]$/i.test(input.level)) {
      throw new HarmonyError("INVALID_ARGUMENT", "level 必须是 D、I、W、E 或 F")
    }
    parts.push("-L", input.level.toUpperCase())
  }
  if (input.bundleName) {
    if (!/^[A-Za-z0-9_.]+$/.test(input.bundleName)) {
      throw new HarmonyError("INVALID_ARGUMENT", "bundleName 格式无效")
    }
    const pidResult = await runHdc(
      hdcPath,
      ["-t", device.serial, "shell", "pidof", input.bundleName],
      { env: input.env, signal: input.signal, timeoutMs: 20_000, allowNonZero: true },
    )
    const pid = firstLine(pidResult.stdout)?.split(/\s+/)[0]
    if (pidResult.code !== 0 || !pid) {
      throw new HarmonyError(
        "COMMAND_FAILED",
        `没有找到正在运行的 bundle：${input.bundleName}。请先在设备上启动应用。`,
      )
    }
    parts.push("-P", pid)
  }
  if (input.keyword) {
    parts.push("-e", shellQuote(input.keyword))
  }

  const result = await runHdc(hdcPath, ["-t", device.serial, "shell", parts.join(" ")], {
    env: input.env,
    signal: input.signal,
    timeoutMs: 90_000,
  })
  return { output: filterHilog(result.stdout + result.stderr, input) }
}
