import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import {
  checkArktsDirect,
  resolveArktsCheckAssets,
  resolveDirectToolchain,
  type ResolvedArktsCheckAssets,
  type ResolvedDirectToolchain,
} from "../src/arkts.js"
import { HarmonyError } from "../src/errors.js"

const PACKAGE_NAME = "@dsh-harmony/harmony-docs"
const dirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function projectFixture(): string {
  const dir = tempDir("dsh-harmony-arkts-project-")
  mkdirSync(join(dir, "AppScope"), { recursive: true })
  writeFileSync(join(dir, "AppScope", "app.json5"), `{ "app": { "bundleName": "com.example.demo" } }`)
  writeFileSync(
    join(dir, "build-profile.json5"),
    `{ "app": { "products": [{ "name": "default" }] }, "modules": [{ "name": "entry" }] }`,
  )
  writeFileSync(join(dir, "oh-package.json5"), `{ "name": "demo" }`)
  return dir
}

function fakeNodeScript(dir: string): string {
  const path = join(dir, "fake-node.cjs")
  writeFileSync(
    path,
    `
const fs = require("node:fs");
const args = process.argv.slice(2);
if (process.env.ARKTS_TEST_LOG) {
  fs.writeFileSync(process.env.ARKTS_TEST_LOG, JSON.stringify({
    args,
    cwd: process.cwd(),
    devecoHome: process.env.DEVECO_HOME,
    sdkHome: process.env.DEVECO_SDK_HOME
  }));
}
if (process.env.ARKTS_TEST_FAIL) {
  process.stderr.write(process.env.ARKTS_TEST_FAIL);
  process.exit(7);
}
if (process.env.ARKTS_TEST_SLEEP === "1") {
  setInterval(() => {}, 1000);
} else {
  process.stdout.write("fake-check-ok\\n");
}
`,
  )
  return path
}

function fakeAssets(dir: string): ResolvedArktsCheckAssets {
  const root = join(dir, "assets")
  mkdirSync(root, { recursive: true })
  const scriptPath = join(root, "arkts-check.cjs")
  writeFileSync(scriptPath, "// fake arkts-check\n")
  return { assetsRoot: root, scriptPath, source: "env" }
}

function fakeToolchain(dir: string, nodePath: string): ResolvedDirectToolchain {
  return {
    toolchainRoot: dir,
    nodePath,
    devecoHome: join(dir, "deveco-home"),
    sdkPath: join(dir, "sdk"),
    source: "env",
  }
}

function readLog(path: string): {
  args: string[]
  cwd: string
  devecoHome?: string
  sdkHome?: string
} {
  return JSON.parse(readFileSync(path, "utf8")) as {
    args: string[]
    cwd: string
    devecoHome?: string
    sdkHome?: string
  }
}

