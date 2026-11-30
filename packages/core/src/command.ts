import { spawn, type ChildProcess } from "node:child_process"
import { accessSync, constants, existsSync, statSync } from "node:fs"
import { delimiter, extname, isAbsolute } from "node:path"
import { HarmonyError, toHarmonyError } from "./errors.js"

export interface RunOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
  signal?: AbortSignal
  input?: string
  maxOutputBytes?: number
}

export interface RunResult {
  executable: string
  args: string[]
  cwd: string
  code: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  durationMs: number
  timedOut: boolean
  truncated: boolean
}

function isCommandScript(path: string): boolean {
  return [".js", ".mjs", ".cjs"].includes(extname(path).toLowerCase())
}

function quoteWindowsArg(value: string): string {
  if (value.length === 0) return '""'
  if (!/[\s"&|<>^]/.test(value)) return value
  return `"${value.replaceAll('"', '\\"')}"`
}

function resolveSpawn(executable: string, args: string[]): { command: string; args: string[] } {
  if (isCommandScript(executable)) {
    return { command: process.execPath, args: [executable, ...args] }
  }
  if (process.platform === "win32" && [".cmd", ".bat"].includes(extname(executable).toLowerCase())) {
    const shell = process.env.ComSpec || "cmd.exe"
    const line = [executable, ...args].map(quoteWindowsArg).join(" ")
    return { command: shell, args: ["/d", "/s", "/c", line] }
  }
  return { command: executable, args }
}

export function isExecutableFile(path: string): boolean {
  try {
    const stat = statSync(path)
    if (!stat.isFile()) return false
    if (process.platform === "win32") return true
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function findOnPath(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const path = env.PATH ?? ""
  const names =
    process.platform === "win32" && !extname(name)
      ? (env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM")
          .split(";")
          .filter(Boolean)
          .map((ext) => `${name}${ext.toLowerCase()}`)
          .concat(`${name}.cmd`, `${name}.exe`)
      : [name]

  for (const directory of path.split(delimiter).filter(Boolean)) {
    for (const candidate of names) {
      const full = isAbsolute(candidate) ? candidate : `${directory}/${candidate}`
      if (existsSync(full) && isExecutableFile(full)) return full
    }
  }
  return undefined
}

const KILL_GRACE_MS = 1500
const HARD_SETTLE_MS = 250

function signalProcessTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return
  if (process.platform === "win32") {
    if (signal === "SIGKILL") {
      try {
        const killer = spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
          stdio: "ignore",
          windowsHide: true,
        })
        killer.on("error", () => {})
        killer.unref()
      } catch {
        // taskkill 不可用时退化为结束直接子进程
        try {
          child.kill(signal)
        } catch {
          // 进程已经退出
        }
      }
      return
    }
    try {
      child.kill(signal)
    } catch {
      // 进程已经退出
    }
    return
  }
  try {
    process.kill(-child.pid, signal)
  } catch {
    try {
      child.kill(signal)
    } catch {
      // 进程已经退出
    }
  }
}

export async function runProcess(
  executable: string,
  args: readonly string[],
  options: RunOptions = {},
): Promise<RunResult> {
  const started = Date.now()
  const cwd = options.cwd ?? process.cwd()
  const env = { ...process.env, ...options.env }
  const maxOutputBytes = options.maxOutputBytes ?? 8 * 1024 * 1024
  const resolved = resolveSpawn(executable, [...args])

  if (options.signal?.aborted) {
    throw new HarmonyError("CANCELLED", `${executable} ${args.join(" ")} 已取消`)
  }

  return await new Promise<RunResult>((resolve, reject) => {
    let child: ChildProcess
    try {
      child = spawn(resolved.command, resolved.args, {
        cwd,
        env,
        stdio: ["pipe", "pipe", "pipe"],
        detached: process.platform !== "win32",
        windowsHide: true,
      })
    } catch (error) {
      reject(toHarmonyError(error, "EXECUTABLE_NOT_FOUND", `无法启动 ${executable}`))
      return
    }

    let stdout = ""
    let stderr = ""
    let truncated = false
    let timedOut = false
    let settled = false
    let terminating: "timeout" | "abort" | undefined
    let timeoutTimer: NodeJS.Timeout | undefined
    let forceTimer: NodeJS.Timeout | undefined
    let settleTimer: NodeJS.Timeout | undefined
    let onAbort: (() => void) | undefined

    const append = (current: string, chunk: Buffer): string => {
      if (current.length >= maxOutputBytes) {
        truncated = true
        return current
      }
      const remaining = maxOutputBytes - current.length
      if (chunk.length > remaining) truncated = true
      return current + chunk.subarray(0, remaining).toString("utf8")
    }

    const cleanup = (): void => {
      if (timeoutTimer) clearTimeout(timeoutTimer)
      if (forceTimer) clearTimeout(forceTimer)
      if (settleTimer) clearTimeout(settleTimer)
      if (onAbort) options.signal?.removeEventListener("abort", onAbort)
    }

    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve({
        executable,
        args: [...args],
        cwd,
        code,
        signal,
        stdout,
        stderr,
        durationMs: Date.now() - started,
        timedOut,
        truncated,
      })
    }

    const terminate = (reason: "timeout" | "abort"): void => {
      if (settled || terminating) return
      terminating = reason
      if (reason === "timeout") timedOut = true
      if (timeoutTimer) {
        clearTimeout(timeoutTimer)
        timeoutTimer = undefined
      }
      signalProcessTree(child, "SIGTERM")
      forceTimer = setTimeout(() => signalProcessTree(child, "SIGKILL"), KILL_GRACE_MS)
      forceTimer.unref()
      // 某些 CLI 包装器会让孙进程继承 stdout/stderr，close 可能永远不触发。
      // 因此超过宽限期后主动结束本次调用，不能把超时判断绑在管道关闭上。
      settleTimer = setTimeout(() => {
        child.stdout?.destroy()
        child.stderr?.destroy()
        child.stdin?.destroy()
        finish(null, "SIGKILL")
      }, KILL_GRACE_MS + HARD_SETTLE_MS)
      settleTimer.unref()
    }

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout = append(stdout, chunk)
    })
    child.stdout?.on("error", () => {
      // 终止进程组或管道关闭时可能触发读取错误，退出码仍由 close 提供。
    })
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = append(stderr, chunk)
    })
    child.stderr?.on("error", () => {
      // 同上，不让管道错误冒泡成未处理异常。
    })
    child.stdin?.on("error", () => {
      // 子进程提前退出时可能触发 EPIPE，调用方会通过退出码看到真实结果。
    })
    child.on("error", (error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(toHarmonyError(error, "EXECUTABLE_NOT_FOUND", `无法启动 ${executable}`))
    })

    if (options.timeoutMs && options.timeoutMs > 0) {
      timeoutTimer = setTimeout(() => terminate("timeout"), options.timeoutMs)
      timeoutTimer.unref()
    }

    onAbort = (): void => terminate("abort")
    if (options.signal?.aborted) onAbort()
    else options.signal?.addEventListener("abort", onAbort, { once: true })

    child.on("close", (code, signal) => finish(code, signal))

    if (options.input !== undefined) {
      child.stdin?.end(options.input)
    } else {
      child.stdin?.end()
    }
  })
}

export async function runCommand(
  executable: string,
  args: readonly string[],
  options: RunOptions & { allowNonZero?: boolean } = {},
): Promise<RunResult> {
  const result = await runProcess(executable, args, options)
  if (result.timedOut) {
    throw new HarmonyError("TIMEOUT", `${executable} ${args.join(" ")} 超时`, result)
  }
  if (options.signal?.aborted) {
    throw new HarmonyError("CANCELLED", `${executable} ${args.join(" ")} 已取消`, result)
  }
  if (result.code !== 0 && !options.allowNonZero) {
    const detail = (result.stderr || result.stdout).trim()
    throw new HarmonyError(
      "COMMAND_FAILED",
      `${executable} ${args.join(" ")} 失败（exit ${result.code ?? result.signal}）${detail ? `：${detail}` : ""}`,
      result,
    )
  }
  return result
}
