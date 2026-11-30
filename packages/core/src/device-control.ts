import { existsSync, mkdirSync, statSync } from "node:fs"
import { extname, isAbsolute, relative, resolve, sep } from "node:path"
import { randomBytes } from "node:crypto"
import { HarmonyError } from "./errors.js"
import {
  hdcDeviceBatch,
  type HdcDeviceCommand,
  type HdcDeviceInput,
} from "./hdc.js"
import { asArray, asRecord, parseJsonLoose, stringValue } from "./json.js"
import type { DeviceInfo } from "./deveco-cli.js"

export interface HarmonyDeviceDetails extends DeviceInfo {
  brand?: string
  model?: string
  productName?: string
  deviceType?: string
  apiVersion?: string
  osVersion?: string
  softwareVersion?: string
}

export interface HarmonyAppSummary {
  bundleName: string
  label?: string
}

export interface HarmonyAppInfo extends HarmonyAppSummary {
  versionName?: string
  versionCode?: string
  apiVersion?: string
  targetApiVersion?: string
  systemApp?: boolean
  enabled?: boolean
  entryModuleName?: string
  mainAbility?: string
  modules: string[]
}

export interface HarmonyForegroundApp {
  bundleName: string
  abilityName?: string
  state?: string
}

export interface AppListResult {
  device: DeviceInfo
  apps: HarmonyAppSummary[]
  total: number
}

const PARAM_COMMANDS = [
  "const.product.model",
  "const.product.name",
  "const.product.brand",
  "const.product.devicetype",
  "const.ohos.apiversion",
  "const.ohos.fullname",
  "const.product.software.version",
]

function firstLine(value: string): string | undefined {
  const line = value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find(Boolean)
  return line && !/^error:/i.test(line) ? line : undefined
}