function makeStudio(appRoot: string, name: string): { app: string; contents: string } {
  const app = join(appRoot, `${name}.app`)
  const contents = join(app, "Contents")
  mkdirSync(join(contents, "tools", "node", "bin"), { recursive: true })
  writeFileSync(join(contents, "tools", "node", "bin", "node"), "")
  mkdirSync(join(contents, "sdk"), { recursive: true })
  return { app, contents }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("ArkTS offline assets", () => {
  it("uses DSH_HARMONY_DOCS_ROOT as an assets directory", () => {
    const root = tempDir("dsh-harmony-arkts-assets-")
    const scriptPath = join(root, "arkts-check.cjs")
    writeFileSync(scriptPath, "// fake\n")

    const resolved = resolveArktsCheckAssets({
      env: { DSH_HARMONY_DOCS_ROOT: root },
    })

    expect(resolved).toMatchObject({
      assetsRoot: root,
      scriptPath,
      source: "env",
    })
  })

  it("reads dshHarmonyDocs.assets from the package manifest", () => {
    const packageRoot = tempDir("dsh-harmony-arkts-package-")
    const assetsRoot = join(packageRoot, "assets")
    mkdirSync(assetsRoot, { recursive: true })
    const scriptPath = join(assetsRoot, "arkts-check.cjs")
    writeFileSync(scriptPath, "// fake\n")
    const packageJsonPath = join(packageRoot, "package.json")
    writeFileSync(
      packageJsonPath,
      JSON.stringify({
        name: PACKAGE_NAME,
        dshHarmonyDocs: { assets: "assets" },
      }),
    )

    const resolved = resolveArktsCheckAssets({
      env: {},
      packageJsonPath,
    })

    expect(resolved).toMatchObject({
      assetsRoot,
      scriptPath,
      source: "package",
      packageJsonPath,
    })
  })

  it("accepts a package root in DSH_HARMONY_DOCS_ROOT", () => {
    const packageRoot = tempDir("dsh-harmony-arkts-env-package-")
    const assetsRoot = join(packageRoot, "docs-assets")
    mkdirSync(assetsRoot, { recursive: true })
    const scriptPath = join(assetsRoot, "arkts-check.cjs")
    writeFileSync(scriptPath, "// fake\n")
    writeFileSync(
      join(packageRoot, "package.json"),
      JSON.stringify({
        name: PACKAGE_NAME,
        dshHarmonyDocs: { assets: "docs-assets" },
      }),
    )

    const resolved = resolveArktsCheckAssets({
      env: { DSH_HARMONY_DOCS_ROOT: packageRoot },
    })

    expect(resolved).toMatchObject({
      assetsRoot,
      scriptPath,
      source: "env",
    })
  })

  it("raises HarmonyError when the script cannot be found", () => {
    const packageRoot = tempDir("dsh-harmony-arkts-missing-")
    const packageJsonPath = join(packageRoot, "package.json")
    writeFileSync(
      packageJsonPath,
      JSON.stringify({
        name: PACKAGE_NAME,
        dshHarmonyDocs: { assets: "missing-assets" },
      }),
    )

    try {
      resolveArktsCheckAssets({ env: {}, packageJsonPath })
      throw new Error("expected resolveArktsCheckAssets to throw")
    } catch (error) {
      expect(error).toBeInstanceOf(HarmonyError)
      expect((error as HarmonyError).code).toBe("EXECUTABLE_NOT_FOUND")
      expect((error as HarmonyError).message).toContain("arkts-check.cjs")
    }
  })
})

describe("direct DevEco toolchain", () => {
  it("normalizes a versioned macOS Studio app to Contents", () => {
    const home = tempDir("dsh-harmony-arkts-home-")
    const appRoot = tempDir("dsh-harmony-arkts-apps-")
    const { contents } = makeStudio(appRoot, "DevEco-Studio-26.0.0")

    const toolchain = resolveDirectToolchain({
      platform: "darwin",
      env: { HOME: home },
      appRoots: [appRoot],
    })

    expect(toolchain).toMatchObject({
      toolchainRoot: contents,
      devecoHome: contents,
      sdkPath: join(contents, "sdk"),
      nodePath: join(contents, "tools", "node", "bin", "node"),
      source: "studio",
    })
  })

  it("selects the highest versioned Studio app", () => {
    const home = tempDir("dsh-harmony-arkts-home-")
    const appRoot = tempDir("dsh-harmony-arkts-apps-")
    makeStudio(appRoot, "DevEco-Studio-6.1")
    const newest = makeStudio(appRoot, "DevEco-Studio-26.0.0")

    const toolchain = resolveDirectToolchain({
      platform: "darwin",
      env: { HOME: home },
      appRoots: [appRoot],
    })

    expect(toolchain.toolchainRoot).toBe(newest.contents)
  })

  it("honors an explicit Studio path", () => {
    const home = tempDir("dsh-harmony-arkts-home-")
    const appRoot = tempDir("dsh-harmony-arkts-apps-")
    const { app, contents } = makeStudio(appRoot, "DevEco-Studio-26.0.0")

    const toolchain = resolveDirectToolchain({
      platform: "darwin",
      env: { HOME: home, DEVECO_CLI_STUDIO_PATH: app },
      appRoots: [],
    })

    expect(toolchain).toMatchObject({
      toolchainRoot: contents,
      devecoHome: contents,
      source: "env",
    })
  })

  it("supports Command Line Tools", () => {
    const home = tempDir("dsh-harmony-arkts-home-")
    const clt = tempDir("dsh-harmony-arkts-clt-")
    mkdirSync(join(clt, "tool", "node", "bin"), { recursive: true })
    writeFileSync(join(clt, "tool", "node", "bin", "node"), "")
    mkdirSync(join(clt, "sdk"), { recursive: true })

    const toolchain = resolveDirectToolchain({
      platform: "darwin",
      env: { HOME: home, DEVECO_CLI_CLT_PATH: clt },
      appRoots: [],
    })

    expect(toolchain).toMatchObject({
      toolchainRoot: clt,
      devecoHome: clt,
      sdkPath: join(clt, "sdk"),
      source: "clt",
    })
  })

  it("raises HarmonyError when no toolchain is available", () => {
    const home = tempDir("dsh-harmony-arkts-home-")
    const appRoot = tempDir("dsh-harmony-arkts-empty-apps-")

    expect(() =>
      resolveDirectToolchain({
        platform: "darwin",
        env: { HOME: home },
        appRoots: [appRoot],
      }),
    ).toThrowError(HarmonyError)
  })
})

describe("direct ArkTS check", () => {
  it("passes project, files, fix and environment to arkts-check.cjs", async () => {
    const dir = tempDir("dsh-harmony-arkts-check-")
    const project = projectFixture()
    const nodePath = fakeNodeScript(dir)
    const assets = fakeAssets(dir)
    const logPath = join(dir, "args.json")
    const files = [
      "entry/src/main/ets/pages/Index.ets",
      "entry/src/main/ets/entryability/EntryAbility.ets",
    ]

    const result = await checkArktsDirect({
      project,
      files,
      fix: true,
      cwd: dir,
      env: { ...process.env, ARKTS_TEST_LOG: logPath },
      assets,
      toolchain: fakeToolchain(dir, nodePath),
    })

    expect(result.provider).toBe("direct")
    expect(result.output).toContain("fake-check-ok")
    expect(result.command).toContain("--project")
    expect(result.command).toContain("--fix")

    const seen = readLog(logPath)
    expect(seen.args).toEqual([
      assets.scriptPath,
      "--project",
      project,
      "--fix",
      "--files",
      ...files,
    ])
    expect(seen.cwd).toBe(realpathSync(dir))
    expect(seen.devecoHome).toBe(join(dir, "deveco-home"))
    expect(seen.sdkHome).toBe(join(dir, "sdk"))
  })

  it("uses --no-fix by default", async () => {
    const dir = tempDir("dsh-harmony-arkts-check-")
    const project = projectFixture()
    const nodePath = fakeNodeScript(dir)
    const assets = fakeAssets(dir)
    const logPath = join(dir, "args.json")

    await checkArktsDirect({
      project,
      env: { ...process.env, ARKTS_TEST_LOG: logPath },
      assets,
      toolchain: fakeToolchain(dir, nodePath),
    })

    expect(readLog(logPath).args).toEqual([
      assets.scriptPath,
      "--project",
      project,
      "--no-fix",
    ])
  })

  it("maps a non-zero exit to COMMAND_FAILED and preserves output", async () => {
    const dir = tempDir("dsh-harmony-arkts-fail-")
    const project = projectFixture()
    const nodePath = fakeNodeScript(dir)
    const assets = fakeAssets(dir)

    await expect(
      checkArktsDirect({
        project,
        env: {
          ...process.env,
          ARKTS_TEST_FAIL: "arkts-failure-output",
        },
        assets,
        toolchain: fakeToolchain(dir, nodePath),
      }),
    ).rejects.toMatchObject({
      code: "COMMAND_FAILED",
      message: expect.stringContaining("arkts-failure-output"),
    })
  })

  it("maps a timeout to TIMEOUT", async () => {
    const dir = tempDir("dsh-harmony-arkts-timeout-")
    const project = projectFixture()
    const nodePath = fakeNodeScript(dir)
    const assets = fakeAssets(dir)

    await expect(
      checkArktsDirect({
        project,
        timeoutMs: 100,
        env: {
          ...process.env,
          ARKTS_TEST_SLEEP: "1",
        },
        assets,
        toolchain: fakeToolchain(dir, nodePath),
      }),
    ).rejects.toMatchObject({ code: "TIMEOUT" })
  }, 10_000)
})

const realAssets = (() => {
  try {
    return resolveArktsCheckAssets({ env: process.env })
  } catch {
    return undefined
  }
})()
const realToolchain = (() => {
  try {
    return resolveDirectToolchain()
  } catch {
    return undefined
  }
})()
const realIntegrationAvailable = Boolean(
  realAssets && realToolchain && existsSync(realAssets.scriptPath),
)

describe("real ArkTS integration", () => {
  it.skipIf(!realIntegrationAvailable)(
    "runs the installed arkts-check.cjs when both assets and a SDK are available",
    async () => {
      const project = projectFixture()
      const result = await checkArktsDirect({
        project,
        assets: realAssets,
        toolchain: realToolchain,
        timeoutMs: 120_000,
      })

      expect(result.provider).toBe("direct")
      expect(result.output.length).toBeGreaterThan(0)
    },
    130_000,
  )
})
