import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterEach, describe, expect, it } from "vitest"
import { buildDirect, type DirectBuildOptions } from "../src/hvigor.js"
import type { ResolvedDevEcoToolchain } from "../src/studio.js"

const dirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function projectFixture(): string {
  const dir = tempDir("dsh-harmony-hvigor-project-")
  mkdirSync(join(dir, "AppScope"), { recursive: true })
  mkdirSync(join(dir, "entry", "src", "main"), { recursive: true })
  writeFileSync(join(dir, "AppScope", "app.json5"), `{ "app": { "bundleName": "com.example.demo" } }`)
  writeFileSync(
    join(dir, "build-profile.json5"),
    `{ "app": { "products": [{ "name": "default" }] }, "modules": [{ "name": "entry", "srcPath": "./entry" }] }`,
  )
  writeFileSync(join(dir, "oh-package.json5"), `{ "name": "demo" }`)
  writeFileSync(join(dir, "entry", "src", "main", "module.json5"), `{ "module": { "type": "entry" } }`)
  return dir
}

function fakeToolchain(): { toolchain: ResolvedDevEcoToolchain; log: string } {
  const dir = tempDir("dsh-harmony-hvigor-tools-")
  const log = join(dir, "calls.jsonl")
  const node = join(dir, "node.cjs")
  writeFileSync(
    node,
    `
const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({
  args: process.argv.slice(2),
  cwd: process.cwd(),
  sdk: process.env.DEVECO_SDK_HOME
}) + "\\n");
process.stdout.write("fake-ok\\n");
`,
  )
  const hvigor = join(dir, "hvigorw.js")
  const ohpm = join(dir, "pm-cli.js")
  writeFileSync(hvigor, "")
  writeFileSync(ohpm, "")
  mkdirSync(join(dir, "sdk"), { recursive: true })
  return {
    log,
    toolchain: {
      root: dir,
      source: "studio",
      node,
      hvigor,
      ohpm,
      sdk: join(dir, "sdk"),
      java: undefined,
    },
  }
}

function calls(log: string): Array<{ args: string[]; cwd: string; sdk?: string }> {
  return readFileSync(log, "utf8")
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { args: string[]; cwd: string; sdk?: string })
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("direct hvigor build", () => {
  it("installs dependencies and builds requested modules", async () => {
    const project = projectFixture()
    const { toolchain, log } = fakeToolchain()
    const result = await buildDirect({ project, modules: ["entry"], toolchain })

    expect(result).toMatchObject({ project, provider: "direct" })
    const invocations = calls(log)
    expect(invocations).toHaveLength(2)
    expect(invocations[0].args).toEqual([
      toolchain.ohpm,
      "install",
      "--all",
    ])
    expect(invocations[1].args).toEqual(
      expect.arrayContaining([
        toolchain.hvigor,
        "assembleHap",
        "--mode",
        "module",
        "module=entry@default",
        "product=default",
        "buildMode=debug",
      ]),
    )
    expect(invocations[1].sdk).toBe(toolchain.sdk)
  })

  it("uses assembleApp for a product build", async () => {
    const project = projectFixture()
    const { toolchain, log } = fakeToolchain()
    await buildDirect({ project, product: "default", toolchain, skipInstall: true })
    expect(calls(log)[0].args).toEqual(expect.arrayContaining([toolchain.hvigor, "assembleApp"]))
  })

  it("cleans without installing dependencies", async () => {
    const project = projectFixture()
    const { toolchain, log } = fakeToolchain()
    await buildDirect({ project, clean: true, toolchain })
    const invocations = calls(log)
    expect(invocations).toHaveLength(1)
    expect(invocations[0].args).toEqual(expect.arrayContaining([toolchain.hvigor, "clean", "--no-daemon"]))
  })

  it("rejects unknown modules", async () => {
    const project = projectFixture()
    const { toolchain } = fakeToolchain()
    const options: DirectBuildOptions = { project, modules: ["missing"], toolchain }
    await expect(buildDirect(options)).rejects.toThrowError(/模块不存在/)
  })

  it("passes debugLine and rejects signing-config overrides", async () => {
    const project = projectFixture()
    const { toolchain, log } = fakeToolchain()
    await buildDirect({ project, debugLine: true, toolchain })
    expect(calls(log).at(-1)?.args).toEqual(expect.arrayContaining(["-p", "debugLine=true"]))

    await expect(
      buildDirect({ project, signingConfig: "release", toolchain }),
    ).rejects.toThrowError(/devecocli/)
  })
})