function quoteShell(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

function assertBundleName(value: string): string {
  const bundle = value.trim()
  if (
    bundle.length < 3 ||
    bundle.length > 128 ||
    bundle.includes("..") ||
    !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(bundle)
  ) {
    throw new HarmonyError("INVALID_ARGUMENT", `bundleName 格式无效：${value}`)
  }
  return bundle
}

function assertAction(value: string): string {
  const action = value.trim()
  if (!/^[A-Za-z0-9_.:-]+$/.test(action)) {
    throw new HarmonyError("INVALID_ARGUMENT", `action 格式无效：${value}`)
  }
  return action
}

function commandResult(
  result: Awaited<ReturnType<typeof hdcDeviceBatch>>["results"][number],
): string {
  return result.stdout + result.stderr
}

export async function deviceDetails(input: HdcDeviceInput = {}): Promise<HarmonyDeviceDetails> {
  const batch = await hdcDeviceBatch(
    input,
    PARAM_COMMANDS.map((key) => ({
      args: ["shell", `param get ${key}`],
      timeoutMs: 15_000,
      allowNonZero: true,
    })),
  )
  const values = new Map(
    PARAM_COMMANDS.map((key, index) => [key, firstLine(commandResult(batch.results[index]))]),
  )
  return {
    ...batch.device,
    brand: values.get("const.product.brand"),
    model: values.get("const.product.model"),
    productName: values.get("const.product.name"),
    deviceType: values.get("const.product.devicetype"),
    apiVersion: values.get("const.ohos.apiversion"),
    osVersion: values.get("const.ohos.fullname"),
    softwareVersion: values.get("const.product.software.version"),
  }
}

export async function listApps(
  input: HdcDeviceInput & { filter?: string; limit?: number } = {},
): Promise<AppListResult> {
  const batch = await hdcDeviceBatch(input, [{
    args: ["shell", "bm dump -a -l"],
    timeoutMs: 60_000,
  }])
  const parsed = parseJsonLoose(commandResult(batch.results[0]))
  const items = asArray(parsed)
    .map((item) => {
      const record = asRecord(item)
      const bundleName = stringValue(record?.bundleName)
      if (!bundleName) return undefined
      return {
        bundleName,
        ...(stringValue(record?.label) ? { label: stringValue(record?.label) } : {}),
      }
    })
    .filter((item): item is HarmonyAppSummary => Boolean(item))
  const filter = input.filter?.trim().toLocaleLowerCase()
  const filtered = filter
    ? items.filter(
        (item) =>
          item.bundleName.toLocaleLowerCase().includes(filter) ||
          item.label?.toLocaleLowerCase().includes(filter),
      )
    : items
  const limit = input.limit ?? 200
  if (!Number.isInteger(limit) || limit < 1 || limit > 2_000) {
    throw new HarmonyError("INVALID_ARGUMENT", "limit 必须是 1..2000 的整数")
  }
  return {
    device: batch.device,
    apps: filtered.slice(0, limit),
    total: filtered.length,
  }
}

export async function appInfo(
  input: HdcDeviceInput & { bundleName: string },
): Promise<HarmonyAppInfo> {
  const bundleName = assertBundleName(input.bundleName)
  const batch = await hdcDeviceBatch(input, [{
    args: ["shell", `bm dump -n ${bundleName}`],
    timeoutMs: 60_000,
  }])
  const parsed = parseJsonLoose(commandResult(batch.results[0]))
  const record = asRecord(parsed)
  const application = asRecord(record?.applicationInfo)
  const modules = Array.isArray(record?.hapModuleInfos)
    ? record.hapModuleInfos
        .map((item) => stringValue(asRecord(item)?.moduleName))
        .filter((item): item is string => Boolean(item))
    : []
  const firstHap = asRecord(asArray(record?.hapModuleInfos)[0])
  const abilities = Array.isArray(firstHap?.abilityInfos) ? firstHap.abilityInfos : []
  const abilityRecords = abilities.map((item) => asRecord(item)).filter((item): item is Record<string, unknown> => Boolean(item))
  const mainAbility =
    abilityRecords.find((item) => {
      const skills = Array.isArray(item.skills) ? item.skills : []
      return skills.some((skill) => {
        const entities = asRecord(skill)?.entities
        return Array.isArray(entities) && entities.includes("entity.system.home")
      })
    })?.name ??
    abilityRecords.find((item) => {
      const name = stringValue(item.name)
      return item.isLauncherAbility === true || (name ? /(?:^|\.)MainAbility$/i.test(name) : false)
    })?.name ??
    abilityRecords.find((item) => item.visible === true)?.name
  const normalizedMainAbility = stringValue(mainAbility)
  return {
    bundleName: stringValue(record?.name) ?? bundleName,
    ...(stringValue(application?.label) ? { label: stringValue(application?.label) } : {}),
    versionName: stringValue(application?.versionName),
    versionCode: stringValue(application?.versionCode),
    apiVersion: stringValue(application?.apiTargetVersion) ?? stringValue(application?.apiCompatibleVersion),
    targetApiVersion: stringValue(application?.apiTargetVersion),
    systemApp: application?.isSystemApp === true,
    enabled: application?.enabled === true,
    entryModuleName: stringValue(record?.entryModuleName),
    ...(normalizedMainAbility ? { mainAbility: normalizedMainAbility } : {}),
    modules,
  }
}

export async function foregroundApp(
  input: HdcDeviceInput = {},
): Promise<HarmonyForegroundApp | undefined> {
  const batch = await hdcDeviceBatch(input, [{
    args: ["shell", "aa dump -l"],
    timeoutMs: 30_000,
  }])
  const output = commandResult(batch.results[0])
  const blocks = output.split(/AbilityRecord ID #/).slice(1)
  for (const block of blocks) {
    if (!/\b(?:app )?state #FOREGROUND\b/i.test(block)) continue
    const bundleName = /bundle name \[([^\]]+)\]/.exec(block)?.[1]?.trim()
    const abilityName = /main name \[([^\]]+)\]/.exec(block)?.[1]?.trim()
    const state = /state #([A-Z_]+)/i.exec(block)?.[1]
    if (!bundleName) continue
    return {
      bundleName,
      ...(abilityName ? { abilityName } : {}),
      ...(state ? { state } : {}),
    }
  }
  return undefined
}

export async function startApp(
  input: HdcDeviceInput & { bundleName: string; ability?: string; action?: string; uri?: string },
): Promise<{ device: DeviceInfo; output: string; bundleName: string; ability?: string }> {
  const bundleName = assertBundleName(input.bundleName)
  const ability = input.ability?.trim()
  if (ability && !/^[A-Za-z0-9_.-]+$/.test(ability)) {
    throw new HarmonyError("INVALID_ARGUMENT", `ability 格式无效：${input.ability}`)
  }
  const parts = ["aa start", "-b", bundleName]
  if (ability) parts.push("-a", ability)
  if (input.action) parts.push("-A", assertAction(input.action))
  if (input.uri) parts.push("-U", quoteShell(input.uri))
  const batch = await hdcDeviceBatch(input, [{
    args: ["shell", parts.join(" ")],
    timeoutMs: 120_000,
  }])
  return {
    device: batch.device,
    output: commandResult(batch.results[0]),
    bundleName,
    ...(ability ? { ability } : {}),
  }
}

export async function stopApp(
  input: HdcDeviceInput & { bundleName: string },
): Promise<{ device: DeviceInfo; output: string; bundleName: string }> {
  const bundleName = assertBundleName(input.bundleName)
  const batch = await hdcDeviceBatch(input, [{
    args: ["shell", `aa force-stop ${bundleName}`],
    timeoutMs: 60_000,
  }])
  return { device: batch.device, output: commandResult(batch.results[0]), bundleName }
}

export async function clearAppCache(
  input: HdcDeviceInput & { bundleName: string; confirm?: boolean },
): Promise<{ device: DeviceInfo; output: string; bundleName: string }> {
  if (input.confirm !== true) {
    throw new HarmonyError("INVALID_ARGUMENT", "clearAppCache 需要 confirm=true")
  }
  const bundleName = assertBundleName(input.bundleName)
  const batch = await hdcDeviceBatch(input, [{
    args: ["shell", `bm clean -c -n ${bundleName}`],
    timeoutMs: 60_000,
  }])
  return { device: batch.device, output: commandResult(batch.results[0]), bundleName }
}

export async function clearAppData(
  input: HdcDeviceInput & { bundleName: string; confirm?: boolean },
): Promise<{ device: DeviceInfo; output: string; bundleName: string }> {
  if (input.confirm !== true) {
    throw new HarmonyError("INVALID_ARGUMENT", "clearAppData 需要 confirm=true")
  }
  const bundleName = assertBundleName(input.bundleName)
  const batch = await hdcDeviceBatch(input, [{
    args: ["shell", `bm clean -d -n ${bundleName}`],
    timeoutMs: 60_000,
  }])
  return { device: batch.device, output: commandResult(batch.results[0]), bundleName }
}

export async function uninstallApp(
  input: HdcDeviceInput & { bundleName: string; confirm?: boolean },
): Promise<{ device: DeviceInfo; output: string; bundleName: string }> {
  if (input.confirm !== true) {
    throw new HarmonyError("INVALID_ARGUMENT", "uninstallApp 需要 confirm=true")
  }
  const bundleName = assertBundleName(input.bundleName)
  const batch = await hdcDeviceBatch(input, [{
    args: ["shell", `bm uninstall -n ${bundleName}`],
    timeoutMs: 120_000,
    allowNonZero: true,
  }])
  const output = commandResult(batch.results[0])
  if (batch.results[0].code !== 0 || !/uninstall bundle successfully|uninstall missing installed bundle/i.test(output)) {
    throw new HarmonyError("COMMAND_FAILED", `卸载失败：${output.trim() || "设备未返回结果"}`)
  }
  return { device: batch.device, output, bundleName }
}

function inside(root: string, path: string): boolean {
  const value = relative(root, path)
  return value === "" || (value !== ".." && !value.startsWith(`..${sep}`) && !isAbsolute(value))
}

export async function installApp(
  input: HdcDeviceInput & {
    project?: string
    files: string[]
    replace?: boolean
  },
): Promise<{ device: DeviceInfo; output: string; installed: string[] }> {
  if (!input.files.length) throw new HarmonyError("INVALID_ARGUMENT", "files 不能为空")
  const project = input.project ? resolve(input.project) : undefined
  const files = input.files.map((file) => {
    const absolute = resolve(file)
    if (!existsSync(absolute) || !statSync(absolute).isFile()) {
      throw new HarmonyError("INVALID_ARGUMENT", `安装包不存在：${absolute}`)
    }
    if (!/\.(hap|hsp)$/i.test(extname(absolute))) {
      throw new HarmonyError("INVALID_ARGUMENT", `只允许安装 .hap/.hsp：${absolute}`)
    }
    if (project && !inside(project, absolute)) {
      throw new HarmonyError("INVALID_ARGUMENT", `安装包必须位于工程目录内：${absolute}`)
    }
    return absolute
  })
  const remote = `/data/local/tmp/dsh-harmony-install-${Date.now()}-${randomBytes(4).toString("hex")}`
  const commands: HdcDeviceCommand[] = [
    { args: ["shell", `mkdir -p ${remote}`], timeoutMs: 20_000 },
    ...files.map((file) => ({
      args: ["file", "send", file, `${remote}/`],
      timeoutMs: 120_000,
    })),
    {
      args: ["shell", `bm install${input.replace ? " -r" : ""} -p ${remote}`],
      timeoutMs: 180_000,
    },
  ]
  try {
    const batch = await hdcDeviceBatch(input, commands)
    const output = commandResult(batch.results.at(-1) as (typeof batch.results)[number])
    return { device: batch.device, output, installed: files }
  } finally {
    await hdcDeviceBatch(input, [{
      args: ["shell", `rm -rf ${remote}`],
      timeoutMs: 20_000,
      allowNonZero: true,
    }]).catch(() => undefined)
  }
}
