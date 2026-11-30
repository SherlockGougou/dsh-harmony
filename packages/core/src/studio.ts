import { existsSync, readdirSync, statSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { homedir } from "node:os"
import { findOnPath } from "./command.js"
import { readHarmonyConfig } from "./config.js"

export interface ResolvedDevEcoStudio {
  path: string
  source: "env" | "config" | "default" | "sdk"
}

export interface ResolvedDevEcoToolchain {
  root: string
  source: "studio" | "clt"
  sdk?: string
  node?: string
  hvigor?: string
  ohpm?: string
  java?: string
  hdc?: string
}

export interface DevEcoResolveOptions {
  includeSystemPaths?: boolean
  platform?: NodeJS.Platform
}

function isDirectory(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isDirectory()
  } catch {
    return false
  }
}

function normalizeStudioRoot(path: string): string | undefined {
  const value = resolve(path)
  if (!isDirectory(value)) return undefined
  if (basename(value) === "Contents") {
    const parent = dirname(value)
    if (isDirectory(parent)) return parent
  }
  return value
}

function studioRootFromSdk(path: string): string | undefined {
  const value = resolve(path)
  if (basename(value) !== "sdk" || !isDirectory(value)) return undefined
  const parent = dirname(value)
  if (basename(parent) === "Contents") {
    const root = dirname(parent)
    if (isDirectory(root)) return root
  }
  if (isDirectory(parent)) return parent
  return undefined
}

function isStudioRoot(path: string): boolean {
  const root = normalizeStudioRoot(path)
  if (!root) return false
  const base = process.platform === "darwin" ? join(root, "Contents") : root
  return (
    existsSync(join(base, "Info.plist")) ||
    existsSync(join(base, "product-info.json")) ||
    isDirectory(join(base, "sdk")) ||
    isDirectory(join(base, "tools"))
  )
}

function isCltRoot(path: string): boolean {
  const root = normalizeStudioRoot(path)
  if (!root) return false
  return (
    existsSync(join(root, "version.txt")) ||
    isDirectory(join(root, "tool")) ||
    isDirectory(join(root, "hvigor")) ||
    isDirectory(join(root, "sdk"))
  )
}

function versionedDirectories(parent: string, pattern: RegExp): string[] {
  try {
    return readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && pattern.test(entry.name))
      .map((entry) => join(parent, entry.name))
      .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }))
  } catch {
    return []
  }
}

function studioCandidates(env: NodeJS.ProcessEnv, options: DevEcoResolveOptions): string[] {
  const home = env.HOME ?? homedir()
  const platform = options.platform ?? process.platform
  const result: string[] = []

  if (options.includeSystemPaths !== false) {
    if (platform === "darwin") {
      result.push("/Applications/DevEco-Studio.app")
      result.push(...versionedDirectories("/Applications", /^DevEco-Studio.*\.app$/))
    } else if (platform === "win32") {
      result.push("C:\\Program Files\\Huawei\\DevEco Studio")
      result.push(...versionedDirectories("C:\\Program Files\\Huawei", /^DevEco Studio/i))
    }
  }

  result.push(join(home, "Applications", "DevEco-Studio.app"))
  result.push(...versionedDirectories(join(home, "Applications"), /^DevEco-Studio.*\.app$/))
  result.push(...versionedDirectories(join(home, "Applications"), /^DevEco-Studio.*$/))
  result.push(join(home, "AppData", "Local", "Huawei", "DevEco Studio"))
  result.push(...versionedDirectories(join(home, "AppData", "Local", "Huawei"), /^DevEco Studio/i))
  return result
}

function cltCandidates(env: NodeJS.ProcessEnv, options: DevEcoResolveOptions): string[] {
  const home = env.HOME ?? homedir()
  const platform = options.platform ?? process.platform
  const result: string[] = []
  if (options.includeSystemPaths !== false) {
    if (platform === "darwin") {
      result.push("/Applications/Command Line Tools")
      result.push(...versionedDirectories("/Applications", /^Command Line Tools.*$/))
    } else if (platform === "win32") {
      result.push("C:\\Program Files\\Huawei\\Command Line Tools")
      result.push(...versionedDirectories("C:\\Program Files\\Huawei", /^Command Line Tools/i))
    }
  }
  result.push(join(home, "Applications", "Command Line Tools"))
  result.push(...versionedDirectories(join(home, "Applications"), /^Command Line Tools.*$/))
  result.push(join(home, "command-line-tools"))
  result.push(join(home, "Library", "Huawei", "CommandLineTools"))
  result.push(join(home, "Library", "Huawei", "Command Line Tools"))
  result.push(join(home, "AppData", "Local", "Huawei", "Command Line Tools"))
  return result
}

