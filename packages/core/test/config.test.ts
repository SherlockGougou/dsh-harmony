import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import {
  harmonyConfigPath,
  readHarmonyConfig,
  writeHarmonyConfig,
} from "../src/config.js"

const dirs: string[] = []

function fixture(): { home: string; env: NodeJS.ProcessEnv } {
  const home = mkdtempSync(join(tmpdir(), "dsh-harmony-config-"))
  dirs.push(home)
  return {
    home,
    env: { ...process.env, HOME: home, DSH_HOME: join(home, "dsh-home") },
  }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("Harmony config", () => {
  it("uses DSH_HOME/plugin-data/dsh-harmony/config.json", () => {
    const { home, env } = fixture()
    expect(harmonyConfigPath(env)).toBe(join(home, "dsh-home", "plugin-data", "dsh-harmony", "config.json"))
  })

  it("returns an empty config when the file does not exist", () => {
    const { env } = fixture()
    const result = readHarmonyConfig(env)
    expect(result.exists).toBe(false)
    expect(result.config).toEqual({})
    expect(result.warnings).toEqual([])
  })

  it("writes atomically and reads supported fields", () => {
    const { env } = fixture()
    const path = writeHarmonyConfig(
      {
        hdcPath: "/tmp/hdc",
        devecoHome: "/tmp/studio",
        sdkPath: "/tmp/sdk",
        devecoCliPath: "/tmp/deveco-cli.js",
      },
      env,
    )
    expect(path).toBe(harmonyConfigPath(env))
    expect(readHarmonyConfig(env)).toMatchObject({
      exists: true,
      config: {
        hdcPath: "/tmp/hdc",
        devecoHome: "/tmp/studio",
        sdkPath: "/tmp/sdk",
        devecoCliPath: "/tmp/deveco-cli.js",
      },
      warnings: [],
    })
    expect(readdirSync(dirname(path)).some((name) => name.endsWith(".tmp"))).toBe(false)
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ hdcPath: "/tmp/hdc" })
  })

  it("returns a warning instead of throwing on invalid JSON", () => {
    const { env } = fixture()
    const path = harmonyConfigPath(env)
    createParent(path)
    writeFileSync(path, "{ invalid", "utf8")
    const result = readHarmonyConfig(env)
    expect(result.exists).toBe(true)
    expect(result.config).toEqual({})
    expect(result.warnings[0]).toMatch(/有效 JSON/)
  })

  it("ignores invalid field types and reports a warning", () => {
    const { env } = fixture()
    const path = harmonyConfigPath(env)
    createParent(path)
    writeFileSync(path, JSON.stringify({ hdcPath: 123, sdkPath: "  /sdk  " }), "utf8")
    const result = readHarmonyConfig(env)
    expect(result.config).toEqual({ sdkPath: "/sdk" })
    expect(result.warnings[0]).toMatch(/hdcPath/)
  })
})

function createParent(path: string): void {
  const directory = dirname(path)
  mkdirSync(directory, { recursive: true })
}
