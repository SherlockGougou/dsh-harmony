import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import { findOnPath, runCommand } from "../src/command.js"

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function processTreeWrapper(dir: string, ignoreTerm = false): { wrapper: string; pidFile: string } {
  const pidFile = join(dir, "child.pid")
  const childCode = `
const fs = require("node:fs");
fs.writeFileSync(process.env.PIDFILE, String(process.pid));
${ignoreTerm ? 'process.on("SIGTERM", () => {});' : ""}
setInterval(() => {}, 1000);
`
  const wrapper = `
const { spawnSync } = require("node:child_process");
spawnSync(process.execPath, ["-e", ${JSON.stringify(childCode)}], { stdio: "inherit" });
`
  return { wrapper, pidFile }
}

async function waitForFile(path: string, timeoutMs = 8000): Promise<number> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (existsSync(path)) {
      const value = Number(readFileSync(path, "utf8"))
      if (Number.isInteger(value) && value > 0) return value
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error(`没有等到 pid 文件：${path}`)
}

async function waitForDead(pid: number, timeoutMs = 4000): Promise<boolean> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      process.kill(pid, 0)
    } catch {
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return false
}

function killIfAlive(pid: number): void {
  if (!pid) return
  try {
    process.kill(pid, 0)
    process.kill(pid, "SIGKILL")
  } catch {
    // 进程已经退出
  }
}

describe("command runner", () => {
  it("captures stdout", async () => {
    const result = await runCommand(process.execPath, ["-e", "process.stdout.write('ok')"])
    expect(result.stdout).toBe("ok")
    expect(result.code).toBe(0)
  })

  it("raises a typed error for a non-zero exit", async () => {
    await expect(
      runCommand(process.execPath, ["-e", "process.stderr.write('boom'); process.exit(3)"]),
    ).rejects.toMatchObject({ code: "COMMAND_FAILED" })
  })

  it("finds the node executable on PATH", () => {
    expect(findOnPath("node")).toBeTruthy()
  })

  it("hard-stops a timeout and kills the whole process tree", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-harmony-timeout-"))
    dirs.push(dir)
    const { wrapper, pidFile } = processTreeWrapper(dir)
    let pid = 0
    const started = Date.now()
    try {
      await expect(
        runCommand(process.execPath, ["-e", wrapper], {
          // 给孙进程足够时间写出 pid；否则超时可能在 child.pid 生成前就触发，
          // 测试会变成调度竞态而不是验证进程组回收。
          timeoutMs: 1500,
          env: { ...process.env, PIDFILE: pidFile },
        }),
      ).rejects.toMatchObject({ code: "TIMEOUT" })
      expect(Date.now() - started).toBeLessThan(6000)
      pid = await waitForFile(pidFile)
      expect(await waitForDead(pid)).toBe(true)
    } finally {
      killIfAlive(pid)
    }
  }, 10_000)

  it("kills the process tree when the caller signal aborts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-harmony-abort-"))
    dirs.push(dir)
    const { wrapper, pidFile } = processTreeWrapper(dir)
    const controller = new AbortController()
    let pid = 0
    try {
      const command = runCommand(process.execPath, ["-e", wrapper], {
        timeoutMs: 5000,
        signal: controller.signal,
        env: { ...process.env, PIDFILE: pidFile },
      })
      const rejected = expect(command).rejects.toMatchObject({ code: "CANCELLED" })
      pid = await waitForFile(pidFile)
      controller.abort()
      await rejected
      expect(await waitForDead(pid)).toBe(true)
    } finally {
      killIfAlive(pid)
    }
  }, 10_000)

  it("force-kills a descendant that ignores SIGTERM", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-harmony-ignore-term-"))
    dirs.push(dir)
    const { wrapper, pidFile } = processTreeWrapper(dir, true)
    let pid = 0
    const started = Date.now()
    try {
      await expect(
        runCommand(process.execPath, ["-e", wrapper], {
          timeoutMs: 1500,
          env: { ...process.env, PIDFILE: pidFile },
        }),
      ).rejects.toMatchObject({ code: "TIMEOUT" })
      expect(Date.now() - started).toBeLessThan(6000)
      pid = await waitForFile(pidFile)
      expect(await waitForDead(pid)).toBe(true)
    } finally {
      killIfAlive(pid)
    }
  }, 10_000)
})