function firstExisting(paths: string[]): string | undefined {
  return paths.find((path) => existsSync(path))
}

function hdcInSdk(sdk: string, platform: NodeJS.Platform): string | undefined {
  const suffix = platform === "win32" ? ".exe" : ""
  return firstExisting([
    join(sdk, "default", "hms", "toolchains", `hdc${suffix}`),
    join(sdk, "default", "openharmony", "toolchains", `hdc${suffix}`),
  ])
}

function buildStudioToolchain(
  root: string,
  platform: NodeJS.Platform,
): ResolvedDevEcoToolchain {
  const base = platform === "darwin" ? join(root, "Contents") : root
  const sdk = join(base, "sdk")
  return {
    root,
    source: "studio",
    sdk: isDirectory(sdk) ? sdk : undefined,
    node: firstExisting([
      join(base, "tools", "node", "bin", "node"),
      join(base, "tools", "node", "node.exe"),
    ]),
    hvigor: firstExisting([join(base, "tools", "hvigor", "bin", "hvigorw.js")]),
    ohpm: firstExisting([
      join(base, "tools", "ohpm", "bin", "pm-cli.js"),
      join(base, "tools", "ohpm", "bin", "ohpm"),
      join(base, "tools", "ohpm", "bin", "ohpm.bat"),
    ]),
    java: firstExisting([
      join(base, "jbr", "Contents", "Home", "bin", "java"),
      join(base, "jbr", "bin", "java.exe"),
      join(base, "jbr", "bin", "java"),
    ]),
    hdc: hdcInSdk(sdk, platform),
  }
}

function buildCltToolchain(
  root: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): ResolvedDevEcoToolchain {
  const sdk = join(root, "sdk")
  const javaHome = env.JAVA_HOME?.trim()
  return {
    root,
    source: "clt",
    sdk: isDirectory(sdk) ? sdk : undefined,
    node: firstExisting([
      join(root, "tool", "node", "bin", "node"),
      join(root, "tool", "node", "node.exe"),
    ]),
    hvigor: firstExisting([join(root, "hvigor", "bin", "hvigorw.js")]),
    ohpm: firstExisting([
      join(root, "ohpm", "bin", "pm-cli.js"),
      join(root, "ohpm", "bin", "ohpm"),
      join(root, "ohpm", "bin", "ohpm.bat"),
    ]),
    java: javaHome
      ? firstExisting([join(javaHome, "bin", platform === "win32" ? "java.exe" : "java")])
      : findOnPath("java", env),
    hdc: hdcInSdk(sdk, platform),
  }
}

export function resolveDevEcoStudio(
  env: NodeJS.ProcessEnv = process.env,
  options: DevEcoResolveOptions = {},
): ResolvedDevEcoStudio | undefined {
  const config = readHarmonyConfig(env).config
  for (const value of [config.devecoHome, config.sdkPath]) {
    if (!value) continue
    const root = normalizeStudioRoot(value) ?? studioRootFromSdk(value)
    if (root && isStudioRoot(root)) return { path: root, source: "config" }
  }

  for (const value of [env.DEVECO_CLI_STUDIO_PATH, env.DEVECO_HOME]) {
    if (!value) continue
    const root = normalizeStudioRoot(value)
    if (root && isStudioRoot(root)) return { path: root, source: "env" }
  }

  if (env.DEVECO_SDK_HOME) {
    const root = studioRootFromSdk(env.DEVECO_SDK_HOME)
    if (root && isStudioRoot(root)) return { path: root, source: "sdk" }
  }

  for (const candidate of studioCandidates(env, options)) {
    if (isStudioRoot(candidate)) return { path: candidate, source: "default" }
  }
  return undefined
}

export function resolveDevEcoToolchain(
  env: NodeJS.ProcessEnv = process.env,
  options: DevEcoResolveOptions = {},
): ResolvedDevEcoToolchain | undefined {
  const platform = options.platform ?? process.platform
  const studio = resolveDevEcoStudio(env, options)
  if (studio) return buildStudioToolchain(studio.path, platform)

  if (env.DEVECO_CLI_CLT_PATH) {
    const root = normalizeStudioRoot(env.DEVECO_CLI_CLT_PATH)
    if (root && isCltRoot(root)) return buildCltToolchain(root, env, platform)
  }

  for (const candidate of cltCandidates(env, options)) {
    if (isCltRoot(candidate)) return buildCltToolchain(candidate, env, platform)
  }
  return undefined
}
