import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import {
  hdcBatteryInfo,
  hdcDeviceList,
  hdcLog,
  hdcOverrideScreenTimeout,
  hdcProbe,
  hdcRestoreScreenTimeout,
  hdcScreenshot,
  hdcScreenTimeoutState,
  hdcUiClick,
  hdcUiLayout,
  hdcUiText,
  resolveHdc,
} from "../src/hdc.js"
import { writeHarmonyConfig } from "../src/config.js"
import { resolveDevEcoStudio, resolveDevEcoToolchain } from "../src/studio.js"

const dirs: string[] = []
const envKeys = [
  "HDC_PATH",
  "DEVECO_SDK_HOME",
  "OHOS_SDK_HOME",
  "HOS_SDK_HOME",
  "DEVECO_HOME",
  "DEVECO_CLI_STUDIO_PATH",
  "DEVECO_CLI_CLT_PATH",
  "JAVA_HOME",
] as const

function tempDirectory(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(directory)
  return directory
}

function baseEnv(home: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    DSH_HOME: join(home, ".dsh"),
    PATH: join(home, "empty-bin"),
  }
  for (const key of envKeys) delete env[key]
  return env
}

function fakeSource(): string {
  return `
const fs = require("node:fs")
const path = require("node:path")
const args = process.argv.slice(2)
const overrideFile = __filename + ".screen-override"
if (process.env.HDC_ARGS_LOG) fs.appendFileSync(process.env.HDC_ARGS_LOG, JSON.stringify(args) + "\\n")
const mode = process.env.HDC_FAKE_MODE || "connected"
if (args[0] === "version") {
  if (mode === "broken") { console.error("boom"); process.exit(1) }
  console.log("Ver: 3.2.0f")
  process.exit(0)
}
if (args[0] === "list" && args[1] === "targets") {
  if (args[2] === "-v") {
    if (mode === "no-verbose") process.exit(1)
    if (mode === "empty") console.log("[Empty]")
    else if (mode === "unauthorized") console.log("serial-1\\t\\tUSB\\tUnauthorized\\tPhone")
    else if (mode === "offline") console.log("serial-1\\t\\tUSB\\tOffline\\tPhone")
    else console.log("serial-1\\t\\tUSB\\tConnected\\tPhone")
    process.exit(0)
  }
  if (mode === "empty") console.log("[Empty]")
  else if (mode === "unauthorized") console.log("serial-1\\tUnauthorized")
  else if (mode === "offline") console.log("serial-1\\tOffline")
  else console.log("serial-1")
  process.exit(0)
}
if (args[0] === "-t") {
  const serial = args[1]
  if (args[2] === "shell") {
    const command = args[3] || ""
    if (command === "hidumper -s BatteryService -a -i") {
      console.log("capacity: 80")
      console.log("chargingStatus: 2")
      console.log("pluggedType: 1")
      process.exit(0)
    }
    if (command === "hidumper -s PowerManagerService -a -s") {
      const override = fs.existsSync(overrideFile) ? fs.readFileSync(overrideFile, "utf8").trim() : ""
      console.log("POWER STATE DUMP:")
      console.log("Current State: AWAKE  Reason: 2  Time: 1")
      console.log("ScreenOffTime: Timeout=30000ms" + (override ? "  OverrideTimeout=" + override + "ms" : ""))
      process.exit(0)
    }
    if (command.startsWith("power-shell timeout -o ")) {
      const value = command.slice("power-shell timeout -o ".length)
      fs.writeFileSync(overrideFile, value, "utf8")
      console.log("Override screen off time to " + value)
      process.exit(0)
    }
    if (command === "power-shell timeout -r") {
      if (fs.existsSync(overrideFile)) {
        fs.rmSync(overrideFile)
        console.log("Restore screen off time")
      } else {
        console.log("Restore screen off time failed")
      }
      process.exit(0)
    }
    if (args[3] === "pidof") { console.log("123"); process.exit(0) }
    if (typeof args[3] === "string" && args[3].startsWith("hilog -x")) {
      console.log("01-01 00:00:00.000 1 1 I A: hello")
      console.log("01-01 00:00:01.000 1 1 E A: error")
      process.exit(0)
    }
    if (args[3] === "uitest" && args[4] === "dumpLayout") process.exit(0)
    if (args[3] === "snapshot_display") process.exit(0)
    process.exit(0)
  }
  if (args[2] === "file" && args[3] === "recv") {
    const remote = args[4]
    const local = args[5]
    fs.mkdirSync(path.dirname(local), { recursive: true })
    if (remote.endsWith(".json")) {
      fs.writeFileSync(local, JSON.stringify({ type: "root" }))
    } else {
      const buffer = Buffer.alloc(24)
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer, 0)
      buffer.writeUInt32BE(1080, 16)
      buffer.writeUInt32BE(1920, 20)
      fs.writeFileSync(local, buffer)
    }
    process.exit(0)
  }
}
process.exit(0)
`
}

