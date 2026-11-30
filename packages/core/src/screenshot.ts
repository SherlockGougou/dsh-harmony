import { existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { HarmonyError } from "./errors.js"

function nowMillis(): number {
  return Date.now()
}

function safeSerial(serial: string): string {
  return serial.replace(/[^a-zA-Z0-9._-]/g, "_")
}

export function screenshotRoot(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.DSH_HOME?.trim() || join(env.HOME ?? homedir(), ".dsh")
  return join(home, "plugin-data", "dsh-harmony", "screenshots")
}

export function defaultScreenshotPath(device?: string, env: NodeJS.ProcessEnv = process.env): string {
  const suffix = device ? `-${safeSerial(device)}` : ""
  return join(screenshotRoot(env), `device${suffix}-${nowMillis()}.png`)
}

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

function realpathOfExisting(path: string): string | undefined {
  let current = resolve(path)
  for (;;) {
    try {
      return realpathSync(current)
    } catch {
      const parent = dirname(current)
      if (parent === current) return undefined
      current = parent
    }
  }
}

function assertSafeOutput(root: string, candidate: string): void {
  const lexicalRoot = resolve(root)
  const lexicalCandidate = resolve(candidate)
  if (!isInside(lexicalRoot, lexicalCandidate)) {
    throw new HarmonyError("INVALID_ARGUMENT", `截图路径必须位于 ${lexicalRoot} 内：${lexicalCandidate}`)
  }

  const realRoot = realpathSync(lexicalRoot)
  try {
    const stat = lstatSync(lexicalCandidate)
    if (stat.isSymbolicLink()) {
      throw new HarmonyError("INVALID_ARGUMENT", `截图路径不能是符号链接：${lexicalCandidate}`)
    }
  } catch (error) {
    if (error instanceof HarmonyError) throw error
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new HarmonyError("INVALID_ARGUMENT", `无法检查截图路径：${lexicalCandidate}`, error)
    }
  }

  if (lexicalCandidate === lexicalRoot) return

  const existingParent = realpathOfExisting(dirname(lexicalCandidate))
  if (!existingParent || !isInside(realRoot, existingParent)) {
    throw new HarmonyError(
      "INVALID_ARGUMENT",
      `截图路径的父目录必须位于 ${realRoot} 内：${lexicalCandidate}`,
    )
  }

  if (existsSync(lexicalCandidate)) {
    const realCandidate = realpathSync(lexicalCandidate)
    if (!isInside(realRoot, realCandidate)) {
      throw new HarmonyError("INVALID_ARGUMENT", `截图路径指向了目录外：${lexicalCandidate}`)
    }
  }
}

/**
 * 解析 DSH 工具截图输出路径。
 *
 * 空值使用截图目录下的默认文件名；相对路径相对截图目录解析；绝对路径必须
 * 位于截图目录内。已存在的符号链接、或通过父目录符号链接指向外部的路径都会被拒绝。
 */
export function resolveScreenshotOutput(input?: string, env: NodeJS.ProcessEnv = process.env): string {
  const root = screenshotRoot(env)
  mkdirSync(root, { recursive: true })
  if (!input) return defaultScreenshotPath(undefined, env)
  const candidate = isAbsolute(input) ? resolve(input) : resolve(root, input)
  assertSafeOutput(root, candidate)
  return candidate
}
