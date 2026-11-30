import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import {
  appInfo,
  clearAppData,
  deviceDetails,
  foregroundApp,
  installApp,
  listApps,
  startApp,
  stopApp,
  uninstallApp,
} from "../src/device-control.js"

const dirs: string[] = []

function tempDirectory(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(directory)
  return directory
}

function fakeHdc(): { root: string; env: NodeJS.ProcessEnv; log: string } {
  const root = tempDirectory("dsh-harmony-device-control-")
  const script = join(root, "fake-hdc.cjs")
  const log = join(root, "args.log")
  writeFileSync(
    script,
    `
const fs = require("node:fs")
const args = process.argv.slice(2)
if (process.env.HDC_ARGS_LOG) fs.appendFileSync(process.env.HDC_ARGS_LOG, JSON.stringify(args) + "\\n")
if (args[0] === "version") { console.log("Ver: 3.2.0f"); process.exit(0) }
if (args[0] === "list" && args[1] === "targets") {
  console.log("fake-serial\\t\\tUSB\\tConnected\\tPhone")
  process.exit(0)
}
const command = args[3] || ""
if (command.startsWith("param get ")) {
  const key = command.slice("param get ".length)
  const values = {
    "const.product.model": "NOVA-14",
    "const.product.name": "nova 14",
    "const.product.brand": "HUAWEI",
    "const.product.devicetype": "phone",
    "const.ohos.apiversion": "26",
    "const.ohos.fullname": "OpenHarmony-7.0.0.111",
    "const.product.software.version": "TLR-AL00 7.0.0.111"
  }
  console.log(values[key] || "")
  process.exit(0)
}
if (command === "bm dump -a -l") {
  console.log(JSON.stringify([
    { bundleName: "com.example.app", label: "Example" },
    { bundleName: "com.example.other", label: "Other" }
  ]))
  process.exit(0)
}
if (command === "bm dump -n com.example.app") {
  console.log("com.example.app:")
  console.log(JSON.stringify({
    name: "com.example.app",
    applicationInfo: {
      label: "Example",
      versionName: "1.2.3",
      versionCode: 123,
      apiTargetVersion: 26,
      isSystemApp: false,
      enabled: true
    },
    entryModuleName: "entry",
    hapModuleInfos: [{
      moduleName: "entry",
      abilityInfos: [{ name: "EntryAbility", type: 1, isLauncherAbility: true }]
    }]
  }))
  process.exit(0)
}
if (command === "aa dump -l") {
  console.log("AbilityRecord ID #1  state #FOREGROUND")
  console.log("main name [EntryAbility]")
  console.log("bundle name [com.example.app]")
  process.exit(0)
}
if (command.startsWith("bm install")) {
  console.log("install bundle successfully.")
  process.exit(0)
}
if (command.startsWith("bm uninstall")) {
  console.log("uninstall bundle successfully")
  process.exit(0)
}
if (command.startsWith("bm clean")) {
  console.log("clean bundle data successfully")
  process.exit(0)
}
if (command.startsWith("aa start") || command.startsWith("aa force-stop")) {
  console.log("ok")
  process.exit(0)
}
process.exit(0)
`,
    "utf8",
  )
  chmodSync(script, 0o755)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: root,
    DSH_HOME: join(root, ".dsh"),
    PATH: join(root, "empty-bin"),
    HDC_PATH: script,
    HDC_ARGS_LOG: log,
  }
  return { root, env, log }
}

function readArgs(log: string): string[][] {
  if (!existsSync(log)) return []
  return readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[])
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("device control", () => {
  it("reads device details and app metadata", async () => {
    const { env } = fakeHdc()
    await expect(deviceDetails({ env })).resolves.toMatchObject({
      serial: "fake-serial",
      model: "NOVA-14",
      productName: "nova 14",
      brand: "HUAWEI",
      deviceType: "phone",
      apiVersion: "26",
      osVersion: "OpenHarmony-7.0.0.111",
    })
    await expect(
      appInfo({ env, bundleName: "com.example.app" }),
    ).resolves.toMatchObject({
      bundleName: "com.example.app",
      label: "Example",
      versionName: "1.2.3",
      versionCode: "123",
      apiVersion: "26",
      mainAbility: "EntryAbility",
      modules: ["entry"],
    })
  })

  it("lists and filters apps and parses a foreground ability", async () => {
    const { env } = fakeHdc()
    await expect(listApps({ env })).resolves.toMatchObject({
      total: 2,
      apps: [
        { bundleName: "com.example.app", label: "Example" },
        { bundleName: "com.example.other", label: "Other" },
      ],
    })
    await expect(listApps({ env, filter: "other" })).resolves.toMatchObject({
      total: 1,
      apps: [{ bundleName: "com.example.other" }],
    })
    await expect(foregroundApp({ env })).resolves.toEqual({
      bundleName: "com.example.app",
      abilityName: "EntryAbility",
      state: "FOREGROUND",
    })
  })

  it("starts, stops, uninstalls and clears app state with confirmation", async () => {
    const { env, log } = fakeHdc()
    await startApp({ env, bundleName: "com.example.app", ability: "EntryAbility" })
    await stopApp({ env, bundleName: "com.example.app" })
    await uninstallApp({ env, bundleName: "com.example.app", confirm: true })
    await clearAppData({ env, bundleName: "com.example.app", confirm: true })

    await expect(
      uninstallApp({ env, bundleName: "com.example.app" }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" })

    const args = readArgs(log)
    expect(args).toContainEqual([
      "-t",
      "fake-serial",
      "shell",
      "aa start -b com.example.app -a EntryAbility",
    ])
    expect(args).toContainEqual([
      "-t",
      "fake-serial",
      "shell",
      "aa force-stop com.example.app",
    ])
    expect(args).toContainEqual([
      "-t",
      "fake-serial",
      "shell",
      "bm uninstall -n com.example.app",
    ])
    expect(args).toContainEqual([
      "-t",
      "fake-serial",
      "shell",
      "bm clean -d -n com.example.app",
    ])
  })

  it("installs only project-local HAP/HSP files and cleans remote staging", async () => {
    const { root, env, log } = fakeHdc()
    const project = join(root, "project")
    mkdirSync(project, { recursive: true })
    const hap = join(project, "entry.hap")
    writeFileSync(hap, "hap")

    await expect(
      installApp({ env, project, files: [hap], replace: true }),
    ).resolves.toMatchObject({ installed: [hap] })

    const outside = join(root, "outside.hap")
    writeFileSync(outside, "hap")
    await expect(
      installApp({ env, project, files: [outside] }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" })

    const args = readArgs(log)
    expect(args.some((entry) => entry[2] === "file" && entry[3] === "send" && entry[4] === hap)).toBe(true)
    expect(args.some((entry) => entry[2] === "shell" && /^bm install -r -p \/data\/local\/tmp\/dsh-harmony-install-/.test(entry[3] || ""))).toBe(true)
    expect(args.some((entry) => entry[2] === "shell" && /^rm -rf \/data\/local\/tmp\/dsh-harmony-install-/.test(entry[3] || ""))).toBe(true)
  })
})