function writeFakeHdc(path: string): string {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, fakeSource(), "utf8")
  chmodSync(path, 0o755)
  return path
}

function fixture(mode = "connected"): {
  home: string
  env: NodeJS.ProcessEnv
  script: string
  log: string
} {
  const home = tempDirectory(`dsh-harmony-hdc-${mode}-`)
  const script = writeFakeHdc(join(home, "fake-hdc.cjs"))
  const log = join(home, "args.log")
  const env = baseEnv(home)
  env.HDC_PATH = script
  env.HDC_ARGS_LOG = log
  env.HDC_FAKE_MODE = mode
  return { home, env, script, log }
}

function readArgs(log: string): string[][] {
  if (!existsSync(log)) return []
  return readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[])
}

function makeVersionedStudio(home: string, version = "26.0.0"): string {
  const app = join(home, "Applications", `DevEco-Studio-${version}.app`)
  const contents = join(app, "Contents")
  mkdirSync(join(contents, "sdk", "default", "openharmony", "toolchains"), { recursive: true })
  mkdirSync(join(contents, "tools", "node", "bin"), { recursive: true })
  mkdirSync(join(contents, "tools", "ohpm", "bin"), { recursive: true })
  mkdirSync(join(contents, "tools", "hvigor", "bin"), { recursive: true })
  mkdirSync(join(contents, "jbr", "Contents", "Home", "bin"), { recursive: true })
  writeFileSync(join(contents, "Info.plist"), "test", "utf8")
  writeFileSync(join(contents, "tools", "node", "bin", "node"), "node", "utf8")
  writeFileSync(join(contents, "tools", "ohpm", "bin", "pm-cli.js"), "ohpm", "utf8")
  writeFileSync(join(contents, "tools", "hvigor", "bin", "hvigorw.js"), "hvigor", "utf8")
  writeFileSync(join(contents, "jbr", "Contents", "Home", "bin", "java"), "java", "utf8")
  writeFakeHdc(join(contents, "sdk", "default", "openharmony", "toolchains", "hdc"))
  return app
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("HDC bridge", () => {
  it("uses HDC_PATH before config and config before auto-detection", () => {
    const home = tempDirectory("dsh-harmony-hdc-priority-")
    const envPathScript = writeFakeHdc(join(home, "env-hdc.cjs"))
    const configPathScript = writeFakeHdc(join(home, "config-hdc.cjs"))
    const env = baseEnv(home)
    env.HDC_PATH = envPathScript
    writeHarmonyConfig({ hdcPath: configPathScript }, env)

    expect(resolveHdc(env, { includeSystemPaths: false })).toEqual({
      path: envPathScript,
      source: "env",
    })

    delete env.HDC_PATH
    expect(resolveHdc(env, { includeSystemPaths: false })).toEqual({
      path: configPathScript,
      source: "config",
    })
  })

  it("honors DEVECO_SDK_HOME", () => {
    const home = tempDirectory("dsh-harmony-hdc-sdk-")
    const sdk = join(home, "sdk")
    const script = writeFakeHdc(join(sdk, "default", "openharmony", "toolchains", "hdc"))
    const env = baseEnv(home)
    env.DEVECO_SDK_HOME = sdk

    expect(resolveHdc(env, { includeSystemPaths: false })).toEqual({
      path: script,
      source: "sdk",
    })
  })

  it("finds versioned DevEco Studio apps and their toolchain paths", () => {
    const home = tempDirectory("dsh-harmony-studio-")
    const app = makeVersionedStudio(home)
    const env = baseEnv(home)

    expect(resolveDevEcoStudio(env, { includeSystemPaths: false })).toEqual({
      path: app,
      source: "default",
    })
    expect(resolveDevEcoToolchain(env, { includeSystemPaths: false })).toMatchObject({
      root: app,
      source: "studio",
      sdk: join(app, "Contents", "sdk"),
      node: join(app, "Contents", "tools", "node", "bin", "node"),
      hvigor: join(app, "Contents", "tools", "hvigor", "bin", "hvigorw.js"),
      ohpm: join(app, "Contents", "tools", "ohpm", "bin", "pm-cli.js"),
      java: join(app, "Contents", "jbr", "Contents", "Home", "bin", "java"),
      hdc: join(app, "Contents", "sdk", "default", "openharmony", "toolchains", "hdc"),
    })
  })

  it("uses the configured DevEco Studio path", () => {
    const home = tempDirectory("dsh-harmony-studio-config-")
    const app = makeVersionedStudio(home)
    const env = baseEnv(home)
    writeHarmonyConfig({ devecoHome: app }, env)

    expect(resolveDevEcoStudio(env, { includeSystemPaths: false })).toEqual({
      path: app,
      source: "config",
    })
    expect(resolveDevEcoToolchain(env, { includeSystemPaths: false })).toMatchObject({
      root: app,
      source: "studio",
    })
  })

  it("resolves DevEco Command Line Tools from DEVECO_CLI_CLT_PATH", () => {
    const home = tempDirectory("dsh-harmony-clt-")
    const root = join(home, "CommandLineTools")
    mkdirSync(join(root, "tool", "node", "bin"), { recursive: true })
    mkdirSync(join(root, "ohpm", "bin"), { recursive: true })
    mkdirSync(join(root, "hvigor", "bin"), { recursive: true })
    mkdirSync(join(root, "sdk", "default", "openharmony", "toolchains"), { recursive: true })
    writeFileSync(join(root, "version.txt"), "26.0.0", "utf8")
    writeFileSync(join(root, "tool", "node", "bin", "node"), "node", "utf8")
    writeFileSync(join(root, "ohpm", "bin", "pm-cli.js"), "ohpm", "utf8")
    writeFileSync(join(root, "hvigor", "bin", "hvigorw.js"), "hvigor", "utf8")
    const hdc = writeFakeHdc(join(root, "sdk", "default", "openharmony", "toolchains", "hdc"))
    const env = baseEnv(home)
    env.DEVECO_CLI_CLT_PATH = root

    expect(resolveDevEcoToolchain(env, { includeSystemPaths: false })).toMatchObject({
      root,
      source: "clt",
      sdk: join(root, "sdk"),
      node: join(root, "tool", "node", "bin", "node"),
      hvigor: join(root, "hvigor", "bin", "hvigorw.js"),
      ohpm: join(root, "ohpm", "bin", "pm-cli.js"),
      hdc,
    })
  })

  it("detects missing, broken, empty and unauthorized states", async () => {
    const missingHome = tempDirectory("dsh-harmony-hdc-missing-")
    const missing = await hdcProbe({
      env: baseEnv(missingHome),
      includeSystemPaths: false,
      platform: "darwin",
    })
    expect(missing.state).toBe("not-installed")
    expect(missing.install.summary).toMatch(/DevEco Studio/)
    await expect(
      hdcDeviceList({
        env: baseEnv(missingHome),
        includeSystemPaths: false,
        platform: "darwin",
      }),
    ).rejects.toMatchObject({ code: "EXECUTABLE_NOT_FOUND" })

    const broken = fixture("broken")
    expect((await hdcProbe({
      env: broken.env,
      includeSystemPaths: false,
      platform: "darwin",
    })).state).toBe("broken")

    const empty = fixture("empty")
    const emptyProbe = await hdcProbe({
      env: empty.env,
      includeSystemPaths: false,
      platform: "darwin",
    })
    expect(emptyProbe.state).toBe("no-device")
    expect(emptyProbe.devices).toEqual([])

    const unauthorized = fixture("unauthorized")
    const unauthorizedProbe = await hdcProbe({
      env: unauthorized.env,
      includeSystemPaths: false,
      platform: "darwin",
    })
    expect(unauthorizedProbe.state).toBe("unauthorized")
    expect(unauthorizedProbe.devices[0]).toMatchObject({
      serial: "serial-1",
      status: "Unauthorized",
    })
    expect(await hdcDeviceList({
      env: unauthorized.env,
      includeSystemPaths: false,
      platform: "darwin",
    })).toEqual([
      expect.objectContaining({ serial: "serial-1", status: "Unauthorized" }),
    ])
  })

  it("keeps Connected/Offline status and avoids unauthorized screenshots", async () => {
    const connected = fixture("connected")
    const connectedProbe = await hdcProbe({
      env: connected.env,
      includeSystemPaths: false,
      platform: "darwin",
    })
    expect(connectedProbe.state).toBe("ready")
    expect(connectedProbe.devices[0]).toMatchObject({
      serial: "serial-1",
      status: "Connected",
      connection: "USB",
      name: "Phone",
    })

    const offline = fixture("offline")
    const offlineProbe = await hdcProbe({
      env: offline.env,
      includeSystemPaths: false,
      platform: "darwin",
    })
    expect(offlineProbe.state).toBe("no-device")
    expect(offlineProbe.devices[0]).toMatchObject({ status: "Offline" })

    const unauthorized = fixture("unauthorized")
    const output = join(unauthorized.home, "shot.jpeg")
    await expect(
      hdcScreenshot({
        output,
        env: unauthorized.env,
        includeSystemPaths: false,
        platform: "darwin",
      }),
    ).rejects.toMatchObject({ code: "COMMAND_FAILED" })
    expect(readArgs(unauthorized.log).some((args) => args.includes("snapshot_display"))).toBe(false)
  })

  it("uses direct HDC commands for UI layout, click, text and logs", async () => {
    const { home, env, log } = fixture("connected")
    const context = { env, includeSystemPaths: false, platform: "darwin" as const }

    expect(await hdcUiLayout(context)).toEqual({ type: "root" })
    await hdcUiClick({ ...context, x: 10, y: 20 })
    await hdcUiClick({ ...context, x: 0, y: 0 })
    await hdcUiText({ ...context, text: "hello world" })
    await hdcUiText({ ...context, text: "at point", x: 5, y: 6 })
    const logs = await hdcLog({ ...context, level: "E", bundleName: "com.example.app", tail: 1 })
    expect(logs.output).toContain("E A: error")

    const args = readArgs(log)
    expect(args).toContainEqual(["-t", "serial-1", "shell", "uitest", "dumpLayout", "-p", expect.any(String)])
    expect(args).toContainEqual(["-t", "serial-1", "shell", "uitest", "uiInput", "click", "10", "20"])
    expect(args).toContainEqual(["-t", "serial-1", "shell", "uitest", "uiInput", "click", "0", "0"])
    expect(args).toContainEqual([
      "-t",
      "serial-1",
      "shell",
      "uitest",
      "uiInput",
      "text",
      expect.stringContaining("base64 -d"),
    ])
    expect(args).toContainEqual([
      "-t",
      "serial-1",
      "shell",
      "uitest",
      "uiInput",
      "inputText",
      "5",
      "6",
      expect.stringContaining("base64 -d"),
    ])
    expect(args).toContainEqual(["-t", "serial-1", "shell", "pidof", "com.example.app"])
    expect(args.some((entry) => typeof entry[3] === "string" && entry[3].startsWith("hilog -x -L E -P 123"))).toBe(true)

    const screenshot = await hdcScreenshot({
      ...context,
      device: "serial-1",
      output: join(home, "shot.jpeg"),
    })
    expect(screenshot).toMatchObject({
      device: "serial-1",
      width: 1080,
      height: 1920,
      source: "hdc",
    })
  }, 15_000)

  it("reads charging state and manages the screen timeout override", async () => {
    const { env, log } = fixture("connected")
    const context = { env, includeSystemPaths: false, platform: "darwin" as const }

    await expect(hdcBatteryInfo(context)).resolves.toMatchObject({
      charging: true,
      plugged: true,
      powered: true,
      capacity: 80,
    })
    await expect(hdcScreenTimeoutState(context)).resolves.toEqual({ timeoutMs: 30000 })

    await hdcOverrideScreenTimeout(2_147_483_647, context)
    await expect(hdcScreenTimeoutState(context)).resolves.toEqual({
      timeoutMs: 30000,
      overrideMs: 2_147_483_647,
    })

    await hdcRestoreScreenTimeout(context)
    await expect(hdcScreenTimeoutState(context)).resolves.toEqual({ timeoutMs: 30000 })

    const args = readArgs(log)
    expect(args).toContainEqual([
      "-t",
      "serial-1",
      "shell",
      "hidumper -s BatteryService -a -i",
    ])
    expect(args).toContainEqual([
      "-t",
      "serial-1",
      "shell",
      "power-shell timeout -o 2147483647",
    ])
    expect(args).toContainEqual([
      "-t",
      "serial-1",
      "shell",
      "power-shell timeout -r",
    ])
  })
})
