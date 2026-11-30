import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { homedir } from "node:os"

export interface HarmonyConfig {
  hdcPath?: string
  devecoHome?: string
  sdkPath?: string
  devecoCliPath?: string
}

export interface HarmonyConfigResult {
  path: string
  exists: boolean
  config: HarmonyConfig
  warnings: string[]
}

const CONFIG_FIELDS = ["hdcPath", "devecoHome", "sdkPath", "devecoCliPath"] as const

export function harmonyConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.DSH_HOME?.trim() || join(env.HOME ?? homedir(), ".dsh")
  return join(home, "plugin-data", "dsh-harmony", "config.json")
}

export function readHarmonyConfig(env: NodeJS.ProcessEnv = process.env): HarmonyConfigResult {
  const path = harmonyConfigPath(env)
  const warnings: string[] = []
  if (!existsSync(path)) {
    return { path, exists: false, config: {}, warnings }
  }

  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch (error) {
    warnings.push(`无法读取配置 ${path}：${error instanceof Error ? error.message : String(error)}`)
    return { path, exists: true, config: {}, warnings }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    warnings.push(`配置不是有效 JSON ${path}：${error instanceof Error ? error.message : String(error)}`)
    return { path, exists: true, config: {}, warnings }
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    warnings.push(`配置根节点必须是对象 ${path}`)
    return { path, exists: true, config: {}, warnings }
  }

  const record = parsed as Record<string, unknown>
  const config: HarmonyConfig = {}
  for (const field of CONFIG_FIELDS) {
    const value = record[field]
    if (value === undefined || value === null) continue
    if (typeof value !== "string") {
      warnings.push(`配置项 ${field} 必须是字符串 ${path}`)
      continue
    }
    const normalized = value.trim()
    if (normalized) config[field] = normalized
  }
  return { path, exists: true, config, warnings }
}

export function writeHarmonyConfig(config: HarmonyConfig, env: NodeJS.ProcessEnv = process.env): string {
  const path = harmonyConfigPath(env)
  const directory = dirname(path)
  mkdirSync(directory, { recursive: true })

  const output: HarmonyConfig = {}
  for (const field of CONFIG_FIELDS) {
    const value = config[field]
    if (typeof value === "string" && value.trim()) output[field] = value.trim()
  }

  const temporary = `${path}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(temporary, `${JSON.stringify(output, null, 2)}\n`, { encoding: "utf8", mode: 0o600 })
    renameSync(temporary, path)
  } catch (error) {
    try {
      rmSync(temporary, { force: true })
    } catch {
      // 清理失败不能覆盖原始写入错误
    }
    throw error
  }
  return path
}
