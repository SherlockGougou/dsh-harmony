import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import {
  defaultScreenshotPath,
  resolveScreenshotOutput,
  screenshotRoot,
} from "../src/screenshot.js"

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function fixture(): { home: string; root: string; env: NodeJS.ProcessEnv } {
  const home = mkdtempSync(join(tmpdir(), "dsh-harmony-screenshot-"))
  dirs.push(home)
  const env = { ...process.env, DSH_HOME: home }
  const root = screenshotRoot(env)
  mkdirSync(root, { recursive: true })
  return { home, root, env }
}

describe("screenshot paths", () => {
  it("puts default screenshots under the DSH screenshot directory", () => {
    const { home, root, env } = fixture()
    const path = defaultScreenshotPath("device/one", env)
    expect(root).toBe(join(home, "plugin-data", "dsh-harmony", "screenshots"))
    expect(dirname(path)).toBe(root)
    expect(path).toContain("device-device_one-")
  })

  it("resolves relative names inside the screenshot directory", () => {
    const { root, env } = fixture()
    expect(resolveScreenshotOutput("captures/screen.png", env)).toBe(join(root, "captures", "screen.png"))
  })

  it("rejects paths outside the screenshot directory", () => {
    const { env } = fixture()
    expect(() => resolveScreenshotOutput("../outside.png", env)).toThrowError(/截图路径/)
    expect(() => resolveScreenshotOutput("/tmp/outside.png", env)).toThrowError(/截图路径/)
  })

  it.skipIf(process.platform === "win32")("rejects symlinks that leave the screenshot directory", () => {
    const { home, root, env } = fixture()
    const secret = join(home, "secret.txt")
    writeFileSync(secret, "secret")
    symlinkSync(secret, join(root, "device-link.png"))
    expect(() => resolveScreenshotOutput("device-link.png", env)).toThrowError(/符号链接/)
  })
})
